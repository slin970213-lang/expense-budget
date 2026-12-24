const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const OUTPUT_DIR = path.join(__dirname, '..', 'web', 'icons');
const TARGET_SIZES = [180, 192, 512];

const COLORS = {
  bgStart: [23, 63, 53],
  bgEnd: [50, 131, 108],
  white: [255, 255, 255],
  mint: [185, 225, 212],
  green: [46, 123, 102],
  ink: [30, 94, 77]
};

function roundRectContains(x, y, x1, y1, x2, y2, radius) {
  const innerX = Math.max(x1 + radius, Math.min(x, x2 - radius));
  const innerY = Math.max(y1 + radius, Math.min(y, y2 - radius));
  return Math.hypot(x - innerX, y - innerY) <= radius;
}

function circleContains(x, y, cx, cy, radius) {
  return Math.hypot(x - cx, y - cy) <= radius;
}

function aroundLine(x, y, x1, y1, x2, y2, width) {
  return distanceToSegment(x, y, x1, y1, x2, y2) <= width;
}

function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function mix(a, b, amount) {
  return a.map((value, index) => Math.round(value + (b[index] - value) * amount));
}

function blend(pixel, color, alpha) {
  return pixel.map((value, index) => Math.round(value * (1 - alpha) + color[index] * alpha));
}

function coverageAt(size, x, y, contains) {
  let hits = 0;
  for (let sampleY = 0; sampleY < 4; sampleY += 1) {
    for (let sampleX = 0; sampleX < 4; sampleX += 1) {
      if (contains((x + (sampleX + 0.5) / 4) / size, (y + (sampleY + 0.5) / 4) / size)) {
        hits += 1;
      }
    }
  }
  return hits / 16;
}

function renderIcon(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const scale = 512 / size;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sx = (x + 0.5) * scale;
      const sy = (y + 0.5) * scale;
      const gradient = Math.max(0, Math.min(1, (sx + sy) / 1024));
      let color = mix(COLORS.bgStart, COLORS.bgEnd, gradient);

      const rounded = coverageAt(
        size,
        x,
        y,
        (nx, ny) => roundRectContains(nx * 512, ny * 512, 0, 0, 512, 512, 116)
      );
      const orb = coverageAt(
        size,
        x,
        y,
        (nx, ny) => circleContains(nx * 512, ny * 512, 420, 92, 128)
      );
      color = blend(color, COLORS.white, orb * 0.06);

      const card = coverageAt(
        size,
        x,
        y,
        (nx, ny) => roundRectContains(nx * 512, ny * 512, 112, 140, 400, 372, 48)
      );
      color = blend(color, COLORS.white, card);

      const stripe = coverageAt(
        size,
        x,
        y,
        (nx, ny) =>
          roundRectContains(nx * 512, ny * 512, 112, 140, 400, 372, 48) &&
          ny * 512 <= 216
      );
      color = blend(color, COLORS.mint, stripe);

      const seal = coverageAt(
        size,
        x,
        y,
        (nx, ny) => circleContains(nx * 512, ny * 512, 356, 304, 24)
      );
      color = blend(color, COLORS.green, seal);

      const currency = coverageAt(size, x, y, (nx, ny) => {
        const px = nx * 512;
        const py = ny * 512;
        return (
          aroundLine(px, py, 216, 238, 256, 284, 9) ||
          aroundLine(px, py, 296, 238, 256, 284, 9) ||
          aroundLine(px, py, 256, 284, 256, 344, 9) ||
          aroundLine(px, py, 230, 308, 282, 308, 8)
        );
      });
      color = blend(color, COLORS.ink, currency);

      const offset = (y * size + x) * 4;
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
      pixels[offset + 3] = Math.round(rounded * 255);
    }
  }

  return pixels;
}

const CRC_TABLE = new Uint32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (width * 4 + 1);
    rows[rowOffset] = 0;
    rgba.copy(rows, rowOffset + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
TARGET_SIZES.forEach((size) => {
  const png = encodePng(size, size, renderIcon(size));
  const filename = size === 180 ? 'icon-180.png' : `icon-${size}.png`;
  fs.writeFileSync(path.join(OUTPUT_DIR, filename), png);
  console.log(`generated ${filename} (${png.length} bytes)`);
});
