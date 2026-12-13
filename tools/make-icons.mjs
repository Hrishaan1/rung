/**
 * Draws the PWA icon set with plain pixels: warm paper, ink rungs, one
 * vermilion rung. Run with `node tools/make-icons.mjs`.
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const PAPER = [241, 230, 207];
const INK = [26, 22, 17];
const VERMILION = [191, 58, 28];

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function draw(size, inset) {
  const pixels = Buffer.alloc(size * size * 4);
  const put = (x, y, colour) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const offset = (y * size + x) * 4;
    pixels[offset] = colour[0];
    pixels[offset + 1] = colour[1];
    pixels[offset + 2] = colour[2];
    pixels[offset + 3] = 255;
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) put(x, y, PAPER);
  }
  const unit = size / 64;
  const left = Math.round((20 + inset) * unit);
  const right = Math.round((40 + inset) * unit) - 1;
  const railWidth = Math.max(2, Math.round(2.4 * unit));
  const top = Math.round((12 + inset) * unit);
  const bottom = Math.round((52 + inset) * unit);
  const rungHeight = Math.max(2, Math.round(3 * unit));

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < left + railWidth; x += 1) put(x, y, INK);
    for (let x = right - railWidth + 1; x <= right; x += 1) put(x, y, INK);
  }
  const rungs = [
    { at: 16, colour: INK },
    { at: 30.5, colour: VERMILION },
    { at: 45, colour: INK },
  ];
  for (const rung of rungs) {
    const y0 = Math.round((rung.at + inset) * unit);
    for (let y = y0; y < y0 + rungHeight; y += 1) {
      for (let x = left; x <= right; x += 1) put(x, y, rung.colour);
    }
  }
  return png(size, size, pixels);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', draw(192, 2));
writeFileSync('public/icons/icon-512.png', draw(512, 4));
writeFileSync('public/icons/icon-maskable-512.png', draw(512, 8));
writeFileSync('public/icons/icon-180.png', draw(180, 2));
console.log('wrote 4 icons');
