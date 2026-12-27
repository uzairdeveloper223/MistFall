/**
 * Stage 4 procedural sprite textures (canvas 2D, no external images):
 *   - falling leaf sprite (neutral light tone so per-instance tints set the autumn palette)
 *   - butterfly wing texture, one per species (upper/lower wing pair + dark body column)
 * The blossom petal sprite is reused from vegetation/textures.js.
 */
import * as THREE from 'three/webgpu';
import { makeRng } from '../utils/noise.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Pad transparent texels with `rgb` so mipmaps never fringe dark around alpha-tested edges. */
function padTransparent(ctx, size, rgb) {
  try {
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) { d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; }
    }
    ctx.putImageData(img, 0, 0);
  } catch { /* readback unavailable */ }
}

/**
 * Single falling leaf, stem at the bottom centre, tip at the top. Drawn in near-white
 * warm tones (200–245) so the per-instance tint decides green / gold / amber / russet.
 */
export function bakeFallLeafTexture(seed = 71, size = 96) {
  const rng = makeRng(seed);
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size * 0.5, size * 0.88);
  const L = size * 0.8, Wd = size * 0.56;

  const g = ctx.createLinearGradient(-Wd * 0.5, 0, Wd * 0.5, -L);
  g.addColorStop(0, 'rgb(176,170,150)');
  g.addColorStop(0.45, 'rgb(226,222,206)');
  g.addColorStop(1, 'rgb(244,240,226)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(Wd * 0.62, -L * 0.22, Wd * 0.58, -L * 0.66, 0, -L);
  ctx.bezierCurveTo(-Wd * 0.58, -L * 0.66, -Wd * 0.62, -L * 0.22, 0, 0);
  ctx.closePath();
  ctx.fill();

  // midrib + paired side veins
  ctx.strokeStyle = 'rgba(96,88,66,0.75)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.4, size * 0.018);
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(0, -L * 0.95);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, size * 0.011);
  ctx.strokeStyle = 'rgba(104,96,72,0.55)';
  const veins = 6;
  for (let i = 1; i <= veins; i++) {
    const t = i / (veins + 1);
    const y0 = -L * t;
    const reach = Wd * 0.46 * Math.sin(Math.PI * Math.min(1, t + 0.16));
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, y0);
      ctx.quadraticCurveTo(s * reach * 0.55, y0 - L * 0.05, s * reach, y0 - L * 0.17);
      ctx.stroke();
    }
  }
  // a few dry specks so tinted leaves are never flat
  for (let i = 0; i < 7; i++) {
    const x = (rng() - 0.5) * Wd * 0.7, y = -L * (0.15 + rng() * 0.7);
    ctx.fillStyle = `rgba(120,100,70,${0.12 + rng() * 0.14})`;
    ctx.beginPath(); ctx.arc(x, y, 1 + rng() * 2.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // petiole
  ctx.strokeStyle = 'rgb(150,138,104)';
  ctx.lineWidth = size * 0.035;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.88);
  ctx.lineTo(size * 0.5, size * 0.985);
  ctx.stroke();
  padTransparent(ctx, size, [226, 222, 206]);
  return toTexture(canvas);
}

const rgbCss = (c, a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Butterfly wing sheet: left half = left wings, right half = right wings, centre column =
 * body. Texture coordinates: u = 0.5 is the body, u = 0 / 1 are the wing tips,
 * v = 1 is the head end, v = 0 the tail end. A tiny gutter along u = 0.5 keeps the
 * alpha-tested halves from bleeding into each other under mipmapping.
 */
export function bakeButterflyTexture(palette, seed = 3, size = 128) {
  const rng = makeRng(seed);
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const S = size;
  // (u, v) → canvas px; v runs up the texture, canvas y runs down
  const px = (u, v) => [u * S, (1 - v) * S];

  const traceWing = (pts) => {
    ctx.beginPath();
    pts.forEach(([u, v], i) => {
      const [x, y] = px(u, v);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
  };
  // smooth outlines from control points (quadratic through midpoints)
  const traceSmooth = (pts) => {
    const P = pts.map(([u, v]) => px(u, v));
    ctx.beginPath();
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m0 = mid(P[P.length - 1], P[0]);
    ctx.moveTo(m0[0], m0[1]);
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const m = mid(a, b);
      ctx.quadraticCurveTo(a[0], a[1], m[0], m[1]);
    }
    ctx.closePath();
  };

  const fore = [[0.53, 0.9], [0.62, 0.975], [0.82, 0.955], [0.965, 0.83], [0.975, 0.66], [0.86, 0.52], [0.66, 0.5], [0.53, 0.56]];
  const hind = [[0.53, 0.53], [0.74, 0.52], [0.88, 0.42], [0.9, 0.26], [0.78, 0.085], [0.62, 0.1], [0.54, 0.24], [0.53, 0.36]];

  const drawWing = (pts, isFore, mirrored) => {
    ctx.save();
    if (mirrored) { ctx.translate(S, 0); ctx.scale(-1, 1); }
    traceSmooth(pts);
    // root → tip gradient: deeper hue at the root, lighter toward the tip
    const [rx, ry] = px(0.53, isFore ? 0.72 : 0.3);
    const [tx, ty] = px(isFore ? 0.95 : 0.88, isFore ? 0.8 : 0.22);
    const g = ctx.createLinearGradient(rx, ry, tx, ty);
    g.addColorStop(0, rgbCss(mixRgb(palette.upper, palette.accent, 0.42)));
    g.addColorStop(0.42, rgbCss(palette.upper));
    g.addColorStop(1, rgbCss(isFore ? mixRgb(palette.upper, [1, 1, 0.95], 0.22) : palette.lower));
    ctx.fillStyle = g;
    ctx.fill();

    // clip to the wing for veins, border and spots
    ctx.save();
    traceSmooth(pts);
    ctx.clip();

    // dark border band along the outer rim (stroke the closed outline broadly, clipped)
    traceSmooth(pts);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = rgbCss(palette.accent, 0.96);
    ctx.lineWidth = S * (isFore ? 0.085 : 0.075);
    ctx.stroke();

    // radial veins from the root
    const root = px(0.53, isFore ? 0.68 : 0.32);
    ctx.strokeStyle = rgbCss(mixRgb(palette.accent, palette.upper, 0.25), 0.72);
    ctx.lineWidth = Math.max(1, S * 0.012);
    const nVeins = isFore ? 5 : 4;
    for (let i = 0; i < nVeins; i++) {
      const t = (i + 0.5) / nVeins;
      const [ex, ey] = px(0.56 + t * 0.44, isFore ? 0.55 + t * 0.38 : 0.5 - t * 0.36);
      ctx.beginPath();
      ctx.moveTo(root[0], root[1]);
      ctx.quadraticCurveTo((root[0] + ex) * 0.5, (root[1] + ey) * 0.5 + (isFore ? -S * 0.03 : S * 0.03), ex, ey);
      ctx.stroke();
    }

    // pale spots sprinkled inside the dark border
    const spots = isFore ? 5 : 4;
    for (let i = 0; i < spots; i++) {
      const t = (i + 0.6) / (spots + 0.2);
      const u = 0.53 + t * (isFore ? 0.4 : 0.34);
      const v = isFore ? 0.6 + t * 0.3 : 0.44 - t * 0.32;
      const [x, y] = px(u, v);
      ctx.fillStyle = isFore ? 'rgba(255,250,235,0.92)' : rgbCss(mixRgb(palette.lower, [1, 1, 1], 0.45), 0.9);
      ctx.beginPath();
      ctx.ellipse(x, y, S * 0.02, S * 0.014, rng() * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // soft scale speckle
    for (let i = 0; i < 26; i++) {
      const u = 0.54 + rng() * 0.42, v = 0.08 + rng() * 0.86;
      const [x, y] = px(u, v);
      ctx.fillStyle = `rgba(255,255,255,${0.04 + rng() * 0.08})`;
      ctx.fillRect(x, y, S * 0.012, S * 0.012);
    }
    ctx.restore();
    ctx.restore();
  };

  for (const mirrored of [false, true]) {
    drawWing(fore, true, mirrored);
    drawWing(hind, false, mirrored);
  }

  // body column (only texels near u = 0.5 are sampled by the body quad)
  const bw = S * 0.062;
  const bg = ctx.createLinearGradient(0, 0, 0, S);
  bg.addColorStop(0, rgbCss(mixRgb(palette.accent, [0.2, 0.16, 0.13], 0.5)));
  bg.addColorStop(0.5, rgbCss(mixRgb(palette.accent, [0.08, 0.07, 0.06], 0.4)));
  bg.addColorStop(1, rgbCss(palette.accent));
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(S * 0.5, S * 0.52, bw * 0.55, S * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgbCss(mixRgb(palette.accent, [0, 0, 0], 0.35));
  ctx.beginPath(); ctx.arc(S * 0.5, S * 0.115, bw * 0.62, 0, Math.PI * 2); ctx.fill(); // head
  // antennae
  ctx.strokeStyle = rgbCss(palette.accent, 0.9);
  ctx.lineWidth = Math.max(1, S * 0.008);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(S * 0.5, S * 0.1);
    ctx.quadraticCurveTo(S * 0.5 + s * S * 0.035, S * 0.03, S * 0.5 + s * S * 0.07, S * 0.012);
    ctx.stroke();
  }

  padTransparent(ctx, size, [Math.round(palette.upper[0] * 200), Math.round(palette.upper[1] * 200), Math.round(palette.upper[2] * 200)]);
  return toTexture(canvas);
}
