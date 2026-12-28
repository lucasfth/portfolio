import { GITHUB_COLLECTOR_DEADLINE_MS } from './timeout-limits.mjs';

const LOGIN = 'lucasfth';
const key = value => String(value ?? '').toLowerCase();
const unique = (items, field) => [...new Map(items.map(item => [key(item[field]), item])).values()];

export function relevantPull(pull) {
  return key(pull.author) === LOGIN || pull.assignees.some(login => key(login) === LOGIN) || pull.reviewers.some(login => key(login) === LOGIN);
}

export function githubScope(group, all = false) {
  const pulls = group.repositories.flatMap(repo => repo.openPulls).filter(pull => all || relevantPull(pull));
  return { pulls: pulls.length, reviews: pulls.filter(pull => pull.reviewers.some(login => key(login) === LOGIN)).length, complete: !group.selectionLimited && group.repositoriesComplete && group.repositories.every(repo => repo.pullsComplete) };
}

// Ten repositories per request, at most 100 open PRs per repository. Larger
// connections remain explicitly partial rather than presenting exact totals.
const QUERY = `query DashboardRepositories($ids: [ID!]!, $since: GitTimestamp!) {
  nodes(ids: $ids) { ... on Repository {
    id nameWithOwner
    pullRequests(first: 100, states: OPEN, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount pageInfo { hasNextPage }
      nodes { number title url state author { login } assignees(first: 100) { nodes { login } pageInfo { hasNextPage } }
        reviewRequests(first: 100) { nodes { requestedReviewer { ... on User { login } } } pageInfo { hasNextPage } } }
    }
    issues(first: 6, orderBy: {field: UPDATED_AT, direction: DESC}, filterBy: {createdBy: "lucasfth"}) {
      pageInfo { hasNextPage } nodes { number title url state updatedAt }
    }
    defaultBranchRef { target { ... on Commit { history(first: 6, since: $since) {
      pageInfo { hasNextPage } nodes { oid messageHeadline url committedDate author { name } }
    } } } }
  } }
}`;

export async function collectGithub({ request, scope = 'all', now = Date.now(), maxRequests = 60, maxPages = 10, deadlineMs = GITHUB_COLLECTOR_DEADLINE_MS, concurrency = 6 }) {
  const personal = scope === 'personal';
  const permissionHelp = 'Check selected personal repository access: Contents must be read-only for commit history, with Pull requests and Issues read-only; do not broaden organization grants.';
  const started = Date.now();
  let calls = 0;
  let halted = false;
  const limitations = new Set();
  if (personal) limitations.add('Personal repositories only; organizations intentionally excluded. Token-selected accessible repositories, not all personal repositories.');
  const groups = [];
  const since = new Date(now - 24 * 3600_000).toISOString();
  const empty = () => ({ status: 'error', scope: personal ? 'personal' : 'all', message: [...limitations].join(' '), limitations: [...limitations], windowHours: 24, groups, commits: [], openPulls: [], issues: [], coverage: 'unavailable' });
  const fieldFailed = (errors, nodeIndex, field) => errors.some(error => {
    const path = error?.path;
    if (!Array.isArray(path)) return true;
    if (path[0] !== 'nodes' || path[1] !== nodeIndex) return false;
    if (path.length < 3) return true;
    return path[2] === field || (field === 'pullRequests' && ['assignees', 'reviewRequests'].includes(path[4]));
  });
  async function call(path, body) {
    if (halted) throw new Error('GitHub rate limited; coverage incomplete.');
    if (calls >= maxRequests || Date.now() - started >= deadlineMs) throw new Error('Request budget reached; coverage incomplete.');
    calls++;
    const signal = AbortSignal.timeout(Math.max(1, Math.min(8000, deadlineMs - (Date.now() - started))));
    try {
      return await Promise.race([
        request(path, body, signal),
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
      ]);
    }
    catch (error) {
      if (error?.status === 429 || (error?.status === 403 && error?.rateLimited)) { halted = true; throw new Error('GitHub rate limited; coverage incomplete.'); }
      if (error?.status === 401) throw new Error('GitHub HTTP 401. Check GITHUB_ADMIN_TOKEN in the deployed server environment: missing, expired or revoked credentials cannot authenticate /user. Redeploy after an approved credential repair; local gh login is separate.');
      if (error?.status === 403) throw new Error(personal ? `GitHub HTTP 403. ${permissionHelp}` : 'GitHub HTTP 403. Check deployed token permissions, repository access and organization SSO authorization. Rate-limit responses are reported separately.');
      throw new Error(error?.status ? `GitHub HTTP ${error.status}; source unavailable.` : 'GitHub request failed; source unavailable.');
    }
  }
  async function pages(path) {
    const items = [];
    for (let page = 1; page <= maxPages; page++) {
      try {
        const data = await call(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
        if (!Array.isArray(data)) throw new Error('Invalid GitHub response; source unavailable.');
        items.push(...data);
        if (data.length < 100) return { items, complete: true };
      } catch (error) { limitations.add(error.message); return { items, complete: false }; }
    }
    limitations.add('Pagination limit reached; coverage incomplete.');
    return { items, complete: false };
  }
  let identity;
  try { identity = await call('/user'); } catch (error) { limitations.add(error.message); return empty(); }
  if (key(identity?.login) !== LOGIN) {
    limitations.add('Configured GitHub identity is not lucasfth; membership discovery unavailable.');
    return empty();
  }
  const memberships = personal ? {items: [], complete: true} : await pages('/user/memberships/orgs?state=active');
  const validMemberships = memberships.items.every(m => m?.state === 'active' && typeof m.organization?.login === 'string');
  if (!validMemberships) { memberships.complete = false; limitations.add('Invalid organization membership response.'); }
  const orgs = unique(memberships.items.filter(m => m?.state === 'active' && typeof m.organization?.login === 'string').map(m => ({ login: m.organization.login })), 'login');
  if (!memberships.complete) limitations.add('Organization membership discovery incomplete.');
  const owners = [{ login: LOGIN, personal: true }, ...orgs.map(org => ({ ...org, personal: false }))];
  // List owners concurrently, bounded by the same worker-pool concurrency as
  // the GraphQL batches below. Pages within one owner stay sequential.
  // Build groups AFTER listing, in the original owner order, so group order,
  // repository order and seen de-duplication are deterministic.
  const ownerResults = new Array(owners.length);
  let nextOwner = 0;
  async function ownerWorker() {
    while (nextOwner < owners.length && !halted) {
      const index = nextOwner++;
      const owner = owners[index];
      ownerResults[index] = await pages(owner.personal ? '/user/repos?affiliation=owner&sort=full_name' : `/orgs/${encodeURIComponent(owner.login)}/repos?type=all&sort=full_name`);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, Math.floor(concurrency) || 1, owners.length || 1)) }, ownerWorker));
  const seen = new Set();
  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i];
    const listed = ownerResults[i] ?? { items: [], complete: false };
    if (!ownerResults[i]) limitations.add('Owner listing incomplete; counts are lower bounds.');
    const group = { owner: owner.login, personal: owner.personal, selectionLimited: personal, repositoriesComplete: listed.complete, repositories: [], limitations: [] };
    if (personal) group.limitations.push('Counts cover token-selected accessible personal repositories, not all personal repositories.');
    if (!listed.complete) group.limitations.push('Repository discovery incomplete; counts are lower bounds.');
    for (const repo of listed.items) {
      if (typeof repo?.full_name !== 'string' || typeof repo?.node_id !== 'string' || key(repo.full_name.split('/')[0]) !== key(owner.login)) {
        group.repositoriesComplete = false;
        group.limitations.push('Invalid repository entry; discovery incomplete.');
        continue;
      }
      if (seen.has(key(repo.full_name))) continue;
      seen.add(key(repo.full_name));
      group.repositories.push({ name: repo.full_name, id: repo.node_id, pullsComplete: false, activityComplete: false, openPulls: [], commits: [], issues: [], updated: Date.parse(repo.updated_at) || 0 });
    }
    groups.push(group);
  }
  const repositories = groups.flatMap(group => group.repositories).sort((a, b) => b.updated - a.updated);
  let readableRepositories = 0;
  const batches = [];
  for (let offset = 0; offset < repositories.length; offset += 10) batches.push(repositories.slice(offset, offset + 10));
  let nextBatch = 0;
  async function collectBatch(batch) {
    let response;
    try { response = await call('/graphql', { query: QUERY, variables: { ids: batch.map(repo => repo.id), since } }); }
    catch (error) { limitations.add(error.message); return; }
    if (!response || typeof response !== 'object') { limitations.add('Some GitHub repository sources unavailable.'); return; }
    const errors = response.errors ?? [];
    if (errors.length) {
      limitations.add('Some GitHub repository sources unavailable.');
      if (personal) limitations.add(permissionHelp);
      if (errors.some(error => error.type === 'RATE_LIMITED' || error.extensions?.code === 'RATE_LIMITED')) { halted = true; limitations.add('GitHub rate limited; coverage incomplete.'); }
    }
    for (const [nodeIndex, repo] of batch.entries()) {
      const node = response?.data?.nodes?.find(node => node?.id === repo.id);
      const pulls = node?.pullRequests;
      const history = node?.defaultBranchRef?.target?.history;
      const validPulls = Array.isArray(pulls?.nodes);
      const validIssues = Array.isArray(node?.issues?.nodes);
      const validHistory = Boolean(node && (node.defaultBranchRef === null || Array.isArray(history?.nodes)));
      if (validPulls || validIssues || validHistory) readableRepositories++;
      if (personal && !validHistory) limitations.add(permissionHelp);
      if (!validPulls) limitations.add('Some GitHub PR sources unavailable.');
      else {
        const relationshipsComplete = pulls.nodes.every(p => p && p.assignees?.pageInfo?.hasNextPage === false && p.reviewRequests?.pageInfo?.hasNextPage === false && Array.isArray(p.assignees.nodes) && p.assignees.nodes.every(a => a && typeof a.login === 'string') && Array.isArray(p.reviewRequests.nodes) && p.reviewRequests.nodes.every(r => r && r.requestedReviewer));
        repo.pullsComplete = !fieldFailed(errors, nodeIndex, 'pullRequests') && pulls.pageInfo?.hasNextPage === false && pulls.totalCount === pulls.nodes.length && relationshipsComplete;
        repo.openPulls = unique(pulls.nodes.filter(Boolean), 'number').map(p => ({ repo: repo.name, number: p.number, title: p.title, url: p.url, state: p.state, author: p.author?.login ?? '', assignees: (p.assignees?.nodes ?? []).filter(a => a && typeof a.login === 'string').map(a => a.login), reviewers: (p.reviewRequests?.nodes ?? []).flatMap(r => r?.requestedReviewer?.login ? [r.requestedReviewer.login] : []) }));
      }
      const activityItemsValid = (history?.nodes ?? []).every(c => c && typeof c.oid === 'string') && (node?.issues?.nodes ?? []).every(i => i && typeof i.number === 'number');
      repo.activityComplete = !fieldFailed(errors, nodeIndex, 'issues') && !fieldFailed(errors, nodeIndex, 'defaultBranchRef') && validIssues && validHistory && activityItemsValid;
      repo.commits = (history?.nodes ?? []).filter(c => c && typeof c.oid === 'string').map(c => ({ repo: repo.name, sha: c.oid.slice(0, 7), message: c.messageHeadline, author: c.author?.name ?? '', url: c.url, committed: c.committedDate }));
      repo.issues = (node?.issues?.nodes ?? []).filter(i => i && i.updatedAt >= since).map(i => ({ repo: repo.name, number: i.number, title: i.title, url: i.url, state: i.state }));
    }
  }
  async function worker() {
    while (nextBatch < batches.length && !halted) {
      const batch = batches[nextBatch++];
      await collectBatch(batch);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, Math.floor(concurrency) || 1, batches.length || 1)) }, worker));
  for (const group of groups) {
    if (group.repositories.some(repo => !repo.pullsComplete)) group.limitations.push('Open PR/review coverage incomplete; counts are lower bounds.');
    if (group.repositories.some(repo => !repo.activityComplete)) group.limitations.push('Some commit/issue sources unavailable.');
  }
  if ((repositories.length > 0 && readableRepositories === 0) || (repositories.length === 0 && !groups.some(group => group.repositoriesComplete))) {
    limitations.add('GitHub repository sources unavailable.');
    return empty();
  }
  const partial = !memberships.complete || limitations.size > 0 || groups.some(group => group.limitations.length || group.repositories.some(repo => !repo.pullsComplete || !repo.activityComplete));
  return { status: 'ok', scope: personal ? 'personal' : 'all', coverage: partial ? 'partial' : 'complete', message: partial ? 'Partial GitHub coverage; see source notices.' : undefined, limitations: [...limitations], observedAt: new Date().toISOString(), windowHours: 24, groups, commits: repositories.flatMap(repo => repo.commits), openPulls: repositories.flatMap(repo => repo.openPulls).filter(relevantPull), issues: repositories.flatMap(repo => repo.issues) };
}

// Cache only complete/partial successes, never rate-limited or unavailable
// responses. Share the in-flight request to prevent refresh stampedes.
//
// A caller may pass a remaining-budget deadline (ms). When it joins an
// in-flight collection started under a different budget, it must not wait
// past its own bound: the shared flight is raced against a per-caller timer
// and, if that elapses first, the caller settles with a bounded error rather
// than a false success or an unbounded wait. The shared flight continues for
// callers with a longer budget.
const boundedFailure = () => ({ status: 'error', coverage: 'unavailable', message: 'GitHub collection exceeded its remaining budget.', limitations: ['GitHub collection exceeded its remaining budget.'], windowHours: 24, groups: [], commits: [], openPulls: [], issues: [] });
export function createGithubCache(collect, now = Date.now) {
  let hit;
  let flight;
  return async argument => {
    if (hit && now() - hit.at < 120_000) return hit.value;
    if (flight) {
      // Joining an existing flight: bound this caller's wait to its own
      // remaining budget so a tighter caller is not held by a longer flight.
      if (argument === undefined) return flight;
      let timer;
      try {
        return await Promise.race([
          flight,
          new Promise((_, reject) => { timer = setTimeout(() => reject(new DOMException("GitHub collection exceeded its remaining budget.", "TimeoutError")), argument); }),
        ]);
      } catch {
        return boundedFailure();
      } finally {
        clearTimeout(timer);
      }
    }
    flight = collect(argument).then(value => {
      const rateLimited = value.limitations?.some(message => message.includes('rate limited'));
      if (value.status === 'ok' && !rateLimited) hit = { value, at: now() };
      return value;
    });
    try { return await flight; } finally { flight = undefined; }
  };
}
