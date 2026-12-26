export type RadarView = {
  status: string;
  notice: string;
  items: { title: string; url: string; summary: string; source: string; host: string; tag: string }[];
};

type RadarExports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc(length: number, align: number): number;
  radar_render(input: number, inputLength: number, output: number, outputLength: number): bigint;
};

// The Workers build replaces this with the module compiled from blood/radar.blood.
const radarModule: WebAssembly.Module | null = null;

/** Blood's HTML for the edition, or undefined so the page can fall back to React. */
export function renderRadar(view: RadarView, wasm: WebAssembly.Module | null = radarModule): string | undefined {
  if (!wasm) return undefined;
  try {
    // A fresh instance per render: nothing leaks between requests or survives a trap.
    const blood = new WebAssembly.Instance(wasm, {}).exports as unknown as RadarExports;
    blood.__wasm_call_ctors?.();
    const alloc = (length: number) => {
      const pointer = blood.blood_alloc(length, 16) >>> 0;
      if (!pointer) throw new Error("Blood could not allocate memory");
      return pointer;
    };
    const input = new TextEncoder().encode(JSON.stringify(view));
    const inputPointer = alloc(input.length);
    new Uint8Array(blood.memory.buffer, inputPointer, input.length).set(input);
    let size = 128 * 1024;
    let output = alloc(size);
    let length = Number(blood.radar_render(inputPointer, input.length, output, size));
    if (length > size) {
      size = length;
      output = alloc(size);
      length = Number(blood.radar_render(inputPointer, input.length, output, size));
    }
    if (length === 0 || length > size) throw new Error("Blood rejected the Radar edition");
    return new TextDecoder().decode(new Uint8Array(blood.memory.buffer, output, length));
  } catch (error) {
    console.error("Blood Radar render failed; using React", error);
    return undefined;
  }
}
