import * as jpg from '@jsquash/jpeg/encode.js';
import * as png from '@jsquash/oxipng/optimise.js';
import * as webp from '@jsquash/webp/encode.js';
import * as avif from '@jsquash/avif/encode.js';
import * as jxl from '@jsquash/jxl/encode.js';
import * as jxlDec from '@jsquash/jxl/decode.js';
import * as qoi from '@jsquash/qoi/encode.js';
import * as qoiDec from '@jsquash/qoi/decode.js';
import wp2Enc from '../../../node_modules/@squoosh-kit/wp2/dist/wasm/wp2-enc/wp2_enc.js';
import wp2Dec from '../../../node_modules/@squoosh-kit/wp2/dist/wasm/wp2-dec/wp2_dec.js';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';

async function load(name, binary) {
  const wasmBinary = Uint8Array.fromBase64(binary);
  const overrides = { locateFile: () => 'data:application/wasm,', wasmBinary };
  if (name === 'wp2' || name === 'wp2Dec') {
    const codec = await (name === 'wp2' ? wp2Enc : wp2Dec)(overrides);
    if (name === 'wp2Dec') return (bytes) => codec.decode(new Uint8Array(bytes));
    return ({ data, width, height }, { quality }) => codec.encode(data, width, height, {
      quality, alpha_quality: 100, effort: 5, pass: 1, sns: 50, uv_mode: 3,
      csp_type: 0, error_diffusion: 0, use_random_matrix: false,
    }).slice().buffer;
  }
  const codec = { jpg, png, webp, avif, jxl, jxlDec, qoi, qoiDec }[name];
  await codec.init(await WebAssembly.compile(wasmBinary), overrides);
  return codec.default;
}

function gif({ data, width, height }) {
  const bytes = new Uint8Array(data.buffer);
  const palette = quantize(bytes, 256, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true });
  const transparentIndex = palette.findIndex((color) => color[3] === 0);
  const encoder = GIFEncoder();
  encoder.writeFrame(applyPalette(bytes, palette, 'rgba4444'), width, height, {
    palette, transparent: transparentIndex >= 0, transparentIndex: Math.max(0, transparentIndex),
  });
  encoder.finish();
  return encoder.bytes().buffer;
}

async function readBitmap(blob) {
  try {
    return await createImageBitmap(blob);
  } catch {
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    return img;
  }
}

window.convertLocalImage = async ({ data, mime, width, height, format, quality, targetBytes, lossless, binaries }) => {
  const bitmap = await readBitmap(new Blob([Uint8Array.fromBase64(data)], { type: mime }));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (format === 'jpg' || format === 'browserjpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const pixels = ctx.getImageData(0, 0, width, height);
  const codec = binaries[format] ? await load(format, binaries[format]) : null;
  async function encode(q) {
    if (format === 'gif') return gif(pixels);
    if (!codec) {
      const type = format === 'browserjpeg' ? 'image/jpeg' : 'image/png';
      const blob = await canvas.convertToBlob({ type, quality: q / 100 });
      if (blob.type !== type) throw new Error('Unexpected canvas format');
      return blob.arrayBuffer();
    }
    if (format === 'png') return codec(pixels, { level: 2 });
    if (format === 'webp') return codec(pixels, { quality: q, lossless: Number(lossless) });
    if (format === 'avif') return codec(pixels, { quality: q, speed: 7 });
    return codec(pixels, { quality: q });
  }
  let best = await encode(quality);
  if (targetBytes && best.byteLength > targetBytes && !['png', 'browserpng', 'gif', 'qoi'].includes(format)) {
    let low = 1;
    let high = quality - 1;
    while (low <= high) {
      const q = Math.floor((low + high) / 2);
      const trial = await encode(q);
      if (trial.byteLength <= targetBytes) {
        best = trial;
        low = q + 1;
      } else {
        if (trial.byteLength < best.byteLength) best = trial;
        high = q - 1;
      }
    }
  }
  const decoder = format + 'Dec';
  const decoded = binaries[decoder] ? await (await load(decoder, binaries[decoder]))(best)
    : await createImageBitmap(new Blob([best]));
  if (decoded.width !== width || decoded.height !== height) throw new Error('Invalid output dimensions');
  return new Uint8Array(best).toBase64();
};
