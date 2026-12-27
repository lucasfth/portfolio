import test from 'node:test';
import assert from 'node:assert/strict';
import { collectGithub, createGithubCache } from '../lib/admin/github.mjs';
import { fetchJsonWithRetry } from '../lib/admin/fetch-json-with-retry.mjs';
import { GITHUB_COLLECTOR_DEADLINE_MS, GITHUB_CLIENT_TIMEOUT_MS } from '../lib/admin/timeout-limits.mjs';
import { applyCurrentResult } from '../lib/admin/apply-current-result.mjs';
import { createRequestCoordinator, retainSuccessfulPayload, payloadRefreshError, githubRefreshErrorFor, weatherRefreshErrorFor } from '../lib/admin/dashboard-state.mjs';

// Mock scheduling, not a production latency claim. Exercise the real consumer
// helper and collector together; response JSON remains under its timeout.
test('slow successful GitHub flight is delivered within the first client timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  const request = async (path, body, signal) => {
    await new Promise((resolve, reject) => {
      setTimeout(resolve, 1900);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    if (path === '/user') return { login: 'lucasfth' };
    if (path.includes('/memberships/')) return [];
    if (path.startsWith('/user/repos')) return [{ full_name: 'lucasfth/repo', node_id: 'repo' }];
    return { data: { nodes: [{ id: body.variables.ids[0], pullRequests: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } }, issues: { nodes: [] }, defaultBranchRef: null }] } };
  };
  const cached = createGithubCache(() => collectGithub({ request }));
  globalThis.fetch = async (_url, { signal }) => {
    attempts++;
    const value = await Promise.race([cached(), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);
    return new Response(JSON.stringify(value));
  };
  try {
    let settled = false;
    const result = fetchJsonWithRetry('/api/admin/github', {}).then(value => { settled = true; return value; });
    for (let i = 0; i < 40 && !settled; i++) {
      t.mock.timers.tick(250);
      for (let j = 0; j < 30; j++) await Promise.resolve();
    }
    assert.equal(settled, true);
    assert.equal((await result).body.coverage, 'complete');
    assert.equal(attempts, 1);
    assert.ok(Date.now() < 10_000);
  } finally { globalThis.fetch = originalFetch; t.mock.timers.reset(); }
});

test('collector aborts an in-flight upstream call at the shared remaining deadline', async () => {
  let observedSignal;
  // AbortSignal.timeout is unref'd; keep the real event loop alive for this check.
  const keepAlive = setTimeout(() => {}, 1000);
  const result = await collectGithub({ deadlineMs: 15, request: async (_path, _body, signal) => {
    observedSignal = signal;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  } });
  clearTimeout(keepAlive);
  assert.equal(result.status, 'error');
  assert.equal(observedSignal.aborted, true);
});

test('production-shaped 244 repos across 8 owners completes on the default deadline with <=6 concurrent calls', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  // Mocked timers do not keep the event loop alive; this real keep-alive
  // does, and is cleared in finally.
  const keepAlive = setTimeout(() => {}, 5_000);
  try {
  const owners = [
    { login: 'lucasfth', count: 80 },
    { login: 'org-a', count: 8 },
    { login: 'org-b', count: 23 },
    { login: 'org-c', count: 2 },
    { login: 'org-d', count: 8 },
    { login: 'org-e', count: 107 },
    { login: 'org-f', count: 3 },
    { login: 'org-g', count: 13 },
  ];
  assert.equal(owners.reduce((sum, owner) => sum + owner.count, 0), 244);
  let calls = 0, peak = 0, inFlight = 0;
  const request = async (path, body, signal) => {
    inFlight++; peak = Math.max(peak, inFlight);
    await new Promise((resolve, reject) => {
      setTimeout(resolve, path === '/graphql' ? 1700 : 700);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    inFlight--;
    calls++;
    if (path === '/user') return { login: 'lucasfth' };
    if (path.includes('/memberships/')) {
      return owners.filter(o => o.login !== 'lucasfth').map(o => ({ state: 'active', organization: { login: o.login } }));
    }
    if (path.startsWith('/user/repos')) {
      const count = owners[0].count;
      const allItems = Array.from({ length: count }, (_, i) => ({ full_name: `lucasfth/repo-${i}`, node_id: `lucasfth-${i}` }));
      const url = new URL(`https://api.github.com${path}`);
      const page = parseInt(url.searchParams.get('page') ?? '1', 10);
      const perPage = parseInt(url.searchParams.get('per_page') ?? '100', 10);
      return allItems.slice((page - 1) * perPage, page * perPage);
    }
    const ownerMatch = path.match(/\/orgs\/(\w[-\w]*)\/repos/);
    if (ownerMatch) {
      const org = owners.find(o => o.login === ownerMatch[1]);
      if (!org) throw new Error(`Unknown org: ${ownerMatch[1]}`);
      const allItems = Array.from({ length: org.count }, (_, i) => ({ full_name: `${org.login}/repo-${i}`, node_id: `${org.login}-${i}` }));
      const url = new URL(`https://api.github.com${path}`);
      const page = parseInt(url.searchParams.get('page') ?? '1', 10);
      const perPage = parseInt(url.searchParams.get('per_page') ?? '100', 10);
      return allItems.slice((page - 1) * perPage, page * perPage);
    }
    if (path === '/graphql') {
      return { data: { nodes: body.variables.ids.map(id => ({
        id,
        pullRequests: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } },
        issues: { nodes: [] },
        defaultBranchRef: null
      })) } };
    }
    throw new Error(`Unexpected path: ${path}`);
  };
  // No deadlineMs override: this proves the collector's own default deadline.
  const collection = collectGithub({ request });
  let result;
  let done = false;
  const settled = collection.then(value => { result = value; done = true; return true; }).catch(() => { done = true; return false; });
  for (let i = 0; i < 200 && !done; i++) {
    t.mock.timers.tick(250);
    for (let j = 0; j < 30; j++) await Promise.resolve();
  }
  assert.equal(await settled, true, 'collection did not finish under mocked time');
  const elapsed = Date.now();
  assert.equal(result.coverage, 'complete');
  assert.ok(calls <= 40, `Expected <=40 calls, got ${calls}`);
  assert.ok(peak <= 6, `Expected peak concurrency <=6, got ${peak}`);
  assert.ok(elapsed < 20_000, `Expected <20s elapsed, got ${elapsed}ms`);
  t.mock.timers.reset();
  } finally { clearTimeout(keepAlive); }
});

test('owners finishing out of order still produce original group order without dropping entries', async () => {
  const owners = [
    { login: 'lucasfth', count: 10 },
    { login: 'org-z', count: 5 },
    { login: 'org-a', count: 8 },
  ];
  // Make org-z slowest, org-a fastest, lucasfth in between.
  const delays = { 'lucasfth': 200, 'org-z': 400, 'org-a': 100 };
  // The collector de-duplicates by full_name across owners in original
  // owner order.
  const reposFor = login => Array.from({ length: owners.find(o => o.login === login).count }, (_, i) => ({
    full_name: `${login}/repo-${i}`,
    node_id: `${login}-${i}`,
  }));
  const request = async (path, body, signal) => {
    await new Promise((resolve, reject) => {
      const ownerMatch = path.match(/\/orgs\/(\w[-\w]*)\/repos/);
      const owner = path.startsWith('/user/repos') ? 'lucasfth' : ownerMatch?.[1];
      const delay = owner ? (delays[owner] ?? 200) : 100;
      setTimeout(resolve, delay);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    if (path === '/user') return { login: 'lucasfth' };
    if (path.includes('/memberships/')) {
      return owners.filter(o => o.login !== 'lucasfth').map(o => ({ state: 'active', organization: { login: o.login } }));
    }
    if (path.startsWith('/user/repos')) return reposFor('lucasfth');
    const ownerMatch = path.match(/\/orgs\/(\w[-\w]*)\/repos/);
    if (ownerMatch) return reposFor(ownerMatch[1]);
    if (path === '/graphql') {
      return { data: { nodes: body.variables.ids.map(id => ({
        id,
        pullRequests: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } },
        issues: { nodes: [] },
        defaultBranchRef: null
      })) } };
    }
    throw new Error(`Unexpected path: ${path}`);
  };
  const result = await collectGithub({ request });
  assert.equal(result.coverage, 'complete');
  assert.deepEqual(result.groups.map(g => g.owner), ['lucasfth', 'org-z', 'org-a']);
  assert.equal(result.groups[0].repositories.length, 10);
  assert.equal(result.groups[1].repositories.length, 5);
  // All three groups keep their listed repositories; out-of-order listing
  // completion does not reorder groups or drop entries.
  assert.equal(result.groups[2].repositories.length, 8);
  assert.equal(result.groups[2].repositoriesComplete, true);
  const names = result.groups.flatMap(group => group.repositories.map(repo => repo.name));
  assert.equal(new Set(names).size, names.length, 'repositories must not be duplicated across groups');
});

test('429 on an early owner stops new listing and graphql calls after it is handled', async () => {
  const owners = [
    { login: 'lucasfth', count: 5 },
    { login: 'org-01', count: 3 },
    { login: 'org-02', count: 3 },
    { login: 'org-03', count: 3 },
    { login: 'org-04', count: 3 },
    { login: 'org-05', count: 3 },
    { login: 'org-06', count: 3 },
    { login: 'org-07', count: 3 },
    { login: 'org-08', count: 3 },
    { login: 'org-09', count: 3 },
    { login: 'org-10', count: 3 },
  ];
  const requestedPaths = [];
  const delays = { '/orgs/org-02/repos?type=all&sort=full_name&per_page=100&page=1': 80 };
  let limited = false;
  const request = async (path, body, signal) => {
    // Record both when the call starts and when it settles, so "started
    // after the 429 was handled" can be measured by start time alone.
    const start = requestedPaths.length;
    requestedPaths.push({ path, start, end: null });
    await new Promise((resolve, reject) => {
      setTimeout(resolve, delays[path] ?? 30);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    requestedPaths[start].end = requestedPaths.length;
    if (path === '/user') return { login: 'lucasfth' };
    if (path.includes('/memberships/')) {
      return owners.filter(o => o.login !== 'lucasfth').map(o => ({ state: 'active', organization: { login: o.login } }));
    }
    // Rate limit org-02, an early owner, the first time it is listed.
    if (path.startsWith('/orgs/org-02/repos') && !limited) {
      limited = true;
      throw Object.assign(new Error('rate limited'), { status: 429 });
    }
    const ownerMatch = path.match(/\/orgs\/(\w[-\w]*)\/repos/);
    if (ownerMatch) {
      const org = owners.find(o => o.login === ownerMatch[1]);
      if (!org) throw new Error(`Unknown org: ${ownerMatch[1]}`);
      return Array.from({ length: org.count }, (_, i) => ({ full_name: `${org.login}/repo-${i}`, node_id: `${org.login}-${i}` }));
    }
    if (path.startsWith('/user/repos')) {
      return Array.from({ length: owners[0].count }, (_, i) => ({ full_name: `lucasfth/repo-${i}`, node_id: `lucasfth-${i}` }));
    }
    if (path === '/graphql') {
      return { data: { nodes: body.variables.ids.map(id => ({
        id,
        pullRequests: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } },
        issues: { nodes: [] },
        defaultBranchRef: null
      })) } };
    }
    throw new Error(`Unexpected path: ${path}`);
  };
  const result = await collectGithub({ request, concurrency: 2 });
  // The 429 arrives on org-02's first listing. Everything that starts after
  // that listing settles must have been in flight before it (start < end of
  // the 429), or be the 429 itself.
  const limitedRecord = requestedPaths.find(record => record.path.startsWith('/orgs/org-02/repos'));
  assert.ok(limitedRecord, 'org-02 listing was requested');
  const limitedEnd = limitedRecord.end ?? requestedPaths.length;
  const after = requestedPaths.filter(record => record.start >= limitedEnd);
  for (const record of after) {
    assert.ok(record.path.startsWith('/orgs/') && record.path.includes('/repos') && !record.path.includes('/graphql'),
      `a new call started after the 429 was handled: ${record.path}`);
  }
  // With concurrency 2 and deterministic delays, org-02's listing holds the
  // 429 while the other worker's in-flight call finishes later. Once the
  // 429 is handled, nothing at all may start: no new listing, no graphql.
  assert.deepEqual(after.map(record => record.path), [], `new calls started after the 429 was handled: ${after.map(record => record.path).join(', ')}`);
  assert.notEqual(result.coverage, 'complete');
  // Owners that were never listed still appear in the original order.
  // org-02's own group is flagged repositoriesComplete false because its
  // listing threw.
  assert.deepEqual(result.groups.map(g => g.owner), owners.map(o => o.login));
  const org02 = result.groups.find(group => group.owner === 'org-02');
  assert.equal(org02.repositoriesComplete, false, 'org-02 should be repositoriesComplete false');
  assert.equal(org02.repositories.length, 0);
  // Every never-requested owner has repositoriesComplete false.
  const requestedOwners = new Set(requestedPaths
    .filter(record => record.path.includes('/repos'))
    .map(record => { const m = record.path.match(/\/orgs\/(\w[-\w]*)\/repos/); return m ? m[1] : 'lucasfth'; }));
  const neverRequested = result.groups.filter(group => !requestedOwners.has(group.owner));
  assert.equal(neverRequested.length, 5, `expected the five never-listed owners, got ${neverRequested.length}`);
  for (const group of neverRequested) {
    assert.equal(group.repositoriesComplete, false, `${group.owner} was never listed and must be repositoriesComplete false`);
    assert.equal(group.repositories.length, 0, `${group.owner} was never listed but has repos`);
  }
});

test('client GitHub timeout is at least 3 seconds longer than the collector deadline', async () => {
  assert.equal(typeof GITHUB_COLLECTOR_DEADLINE_MS, 'number');
  assert.equal(typeof GITHUB_CLIENT_TIMEOUT_MS, 'number');
  assert.ok(GITHUB_CLIENT_TIMEOUT_MS - GITHUB_COLLECTOR_DEADLINE_MS >= 3_000,
    `client timeout must be at least 3s longer than the collector deadline, got ${GITHUB_CLIENT_TIMEOUT_MS} vs ${GITHUB_COLLECTOR_DEADLINE_MS}`);
});


// Behavioral replacement for the two source-text tests: run the extracted
// helper directly.

test('a never-resolving GitHub result does not stop weather, stocks and radar from being applied', async () => {
  const requests = createRequestCoordinator();
  const { id } = requests.begin();
  const applied = [];
  const guard = source => applyCurrentResult(requests, id, value => applied.push([source, value]));
  // GitHub's promise never resolves; the other three resolve in turn.
  // The bounded timer keeps the event loop alive for the 200ms race only.
  const github = new Promise(() => {});
  const weather = Promise.resolve({ status: 'ok' });
  const stocks = Promise.resolve({ status: 'ok' });
  const radar = Promise.resolve({ status: 'ok' });
  const all = Promise.all([
    weather.then(guard('weather')),
    stocks.then(guard('stocks')),
    github.then(guard('github')),
    radar.then(guard('radar')),
  ]);
  const keepAlive = setTimeout(() => {}, 1_000);
  const settled = await Promise.race([all.then(() => 'all'), new Promise(resolve => setTimeout(() => resolve('timeout'), 200))]);
  clearTimeout(keepAlive);
  assert.equal(settled, 'timeout', 'Promise.all of all four should stay pending on a never-resolving GitHub');
  assert.deepEqual(applied.sort(), [['radar', { status: 'ok' }], ['stocks', { status: 'ok' }], ['weather', { status: 'ok' }]]);
});

test('a superseded request applies nothing', async () => {
  const requests = createRequestCoordinator();
  const older = requests.begin();
  const applied = [];
  const guard = applyCurrentResult(requests, older.id, value => applied.push(value));
  // A newer request supersedes the older one.
  requests.begin();
  guard({ status: 'ok' });
  assert.deepEqual(applied, [], 'superseded result must not be applied');
  // The current request still applies.
  const current = requests.begin();
  const currentGuard = applyCurrentResult(requests, current.id, value => applied.push(value));
  currentGuard({ status: 'ok' });
  assert.deepEqual(applied, [{ status: 'ok' }]);
});

// The loadAll wiring source checks live in admin-dashboard-behavior.test.mjs.
