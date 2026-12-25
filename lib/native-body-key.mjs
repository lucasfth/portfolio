/**
 * Content key shared by the Blood extractor and the Markdown component.
 * A body is only served natively when its exact source was rendered by Blood.
 * @param {string} source
 * @returns {string}
 */
export function nativeBodyKey(source) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
  return `${source.length}-${hex(b)}${hex(a)}`;
}
