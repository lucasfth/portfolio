import { readFileSync, existsSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';
import swc from 'next/dist/build/swc/index.js';

const SHARED_ADMIN_MODULE = /^@\/(components\/admin\/\w+|components\/ui\/\w+|lib\/utils)$/;

export function resolveSharedAdminModule(req, react) {
  return id => {
    const match = SHARED_ADMIN_MODULE.exec(id);
    if (!match) return null;
    const base = fileURLToPath(new URL(`../../${match[1]}`, import.meta.url));
    const child = existsSync(`${base}.tsx`) ? `${base}.tsx` : `${base}.ts`;
    const loaded = new Module(child); loaded.filename = child;
    const childRequire = createRequire(child);
    loaded.require = next => next === 'react' && react ? react : next.startsWith('@')
      ? resolveSharedAdminModule(childRequire, react)(next) ?? childRequire(next)
      : childRequire(next);
    loaded._compile(swc.transformSync(readFileSync(child, 'utf8'), { filename: child, jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } }).code, child);
    const { default: main, ...rest } = loaded.exports;
    return { __esModule: true, ...rest, default: main };
  };
}