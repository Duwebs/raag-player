import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const androidResDir = path.join(rootDir, 'android/app/src/main/res');

const PLAY_TRIANGLE_PATH =
  'M 18 22 Q 18 11 28 16.8 L 78 44.2 Q 88 50 78 55.8 L 28 83.2 Q 18 89 18 78 Z';

const LEFT_ANTLER_PATH =
  'M 45.8 48.2 C 39.8 44.2 31.2 39.2 25.0 29.8 C 23.6 27.6 23.2 24.8 24.4 22.0 C 24.8 21.1 25.8 21.3 25.7 22.4 C 25.4 25.2 26.8 28.0 29.2 31.0 C 29.1 28.1 29.6 25.4 30.8 23.1 C 31.3 22.3 32.2 22.6 31.9 23.6 C 31.4 26.2 31.5 29.4 33.2 32.6 C 34.1 29.7 35.5 27.2 37.4 25.5 C 38.0 25.0 38.7 25.6 38.3 26.5 C 37.2 28.8 36.8 32.0 38.2 35.6 C 39.5 33.9 40.9 32.6 42.3 32.0 C 43.0 31.8 43.4 32.5 42.9 33.2 C 41.8 34.8 41.8 37.6 43.6 41.2 L 47.4 47.0 Z';

const STAG_HEAD_PATH =
  'M 49.5 47.2 C 54.0 47.2 57.8 49.6 58.3 53.0 C 58.6 55.2 56.2 58.2 55.0 60.4 C 54.4 61.8 54.3 65.2 52.8 66.8 C 51.6 68.0 50.6 68.6 49.5 68.6 C 48.4 68.6 47.4 68.0 46.2 66.8 C 44.7 65.2 44.6 61.8 44.0 60.4 C 42.8 58.2 40.4 55.2 40.7 53.0 C 41.2 49.6 45.0 47.2 49.5 47.2 Z';

const WAVE_BARS = [
  [35.7, 24.5, 30.5],
  [40.3, 20.4, 35.4],
  [44.9, 16.0, 39.8],
  [49.5, 12.2, 43.4],
  [54.1, 18.8, 36.6],
  [58.7, 16.4, 34.8],
  [63.3, 22.6, 32.2],
];

function sampleQuad(p0, p1, p2, steps = 8) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push([
      mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
      mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
    ]);
  }
  return pts;
}

function sampleCubic(p0, p1, p2, p3, steps = 10) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push([
      mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

function mirrorPolyX(poly, axisTimes2 = 99) {
  return poly.map(([x, y]) => [axisTimes2 - x, y]);
}

function makePolyBox(poly) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i][0], y = poly[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { poly, minX, maxX, minY, maxY };
}

function parseSimpleSvgPath(d) {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+/g) || [];
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  const pts = [];
  const nextNum = () => parseFloat(tokens[idx++]);
  while (idx < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[idx])) {
      cmd = tokens[idx++];
      if (cmd === 'Z' || cmd === 'z') continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      cx = nextNum();
      cy = nextNum();
      pts.push([cx, cy]);
      if (cmd === 'M') cmd = 'L';
    } else if (cmd === 'Q') {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum();
      pts.push(...sampleQuad([cx, cy], [x1, y1], [x2, y2], 8));
      cx = x2;
      cy = y2;
    } else if (cmd === 'C') {
      const x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum(), x3 = nextNum(), y3 = nextNum();
      pts.push(...sampleCubic([cx, cy], [x1, y1], [x2, y2], [x3, y3], 9));
      cx = x3;
      cy = y3;
    }
  }
  return pts;
}

const PLAY_POLY = makePolyBox(parseSimpleSvgPath(PLAY_TRIANGLE_PATH));
const FACET_UL_POLY = makePolyBox([[16, 10], [38, 68], [14, 50]]);
const FACET_LL_POLY = makePolyBox([[15, 28], [40, 92], [14, 94]]);
const FACET_LL_BEVEL_POLY = makePolyBox([[16, 44], [31, 90], [16, 90]]);
const FACET_R1_POLY = makePolyBox([[48, 74], [86, 44], [88, 68], [38, 90]]);
const FACET_R2_POLY = makePolyBox([[36, 88], [55, 66], [72, 62], [42, 92]]);
const NECK_POLY = makePolyBox([
  [45.2, 61.5],
  [53.8, 61.5],
  ...sampleCubic([53.8, 61.5], [55.2, 65.5], [57.5, 69.5], [60.2, 73.8], 6),
  ...sampleQuad([60.2, 73.8], [49.5, 80.0], [38.8, 73.8], 6),
  ...sampleCubic([38.8, 73.8], [41.5, 69.5], [43.8, 65.5], [45.2, 61.5], 6),
]);

const ANTLER_L_RAW = parseSimpleSvgPath(LEFT_ANTLER_PATH);
const ANTLER_L_POLY = makePolyBox(ANTLER_L_RAW);
const ANTLER_R_POLY = makePolyBox(mirrorPolyX(ANTLER_L_RAW));
const EAR_L_OUT = makePolyBox(parseSimpleSvgPath('M 43.2 50.2 Q 36.5 47.2 31.8 48.2 Q 35.2 53.5 41.5 54.4 Z'));
const EAR_R_OUT = makePolyBox(mirrorPolyX(EAR_L_OUT.poly));
const EAR_L_IN = makePolyBox(parseSimpleSvgPath('M 41.6 51.0 Q 37.2 49.0 34.2 49.6 Q 36.8 52.8 40.8 53.3 Z'));
const EAR_R_IN = makePolyBox(mirrorPolyX(EAR_L_IN.poly));
const STAG_HEAD_POLY = makePolyBox(parseSimpleSvgPath(STAG_HEAD_PATH));
const NOSE_POLY = makePolyBox(parseSimpleSvgPath('M 47.3 63.4 Q 49.5 62.6 51.7 63.4 L 50.7 66.0 Q 49.5 66.7 48.3 66.0 Z'));

function pointInPolygon(px, py, box) {
  if (px < box.minX || px > box.maxX || py < box.minY || py > box.maxY) return false;
  const poly = box.poly;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function minDistSqToPolyOutline(px, py, box, thresholdSq) {
  const poly = box.poly;
  let minSq = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], ay = poly[j][1];
    const bx = poly[i][0], by = poly[i][1];
    const vx = bx - ax, vy = by - ay;
    const wx = px - ax, wy = py - ay;
    const c1 = vx * wx + vy * wy;
    let dx, dy;
    if (c1 <= 0) {
      dx = px - ax;
      dy = py - ay;
    } else {
      const c2 = vx * vx + vy * vy;
      if (c2 <= c1) {
        dx = px - bx;
        dy = py - by;
      } else {
        const b = c1 / c2;
        dx = px - (ax + b * vx);
        dy = py - (ay + b * vy);
      }
    }
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) {
      minSq = dSq;
      if (minSq <= thresholdSq) return minSq;
    }
  }
  return minSq;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const wx = px - ax, wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function blendColor(base, over, alpha) {
  const inv = 1 - alpha;
  return [
    base[0] * inv + over[0] * alpha,
    base[1] * inv + over[1] * alpha,
    base[2] * inv + over[2] * alpha,
    255,
  ];
}

function insideShapeMask(x, y, width, height, maskType) {
  if (maskType === 'circle') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    return Math.hypot(x - cx, y - cy) <= Math.min(width, height) * 0.5;
  }
  if (maskType === 'squircle') {
    const minDim = Math.min(width, height);
    const r = minDim * 0.24;
    const qx = Math.abs(x - width * 0.5) - (width * 0.5 - r);
    const qy = Math.abs(y - height * 0.5) - (height * 0.5 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= r;
  }
  return true;
}

function sampleLogoPixel(gx, gy, baseCol) {
  const inPlay = pointInPolygon(gx, gy, PLAY_POLY);
  let col = baseCol;

  if (inPlay) {
    // Play triangle purple linear gradient (#7C3AED -> #6D28D9 -> #5B21B6)
    const t = Math.max(0, Math.min(1, ((gx - 18) * 0.65 + (gy - 14) * 0.45) / 68));
    if (t < 0.52) {
      const k = t / 0.52;
      col = [124 + (109 - 124) * k, 58 + (40 - 58) * k, 237 + (217 - 237) * k, 255];
    } else {
      const k = (t - 0.52) / 0.48;
      col = [109 + (91 - 109) * k, 40 + (33 - 40) * k, 217 + (182 - 217) * k, 255];
    }

    if (pointInPolygon(gx, gy, FACET_UL_POLY)) col = blendColor(col, [139, 92, 246], 0.55);
    if (pointInPolygon(gx, gy, FACET_LL_POLY)) col = blendColor(col, [196, 181, 253], 0.92);
    if (pointInPolygon(gx, gy, FACET_LL_BEVEL_POLY)) col = blendColor(col, [221, 214, 254], 0.72);
    if (pointInPolygon(gx, gy, FACET_R1_POLY)) col = blendColor(col, [139, 92, 246], 0.38);
    if (pointInPolygon(gx, gy, FACET_R2_POLY)) col = blendColor(col, [167, 139, 250], 0.48);
    if (pointInPolygon(gx, gy, NECK_POLY)) col = blendColor(col, [221, 214, 254], 0.72);
  }

  // 7 vertical rounded soundwave bars
  if (gx >= 33 && gx <= 66 && gy >= 10 && gy <= 46) {
    for (let i = 0; i < WAVE_BARS.length; i++) {
      const [bx, y1, y2] = WAVE_BARS[i];
      if (Math.abs(gx - bx) <= 1.6 && distToSegment(gx, gy, bx, y1, bx, y2) <= 1.5) {
        const bt = Math.max(0, Math.min(1, (gy - 12) / 32));
        col = bt < 0.48
          ? blendColor([167, 139, 250, 255], [221, 214, 254], bt / 0.48)
          : blendColor([221, 214, 254, 255], [255, 255, 255], (bt - 0.48) / 0.52);
        break;
      }
    }
  }

  // Antlers with crisp subtle violet edge highlight against light surfaces
  if (pointInPolygon(gx, gy, ANTLER_L_POLY)) {
    col = minDistSqToPolyOutline(gx, gy, ANTLER_L_POLY, 0.176) <= 0.176 ? [124, 58, 237, 255] : [255, 255, 255, 255];
  } else if (pointInPolygon(gx, gy, ANTLER_R_POLY)) {
    col = minDistSqToPolyOutline(gx, gy, ANTLER_R_POLY, 0.176) <= 0.176 ? [139, 92, 246, 255] : [245, 242, 255, 255];
  }

  // Ears
  if (pointInPolygon(gx, gy, EAR_L_OUT) || pointInPolygon(gx, gy, EAR_R_OUT)) {
    col = [255, 255, 255, 255];
  }
  if (pointInPolygon(gx, gy, EAR_L_IN) || pointInPolygon(gx, gy, EAR_R_IN)) {
    col = [196, 181, 253, 255];
  }

  // Stag Head + Violet contour stroke
  if (pointInPolygon(gx, gy, STAG_HEAD_POLY)) {
    if (minDistSqToPolyOutline(gx, gy, STAG_HEAD_POLY, 0.7225) <= 0.7225) {
      col = [91, 33, 182, 255];
    } else {
      col = [255, 255, 255, 255];
      if (pointInPolygon(gx, gy, NOSE_POLY)) {
        col = [91, 33, 182, 255];
      } else {
        const dEyeL = Math.hypot((gx - 44.8) / 1.6, (gy - 54.7) / 0.9);
        const dEyeR = Math.hypot((gx - 54.2) / 1.6, (gy - 54.7) / 0.9);
        if (dEyeL <= 1.0 || dEyeR <= 1.0) {
          col = [76, 29, 149, 255];
        } else if (distToSegment(gx, gy, 47.9, 67.2, 51.1, 67.2) <= 0.65) {
          col = [91, 33, 182, 255];
        }
      }
    }
  }

  return col;
}

function renderRaagPng(width, height, options = {}) {
  const {
    background = [248, 247, 252, 255],
    maskType = 'full',
    logoScale = 0.84,
    rippleRings = false,
  } = options;

  const minDim = Math.min(width, height);
  const scale = (minDim * logoScale) / 100.0;
  const offsetX = (width - 100.0 * scale) * 0.5;
  const offsetY = (height - 100.0 * scale) * 0.5;

  const rgba = Buffer.alloc(width * height * 4);
  const sub = rippleRings ? 2 : minDim >= 300 ? 2 : 3;
  const invSamples = 1 / (sub * sub);
  const logoMinX = offsetX + 12 * scale - 2;
  const logoMaxX = offsetX + 90 * scale + 2;
  const logoMinY = offsetY + 9 * scale - 2;
  const logoMaxY = offsetY + 90 * scale + 2;
  const cornerR = maskType === 'squircle' ? minDim * 0.24 : maskType === 'circle' ? minDim * 0.5 : 0;
  const rBase = minDim * logoScale;
  const ringTol = minDim * 0.004;
  const ringMults = [0.58, 0.78, 0.98, 1.18];

  for (let py = 0; py < height; py++) {
    const rowInLogoY = py >= logoMinY && py <= logoMaxY;
    for (let px = 0; px < width; px++) {
      const inLogoBox = rowInLogoY && px >= logoMinX && px <= logoMaxX;
      let nearRing = false;
      if (rippleRings && !inLogoBox) {
        const dApprox = Math.hypot(px + 0.5 - width * 0.5, py + 0.5 - height * 0.5);
        for (let r = 0; r < 4; r++) {
          if (Math.abs(dApprox - rBase * ringMults[r]) <= ringTol + 1.5) {
            nearRing = true;
            break;
          }
        }
      }

      if (!inLogoBox && !nearRing) {
        if (maskType === 'full') {
          if (background[3] > 0) {
            const outIdx = (py * width + px) * 4;
            rgba[outIdx] = background[0];
            rgba[outIdx + 1] = background[1];
            rgba[outIdx + 2] = background[2];
            rgba[outIdx + 3] = background[3];
          }
          continue;
        }
        const dxC = Math.abs(px + 0.5 - width * 0.5);
        const dyC = Math.abs(py + 0.5 - height * 0.5);
        const safeInner =
          maskType === 'circle'
            ? dxC * dxC + dyC * dyC < (cornerR - 2) * (cornerR - 2)
            : dxC < width * 0.5 - cornerR && dyC < height * 0.5 - 2;
        if (safeInner) {
          const outIdx = (py * width + px) * 4;
          rgba[outIdx] = background[0];
          rgba[outIdx + 1] = background[1];
          rgba[outIdx + 2] = background[2];
          rgba[outIdx + 3] = background[3];
          continue;
        }
      }

      let accR = 0, accG = 0, accB = 0, accA = 0;
      for (let sy = 0; sy < sub; sy++) {
        const yImg = py + (sy + 0.5) / sub;
        const gy = (yImg - offsetY) / scale;
        for (let sx = 0; sx < sub; sx++) {
          const xImg = px + (sx + 0.5) / sub;
          if (!insideShapeMask(xImg, yImg, width, height, maskType)) continue;

          let bgSample = background;
          if (rippleRings) {
            const dCenter = Math.hypot(xImg - width * 0.5, yImg - height * 0.5);
            for (let r = 0; r < 4; r++) {
              if (Math.abs(dCenter - rBase * ringMults[r]) <= ringTol) {
                bgSample = [221, 214, 254, 255];
                break;
              }
            }
          }

          const gx = (xImg - offsetX) / scale;
          const pxCol = (inLogoBox && gx >= 14 && gx <= 88 && gy >= 10 && gy <= 88)
            ? sampleLogoPixel(gx, gy, bgSample)
            : bgSample;

          const aNorm = pxCol[3] / 255;
          accR += pxCol[0] * aNorm;
          accG += pxCol[1] * aNorm;
          accB += pxCol[2] * aNorm;
          accA += aNorm;
        }
      }

      const outIdx = (py * width + px) * 4;
      const finalA = accA * invSamples;
      if (finalA > 0) {
        rgba[outIdx] = Math.round((accR * invSamples) / finalA);
        rgba[outIdx + 1] = Math.round((accG * invSamples) / finalA);
        rgba[outIdx + 2] = Math.round((accB * invSamples) / finalA);
        rgba[outIdx + 3] = Math.round(finalA * 255);
      }
    }
  }

  return encodePng(width, height, rgba);
}

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeFileEnsure(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function generateAllIcons() {
  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">
  <defs>
    <clipPath id="pClip"><path d="${PLAY_TRIANGLE_PATH}"/></clipPath>
    <linearGradient id="pGrad" x1="18" y1="14" x2="84" y2="62" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#7C3AED"/>
      <stop offset="52%" stop-color="#6D28D9"/>
      <stop offset="100%" stop-color="#5B21B6"/>
    </linearGradient>
    <linearGradient id="wGrad" x1="49.5" y1="12" x2="49.5" y2="44" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#A78BFA"/>
      <stop offset="48%" stop-color="#DDD6FE"/>
      <stop offset="100%" stop-color="#FFFFFF"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="24" fill="#F8F7FC"/>
  <g clip-path="url(#pClip)">
    <rect x="0" y="0" width="100" height="100" fill="url(#pGrad)"/>
    <polygon points="16,10 38,68 14,50" fill="#8B5CF6" opacity="0.55"/>
    <polygon points="15,28 40,92 14,94" fill="#C4B5FD" opacity="0.92"/>
    <polygon points="16,44 31,90 16,90" fill="#DDD6FE" opacity="0.72"/>
    <polygon points="48,74 86,44 88,68 38,90" fill="#8B5CF6" opacity="0.38"/>
    <polygon points="36,88 55,66 72,62 42,92" fill="#A78BFA" opacity="0.48"/>
  </g>
  <path d="M 45.2 61.5 L 53.8 61.5 C 55.2 65.5 57.5 69.5 60.2 73.8 Q 49.5 80 38.8 73.8 C 41.5 69.5 43.8 65.5 45.2 61.5 Z" fill="#DDD6FE" opacity="0.78" clip-path="url(#pClip)"/>
  ${WAVE_BARS.map(([x, y1, y2]) => `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="url(#wGrad)" stroke-width="3.0" stroke-linecap="round"/>`).join('\n  ')}
  <path d="${LEFT_ANTLER_PATH}" fill="#FFFFFF" stroke="#7C3AED" stroke-width="0.65" stroke-linejoin="round"/>
  <g transform="translate(99 0) scale(-1 1)"><path d="${LEFT_ANTLER_PATH}" fill="#EDE9FE" stroke="#8B5CF6" stroke-width="0.65" stroke-linejoin="round"/></g>
  <path d="M 43.2 50.2 Q 36.5 47.2 31.8 48.2 Q 35.2 53.5 41.5 54.4 Z" fill="#FFFFFF" stroke="#5B21B6" stroke-width="0.9"/>
  <path d="M 41.6 51.0 Q 37.2 49.0 34.2 49.6 Q 36.8 52.8 40.8 53.3 Z" fill="#C4B5FD"/>
  <g transform="translate(99 0) scale(-1 1)">
    <path d="M 43.2 50.2 Q 36.5 47.2 31.8 48.2 Q 35.2 53.5 41.5 54.4 Z" fill="#FFFFFF" stroke="#5B21B6" stroke-width="0.9"/>
    <path d="M 41.6 51.0 Q 37.2 49.0 34.2 49.6 Q 36.8 52.8 40.8 53.3 Z" fill="#C4B5FD"/>
  </g>
  <path d="${STAG_HEAD_PATH}" fill="#FFFFFF" stroke="#5B21B6" stroke-width="1.6" stroke-linejoin="round"/>
  <ellipse cx="44.8" cy="54.7" rx="1.6" ry="0.9" transform="rotate(14 44.8 54.7)" fill="#4C1D95"/>
  <ellipse cx="54.2" cy="54.7" rx="1.6" ry="0.9" transform="rotate(-14 54.2 54.7)" fill="#4C1D95"/>
  <path d="M 47.3 63.4 Q 49.5 62.6 51.7 63.4 L 50.7 66.0 Q 49.5 66.7 48.3 66.0 Z" fill="#5B21B6"/>
</svg>
`;
  writeFileEnsure(path.join(publicDir, 'icon.svg'), iconSvg);

  writeFileEnsure(
    path.join(publicDir, 'icon-192.png'),
    renderRaagPng(192, 192, { background: [248, 247, 252, 255], maskType: 'full', logoScale: 0.84 })
  );
  writeFileEnsure(
    path.join(publicDir, 'icon-512.png'),
    renderRaagPng(512, 512, { background: [248, 247, 252, 255], maskType: 'full', logoScale: 0.84 })
  );

  if (fs.existsSync(androidResDir)) {
    writeFileEnsure(
      path.join(androidResDir, 'values/ic_launcher_background.xml'),
      `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F8F7FC</color>\n</resources>\n`
    );

    const adaptiveVectorXml = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:translateX="20"
        android:translateY="20"
        android:scaleX="0.68"
        android:scaleY="0.68">
        <path android:fillColor="#6D28D9" android:pathData="${PLAY_TRIANGLE_PATH}" />
        <path android:fillColor="#C4B5FD" android:pathData="M 18 32 L 40 84 L 28 83.2 Q 18 89 18 78 Z" />
        ${WAVE_BARS.map(([x, y1, y2]) => `<path android:pathData="M ${x} ${y1} L ${x} ${y2}" android:strokeColor="#EDE9FE" android:strokeWidth="3.0" android:strokeLineCap="round" />`).join('\n        ')}
        <path android:fillColor="#FFFFFF" android:pathData="${LEFT_ANTLER_PATH}" />
        <group android:translateX="99" android:scaleX="-1">
            <path android:fillColor="#F3EFFE" android:pathData="${LEFT_ANTLER_PATH}" />
        </group>
        <path android:fillColor="#FFFFFF" android:pathData="${STAG_HEAD_PATH}" />
        <path android:fillColor="#5B21B6" android:pathData="M 47.3 63.4 Q 49.5 62.6 51.7 63.4 L 50.7 66.0 Q 49.5 66.7 48.3 66.0 Z" />
    </group>
</vector>
`;
    writeFileEnsure(
      path.join(androidResDir, 'drawable-v24/ic_launcher_foreground.xml'),
      adaptiveVectorXml
    );

    const mipmapDensities = [
      { dir: 'mipmap-mdpi', launcher: 48, fg: 108 },
      { dir: 'mipmap-hdpi', launcher: 72, fg: 162 },
      { dir: 'mipmap-xhdpi', launcher: 96, fg: 216 },
      { dir: 'mipmap-xxhdpi', launcher: 144, fg: 324 },
      { dir: 'mipmap-xxxhdpi', launcher: 192, fg: 432 },
    ];

    for (const d of mipmapDensities) {
      writeFileEnsure(
        path.join(androidResDir, `${d.dir}/ic_launcher.png`),
        renderRaagPng(d.launcher, d.launcher, {
          background: [248, 247, 252, 255],
          maskType: 'squircle',
          logoScale: 0.84,
        })
      );
      writeFileEnsure(
        path.join(androidResDir, `${d.dir}/ic_launcher_round.png`),
        renderRaagPng(d.launcher, d.launcher, {
          background: [248, 247, 252, 255],
          maskType: 'circle',
          logoScale: 0.78,
        })
      );
      writeFileEnsure(
        path.join(androidResDir, `${d.dir}/ic_launcher_foreground.png`),
        renderRaagPng(d.fg, d.fg, {
          background: [0, 0, 0, 0],
          maskType: 'full',
          logoScale: 0.62,
        })
      );
    }

    const splashTargets = [
      { dir: 'drawable', w: 320, h: 480, logoScale: 0.34 },
      { dir: 'drawable-port-mdpi', w: 320, h: 480, logoScale: 0.34 },
      { dir: 'drawable-port-hdpi', w: 480, h: 800, logoScale: 0.32 },
      { dir: 'drawable-port-xhdpi', w: 640, h: 960, logoScale: 0.30 },
      { dir: 'drawable-port-xxhdpi', w: 720, h: 1280, logoScale: 0.30 },
      { dir: 'drawable-port-xxxhdpi', w: 960, h: 1600, logoScale: 0.28 },
      { dir: 'drawable-land-mdpi', w: 480, h: 320, logoScale: 0.36 },
      { dir: 'drawable-land-hdpi', w: 800, h: 480, logoScale: 0.34 },
      { dir: 'drawable-land-xhdpi', w: 960, h: 640, logoScale: 0.32 },
      { dir: 'drawable-land-xxhdpi', w: 1280, h: 720, logoScale: 0.32 },
      { dir: 'drawable-land-xxxhdpi', w: 1600, h: 960, logoScale: 0.30 },
    ];

    for (const sp of splashTargets) {
      writeFileEnsure(
        path.join(androidResDir, `${sp.dir}/splash.png`),
        renderRaagPng(sp.w, sp.h, {
          background: [248, 247, 252, 255],
          maskType: 'full',
          logoScale: sp.logoScale,
          rippleRings: true,
        })
      );
    }
  }

  console.log('[Icons] Generated crisp Royal Purple Stag Play SVG, PWA PNGs, and Android adaptive/splash assets.');
}

generateAllIcons();
