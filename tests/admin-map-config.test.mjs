import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = process.cwd();

// Compile lib/admin/map-config.ts with the @/lib/runtime-env alias replaced by
// the real runtime-env source, so the pure parsing/response pipeline is
// exercised under plain node --test (no tsx, no alias loader). This mirrors
// the existing admin-route-auth transpile pattern.
async function loadMapConfig() {
  const source = readFileSync(join(repo, 'lib/admin/map-config.ts'), 'utf8');
  const runtimeEnv = readFileSync(join(repo, 'lib/runtime-env.ts'), 'utf8');
  const replaced = source.replace('import { runtimeEnv } from "@/lib/runtime-env";', 'import { runtimeEnv } from "./runtime-env.js";');
  assert.notEqual(replaced, source, 'runtime-env replacement must apply');
  const temp = mkdtempSync(join(repo, '.tmp-map-config-'));
  try {
    writeFileSync(join(temp, 'runtime-env.ts'), runtimeEnv);
    const sourcePath = join(temp, 'map-config.mts');
    writeFileSync(sourcePath, replaced);
    const output = join(temp, 'out');
    const compiled = spawnSync('npx', ['tsc', '--ignoreConfig', '--outDir', output, '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--skipLibCheck', '--esModuleInterop', '--types', 'node', '--noEmit', 'false', sourcePath], { cwd: repo, encoding: 'utf8' });
    assert.equal(compiled.status, 0, `compile map-config harness: ${compiled.stdout}\n${compiled.stderr}`);
    return await import(`${pathToFileURL(join(output, 'map-config.mjs')).href}?${Date.now()}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const env = values => name => values[name];

test('adminMapHome reads the optional private Home or stays unset', async () => {
  const { adminMapHome } = await loadMapConfig();
  // Both present and valid: the position is returned, nothing else.
  assert.deepEqual(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '55.6761', ADMIN_MAP_HOME_LON: '12.5683' })), { lat: 55.6761, lon: 12.5683 });
  // One side missing: unset.
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '55.6761' })), null);
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LON: '12.5683' })), null);
  // Neither present: unset (the default keeps the truthful world view).
  assert.equal(adminMapHome(env({})), null);
  // Malformed, blank and out-of-range values are unset, not coerced.
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LAT: 'north', ADMIN_MAP_HOME_LON: '12.5' })), null);
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '', ADMIN_MAP_HOME_LON: '' })), null);
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '91', ADMIN_MAP_HOME_LON: '12.5' })), null);
  assert.equal(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '55.6', ADMIN_MAP_HOME_LON: '181' })), null);
  // Negative coordinates are valid.
  assert.deepEqual(adminMapHome(env({ ADMIN_MAP_HOME_LAT: '-33.87', ADMIN_MAP_HOME_LON: '-70.67' })), { lat: -33.87, lon: -70.67 });
  // The reader is injected: the shipping default is process.env via runtimeEnv.
  const source = readFileSync('lib/admin/map-config.ts', 'utf8');
  assert.match(source, /runtimeEnv/);
  assert.doesNotMatch(source, /NEXT_PUBLIC/);
});

test('map config route authorizes before reading and always answers private, no-store', async () => {
  const { mapConfigResponse } = await loadMapConfig();
  let reads = 0;
  const read = name => { reads++; return env({ ADMIN_MAP_HOME_LAT: '55.6761', ADMIN_MAP_HOME_LON: '12.5683' })(name); };
  const deny = async () => null;
  const allow = async () => 'admin';

  // Unauthorised: 401 before anything is read, private no-store, Vary.
  for (const authorization of [null, 'Basic x', 'Bearer synthetic-nonadmin']) {
    const req = { headers: { get: name => (name.toLowerCase() === 'authorization' ? authorization : null) } };
    const result = await mapConfigResponse(req, deny, read);
    assert.equal(result.status, 401);
    assert.equal(reads, 0);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.equal(result.headers.get('vary'), 'Authorization');
    assert.deepEqual(await result.json(), { error: 'unauthorized' });
  }

  // Authorised with the Home set: 200 with exactly the position.
  const allowed = await mapConfigResponse({ headers: { get: () => 'Bearer synthetic-admin' } }, allow, read);
  assert.equal(allowed.status, 200);
  assert.ok(reads > 0);
  assert.deepEqual(await allowed.json(), { status: 'ok', home: { lat: 55.6761, lon: 12.5683 } });
  assert.equal(allowed.headers.get('cache-control'), 'private, no-store');
  assert.equal(allowed.headers.get('vary'), 'Authorization');

  // Authorised with the Home unset: 200 with home null (the default view).
  const unset = await mapConfigResponse({ headers: { get: () => 'Bearer synthetic-admin' } }, allow, () => undefined);
  assert.equal(unset.status, 200);
  assert.deepEqual(await unset.json(), { status: 'ok', home: null });
});

test('the map route is a force-dynamic authenticated consumer of the shared pipeline', () => {
  const source = readFileSync('app/api/admin/map/route.ts', 'utf8');
  assert.match(source, /force-dynamic/);
  assert.match(source, /adminUser/);
  assert.match(source, /mapConfigResponse/);
  // The route delegates; the caching and validation rules live in the module
  // the tests exercise, not in duplicated route code.
  assert.doesNotMatch(source, /process\.env/);
});