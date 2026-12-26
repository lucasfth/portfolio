import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { Module, createRequire } from 'node:module';
import { join } from 'node:path';
import React, { act } from 'react';
import swc from 'next/dist/build/swc/index.js';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { resolveSharedAdminModule } from './helpers/shared-admin-modules.mjs';

// Real React component, network-free DOM fixture. This does not simulate a
// browser's layout, native keyboard behavior, or theme rendering.
test('rendered component defaults, section-local All PRs, lower bounds and retained source notices', async () => {
  const oldWindow = globalThis.window, oldDocument = globalThis.document, oldAct = globalThis.IS_REACT_ACT_ENVIRONMENT;
  try {
    const source = readFileSync('components/AdminGithub.tsx', 'utf8').replace('import AdminField from "@/components/AdminField";', 'const AdminField = ({ text }: { text: string }) => <span>{text}</span>;').replace('"@/lib/admin/github.mjs"', '"../lib/admin/github.mjs"').replace('"@/lib/admin/types"', '"../lib/admin/types"');
    // The component now imports shared admin/ui modules through the `@/` alias.
    // Load the real source through the same swc loader the cron harness uses so
    // those resolve to real modules rather than an unresolvable alias.
    const file = join(process.cwd(), 'components/AdminGithub.tsx');
    const module_ = new Module(file); module_.filename = file;
    const require_ = createRequire(file);
    module_.require = id => resolveSharedAdminModule(require_)(id) ?? (id.startsWith('@/') ? {} : require_(id));
    module_._compile(swc.transformSync(source, { filename: file, jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' }, module: { type: 'commonjs' } }).code, file);
    const Component = module_.exports.default;
    const pull = (number, author) => ({ repo: 'owner/repo', number, author, assignees: [], reviewers: number === 1 ? ['lucasfth'] : [], title: `PR ${number}`, state: 'OPEN', url: 'https://github.com/example/repo/pull/1' });
    const group = (owner, personal) => ({ owner, personal, repositoriesComplete: true, limitations: [], repositories: [{ id: owner, name: `${owner}/repo`, pullsComplete: true, activityComplete: true, commits: [], issues: [], openPulls: [pull(1, 'lucasfth'), pull(2, 'other')] }] });
    const payload = { status: 'ok', coverage: 'complete', groups: [group('lucasfth', true), group('example-org', false)] };
    const html = renderToStaticMarkup(React.createElement(Component, { payload }));
    const ssr = parseHTML(html).document;
    assert.equal(ssr.querySelectorAll('details').length, 4); // two groups and two compact repository rows
    assert.equal(ssr.querySelectorAll('details[open]').length, 1);
    assert.equal(ssr.querySelectorAll('details:not([open]) summary').length, 3);
    assert.match(ssr.querySelectorAll('details:not([open]) summary')[0].textContent, /lucasfth\/repo/);
    assert.match(ssr.querySelector('details[open] summary').textContent, /Personal/);
    const personalHtml=renderToStaticMarkup(React.createElement(Component,{payload:{...payload,scope:'personal',coverage:'partial',groups:[payload.groups[0]]}}));
    assert.match(personalHtml,/Personal repositories only/);assert.match(personalHtml,/organizations intentionally excluded/);assert.match(personalHtml,/not all personal repositories/);
    const many = {...payload.groups[0], repositories: Array.from({length:12},(_,i)=>({...payload.groups[0].repositories[0],id:String(i),name:`lucasfth/repo-${i}`,openPulls:i===0?[pull(1,'lucasfth')]:[],activityComplete:i!==9}))};
    const compact=parseHTML(renderToStaticMarkup(React.createElement(Component,{payload:{...payload,groups:[many]}}))).document;
    const overflow=[...compact.querySelectorAll('summary')].find(node=>node.textContent.includes('More repositories (7)'))?.parentElement;
    assert.ok(overflow,'long lists have one counted overflow disclosure'); assert.equal(overflow.hasAttribute('open'),false);
    assert.equal(overflow.querySelectorAll('details').length,7);
    assert.equal(compact.querySelectorAll('.group\\/repository').length,12,'all repositories remain available');
    const topRows=[...compact.querySelectorAll('details')].filter(node=>node.classList.contains('group/repository')&&!overflow.contains(node));
    assert.equal(topRows.length,5); assert.match(topRows[0].textContent,/repo-0/);
    const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
    globalThis.window = window; globalThis.document = document; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(document.querySelector('#root'));
    await act(() => root.render(React.createElement(Component, { payload })));
    const summaries = () => [...document.querySelectorAll('summary')].map(node => node.textContent);
    const groupSummaries = () => [...document.querySelectorAll('#root > div > details > summary')].map(node => node.textContent);
    assert.ok(groupSummaries().every(text => text.includes('1 open PRs')));
    const checkbox = document.querySelector('input');
    checkbox.checked = true;
    await act(() => checkbox.dispatchEvent(new window.Event('click', { bubbles: true })));
    assert.match(groupSummaries()[0], /2 open PRs.*all PRs/);
    assert.match(groupSummaries()[1], /1 open PRs.*for lucasfth/);
    assert.equal(document.querySelectorAll('a').length, 3);
    const partial = { ...payload, coverage: 'partial', limitations: ['Membership discovery incomplete.'], groups: [{ ...payload.groups[0], repositoriesComplete: false, limitations: ['Repository discovery incomplete.'] }] };
    await act(() => root.render(React.createElement(Component, { payload: partial })));
    assert.match(groupSummaries()[0], /at least 2 open PRs/);
    assert.match(document.body.textContent, /Membership discovery incomplete/);
    assert.match(document.body.textContent, /Repository discovery incomplete/);
    await act(() => root.unmount());
  } finally {
    globalThis.window = oldWindow; globalThis.document = oldDocument; globalThis.IS_REACT_ACT_ENVIRONMENT = oldAct;
  }
});

test('AdminGithub.tsx compiles cleanly under the repo tsconfig', () => {
  const temp = mkdtempSync(join(process.cwd(), '.tmp-github-component-'));
  try {
    const tsconfig = {
      extends: join(process.cwd(), 'tsconfig.json'),
      compilerOptions: {
        noEmit: true,
        incremental: false,
        paths: { '@/*': [join(process.cwd(), '*')] },
      },
      include: [
        join(process.cwd(), 'components/AdminGithub.tsx'),
        join(process.cwd(), 'next-env.d.ts'),
      ],
    };
    const configPath = join(temp, 'tsconfig.json');
    writeFileSync(configPath, JSON.stringify(tsconfig, null, 2));
    const compiled = spawnSync('node_modules/.bin/tsc', ['-p', configPath], { encoding: 'utf8' });
    assert.equal(compiled.status, 0, `${compiled.stdout}\n${compiled.stderr}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
