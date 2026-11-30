/** Read at request time. The Workers build replaces this with native bindings. */
export function runtimeEnv(name: string): string | undefined {
  return process.env[name];
}
