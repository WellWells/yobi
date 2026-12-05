import wasmDataUrl from '@mtcute/wasm/mtcute-simd.wasm?inline';

export function mtcuteWasmBytes(): Uint8Array {
  const comma = wasmDataUrl.indexOf(',');
  return Buffer.from(wasmDataUrl.slice(comma + 1), 'base64');
}
