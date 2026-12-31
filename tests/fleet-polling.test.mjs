import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import swc from 'next/dist/build/swc/index.js';
import { resolveSharedAdminModule } from './helpers/shared-admin-modules.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
const at = '2026-10-29T10:00:00.000Z';
const originalWindow = globalThis.window, originalDocument = globalThis.document;
test.beforeEach(() => {
  globalThis.window = Object.assign(new EventTarget(), { setInterval: (...args) => globalThis.setInterval(...args), clearInterval: id => globalThis.clearInterval(id) });
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
});
test.after(() => { globalThis.window = originalWindow; globalThis.document = originalDocument; });
function snapshot(label = 'Retained session', time = at) {
  return { schemaVersion: 1, readAt: time, hosts: [
    { id: 'gimle', lastReceivedAt: time, sessions: [{ schemaVersion: 1, hostId: 'gimle', sessionId: 'a'.repeat(32), label, state: 'idle', observedAt: time, receivedAt: time, startedAt: at, lastToolCompletedAt: at, sequence: 1 }] },
    { id: 'macbook', lastReceivedAt: null, sessions: [] },
  ] };
}

// AdminDashboard now renders the shared shadcn components, so these ids must
// reach the real files instead of falling through to nativeRequire. The
// assertions are unchanged; only module resolution is extended.
// Execute compiled shipping components with deterministic hook/effect lifetimes.
// Only React hooks and external I/O are substituted; JSX, validation and FleetView are real.
function component(name, overrides = {}) {
  const filename = fileURLToPath(new URL(`../components/${name}.tsx`, import.meta.url));
  const code = swc.transformSync(readFileSync(filename, 'utf8'), { filename, jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } }).code;
  const hooks = []; let cursor = 0, pending = [], updates = 0;
  const changed = (previous, next) => !previous || previous.length !== next.length || previous.some((value, i) => !Object.is(value, next[i]));
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!hooks[i]) hooks[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [hooks[i].value, next => { hooks[i].value = typeof next === 'function' ? next(hooks[i].value) : next; updates++; }];
    },
    useRef(value) { const i = cursor++; return hooks[i] ??= { current: value }; },
    useCallback(fn, deps) { const i = cursor++; if (changed(hooks[i]?.deps, deps)) hooks[i] = { value: fn, deps }; return hooks[i].value; },
    useEffect(fn, deps) {
      const i = cursor++;
      if (changed(hooks[i]?.deps, deps)) pending.push(() => { hooks[i]?.cleanup?.(); hooks[i] = { deps, cleanup: fn() }; });
    },
  };
  const nativeRequire = createRequire(filename);
  const mod = new Module(filename); mod.filename = filename;
  mod.require = name => {
    if (name === '@/components/AdminFinanceWorkspace') {
      const file = fileURLToPath(new URL('../components/AdminFinanceWorkspace.tsx', import.meta.url));
      const child = new Module(file); child.filename = file;
      child.require = dependency => dependency === '@/lib/admin/finance.mjs' ? nativeRequire('../lib/admin/finance.mjs') : dependency.startsWith('@/') ? (resolveSharedAdminModule(nativeRequire, react)(dependency) ?? nativeRequire(dependency)) : nativeRequire(dependency);
      child._compile(swc.transformSync(readFileSync(file, 'utf8'), { filename:file, jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'} }).code, file);
      return child.exports;
    }
    return name === 'react' ? react : Object.hasOwn(overrides, name) ? overrides[name] : resolveSharedAdminModule(nativeRequire, react)(name) ?? nativeRequire(name);
  };
  mod._compile(code, filename);
  return {
    render(props = {}) { cursor = 0; pending = []; const element = mod.exports.default(props); pending.forEach(fn => fn()); return element; },
    unmount() { hooks.forEach(hook => hook?.cleanup?.()); hooks.length = 0; },
    get updates() { return updates; },
  };
}
function environment(t) {
  const windowTarget = globalThis.window, documentTarget = globalThis.document;
  const intervals = new Map(), timeouts = new Map(), requests = []; let id = 0;
  t.mock.method(Date, 'now', () => Date.parse(at));
  t.mock.method(globalThis, 'setInterval', (fn, ms) => { const key = ++id; intervals.set(key, { fn, ms }); return key; });
  t.mock.method(globalThis, 'clearInterval', key => intervals.delete(key));
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { const key = ++id; timeouts.set(key, { fn, ms }); return key; });
  t.mock.method(globalThis, 'clearTimeout', key => timeouts.delete(key));
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, '/api/admin/fleet'); assert.equal(options.cache, 'no-store');
    return new Promise((resolve, reject) => requests.push({ options, resolve, reject }));
  });
  return { intervals, timeouts, requests, windowEvents: windowTarget, documentEvents: documentTarget, setVisibility(value) { documentTarget.visibilityState = value; documentTarget.dispatchEvent(new Event('visibilitychange')); }, focus() { windowTarget.dispatchEvent(new Event('focus')); }, poll(ms = 30_000) { [...intervals.values()].find(timer => timer.ms === ms)?.fn(); } };
}
function find(element, predicate) {
  if (!element || typeof element !== 'object') return null;
  if (predicate(element)) return element;
  for (const child of [element.props?.children].flat(Infinity)) { const found = find(child, predicate); if (found) return found; }
  if (element.props) { for (const value of Object.values(element.props)) { if (value && typeof value === 'object' && value.type && value.props) { const found = find(value, predicate); if (found) return found; } } }
  return null;
}
function dashboard(io = {}) {
  const Fleet = () => null; let onAuth;
  const initial = { access_token: 'OLD', user: { id: 'operator-a', email: 'online@lucashanson.dk' } };
  const sb = {
    auth: {
      getSession: async () => ({ data: { session: initial } }),
      onAuthStateChange(fn) { onAuth = fn; return { data: { subscription: { unsubscribe() {} } } }; },
    },
    from() { return { select() { return { order() { return { limit: async () => ({ data: [], error: null }) }; } }; } }; },
  };
  const app = component('AdminDashboard', {
    '@/lib/admin/browser': { browserSupabase: () => sb },
    '@/components/AdminFleetPanel': Fleet,
    '@/lib/admin/finance.mjs': createRequire(import.meta.url)('../lib/admin/finance.mjs'),
    '@/components/AdminField': () => null,
    '@/components/AdminGithub': () => null,
    '@/components/AdminPackages': () => null,
    '@/lib/admin/packages.mjs': createRequire(import.meta.url)('../lib/admin/packages.mjs'),
    '@/lib/admin/reports.mjs': createRequire(import.meta.url)('../lib/admin/reports.mjs'),
    '@/lib/admin/reports-read.mjs': createRequire(import.meta.url)('../lib/admin/reports-read.mjs'),
    '@/lib/admin/fetch-json-with-retry.mjs': { fetchJsonWithRetry: io.fetchJsonWithRetry ?? (async () => ({ response: { ok: false }, body: null })) },
    '@/lib/admin/timeout-limits.mjs': createRequire(import.meta.url)('../lib/admin/timeout-limits.mjs'),
    '@/lib/admin/dashboard-state.mjs': createRequire(import.meta.url)('../lib/admin/dashboard-state.mjs'),
    '@/lib/admin/apply-current-result.mjs': createRequire(import.meta.url)('../lib/admin/apply-current-result.mjs'),
    '@/components/AdminDetailDialog': () => null,
    '@/components/AdminTabs': () => null,
    '@/lib/admin/tabs.mjs': createRequire(import.meta.url)('../lib/admin/tabs.mjs'),
    '@/lib/admin/detail-content.mjs': createRequire(import.meta.url)('../lib/admin/detail-content.mjs'),
    '@/lib/radar/publication': createRequire(import.meta.url)('../lib/radar/publication.ts'),
  });
  return { app, render: () => find(app.render(), element => element.type === Fleet), auth(token, id = 'operator-a') { onAuth(token ? 'TOKEN_REFRESHED' : 'SIGNED_OUT', token ? { access_token: token, user: { id, email: initial.user.email } } : null); } };
}
function reconcile() {
  let panel, key;
  return {
    render(element) {
      if (!element || key !== element.key) { panel?.unmount(); panel = element ? component('AdminFleetPanel') : null; key = element?.key; }
      return panel?.render(element.props) ?? null;
    },
    unmount() { panel?.unmount(); panel = null; },
    get panel() { return panel; },
  };
}

test('same-user token rotation retains rows, timestamps and warning until the new token succeeds', async t => {
  const env = environment(t), dash = dashboard(), tree = reconcile();
  t.after(() => { tree.unmount(); dash.app.unmount(); });
  assert.equal(dash.render(), null); await settle();
  const first = dash.render(); tree.render(first);
  assert.equal(env.requests[0].options.headers.Authorization, 'Bearer OLD');
  const received = snapshot(); env.requests[0].resolve(Response.json(received)); await settle();
  assert.deepEqual(tree.render(first).props.data, received);
  dash.auth('NEW'); const renewed = dash.render();
  assert.equal(renewed.key, first.key, 'same operator must not remount on token rotation');
  tree.render(renewed);
  assert.equal(env.requests[1].options.headers.Authorization, 'Bearer NEW');
  env.requests[1].resolve(new Response(null, { status: 503 })); await settle();
  const failed = tree.render(renewed);
  assert.deepEqual(failed.props.data, received, 'failed new-token fetch retains every row and timestamp');
  assert.equal(failed.props.error, true);
  const html = renderToStaticMarkup(failed);
  assert.match(html, /Retained session/); assert.match(html, /Showing last received values/);
  dash.auth('NEWER'); const next = dash.render(); tree.render(next);
  assert.equal(tree.render(next).props.error, true, 'warning remains visible while refreshed-token request is pending');
  t.mock.method(Date, 'now', () => Date.parse(at) + 121_000);
  [...env.intervals.values()].find(timer => timer.ms === 1_000).fn();
  const aged = tree.render(next);
  assert.deepEqual(aged.props.data, received); assert.match(renderToStaticMarkup(aged), /Stale/);
  assert.equal(env.requests[2].options.headers.Authorization, 'Bearer NEWER');
  const updated = snapshot('Updated session', '2026-10-29T10:02:01.000Z');
  env.requests[2].resolve(Response.json(updated)); await settle();
  const success = tree.render(next);
  assert.deepEqual(success.props.data, updated); assert.equal(success.props.error, false);
});

test('token restart cancels old requests and timers; late old-token success or failure cannot overwrite new data', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  panel.render({ token: 'OLD' });
  const oldTimers = [...env.intervals.keys(), ...env.timeouts.keys()];
  panel.render({ token: 'NEW' });
  assert.equal(env.requests[0].options.signal.aborted, true);
  for (const id of oldTimers) assert.equal(env.intervals.has(id) || env.timeouts.has(id), false);
  const current = snapshot('New token data');
  env.requests[1].resolve(Response.json(current)); await settle();
  const before = panel.updates;
  env.requests[0].resolve(Response.json(snapshot('Obsolete old data'))); await settle();
  assert.equal(panel.updates, before); assert.deepEqual(panel.render({ token: 'NEW' }).props.data, current);
  env.poll(); const pending = env.requests[2];
  panel.render({ token: 'NEWEST' });
  env.requests[3].resolve(Response.json(current)); await settle();
  pending.reject(new Error('Late old-token failure')); await settle();
  const view = panel.render({ token: 'NEWEST' });
  assert.equal(view.props.error, false); assert.deepEqual(view.props.data, current);
});

test('actual dashboard user-ID change remounts with no observations; signout unmounts and cancels pending work', async t => {
  const env = environment(t), dash = dashboard(), tree = reconcile();
  t.after(() => { tree.unmount(); dash.app.unmount(); });
  dash.render(); await settle(); const first = dash.render(); tree.render(first);
  env.requests[0].resolve(Response.json(snapshot())); await settle();
  assert.ok(tree.render(first).props.data);
  env.poll(); const pending = env.requests[1], oldPanel = tree.panel;
  dash.auth('OTHER_USER', 'operator-b'); const other = dash.render();
  assert.notEqual(other.key, first.key, 'different user ID must reset even with the same email');
  assert.equal(tree.render(other).props.data, null);
  assert.equal(pending.options.signal.aborted, true);
  const before = oldPanel.updates; pending.resolve(Response.json(snapshot('Leaked old user'))); await settle();
  assert.equal(oldPanel.updates, before); assert.equal(tree.render(other).props.data, null);
  const lastPanel = tree.panel, last = env.requests[2];
  dash.auth(null); assert.equal(tree.render(dash.render()), null); assert.equal(tree.panel, null);
  assert.equal(last.options.signal.aborted, true); assert.equal(env.timeouts.size, 0);
  // The dashboard's unrelated clock remains until its own unmount; the fleet timers are gone.
  assert.deepEqual([...env.intervals.values()].map(timer => timer.ms), [1_000]);
  const updates = lastPanel.updates; last.resolve(Response.json(snapshot())); await settle();
  assert.equal(lastPanel.updates, updates);
  dash.app.unmount(); assert.equal(env.intervals.size, 0);
});

test('pending polling request is aborted on unmount with no late updates or request timers', async t => {
  const env = environment(t), panel = component('AdminFleetPanel');
  panel.render({ token: 'TEST' });
  assert.equal(env.requests.length, 1); assert.equal(env.timeouts.size, 1); assert.equal(env.intervals.size, 2);
  const before = panel.updates; panel.unmount();
  assert.equal(env.requests[0].options.signal.aborted, true);
  assert.equal(env.intervals.size, 0); assert.equal(env.timeouts.size, 0);
  env.requests[0].resolve(Response.json(snapshot())); await settle();
  assert.equal(panel.updates, before); assert.equal(env.requests.length, 1);
});

test('same mounted panel preserves data and existing error across token effect restart', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  panel.render({ token: 'OLD' }); const received = snapshot();
  env.requests[0].resolve(Response.json(received)); await settle();
  env.poll(); env.requests[1].reject(new Error('Source outage')); await settle();
  assert.equal(panel.render({ token: 'OLD' }).props.error, true);
  panel.render({ token: 'NEW' });
  const pending = panel.render({ token: 'NEW' });
  assert.deepEqual(pending.props.data, received); assert.equal(pending.props.error, true);
  env.requests[2].reject(new Error('Still unavailable')); await settle();
  const failed = panel.render({ token: 'NEW' });
  assert.deepEqual(failed.props.data, received); assert.equal(failed.props.error, true);
});

test('stalled response body that ignores abort does not leave the panel stuck checking', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  // fetch resolves with a 200 response whose body never settles and ignores abort.
  const stalledResponse = { ok: true, status: 200, text: () => new Promise(() => {}) };
  t.mock.method(globalThis, 'fetch', async () => { const request = { url: '/api/admin/fleet', options: { cache: 'no-store' } }; env.requests.push(request); return stalledResponse; });
  panel.render({ token: 'TEST' });
  // The initial read is in flight and the 10s client timeout is armed.
  assert.equal(env.requests.length, 1);
  const fleetTimeout = [...env.timeouts.values()].find(timer => timer.ms === 10_000);
  assert.ok(fleetTimeout, 'the 10s client timeout is armed');
  // Fire the timeout: the controller aborts, but a body read that ignores abort
  // would never settle, leaving inFlight stuck and the panel on Checking forever.
  fleetTimeout.fn();
  await settle();
  const stuck = panel.render({ token: 'TEST' });
  // With the fix, the body read races the abort and the read settles as a
  // failure; the panel leaves Checking and a later poll can start again.
  assert.equal(stuck.props.data, null);
  assert.equal(stuck.props.error, true, 'the stalled body must settle as an error, not hang on Checking');
});

test('a stalled body that ignores abort releases inFlight so later polls can recover', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  // First read: a 200 response whose body never settles and ignores abort.
  // Later reads are controllable so the recovery path can be exercised.
  const stalledResponse = { ok: true, status: 200, text: () => new Promise(() => {}) };
  let call = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const request = { url: '/api/admin/fleet', options: { cache: 'no-store' }, resolve: null, reject: null };
    env.requests.push(request);
    const promise = new Promise((resolve, reject) => { request.resolve = resolve; request.reject = reject; });
    if (call++ === 0) { request.resolve(stalledResponse); }
    return promise;
  });
  panel.render({ token: 'TEST' });
  assert.equal(env.requests.length, 1);
  // Fire the 10s timeout so the stalled read settles as an error.
  [...env.timeouts.values()].find(timer => timer.ms === 10_000).fn();
  await settle();
  assert.equal(panel.render({ token: 'TEST' }).props.error, true);
  // inFlight must be released: the next poll starts a fresh read instead of
  // being skipped by a stuck inFlight guard (the permanent-stuck failure mode).
  env.poll();
  assert.equal(env.requests.length, 2, 'a later poll must start after the stalled read settles');
  // The recovered read succeeds and clears the error.
  env.requests[1].resolve(Response.json(snapshot('Recovered session')));
  await settle();
  const recovered = panel.render({ token: 'TEST' });
  assert.equal(recovered.props.error, false);
  assert.deepEqual(recovered.props.data, snapshot('Recovered session'));
});

test('a resumed focus supersedes a stale read whose timeout was suspended past its deadline', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  let now = Date.parse(at);
  t.mock.method(Date, 'now', () => now);
  panel.render({ token: 'TEST' });
  assert.equal(env.requests.length, 1, 'the initial read is in flight');
  // Advance past the 10s timeout deadline without firing the timeout callback
  // (a throttled/suspended timer). The in-flight read is now stale.
  now += 15_000;
  // Focus resumes: the stale read is superseded and a fresh read starts.
  env.focus();
  assert.equal(env.requests.length, 2, 'a resumed focus supersedes a stale read past its deadline');
  // The superseded read's pending timeout must be cleared so it cannot later
  // fire and abort the successor's controller through the shared variable.
  const pendingTimeouts = [...env.timeouts.values()].filter(timer => timer.ms === 10_000);
  assert.equal(pendingTimeouts.length, 1, 'the superseded read timer is cleared on supersede');
  // The successor publishes; the stale read resolves late and must not clobber.
  env.requests[1].resolve(Response.json(snapshot('Successor'))); await settle();
  assert.equal(env.requests[1].options.signal.aborted, false, 'the successor controller is not aborted by the stale timer');
  env.requests[0].resolve(Response.json(snapshot('Stale'))); await settle();
  const view = panel.render({ token: 'TEST' });
  assert.equal(view.props.data.hosts[0].sessions[0].label, 'Successor', 'the late stale completion cannot clobber the successor');
});

test('a resumed focus does not duplicate a healthy in-flight read before its deadline', async t => {
  const env = environment(t), panel = component('AdminFleetPanel'); t.after(() => panel.unmount());
  panel.render({ token: 'TEST' });
  assert.equal(env.requests.length, 1, 'the initial read is in flight');
  // Focus before the 10s deadline: the read is healthy, so it is not duplicated.
  env.focus();
  assert.equal(env.requests.length, 1, 'a healthy in-flight read is not duplicated by focus');
});

test('finance sync leaves panel reads alone and aborts on signout and unmount',async t=>{
 const controllers=[]; const posts=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.match(url,/finance\/refresh$/); assert.equal(options.method,'POST');
  assert.equal(options.headers.Authorization,'Bearer OLD');
  return new Promise((resolve,reject)=>{posts.push({options,resolve,reject});options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});});
 });
 const dash=dashboard({fetchJsonWithRetry:async(_url,options)=>{controllers.push(options.signal);return new Promise(()=>{});}});
 t.after(()=>dash.app.unmount());
 dash.app.render();await settle();let element=dash.app.render();
 const workspace=find(element,node=>node.props?.overview);
 const sync=find(workspace.props.overview,node=>node.type==='button'&&node.props.children==='Sync accounts');
 assert.ok(sync);const run=sync.props.onClick();await settle();
 assert.equal(posts.length,1);assert.ok(controllers.length>=4);
 assert.equal(controllers.some(signal=>signal.aborted),false,'sync cannot cancel other source reads');
 // Exercise the auth callback too: expiry/external signout must abort the same request.
 dash.auth(null);await settle();assert.equal(posts[0].options.signal.aborted,true);
 await run;dash.app.unmount();
 const second=dashboard();second.app.render();await settle();element=second.app.render();
 t.after(()=>second.app.unmount());
 find(find(element,node=>node.props?.overview).props.overview,node=>node.type==='button'&&node.props.children==='Sync accounts').props.onClick();await settle();
 second.app.unmount();await settle();assert.equal(posts[1].options.signal.aborted,true);
});

test('late background finance read cannot overwrite sync, and later manual reads can update it',async t=>{
 const pending=[];let post;
 const fixture=total=>({schemaVersion:1,currency:'DKK',generatedAt:at,total,nordea:{balance:total,accounts:[]},saxo:{total:0,investments:0,cash:0,asOf:at},limitations:[]});
 t.mock.method(globalThis,'fetch',async(url,options)=>{assert.match(url,/finance\/refresh$/);assert.equal(options.method,'POST');return new Promise(resolve=>{post=resolve;});});
 const dash=dashboard({fetchJsonWithRetry:async(url,options)=>{
  if(url.endsWith('/finance/report'))return new Promise(resolve=>pending.push({resolve,options}));
  return {response:{ok:false,status:503},body:null};
 }}); t.after(()=>dash.app.unmount());
 const workspace=()=>find(dash.app.render(),node=>node.props?.overview);
 dash.app.render();await settle();let current=workspace();assert.equal(pending.length,1);
 const run=find(current.props.overview,node=>node.type==='button'&&node.props.children==='Sync accounts').props.onClick();await settle();
 post(Response.json(fixture(200)));await settle();await run;assert.equal(workspace().props.finance.total,200);
 assert.equal(pending[0].options.signal.aborted,false);pending[0].resolve({response:{ok:true},body:fixture(100)});await settle();
 assert.equal(workspace().props.finance.total,200,'old read cannot overwrite completed sync');
 const refresh=find(dash.app.render(),node=>node.type==='button'&&node.props['data-primary']!==undefined);assert.ok(refresh);
 const reading=refresh.props.onClick();await settle();assert.equal(pending.length,2);
 pending[1].resolve({response:{ok:true},body:fixture(300)});await settle();await reading;
 assert.equal(workspace().props.finance.total,300,'next read remains eligible');
});

test('weather refresh callback retains last good data and renders safe categories through failures and recovery',async t=>{
 let reply={response:{ok:true,status:200},body:{status:'ok',updated:at,current:{desc:'Synthetic clear',temp:8,feels:6,wind:10,precip:0,bike:true,waterproof:false},today:{mint:3,max:9,uv:1,sunrise:'08:00',sunset:'17:00',precipHours:0}}};
 const dash=dashboard({fetchJsonWithRetry:async url=>{
  if(url==='/api/admin/weather'){if(reply instanceof Error)throw reply;return reply;}
  return {response:{ok:false,status:503},body:null};
 }});t.after(()=>dash.app.unmount());
 dash.app.render();await settle();
 const panel=()=>find(dash.app.render(),node=>node.props?.eyebrow==='Env');
 const refresh=async()=>{await find(dash.app.render(),node=>node.type==='button'&&node.props['data-primary']!==undefined).props.onClick();await settle();};
 assert.equal(panel().props.error,undefined);
 await refresh();assert.ok(find(panel(),n=>n.props?.text==='Synthetic clear'),'establish completed initial weather read');
 for(const [next,expected] of [
  [{response:{ok:true,status:200},body:{status:'error',category:'timeout',message:'DO-NOT-ECHO https://private.invalid'}},/Weather provider timed out/],
  [{response:{ok:true,status:200},body:{status:'error',category:'provider-http'}},/Weather provider rejected the request/],
  [{response:{ok:true,status:200},body:{status:'error',category:'provider-shape'}},/Weather provider returned unreadable data/],
  [{response:{ok:false,status:401},body:null},/Weather access denied/],
  [new DOMException('DO-NOT-ECHO','TimeoutError'),/Weather request timed out/],
  [new TypeError('DO-NOT-ECHO'),/Weather connection failed/],
  [{response:{ok:true,status:200},body:{status:'error',category:'DO-NOT-ECHO',message:'https://private.invalid'}},/Weather unavailable/],
 ]) {
  reply=next;await refresh();const node=panel();assert.match(node.props.error,expected);
  assert.doesNotMatch(node.props.error,/DO-NOT-ECHO|https?:/);
  const html=renderToStaticMarkup(node);assert.match(html,/showing last available data/);
  assert.ok(find(node,n=>n.props?.text==='Synthetic clear'),'last good conditions retained');
 }
 reply={response:{ok:true,status:200},body:{status:'ok',updated:at,current:{desc:'Synthetic recovered',temp:9,feels:8,wind:10,precip:0,bike:true,waterproof:false},today:{mint:3,max:9,uv:1,sunrise:'08:00',sunset:'17:00',precipHours:0}}};
 await refresh();assert.equal(panel().props.error,undefined);assert.ok(find(panel(),n=>n.props?.text==='Synthetic recovered'));
});

const githubPayload = count => ({ status: 'ok', coverage: 'complete', scope: 'all', groups: [], windowHours: 24, commits: [], issues: [], openPulls: Array.from({ length: count }, (_, i) => ({ number: i + 1, title: `PR ${i + 1}`, url: `https://github.com/lucasfth/repo/pull/${i + 1}`, reviewers: ['lucasfth'] })) });

test('GitHub browser-to-own-route HTTP failure is typed, safe and retains prior data', async t => {
  let reply = { response: { ok: true, status: 200 }, body: githubPayload(3) };
  const dash = dashboard({ fetchJsonWithRetry: async url => url === '/api/admin/github' ? reply : { response: { ok: false, status: 503 }, body: null } });
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle();
  const panel = () => find(dash.app.render(), node => node.props?.eyebrow === 'GitHub');
  const refresh = async () => { await find(dash.app.render(), node => node.type === 'button' && node.props['data-primary'] !== undefined).props.onClick(); await settle(); };
  // Establish the completed initial GitHub read so prior data exists to retain.
  await refresh();
  assert.match(panel().props.meta, /3 PRs/);
  // The own route now returns HTTP 502: a typed, safe message with prior data kept.
  reply = { response: { ok: false, status: 502 }, body: null };
  await refresh();
  const failed = panel();
  assert.equal(failed.props.state, 'error');
  assert.match(failed.props.error, /GitHub request failed/i);
  assert.doesNotMatch(failed.props.error, /502|PRIVATE|token|Bearer|api\.github/i);
  assert.match(failed.props.meta, /3 PRs/, 'prior payload is retained across an HTTP transport failure');
});

test('GitHub browser-to-own-route timeout is typed separately from network failure', async t => {
  let reply = new DOMException('DO-NOT-ECHO', 'TimeoutError');
  const dash = dashboard({ fetchJsonWithRetry: async url => { if (url === '/api/admin/github') { if (reply instanceof Error) throw reply; return reply; } return { response: { ok: false, status: 503 }, body: null }; } });
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle();
  const panel = () => find(dash.app.render(), node => node.props?.eyebrow === 'GitHub');
  const refresh = async () => { await find(dash.app.render(), node => node.type === 'button' && node.props['data-primary'] !== undefined).props.onClick(); await settle(); };
  await refresh();
  const timedOut = panel();
  assert.equal(timedOut.props.state, 'error');
  assert.match(timedOut.props.error, /timed out/i);
  assert.doesNotMatch(timedOut.props.error, /connection failed/i, 'timeout is not reported as a network failure');
  assert.doesNotMatch(timedOut.props.error, /DO-NOT-ECHO/);
  // A network failure is reported as a connection failure, not a timeout.
  reply = new TypeError('DO-NOT-ECHO');
  await refresh();
  const networked = panel();
  assert.match(networked.props.error, /connection failed/i);
  assert.doesNotMatch(networked.props.error, /timed out/i, 'network failure is not reported as a timeout');
  assert.doesNotMatch(networked.props.error, /DO-NOT-ECHO/);
});

test('GitHub browser-to-own-route network failure is typed and retains prior data', async t => {
  let reply = { response: { ok: true, status: 200 }, body: githubPayload(2) };
  const dash = dashboard({ fetchJsonWithRetry: async url => { if (url === '/api/admin/github') { if (reply instanceof Error) throw reply; return reply; } return { response: { ok: false, status: 503 }, body: null }; } });
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle();
  const panel = () => find(dash.app.render(), node => node.props?.eyebrow === 'GitHub');
  const refresh = async () => { await find(dash.app.render(), node => node.type === 'button' && node.props['data-primary'] !== undefined).props.onClick(); await settle(); };
  await refresh();
  assert.match(panel().props.meta, /2 PRs/);
  reply = new TypeError('DO-NOT-ECHO');
  await refresh();
  const networked = panel();
  assert.equal(networked.props.state, 'error');
  assert.match(networked.props.error, /connection failed/i);
  assert.doesNotMatch(networked.props.error, /DO-NOT-ECHO/, 'network detail is not leaked');
  assert.match(networked.props.meta, /2 PRs/, 'prior payload is retained across a network failure');
});

test('real weather panel retains model source timestamp, attribution, and suppresses expired advice',async t=>{
  let time=Date.parse(at);t.mock.method(Date,'now',()=>time);
  const weather={status:'ok',source:'Open-Meteo',freshness:'Model-based conditions · not a station observation',updated:at,forecastDate:'2026-10-29',current:{desc:'Overcast',temp:8,feels:6,wind:10,precip:0,bike:true,waterproof:false},today:{mint:3,max:9,uv:1,sunrise:'07:00',sunset:'17:00',precipHours:2}};
  const dash=dashboard({fetchJsonWithRetry:async url=>url==='/api/admin/weather'?{response:{ok:true,status:200},body:weather}:{response:{ok:false,status:503},body:null}});t.after(()=>dash.app.unmount());
  dash.app.render();await settle();await find(dash.app.render(),n=>n.type==='button'&&n.props['data-primary']!==undefined).props.onClick();await settle();
  const panel=()=>find(dash.app.render(),n=>n.props?.eyebrow==='Env');
  assert.match(panel().props.meta,/model/);assert.match(renderToStaticMarkup(panel()),/Model-based/);
  assert.ok(find(panel(),n=>n.type==='a'&&n.props.href==='https://open-meteo.com/'));
  time+=3600001;const expired=renderToStaticMarkup(panel());
  assert.match(expired,/over an hour old/);assert.doesNotMatch(expired,/Bike|Waterproof/);
  assert.match(expired,/Conditions too old/);
});

test('shipping weather callback uses one real consumer request on HTTP503, no retry fanout',async t=>{
  const {fetchJsonWithRetry}=await import('../lib/admin/fetch-json-with-retry.mjs');
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(null,{status:503});});
  const dash=dashboard({fetchJsonWithRetry:async(url,init,options)=>{
    if(url!=='/api/admin/weather')return {response:{ok:false,status:503},body:null};
    return fetchJsonWithRetry(url,init,options);
  }});t.after(()=>dash.app.unmount());
  dash.app.render();await settle();
  await find(dash.app.render(),n=>n.type==='button'&&n.props['data-primary']!==undefined).props.onClick();await settle();
  const before=calls;
  await find(dash.app.render(),n=>n.type==='button'&&n.props['data-primary']!==undefined).props.onClick();await settle();
  assert.equal(calls-before,1);
});

test('WG-001: persistent weather dialog expires on clock render, retains source on failure, and updates on recovery without reopening',async t=>{
  let time=Date.parse(at)+3599000;t.mock.method(Date,'now',()=>time);
  const weather={status:'ok',source:'Open-Meteo',freshness:'Model-based conditions',updated:at,forecastDate:'2026-10-29',current:{desc:'Overcast',temp:8,feels:6,wind:10,precip:0,bike:true,waterproof:true},today:{mint:3,max:9,uv:1,sunrise:'07:00',sunset:'17:00',precipHours:2}};
  let reply={response:{ok:true,status:200},body:weather};
  const dash=dashboard({fetchJsonWithRetry:async url=>url==='/api/admin/weather'?reply:{response:{ok:false,status:503},body:null}});t.after(()=>dash.app.unmount());
  const refresh=async()=>{await find(dash.app.render(),n=>n.type==='button'&&n.props['data-primary']!==undefined).props.onClick();await settle();};
  dash.app.render();await settle();await refresh();
  const panel=()=>find(dash.app.render(),n=>n.props?.eyebrow==='Env');
  const opener={id:'weather-opener'};
  find(panel(),n=>n.type==='button'&&n.props['data-dialog-focusable']).props.onClick({currentTarget:opener});
  const dialog=()=>find(dash.app.render(),n=>n.props?.detail?.title==='Copenhagen weather');
  const advice=label=>dialog().props.detail.sections[0].fields.find(([key])=>key===label)[1];
  assert.equal(advice('Cycling conditions suitable'),'Yes');assert.equal(advice('Waterproof layer recommended'),'Yes');
  const initial=dialog(),subtitle=initial.props.detail.subtitle;
  time+=2000;
  assert.equal(panel().props.state,'error');
  assert.equal(advice('Cycling conditions suitable'),'Unknown');assert.equal(advice('Waterproof layer recommended'),'Unknown');
  assert.match(JSON.stringify(dialog().props.detail),/advice withheld/);
  assert.equal(dialog().props.detail.subtitle,subtitle,'model time unchanged when clock crosses boundary');
  assert.equal(dialog().type,initial.type);assert.equal(dialog().props.opener,opener);assert.equal(dialog().props.onClose,initial.props.onClose);
  reply={response:{ok:true,status:200},body:{status:'error',category:'timeout'}};await refresh();
  assert.equal(dialog().props.detail.subtitle,subtitle);assert.match(JSON.stringify(dialog().props.detail),/showing last available data/);
  assert.equal(advice('Cycling conditions suitable'),'Unknown');
  reply={response:{ok:true,status:200},body:{...weather,updated:new Date(time).toISOString(),current:{...weather.current,bike:false}}};await refresh();
  assert.equal(advice('Cycling conditions suitable'),'No');assert.equal(advice('Waterproof layer recommended'),'Yes');
  assert.doesNotMatch(JSON.stringify(dialog().props.detail),/advice withheld|showing last available data/);
  assert.notEqual(dialog().props.detail.subtitle,subtitle);assert.equal(dialog().props.opener,opener);
  dialog().props.onClose();assert.equal(dialog(),null);
});

test('read-only scheduler survives report updates, skips hidden/overlapping reads and cleans up', async t => {
  const env = environment(t), reads = [];
  const dash = dashboard({fetchJsonWithRetry: (url, options) => new Promise(resolve => reads.push({url, options, resolve}))});
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle(); dash.app.render();
  assert.equal(reads.length, 7, 'one GET per source on initial load');
  assert.ok(reads.every(r => !r.options.method || r.options.method === 'GET'));
  const timer = [...env.intervals.entries()].find(([, value]) => value.ms === 60_000)[0];
  env.poll(60_000); env.focus(); assert.equal(reads.length, 7, 'no overlap while initial reads are pending');
  for (const read of reads) read.resolve({response:{ok:false,status:503},body:null});
  await settle(); dash.app.render();
  assert.equal([...env.intervals.entries()].find(([, value]) => value.ms === 60_000)[0], timer, 'reports state updates do not restart scheduler');
  env.setVisibility('hidden'); env.poll(60_000); env.focus(); assert.equal(reads.length, 7);
  env.setVisibility('visible'); assert.equal(reads.length, 14, 'visibility recovery reads immediately');
  for (const read of reads.slice(7)) read.resolve({response:{ok:false,status:503},body:null});
  await settle(); env.poll(60_000); assert.equal(reads.length, 21, 'periodic read still runs');
  const pending = reads.slice(14); dash.app.unmount();
  assert.ok(pending.every(r => r.options.signal.aborted));
  assert.equal(env.intervals.size, 0); env.focus(); assert.equal(reads.length, 21);
  for (const read of pending) read.resolve({response:{ok:false,status:503},body:null}); await settle();
});

test('Packages exposes the map before reports and forgets Home on operator change', async t => {
  environment(t);
  const home = { lat: 0, lon: 0 };
  const dash = dashboard({ fetchJsonWithRetry: async url => url === '/api/admin/map'
    ? { response: { ok: true }, body: { status: 'ok', home } }
    : { response: { ok: false }, body: null } });
  t.after(() => dash.app.unmount());
  const packages = () => {
    const panel = find(dash.app.render(), n => n.props?.eyebrow === 'Packages');
    return find(panel.type(panel.props), n => n.props && 'report' in n.props && 'home' in n.props);
  };
  dash.app.render(); await settle();
  assert.ok(packages(), 'map mounted during loading');
  await settle();
  assert.deepEqual(packages().props.home, home);
  dash.auth('OTHER', 'operator-b');
  assert.equal(packages().props.home, null);
});

test('token rotation cancels old reads, immediately uses new token and rejects late old data', async t => {
  const env = environment(t), reads = [];
  const dash = dashboard({fetchJsonWithRetry: (url, options) => new Promise(resolve => reads.push({url, options, resolve}))});
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle(); dash.app.render();
  assert.equal(reads.length, 7); dash.auth('ROTATED'); dash.app.render();
  assert.equal(reads.length, 14);
  assert.ok(reads.slice(0, 7).every(r => r.options.signal.aborted));
  assert.ok(reads.slice(7).every(r => r.options.headers.Authorization === 'Bearer ROTATED'));
  const weather = desc => ({status:'ok',updated:at,current:{desc,temp:8,feels:6,wind:10,precip:0,bike:true,waterproof:false},today:{mint:3,max:9,uv:1,sunrise:'08:00',sunset:'17:00',precipHours:0}});
  for (const read of reads.slice(7)) read.resolve(read.url === '/api/admin/weather' ? {response:{ok:true,status:200},body:weather('Current weather')} : {response:{ok:false,status:503},body:null});
  await settle();
  for (const read of reads.slice(0, 7)) read.resolve(read.url === '/api/admin/weather' ? {response:{ok:true,status:200},body:weather('Obsolete weather')} : {response:{ok:false,status:503},body:null});
  await settle(); const panel = find(dash.app.render(), n => n.props?.eyebrow === 'Env');
  assert.ok(find(panel, n => n.props?.text === 'Current weather'));
  assert.equal(find(panel, n => n.props?.text === 'Obsolete weather'), null);
  dash.auth(null); dash.app.render(); assert.equal([...env.intervals.values()].filter(x => x.ms === 60_000).length, 0);
});

test('manual refresh spinner clears when same-user token rotation supersedes the in-flight refresh', async t => {
  const env = environment(t), reads = [];
  const dash = dashboard({fetchJsonWithRetry: (url, options) => new Promise(resolve => reads.push({url, options, resolve}))});
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle(); dash.app.render(); await settle();
  const weather = desc => ({status:'ok',updated:at,current:{desc,temp:8,feels:6,wind:10,precip:0,bike:true,waterproof:false},today:{mint:3,max:9,uv:1,sunrise:'08:00',sunset:'17:00',precipHours:0}});
  const resolveAll = batch => { for (const read of batch) read.resolve(read.url === '/api/admin/weather' ? {response:{ok:true,status:200},body:weather('ok')} : {response:{ok:false,status:503},body:null}); };
  // Let the initial auto-read settle so the dashboard is idle.
  resolveAll(reads); await settle();
  const button = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.ok(button, 'manual refresh button is present');
  // Start a manual refresh; it sets readOnlyBusy and the spinner.
  const manualBatch = reads.length;
  void button.props.onClick(); await settle();
  const spinnerDuringManual = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.equal(spinnerDuringManual.props.disabled, true, 'manual refresh shows the spinner');
  // Same-user token rotation mid-flight: adoptOperator returns early, the
  // read-only effect re-runs and takes over readOnlyBusy with a new id.
  const beforeRotation = reads.length;
  dash.auth('ROTATED'); dash.app.render(); await settle();
  assert.ok(reads.length > beforeRotation, 'token rotation starts a new read batch');
  // Resolve the superseded manual batch, then the new auto batch.
  resolveAll(reads.slice(manualBatch)); await settle();
  resolveAll(reads.slice(beforeRotation)); await settle();
  const spinnerAfter = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.equal(spinnerAfter.props.disabled, false, 'the manual-refresh spinner must clear after token rotation supersedes it');
});

test('stale successful Radar read stays visible but panel and board cannot claim OK', async t => {
  environment(t);
  const radar = {status:'ok',generated:'2026-10-24T10:00:00Z',items:[{title:'Retained Radar pick',url:'https://example.com',source:'Example',tag:'agents'}]};
  const dash = dashboard({fetchJsonWithRetry:async url => url === '/api/admin/radar' ? {response:{ok:true},body:radar} : {response:{ok:false,status:503},body:null}});
  t.after(() => dash.app.unmount());
  dash.app.render(); await settle(); dash.app.render(); await settle();
  const element = dash.app.render(), panel = find(element, n => n.props?.eyebrow === 'Radar');
  assert.equal(panel.props.state, 'error'); assert.match(panel.props.error, /older than expected/);
  assert.match(panel.props.meta, /24 Oct.*Copenhagen time/);
  assert.ok(find(panel, n => n.props?.text === 'Retained Radar pick'));
  assert.match(renderToStaticMarkup(panel), /showing last available data/);
  const board = find(element, n => Array.isArray(n.props?.cells));
  assert.equal(board.props.cells.find(c => c.code === 'Radar').state, 'error');
  assert.match(board.props.cells.find(c => c.code === 'Radar').sub, /stale/);
});

test('fleet polling skips hidden tabs, ages retained observations immediately on return and removes recovery listeners', async t => {
  const env = environment(t), panel = component('AdminFleetPanel');
  let now = Date.parse(at);
  t.mock.method(Date, 'now', () => now);
  t.after(() => panel.unmount());
  env.setVisibility('hidden');
  panel.render({ token: 'TEST' });
  env.poll(); env.focus();
  assert.equal(env.requests.length, 0, 'hidden mount, interval and focus cannot start reads');
  env.setVisibility('visible');
  assert.equal(env.requests.length, 1, 'return refreshes immediately');
  env.focus(); env.poll();
  assert.equal(env.requests.length, 1, 'return and focus cannot overlap I/O');
  const received = snapshot();
  env.requests[0].resolve(Response.json(received)); await settle();
  assert.match(renderToStaticMarkup(panel.render({ token: 'TEST' })), />fresh<\/span>/);
  env.setVisibility('hidden');
  // Simulate an hour hidden/suspended without firing the one-second freshness timer.
  for (let i = 0; i < 120; i++) { now += 30_000; env.poll(); }
  assert.equal(env.requests.length, 1, 'an hour of hidden polling produces no reads');
  const hidden = panel.render({ token: 'TEST' });
  assert.deepEqual(hidden.props.data, received);
  assert.equal(hidden.props.now, Date.parse(at), 'freshness timer has not advanced the rendered clock');
  env.setVisibility('visible');
  assert.equal(env.requests.length, 2);
  const pending = panel.render({ token: 'TEST' });
  assert.deepEqual(pending.props.data, received);
  assert.equal(pending.props.error, false);
  const pendingHtml = renderToStaticMarkup(pending);
  assert.match(pendingHtml, /Retained session/);
  assert.match(pendingHtml, />stale<\/span>/, 'return immediately ages the retained observation while refresh is pending');
  assert.match(pendingHtml, /Last reported: .*Idle/);
  assert.doesNotMatch(pendingHtml, /Fleet source unavailable|>fresh<\/span>/);
  env.requests[1].reject(new Error('unavailable')); await settle();
  const failed = panel.render({ token: 'TEST' });
  assert.equal(failed.props.error, true);
  assert.deepEqual(failed.props.data, received, 'return failure retains last good snapshot');
  const failedHtml = renderToStaticMarkup(failed);
  assert.match(failedHtml, /Fleet source unavailable/);
  assert.match(failedHtml, /Showing last received values/);
  assert.match(failedHtml, /Retained session/);
  assert.match(failedHtml, />stale<\/span>/);
  assert.match(failedHtml, /Last reported: .*Idle/);
  assert.doesNotMatch(failedHtml, />fresh<\/span>/);
  env.focus();
  assert.equal(env.requests.length, 3);
  panel.unmount();
  assert.equal(env.requests[2].options.signal.aborted, true);
  env.setVisibility('hidden'); env.setVisibility('visible'); env.focus();
  assert.equal(env.requests.length, 3, 'listeners removed on unmount');
  assert.equal(env.intervals.size, 0); assert.equal(env.timeouts.size, 0);
});

test('manual dashboard refresh requests fleet even while hidden; automatic hidden guard stays intact', async t => {
  const env = environment(t), dash = dashboard(), tree = reconcile();
  t.after(() => { tree.unmount(); dash.app.unmount(); });
  env.setVisibility('hidden');
  dash.app.render(); await settle();
  const first = dash.render(); tree.render(first);
  assert.equal(env.requests.length, 0, 'hidden automatic bootstrap starts no fleet read');
  const button = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.ok(button, 'the manual Refresh button is present');
  // Regression: the real Refresh handler never requested Fleet and the panel's
  // automatic bootstrap/poll skip a hidden tab, so an explicit refresh left the
  // panel on "Checking" while every other source updated.
  void button.props.onClick();
  const during = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.equal(during.props.disabled, true, 'manual refresh shows the spinner');
  assert.equal(env.requests.length, 1, 'the manual refresh requests fleet even while the tab is hidden');
  assert.equal(env.requests[0].options.headers.Authorization, 'Bearer OLD');
  await settle();
  const after = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.equal(after.props.disabled, false, 'the manual refresh completes');
  const received = snapshot();
  env.requests[0].resolve(Response.json(received)); await settle();
  const view = tree.render(first);
  assert.deepEqual(view.props.data, received, 'the manual fleet read leaves Checking');
  assert.equal(view.props.error, false);
  env.poll(); env.focus();
  assert.equal(env.requests.length, 1, 'hidden poll and focus add no reads after the manual read');
});

test('manual dashboard refresh forces a fresh fleet read while visible without duplicating a healthy in-flight read', async t => {
  const env = environment(t), dash = dashboard(), tree = reconcile();
  t.after(() => { tree.unmount(); dash.app.unmount(); });
  dash.app.render(); await settle();
  const first = dash.render(); tree.render(first);
  assert.equal(env.requests.length, 1, 'the visible automatic bootstrap starts a fleet read');
  const button = find(dash.app.render(), n => n.type === 'button' && n.props['data-primary'] !== undefined);
  assert.ok(button, 'the manual Refresh button is present');
  void button.props.onClick();
  assert.equal(env.requests.length, 1, 'manual refresh does not duplicate a healthy in-flight fleet read');
  env.requests[0].resolve(Response.json(snapshot())); await settle();
  void button.props.onClick();
  assert.equal(env.requests.length, 2, 'manual refresh requests a fresh fleet read once the previous one settled');
  assert.equal(env.requests[1].options.headers.Authorization, 'Bearer OLD');
  const updated = snapshot('Manual session', '2026-10-29T10:01:00.000Z');
  env.requests[1].resolve(Response.json(updated)); await settle();
  const view = tree.render(first);
  assert.equal(view.props.error, false);
  assert.deepEqual(view.props.data, updated);
});
