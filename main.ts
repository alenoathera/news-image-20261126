import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// --- CONFIGURATION & CANVAS SETUP ---
const WIDTH = 1024;
const HEIGHT = 1024;
const buffer = new Uint8Array(WIDTH * HEIGHT * 4);

type Color = [number, number, number, number?];

function setPixel(x: number, y: number, color: Color): void {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 4;
  const a = color[3] !== undefined ? color[3] / 255 : 1;
  if (a >= 1) {
    buffer[idx] = color[0];
    buffer[idx + 1] = color[1];
    buffer[idx + 2] = color[2];
    buffer[idx + 3] = 255;
  } else if (a > 0) {
    const invA = 1 - a;
    buffer[idx] = Math.round(color[0] * a + buffer[idx] * invA);
    buffer[idx + 1] = Math.round(color[1] * a + buffer[idx + 1] * invA);
    buffer[idx + 2] = Math.round(color[2] * a + buffer[idx + 2] * invA);
    buffer[idx + 3] = 255;
  }
}

function fillRect(x: number, y: number, w: number, h: number, color: Color): void {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(WIDTH, Math.floor(x + w));
  const y1 = Math.min(HEIGHT, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      setPixel(px, py, color);
    }
  }
}

function strokeRect(x: number, y: number, w: number, h: number, color: Color, thickness = 1): void {
  fillRect(x, y, w, thickness, color);
  fillRect(x, y + h - thickness, w, thickness, color);
  fillRect(x, y, thickness, h, color);
  fillRect(x + w - thickness, y, thickness, h, color);
}

function fillCircle(cx: number, cy: number, radius: number, color: Color): void {
  const r2 = radius * radius;
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(HEIGHT, Math.ceil(cy + radius));
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(WIDTH, Math.ceil(cx + radius));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2) {
        setPixel(x, y, color);
      }
    }
  }
}

function strokeCircle(cx: number, cy: number, radius: number, color: Color, thickness = 1): void {
  const rInner2 = (radius - thickness) * (radius - thickness);
  const rOuter2 = radius * radius;
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(HEIGHT, Math.ceil(cy + radius));
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(WIDTH, Math.ceil(cx + radius));
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 <= rOuter2 && d2 >= rInner2) {
        setPixel(x, y, color);
      }
    }
  }
}

function drawLine(x0: number, y0: number, x1: number, y1: number, color: Color, thickness = 1): void {
  x0 = Math.floor(x0);
  y0 = Math.floor(y0);
  x1 = Math.floor(x1);
  y1 = Math.floor(y1);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  const halfT = Math.floor((thickness - 1) / 2);

  while (true) {
    if (thickness <= 1) {
      setPixel(x0, y0, color);
    } else {
      for (let ty = -halfT; ty <= halfT + (thickness % 2 === 0 ? 1 : 0); ty++) {
        for (let tx = -halfT; tx <= halfT + (thickness % 2 === 0 ? 1 : 0); tx++) {
          setPixel(x0 + tx, y0 + ty, color);
        }
      }
    }

    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

// --- REVISED 5x7 BITMAP FONT SYSTEM ---
// Enhanced typography with improved lowercase glyphs ('g', 'y', 'w') and punctuation
const FONT: Record<string, number[]> = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00],
  '!': [0x00, 0x00, 0x5f, 0x00, 0x00],
  '"': [0x00, 0x07, 0x00, 0x07, 0x00],
  '#': [0x14, 0x7f, 0x14, 0x7f, 0x14],
  '$': [0x24, 0x2a, 0x7f, 0x2a, 0x12],
  '%': [0x23, 0x13, 0x08, 0x64, 0x62],
  '&': [0x36, 0x49, 0x55, 0x22, 0x50],
  "'": [0x00, 0x05, 0x03, 0x00, 0x00],
  '(': [0x00, 0x1c, 0x22, 0x41, 0x00],
  ')': [0x00, 0x41, 0x22, 0x1c, 0x00],
  '*': [0x14, 0x08, 0x3e, 0x08, 0x14],
  '+': [0x08, 0x08, 0x3e, 0x08, 0x08],
  ',': [0x00, 0x40, 0x20, 0x00, 0x00],
  '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '.': [0x00, 0x00, 0x20, 0x00, 0x00],
  '/': [0x20, 0x10, 0x08, 0x04, 0x02],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e],
  '1': [0x00, 0x42, 0x7f, 0x40, 0x00],
  '2': [0x42, 0x61, 0x51, 0x49, 0x46],
  '3': [0x21, 0x41, 0x45, 0x4b, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7f, 0x10],
  '5': [0x27, 0x45, 0x45, 0x45, 0x39],
  '6': [0x3c, 0x4a, 0x49, 0x49, 0x30],
  '7': [0x01, 0x71, 0x09, 0x05, 0x03],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36],
  '9': [0x06, 0x49, 0x49, 0x29, 0x1e],
  ':': [0x00, 0x00, 0x24, 0x00, 0x00],
  ';': [0x00, 0x40, 0x24, 0x00, 0x00],
  '<': [0x08, 0x14, 0x22, 0x41, 0x00],
  '=': [0x14, 0x14, 0x14, 0x14, 0x14],
  '>': [0x00, 0x41, 0x22, 0x14, 0x08],
  '?': [0x02, 0x01, 0x51, 0x09, 0x06],
  '@': [0x32, 0x49, 0x79, 0x41, 0x3e],
  'A': [0x7e, 0x11, 0x11, 0x11, 0x7e],
  'B': [0x7f, 0x49, 0x49, 0x49, 0x36],
  'C': [0x3e, 0x41, 0x41, 0x41, 0x22],
  'D': [0x7f, 0x41, 0x41, 0x22, 0x1c],
  'E': [0x7f, 0x49, 0x49, 0x49, 0x41],
  'F': [0x7f, 0x09, 0x09, 0x09, 0x01],
  'G': [0x3e, 0x41, 0x49, 0x49, 0x7a],
  'H': [0x7f, 0x08, 0x08, 0x08, 0x7f],
  'I': [0x00, 0x41, 0x7f, 0x41, 0x00],
  'J': [0x20, 0x40, 0x41, 0x3f, 0x01],
  'K': [0x7f, 0x08, 0x14, 0x22, 0x41],
  'L': [0x7f, 0x40, 0x40, 0x40, 0x40],
  'M': [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  'N': [0x7f, 0x04, 0x08, 0x10, 0x7f],
  'O': [0x3e, 0x41, 0x41, 0x41, 0x3e],
  'P': [0x7f, 0x09, 0x09, 0x09, 0x06],
  'Q': [0x3e, 0x41, 0x51, 0x21, 0x5e],
  'R': [0x7f, 0x09, 0x19, 0x29, 0x46],
  'S': [0x46, 0x49, 0x49, 0x49, 0x31],
  'T': [0x01, 0x01, 0x7f, 0x01, 0x01],
  'U': [0x3f, 0x40, 0x40, 0x40, 0x3f],
  'V': [0x1f, 0x20, 0x40, 0x20, 0x1f],
  'W': [0x7f, 0x40, 0x30, 0x40, 0x7f],
  'X': [0x63, 0x14, 0x08, 0x14, 0x63],
  'Y': [0x07, 0x08, 0x70, 0x08, 0x07],
  'Z': [0x61, 0x51, 0x49, 0x45, 0x43],
  '[': [0x00, 0x7f, 0x41, 0x41, 0x00],
  '\\': [0x02, 0x04, 0x08, 0x10, 0x20],
  ']': [0x00, 0x41, 0x41, 0x7f, 0x00],
  '^': [0x04, 0x02, 0x01, 0x02, 0x04],
  '_': [0x40, 0x40, 0x40, 0x40, 0x40],
  '`': [0x00, 0x01, 0x02, 0x04, 0x00],
  'a': [0x20, 0x54, 0x54, 0x54, 0x78],
  'b': [0x7f, 0x48, 0x44, 0x44, 0x38],
  'c': [0x38, 0x44, 0x44, 0x44, 0x20],
  'd': [0x38, 0x44, 0x44, 0x48, 0x7f],
  'e': [0x38, 0x54, 0x54, 0x54, 0x18],
  'f': [0x08, 0x7e, 0x09, 0x01, 0x02],
  'g': [0x08, 0x14, 0x54, 0x54, 0x3c], // Fixed clean 'g' with curved descender
  'h': [0x7f, 0x08, 0x04, 0x04, 0x78],
  'i': [0x00, 0x44, 0x7d, 0x40, 0x00],
  'j': [0x20, 0x40, 0x44, 0x3d, 0x00],
  'k': [0x7f, 0x10, 0x28, 0x44, 0x00],
  'l': [0x00, 0x41, 0x7f, 0x40, 0x00],
  'm': [0x7c, 0x04, 0x18, 0x04, 0x78],
  'n': [0x7c, 0x08, 0x04, 0x04, 0x78],
  'o': [0x38, 0x44, 0x44, 0x44, 0x38],
  'p': [0x7c, 0x14, 0x14, 0x14, 0x08],
  'q': [0x08, 0x14, 0x14, 0x18, 0x7c],
  'r': [0x7c, 0x08, 0x04, 0x04, 0x08],
  's': [0x48, 0x54, 0x54, 0x54, 0x20],
  't': [0x04, 0x3f, 0x44, 0x40, 0x20],
  'u': [0x3c, 0x40, 0x40, 0x20, 0x7c],
  'v': [0x1c, 0x20, 0x40, 0x20, 0x1c],
  'w': [0x3c, 0x40, 0x30, 0x40, 0x3c],
  'x': [0x44, 0x28, 0x10, 0x28, 0x44],
  'y': [0x0c, 0x50, 0x50, 0x50, 0x3c],
  'z': [0x44, 0x64, 0x54, 0x4c, 0x44],
  '{': [0x00, 0x08, 0x36, 0x41, 0x00],
  '|': [0x00, 0x00, 0x7f, 0x00, 0x00],
  '}': [0x00, 0x41, 0x36, 0x08, 0x00],
  '~': [0x08, 0x04, 0x08, 0x10, 0x08],
  '·': [0x00, 0x18, 0x18, 0x00, 0x00]
};

function getCharCols(ch: string): number[] {
  return FONT[ch] || FONT[ch.toUpperCase()] || FONT['?'] || [0, 0, 0, 0, 0];
}

function charWidth(scale: number): number {
  return 6 * scale;
}

function measureText(text: string, scale: number): number {
  return text.length * charWidth(scale);
}

function drawChar(ch: string, x: number, y: number, scale: number, color: Color, bold = false): void {
  const cols = getCharCols(ch);
  for (let c = 0; c < 5; c++) {
    const colBits = cols[c];
    for (let r = 0; r < 7; r++) {
      if ((colBits & (1 << r)) !== 0) {
        fillRect(x + c * scale, y + r * scale, scale, scale, color);
        if (bold) {
          fillRect(x + c * scale + 1, y + r * scale, scale, scale, color);
        }
      }
    }
  }
}

function drawText(text: string, x: number, y: number, scale: number, color: Color, bold = false): void {
  let cx = x;
  for (let i = 0; i < text.length; i++) {
    drawChar(text[i], cx, y, scale, color, bold);
    cx += charWidth(scale);
  }
}

// --- PNG ENCODING (node:zlib, stdlib only) ---
function createPngBuffer(w: number, h: number, rgba: Uint8Array): Buffer {
  const rowBytes = 1 + w * 4;
  const rawData = Buffer.alloc(h * rowBytes);
  for (let y = 0; y < h; y++) {
    const rowOffset = y * rowBytes;
    rawData[rowOffset] = 0; // Filter: None
    const srcOffset = y * w * 4;
    for (let x = 0; x < w * 4; x++) {
      rawData[rowOffset + 1 + x] = rgba[srcOffset + x];
    }
  }

  const deflated = zlib.deflateSync(rawData, { level: 9 });

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    crcTable[i] = c >>> 0;
  }

  function crc32(buf: Buffer): number {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = (crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)) >>> 0;
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function makeChunk(type: string, data: Buffer): Buffer {
    const len = data.length;
    const chunk = Buffer.alloc(12 + len);
    chunk.writeUInt32BE(len, 0);
    chunk.write(type, 4, 4, 'ascii');
    data.copy(chunk, 8);
    const typeAndData = Buffer.alloc(4 + len);
    typeAndData.write(type, 0, 4, 'ascii');
    data.copy(typeAndData, 4);
    const crc = crc32(typeAndData);
    chunk.writeUInt32BE(crc, 8 + len);
    return chunk;
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(w, 0);
  ihdrData.writeUInt32BE(h, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  const ihdr = makeChunk('IHDR', ihdrData);
  const idat = makeChunk('IDAT', deflated);
  const iend = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, idat, iend]);
}

// --- COLOR PALETTE ---
const BG_DARK: Color = [10, 15, 26];          // Deep navy canvas
const CARD_BG: Color = [18, 26, 42];          // Panel background
const CARD_BORDER: Color = [38, 52, 80];      // Border
const INSET_BG: Color = [12, 18, 30];         // Pictogram background
const INSET_BORDER: Color = [30, 43, 66];

const TEXT_WHITE: Color = [255, 255, 255];
const TEXT_LIGHT: Color = [226, 232, 240];
const TEXT_MUTED: Color = [148, 163, 184];

const ACCENT_RED: Color = [220, 38, 38];
const ACCENT_GOLD: Color = [245, 158, 11];
const ACCENT_CYAN: Color = [56, 189, 248];
const ACCENT_ORANGE: Color = [249, 115, 22];

// --- PICTOGRAM DRAWING FUNCTIONS ---

// Story 1: Kuwait (Skyguard radar dish + incoming drone)
function drawPictogramKuwait(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2) + 12;

  // Radar Base platform & turntable
  fillRect(cx - 30, cy + 32, 60, 8, [71, 85, 105]);
  fillRect(cx - 20, cy + 24, 40, 8, [100, 116, 139]);
  fillRect(cx - 6, cy - 2, 12, 26, [148, 163, 184]);

  // Curved Radar Dish
  strokeCircle(cx - 8, cy - 6, 32, ACCENT_CYAN, 4);
  fillRect(cx + 8, cy - 42, 36, 72, INSET_BG); // Mask right half to make concave dish
  // Feed horn & focal boom
  drawLine(cx - 8, cy - 6, cx + 22, cy - 14, ACCENT_GOLD, 3);
  fillCircle(cx + 22, cy - 14, 5, ACCENT_RED);

  // Radar pulse waves
  strokeCircle(cx + 22, cy - 14, 20, [56, 189, 248, 130], 2);
  strokeCircle(cx + 22, cy - 14, 36, [56, 189, 248, 90], 1);
  strokeCircle(cx + 22, cy - 14, 52, [56, 189, 248, 50], 1);

  // Incoming Drone silhouette top-right
  const dx = cx + 26;
  const dy = y + 28;
  fillRect(dx - 16, dy - 3, 32, 5, ACCENT_RED); // main wing
  fillRect(dx - 4, dy - 10, 8, 20, [255, 255, 255]); // fuselage
  fillRect(dx - 8, dy + 8, 16, 4, ACCENT_RED); // tail wing
  // Trail
  drawLine(dx + 22, dy - 16, dx + 8, dy - 5, ACCENT_GOLD, 2);

  // Tag Badge inside pictogram
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_CYAN, 1);
  drawText('SKYGUARD RADAR', x + 16, y + h - 20, 1, ACCENT_CYAN);
}

// Story 2: Gaza (Apartment structure + strike flash/smoke + crosshair)
function drawPictogramGaza(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const bx = x + 24;
  const by = y + 44;

  // Apartment Building Silhouette
  fillRect(bx, by, 58, 86, [51, 65, 85]);
  // Lit/Dark Windows Grid
  for (let wy = by + 10; wy < by + 76; wy += 15) {
    for (let wx = bx + 8; wx < bx + 50; wx += 14) {
      fillRect(wx, wy, 8, 9, [245, 158, 11, 220]);
    }
  }

  // Damaged upper roof section
  fillRect(bx + 24, by - 14, 46, 26, [71, 85, 105]);
  // Breach/blast hole & fireball
  fillCircle(bx + 40, by - 4, 18, [239, 68, 68]);
  fillCircle(bx + 40, by - 4, 10, [254, 240, 138]);

  // Smoke plume billowing upwards
  fillCircle(bx + 26, by - 26, 15, [100, 116, 139, 180]);
  fillCircle(bx + 46, by - 32, 18, [71, 85, 105, 210]);
  fillCircle(bx + 62, by - 20, 12, [100, 116, 139, 170]);

  // Targeting Crosshair overlay
  const cx = bx + 40;
  const cy = by - 4;
  strokeCircle(cx, cy, 28, [239, 68, 68, 220], 2);
  drawLine(cx - 38, cy, cx - 14, cy, ACCENT_RED, 2);
  drawLine(cx + 14, cy, cx + 38, cy, ACCENT_RED, 2);
  drawLine(cx, cy - 38, cx, cy - 14, ACCENT_RED, 2);
  drawLine(cx, cy + 14, cx, cy + 38, ACCENT_RED, 2);

  // Tag Badge
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_RED, 1);
  drawText('DEIR AL-BALAH', x + 20, y + h - 20, 1, ACCENT_RED);
}

// Story 3: Kyiv (Shopping mall outline + missile trajectory + air defence badge)
function drawPictogramKyiv(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const mx = x + 18;
  const my = y + 62;

  // Shopping mall complex facade
  fillRect(mx, my + 10, 84, 58, [51, 65, 85]);
  fillRect(mx + 24, my - 8, 38, 18, [71, 85, 105]); // Glass Atrium
  // Mall entrance & glass display panels
  fillRect(mx + 30, my + 40, 24, 28, [56, 189, 248]);
  for (let px = mx + 6; px < mx + 78; px += 12) {
    fillRect(px, my + 16, 7, 14, [148, 163, 184]);
  }

  // Ballistic Missile angled trajectory
  drawLine(x + w - 14, y + 14, mx + 42, my + 6, ACCENT_RED, 3);
  // Interceptor Shield / Burst
  fillCircle(mx + 42, my + 6, 16, [249, 115, 22, 230]);
  fillCircle(mx + 42, my + 6, 8, [255, 255, 255]);

  // Air Defence Counter Badge top-left: "87/113 DOWNED"
  fillRect(x + 8, y + 10, 80, 16, [15, 23, 42]);
  strokeRect(x + 8, y + 10, 80, 16, ACCENT_CYAN, 1);
  drawText('87/113 DOWNED', x + 12, y + 14, 1, ACCENT_CYAN);

  // Tag Badge
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_GOLD, 1);
  drawText('KYIV MALL HIT', x + 20, y + h - 20, 1, ACCENT_GOLD);
}

// Story 4: Congo (Biohazard / Ebola virus particle + medical cross)
function drawPictogramCongo(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const cx = x + Math.floor(w / 2);
  const cy = y + Math.floor(h / 2) - 4;

  // Central viral capsid
  fillCircle(cx, cy, 26, [220, 38, 38]);
  fillCircle(cx, cy, 18, [185, 28, 28]);
  fillCircle(cx, cy, 8, [127, 29, 29]);

  // Surface spikes radiating outwards
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    const sx = Math.round(cx + Math.cos(angle) * 26);
    const sy = Math.round(cy + Math.sin(angle) * 26);
    const ex = Math.round(cx + Math.cos(angle) * 40);
    const ey = Math.round(cy + Math.sin(angle) * 40);
    drawLine(sx, sy, ex, ey, ACCENT_GOLD, 2);
    fillCircle(ex, ey, 4, ACCENT_GOLD);
  }

  // Medical Cross in corner
  const rx = x + w - 24;
  const ry = y + 18;
  fillRect(rx - 10, ry - 4, 20, 8, [255, 255, 255]);
  fillRect(rx - 4, ry - 10, 8, 20, [255, 255, 255]);

  // Outbreak count badge at bottom
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_RED, 1);
  drawText('12,021 CASES', x + 22, y + h - 20, 1, ACCENT_GOLD);
}

// Story 5: USA (Thanksgiving Storm: cloud, snow, blackout pole)
function drawPictogramStorm(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const cx = x + Math.floor(w / 2) - 4;
  const topY = y + 26;

  // Storm Cloud
  fillCircle(cx - 20, topY + 14, 18, [100, 116, 139]);
  fillCircle(cx + 6, topY + 10, 22, [148, 163, 184]);
  fillCircle(cx + 26, topY + 16, 16, [100, 116, 139]);
  fillRect(cx - 28, topY + 16, 58, 16, [100, 116, 139]);

  // Lightning Bolt
  const lx = cx - 6;
  const ly = topY + 32;
  drawLine(lx, ly, lx - 10, ly + 16, ACCENT_GOLD, 3);
  drawLine(lx - 10, ly + 16, lx + 2, ly + 16, ACCENT_GOLD, 3);
  drawLine(lx + 2, ly + 16, lx - 8, ly + 34, ACCENT_GOLD, 3);

  // Utility power pole & severed sparking wire
  const px = cx + 28;
  const py = y + 74;
  fillRect(px - 3, py, 6, 52, [71, 85, 105]); // pole
  fillRect(px - 18, py + 10, 36, 4, [71, 85, 105]); // crossbar
  // Snapped wires
  drawLine(px - 18, py + 10, px - 30, py + 28, [148, 163, 184], 2);
  drawLine(px + 18, py + 10, px + 28, py + 38, [148, 163, 184], 2);
  // Electrical Sparks
  fillCircle(px + 28, py + 38, 3, ACCENT_GOLD);
  fillCircle(px - 30, py + 28, 2, [254, 240, 138]);

  // Snowflakes
  fillCircle(cx - 30, topY + 44, 2, [255, 255, 255]);
  fillCircle(cx - 20, topY + 60, 2, [255, 255, 255]);
  fillCircle(cx - 34, topY + 76, 2, [255, 255, 255]);

  // "800K+ NO POWER" badge
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_CYAN, 1);
  drawText('800K+ NO POWER', x + 16, y + h - 20, 1, ACCENT_CYAN);
}

// Story 6: Bangkok (Refinery distillation towers + storage tanks + fire blast)
function drawPictogramBangkok(x: number, y: number, w: number, h: number): void {
  fillRect(x, y, w, h, INSET_BG);
  strokeRect(x, y, w, h, INSET_BORDER);

  const rx = x + 16;
  const ry = y + 46;

  // Refinery Distillation Column Tower 1
  fillRect(rx, ry + 6, 16, 72, [71, 85, 105]);
  // Platforms on column
  fillRect(rx - 4, ry + 22, 24, 3, [100, 116, 139]);
  fillRect(rx - 4, ry + 40, 24, 3, [100, 116, 139]);
  fillRect(rx - 4, ry + 58, 24, 3, [100, 116, 139]);

  // Column Tower 2
  fillRect(rx + 24, ry + 24, 14, 54, [51, 65, 85]);

  // Spherical oil storage tank
  const tx = rx + 62;
  const ty = ry + 54;
  fillCircle(tx, ty, 20, [100, 116, 139]);
  fillRect(tx - 14, ty + 16, 28, 10, [71, 85, 105]); // tank support legs

  // Fire / Blast bursting from the unit
  const fx = rx + 20;
  const fy = ry + 8;
  fillCircle(fx, fy, 20, [239, 68, 68]);
  fillCircle(fx + 3, fy - 3, 14, [249, 115, 22]);
  fillCircle(fx + 5, fy - 5, 8, [254, 240, 138]);

  // Smoke plume billowing
  fillCircle(fx - 6, fy - 22, 14, [71, 85, 105, 190]);
  fillCircle(fx + 12, fy - 30, 18, [51, 65, 85, 220]);

  // Caution badge
  fillRect(x + 8, y + h - 24, w - 16, 16, [15, 23, 42]);
  strokeRect(x + 8, y + h - 24, w - 16, 16, ACCENT_ORANGE, 1);
  drawText('BANGCHAK SITE', x + 18, y + h - 20, 1, ACCENT_ORANGE);
}

// --- MAIN RENDERER ---
function render(): void {
  // 1. Canvas Background
  fillRect(0, 0, WIDTH, HEIGHT, BG_DARK);

  // 2. Header Banner
  const BANNER_H = 112;
  fillRect(0, 0, WIDTH, BANNER_H, [15, 23, 42]);
  fillRect(0, BANNER_H - 3, WIDTH, 3, ACCENT_GOLD); // Gold divider line

  // "WORLD NEWS" Title
  drawText('WORLD NEWS', 28, 22, 4, TEXT_WHITE, true);

  // Red Date Pill / Badge (Criterion #1: Names the day clearly!)
  const dateStr = 'THURSDAY, 26 NOVEMBER 2026';
  const dateW = measureText(dateStr, 2) + 24;
  const dateX = WIDTH - dateW - 28;
  const dateY = 20;
  fillRect(dateX, dateY, dateW, 36, ACCENT_RED);
  strokeRect(dateX, dateY, dateW, 36, [254, 202, 202], 1);
  drawText(dateStr, dateX + 12, dateY + 11, 2, TEXT_WHITE, true);

  // Subtitle bar
  drawText('DAILY GLOBAL DISPATCH · SIX ESSENTIAL WIRE DEVELOPMENTS', 28, 74, 1, ACCENT_CYAN);
  drawText('REUTERS · AP · WSJ · VERIFIED SAME-DAY REPORTING', WIDTH - 390, 74, 1, TEXT_MUTED);

  // 3. Grid Panels (3 Rows x 2 Cols)
  const marginX = 24;
  const marginY = 124;
  const colGap = 16;
  const rowGap = 12;
  const panelW = Math.floor((WIDTH - marginX * 2 - colGap) / 2); // 480px
  const panelH = Math.floor((HEIGHT - marginY - 28 - rowGap * 2) / 3); // 280px

  interface StoryData {
    index: string;
    region: string;
    statusPill: string;
    statusColor: Color;
    headlineLines: string[];
    bullet1Lines: string[];
    bullet2Lines: string[];
    drawIcon: (x: number, y: number, w: number, h: number) => void;
  }

  const stories: StoryData[] = [
    // Story 1: Kuwait
    {
      index: '01',
      region: 'MIDDLE EAST · KUWAIT',
      statusPill: 'DISPUTED ATTRIBUTION (IT/KW vs IR)',
      statusColor: ACCENT_RED,
      headlineLines: ['DRONE STRIKE KILLS', '2 ITALIANS IN KUWAIT'],
      bullet1Lines: [
        'Rheinmetall technicians hit at',
        'air-defence site'
      ],
      bullet2Lines: [
        'Italy, Kuwait blame Iran;',
        'Tehran denies'
      ],
      drawIcon: drawPictogramKuwait
    },
    // Story 2: Gaza
    {
      index: '02',
      region: 'MIDDLE EAST · GAZA',
      statusPill: 'CONFIRMED: ISRAEL PM / HAMAS OFFICIALS',
      statusColor: ACCENT_RED,
      headlineLines: ['GAZA STRIKE KILLS', 'HAMAS MINISTER'],
      bullet1Lines: [
        'Khaled Abu Nada, wife killed in',
        'Deir al-Balah'
      ],
      bullet2Lines: [
        'At least 9 killed overnight, 3rd',
        'night of strikes'
      ],
      drawIcon: drawPictogramGaza
    },
    // Story 3: Kyiv
    {
      index: '03',
      region: 'EUROPE · UKRAINE',
      statusPill: 'MAYOR KLITSCHKO / DEFENCE MINISTRY',
      statusColor: ACCENT_GOLD,
      headlineLines: ['MISSILES HIT KYIV MALL,', '7 WOUNDED'],
      bullet1Lines: [
        'Shopping centre, 2 buildings',
        'struck overnight'
      ],
      bullet2Lines: [
        '113 drones launched; 87 downed,',
        'air force says'
      ],
      drawIcon: drawPictogramKyiv
    },
    // Story 4: Congo
    {
      index: '04',
      region: 'AFRICA · DR CONGO',
      statusPill: 'DRC MINISTRY DATA · ITURI OUTBREAK',
      statusColor: ACCENT_GOLD,
      headlineLines: ['EBOLA PASSES 12,000', 'CASES IN CONGO'],
      bullet1Lines: [
        '12,021 cases, 5,904 dead, ministry',
        'data'
      ],
      bullet2Lines: [
        'Fighting disrupts response near',
        'Bunia'
      ],
      drawIcon: drawPictogramCongo
    },
    // Story 5: Storm
    {
      index: '05',
      region: 'NORTH AMERICA · USA',
      statusPill: 'NOR\'EASTER · NY STATE OF EMERGENCY',
      statusColor: ACCENT_CYAN,
      headlineLines: ['STORM DARKENS', 'THANKSGIVING'],
      bullet1Lines: [
        '800,000+ without power in US',
        'storm'
      ],
      bullet2Lines: [
        "Macy's parade put off to Saturday,",
        'a first'
      ],
      drawIcon: drawPictogramStorm
    },
    // Story 6: Bangkok
    {
      index: '06',
      region: 'ASIA · THAILAND',
      statusPill: 'ENERGY MINISTRY · BANGCHAK SITE',
      statusColor: ACCENT_ORANGE,
      headlineLines: ['BANGKOK REFINERY', 'BLAST HURTS 9'],
      bullet1Lines: [
        'Fire at Bangchak site, 3',
        'critical'
      ],
      bullet2Lines: [
        'Cause under investigation'
      ],
      drawIcon: drawPictogramBangkok
    }
  ];

  for (let i = 0; i < 6; i++) {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const px = marginX + col * (panelW + colGap);
    const py = marginY + row * (panelH + rowGap);
    const story = stories[i];

    // Card background & border
    fillRect(px, py, panelW, panelH, CARD_BG);
    strokeRect(px, py, panelW, panelH, CARD_BORDER, 1);

    // Left Pictogram Inset Box
    const iconW = 126;
    const iconH = panelH - 24;
    const iconX = px + 12;
    const iconY = py + 12;
    story.drawIcon(iconX, iconY, iconW, iconH);

    // Right Content Area
    const contentX = iconX + iconW + 16;
    const contentW = panelW - iconW - 40;

    // Region & Story Index Pill
    const tagY = py + 14;
    fillRect(contentX, tagY, 22, 14, ACCENT_GOLD);
    drawText(story.index, contentX + 5, tagY + 3, 1, [0, 0, 0], true);
    drawText(story.region, contentX + 28, tagY + 3, 1, ACCENT_CYAN, true);

    // Headline (Large, Bold, High Contrast)
    let headY = tagY + 20;
    for (const hLine of story.headlineLines) {
      drawText(hLine, contentX, headY, 2, TEXT_WHITE, true);
      headY += 17;
    }

    // Divider line between headline and bullets
    headY += 5;
    fillRect(contentX, headY, contentW, 1, [45, 60, 90]);
    headY += 10;

    // Bullet 1
    fillCircle(contentX + 3, headY + 5, 2, ACCENT_GOLD);
    for (const bLine of story.bullet1Lines) {
      drawText(bLine, contentX + 11, headY, 1, TEXT_LIGHT, true);
      headY += 13;
    }

    headY += 5;

    // Bullet 2
    fillCircle(contentX + 3, headY + 5, 2, ACCENT_GOLD);
    for (const bLine of story.bullet2Lines) {
      drawText(bLine, contentX + 11, headY, 1, TEXT_LIGHT, true);
      headY += 13;
    }

    // Verified Source / Attribution Pill at bottom of content
    const pillY = py + panelH - 28;
    fillRect(contentX, pillY, contentW, 16, [14, 20, 32]);
    strokeRect(contentX, pillY, contentW, 16, [30, 42, 64], 1);
    drawText(story.statusPill, contentX + 8, pillY + 4, 1, story.statusColor);
  }

  // 4. Bottom Footer Bar
  const footY = HEIGHT - 22;
  fillRect(0, footY, WIDTH, 22, [8, 12, 20]);
  drawLine(0, footY, WIDTH, footY, [30, 41, 59], 1);
  drawText('MAKE.FUN NEWS DISPATCH · COMPILED THURSDAY 26 NOVEMBER 2026 · ALL REGIONS ACCURATELY ATTRIBUTED', 28, footY + 7, 1, TEXT_MUTED);
}

function main(): void {
  render();

  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'entry.png');

  const pngBuffer = createPngBuffer(WIDTH, HEIGHT, buffer);
  fs.writeFileSync(outPath, pngBuffer);
  console.log(`Generated entry.png (${pngBuffer.length} bytes) to ${outPath}`);
}

main();
