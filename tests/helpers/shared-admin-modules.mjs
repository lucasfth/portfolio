import { readFileSync, existsSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';
import swc from 'next/dist/build/swc/index.js';

// Shared React/UI modules the admin components import through the `@/` alias.
// A nested path is a real component; `@/lib/admin/*` data modules stay with the
// caller's own mapping so a harness can still stub them.
const SHARED_ADMIN_MODULE = /^@\/(components(?:\/[\w-]+)*|lib\/utils)$/;

/** True when a specifier resolves to a module this helper can compile. */
export function isSharedAdminModule(id) {
  return SHARED_ADMIN_MODULE.test(id);
}

/**
 * Compile and load `@/...` specifiers from the real source on disk.
 * `req` resolves anything outside the shared trees (relative or bare ids).
 * `react` replaces the React instance when a test presets hooks.
 * `data` lets the caller keep resolving `@/lib/admin/*` specifiers itself, so a
 * harness that stubs those data modules still controls them inside a shared
 * component pulled in from the real source.
 */
export function resolveSharedAdminModule(req, react, data) {
  return id => {
    const match = SHARED_ADMIN_MODULE.exec(id);
    if (!match) return null;
    const base = fileURLToPath(new URL(`../../${match[1]}`, import.meta.url));
    const child = [`${base}.tsx`, `${base}.ts`].find(candidate => existsSync(candidate));
    if (!child) return null;
    const loaded = new Module(child); loaded.filename = child;
    const childRequire = createRequire(child);
    // Every `@/` specifier the shipping admin components import resolves to real
    // source. `@/lib/admin/*` data modules and type-only ids belong to the caller:
    // a harness stubs them, so an unstubbed nested one gets the same empty
    // stand-in the caller itself uses rather than throwing.
    loaded.require = next => next === 'react' && react
      ? react
      : isSharedAdminModule(next)
        ? resolveSharedAdminModule(childRequire, react, data)(next) ?? childRequire(next)
        : data?.(next) ?? (next.startsWith('@/') ? {} : childRequire(next));
    loaded._compile(swc.transformSync(readFileSync(child, 'utf8'), { filename: child, jsc: { parser: { syntax: 'typescript', tsx: true }, transform: { react: { runtime: 'automatic' } } }, module: { type: 'commonjs' } }).code, child);
    const { default: main, ...rest } = loaded.exports;
    return { __esModule: true, ...rest, default: main };
  };
}