/**
 * Procedural textures for vegetation (no external images):
 *   - 2×2 leaf atlas: 0 broadleaf spray, 1 conifer needle spray, 2 birch spray, 3 blossom cluster
 *   - tileable bark colour/roughness strip
 *   - cupped petal sprite for ground flowers and lily blossoms
 */
import * as THREE from 'three/webgpu';
import { makeRng } from '../utils/noise.js';
import { CONFIG } from '../config.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(canvas, { srgb = true, wrap = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/* ---------------------------------------------------------------- leaf drawing */

function leafPath(ctx, len, wid) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(wid * 0.62, len * 0.2, wid * 0.58, len * 0.62, 0, len);
  ctx.bezierCurveTo(-wid * 0.58, len * 0.62, -wid * 0.62, len * 0.2, 0, 0);
  ctx.closePath();
}

/** A single shaded leaf drawn from its base (0,0) along +Y. */
function drawLeaf(ctx, rng, len, wid, hue, sat, light, lobes = 0) {
  ctx.save();
  const g = ctx.createLinearGradient(-wid * 0.5, 0, wid * 0.5, len);
  g.addColorStop(0, `hsl(${hue - 6}, ${sat}%, ${Math.max(12, light - 14)}%)`);
  g.addColorStop(0.5, `hsl(${hue}, ${sat}%, ${light}%)`);
  g.addColorStop(1, `hsl(${hue + 8}, ${sat - 6}%, ${light + 8}%)`);
  ctx.fillStyle = g;
  leafPath(ctx, len, wid);
  ctx.fill();

  // side lobes (oak-like broadleaf) as soft overlaps near the widest part
  for (let i = 0; i < lobes; i++) {
    const t = 0.22 + (i / Math.max(1, lobes - 1)) * 0.5;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * wid * 0.2, len * t);
      ctx.rotate(s * (0.95 + rng() * 0.25));
      ctx.fillStyle = `hsla(${hue}, ${sat}%, ${light + (i % 2 ? 3 : -3)}%, 0.92)`;
      leafPath(ctx, len * 0.34, wid * 0.55);
      ctx.fill();
      ctx.restore();
    }
  }

  // midrib + veins
  ctx.strokeStyle = `hsla(${hue - 14}, ${sat + 6}%, ${light + 22}%, 0.55)`;
  ctx.lineWidth = Math.max(1, wid * 0.035);
  ctx.beginPath();
  ctx.moveTo(0, len * 0.02);
  ctx.lineTo(0, len * 0.96);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.7, wid * 0.02);
  ctx.strokeStyle = `hsla(${hue - 10}, ${sat}%, ${light + 16}%, 0.38)`;
  for (let i = 1; i <= 5; i++) {
    const y = len * (0.14 + i * 0.13);
    const w = wid * 0.36 * Math.sin((i / 6) * Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, y); ctx.lineTo(w, y - len * 0.1);
    ctx.moveTo(0, y); ctx.lineTo(-w, y - len * 0.1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBroadleafSpray(ctx, rng) {
  ctx.save();
  ctx.translate(128, 236);
  // twig
  ctx.strokeStyle = 'rgb(96, 74, 52)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.quadraticCurveTo(-8, -70, 6, -150);
  ctx.stroke();
  ctx.lineWidth = 4.5;
  const twigs = [
    [0, -36, -44, -78], [0, -52, 46, -92], [2, -92, -38, -128], [2, -104, 40, -144], [6, -146, 2, -186],
  ];
  for (const [x0, y0, x1, y1] of twigs) {
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2 + 8, (y0 + y1) / 2 + 6, x1, y1); ctx.stroke();
  }
  ctx.restore();

  const leaves = [
    [-40, 166, -1.05, 86, 50], [40, 152, 1.02, 82, 48], [-34, 108, -0.7, 90, 54], [38, 92, 0.72, 88, 52],
    [-2, 70, 0.05, 96, 56], [42, 24, 0.62, 78, 46], [-2, 46, 0.0, 92, 54],
  ];
  for (const [x, y, rot, len, wid] of leaves) {
    ctx.save();
    ctx.translate(128 + x, y);
    ctx.rotate(rot);
    drawLeaf(ctx, rng, len, wid, 86 + rng() * 18, 46 + rng() * 10, 34 + rng() * 9, 3);
    ctx.restore();
  }
}

function drawConiferSpray(ctx, rng) {
  // dense fir spray: a fan of twigs packed with forward-swept needles, filling the cell
  ctx.save();
  ctx.translate(128, 246);
  const branches = [
    [0, 0, 0, -234, 8], [0, -26, -84, -174, 6.5], [0, -32, 84, -168, 6.5],
    [0, -88, -66, -208, 5.5], [0, -96, 68, -204, 5.5],
    [0, -146, -42, -220, 4.5], [0, -152, 44, -218, 4.5],
  ];
  ctx.lineCap = 'round';
  for (const [x0, y0, x1, y1, w0] of branches) {
    ctx.strokeStyle = 'rgb(72, 54, 36)';
    ctx.lineWidth = w0;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    const len = Math.hypot(x1 - x0, y1 - y0);
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    const baseAng = Math.atan2(dy, dx);
    const n = Math.floor(len / 2.5);
    for (let i = 2; i < n; i++) {
      const t = i / n;
      const px = x0 + dx * len * t, py = y0 + dy * len * t;
      const env = Math.pow(Math.sin(Math.min(1, t * 1.05) * Math.PI), 0.5);
      for (const side of [-1, 1]) {
        if (rng() < 0.06) continue;
        const nl = (14 + 12 * env) * (0.78 + rng() * 0.45) + 4;
        const ang = baseAng + side * (0.8 + rng() * 0.34) - 0.14;
        ctx.strokeStyle = `hsl(${112 + rng() * 24}, ${40 + rng() * 14}%, ${23 + rng() * 14 + env * 8}%)`;
        ctx.lineWidth = 2.8 + rng() * 1.8;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(ang) * nl, py + Math.sin(ang) * nl);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawBirchSpray(ctx, rng) {
  ctx.save();
  ctx.translate(128, 240);
  ctx.strokeStyle = 'rgb(88, 70, 52)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 6); ctx.quadraticCurveTo(-6, -80, 4, -164); ctx.stroke();
  ctx.lineWidth = 3;
  for (const [y, dx, dy] of [[-20, -44, -44], [-34, 46, -40], [-70, -40, -48], [-86, 42, -46], [-120, -30, -44], [-130, 34, -44]]) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(dx, y + dy); ctx.stroke();
  }
  ctx.restore();
  const leaves = [
    [84, 196, -2.25, 62, 44], [172, 200, 2.2, 60, 42], [80, 166, -1.95, 58, 42], [176, 164, 1.9, 58, 42],
    [82, 120, -1.85, 60, 44], [174, 112, 1.8, 60, 42], [92, 84, -1.6, 58, 42], [164, 76, 1.5, 56, 40],
    [126, 36, 0.08, 66, 48], [122, 96, -0.25, 56, 40],
  ];
  for (const [x, y, rot, len, wid] of leaves) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    drawLeaf(ctx, rng, len, wid, 76 + rng() * 16, 52 + rng() * 12, 44 + rng() * 10, 0);
    ctx.restore();
  }
}

function drawBlossomCluster(ctx, rng) {
  ctx.save();
  ctx.translate(128, 240);
  ctx.strokeStyle = 'rgb(82, 58, 48)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 8); ctx.quadraticCurveTo(10, -70, -6, -140); ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(4, -44); ctx.lineTo(-52, -84); ctx.moveTo(4, -74); ctx.lineTo(56, -104); ctx.stroke();
  ctx.restore();

  // two small green leaves first (under the flowers)
  for (const [x, y, rot, len, wid] of [[176, 214, 1.35, 58, 34], [80, 206, -1.5, 54, 32], [128, 230, 0.1, 46, 28]]) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot);
    drawLeaf(ctx, rng, len, wid, 92 + rng() * 14, 44, 32, 0);
    ctx.restore();
  }

  const blooms = [[72, 150, 50], [178, 128, 56], [122, 66, 62], [64, 74, 38], [186, 196, 40]];
  for (const [cx, cy, size] of blooms) {
    const rot0 = rng() * Math.PI * 2;
    const petals = 5;
    for (let i = 0; i < petals; i++) {
      const a = rot0 + (i / petals) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      const g = ctx.createRadialGradient(0, size * 0.25, 2, 0, size * 0.35, size * 0.62);
      g.addColorStop(0, 'rgb(255, 236, 240)');
      g.addColorStop(0.55, 'rgb(252, 196, 212)');
      g.addColorStop(1, 'rgb(236, 150, 178)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(size * 0.42, size * 0.12, size * 0.5, size * 0.52, 0, size * 0.62);
      ctx.bezierCurveTo(-size * 0.5, size * 0.52, -size * 0.42, size * 0.12, 0, 0);
      ctx.closePath();
      ctx.fill();
      // notch at the petal tip
      ctx.fillStyle = 'rgba(240, 120, 150, 0.5)';
      ctx.beginPath();
      ctx.ellipse(0, size * 0.58, size * 0.06, size * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // stamens
    ctx.fillStyle = 'rgb(246, 196, 92)';
    for (let i = 0; i < 9; i++) {
      const a = rng() * Math.PI * 2, r = rng() * size * 0.12;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgb(214, 120, 120)';
    ctx.beginPath(); ctx.arc(cx, cy, size * 0.08, 0, Math.PI * 2); ctx.fill();
  }
  // buds
  for (const [bx, by] of [[96, 104], [156, 168], [58, 118]]) {
    ctx.fillStyle = 'rgb(232, 132, 164)';
    ctx.beginPath(); ctx.ellipse(bx, by, 7, 10, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgb(112, 132, 70)';
    ctx.beginPath(); ctx.ellipse(bx - 2, by + 9, 6, 4, 0.4, 0, Math.PI * 2); ctx.fill();
  }
}

export function bakeLeafAtlas(seed = 7) {
  const rng = makeRng(seed);
  const canvas = makeCanvas(512, 512);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const cells = [
    [drawBroadleafSpray, 0, 0], [drawConiferSpray, 256, 0],
    [drawBirchSpray, 0, 256], [drawBlossomCluster, 256, 256],
  ];
  for (const [fn, ox, oy] of cells) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.beginPath(); ctx.rect(0, 0, 256, 256); ctx.clip();
    fn(ctx, rng);
    ctx.restore();
  }
  // Pad transparent texels with neighbour colour so mipmaps never pull in black.
  try {
    const img = ctx.getImageData(0, 0, 512, 512);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) { d[i] = 70; d[i + 1] = 96; d[i + 2] = 52; }
    }
    ctx.putImageData(img, 0, 0);
  } catch { /* canvas readback not available: fine */ }
  return toTexture(canvas, { srgb: true });
}

/* ---------------------------------------------------------------- bark */

export function bakeBarkTexture(seed = 11) {
  const rng = makeRng(seed);
  const W = 256, H = 256;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgb(146, 128, 112)';
  ctx.fillRect(0, 0, W, H);
  // vertical furrows that wrap around the tile
  for (let i = 0; i < 90; i++) {
    const x = rng() * W, y = rng() * H, len = 40 + rng() * 150, w = 1.5 + rng() * 4.5;
    const dark = rng() < 0.62;
    const c = dark ? `rgba(52, 40, 32, ${0.25 + rng() * 0.4})` : `rgba(214, 198, 176, ${0.12 + rng() * 0.22})`;
    for (const off of [-W, 0, W]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + off, y);
      ctx.bezierCurveTo(x + off + (rng() - 0.5) * 12, y + len * 0.33, x + off + (rng() - 0.5) * 12, y + len * 0.66, x + off + (rng() - 0.5) * 8, y + len);
      ctx.stroke();
    }
  }
  // horizontal cracks + lenticels
  for (let i = 0; i < 40; i++) {
    const x = rng() * W, y = rng() * H, l = 6 + rng() * 22;
    ctx.fillStyle = `rgba(46, 36, 28, ${0.25 + rng() * 0.3})`;
    ctx.fillRect(x, y, l, 1.5 + rng() * 1.5);
  }
  return toTexture(canvas, { srgb: true, wrap: true });
}

/* ---------------------------------------------------------------- petals */

export function bakePetalTexture(seed = 19) {
  const rng = makeRng(seed);
  const size = 128;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  // five-petal blossom seen from above; neutral white so it can be tinted per species
  ctx.save();
  ctx.translate(size / 2, size / 2);
  const rot0 = rng() * 6.28;
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate(rot0 + (i / 5) * Math.PI * 2);
    const g = ctx.createLinearGradient(0, 0, 0, 54);
    g.addColorStop(0, 'rgba(255,255,255,0.98)');
    g.addColorStop(0.7, 'rgba(244,240,236,0.96)');
    g.addColorStop(1, 'rgba(226,214,212,0.92)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -2);
    ctx.bezierCurveTo(22, 4, 26, 34, 2, 52);
    ctx.quadraticCurveTo(0, 55, -2, 52);
    ctx.bezierCurveTo(-26, 34, -22, 4, 0, -2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = 'rgb(250, 206, 92)';
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgb(206, 132, 62)';
  ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Keep the background transparent so alphaTest cuts the petal card cleanly; pad the
  // transparent texels with a warm petal colour so mipmaps don't fringe dark.
  try {
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 8) { d[i] = 244; d[i + 1] = 228; d[i + 2] = 226; }
    }
    ctx.putImageData(img, 0, 0);
  } catch { /* readback unavailable */ }
  return toTexture(canvas, { srgb: true });
}

export function bakeGroundLeafTexture(seed = 23) {
  // simple leaf-shaped card for fern fronds and ground foliage
  const rng = makeRng(seed);
  const size = 128;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgb(70, 100, 48)';
  ctx.fillRect(0, 0, size, size);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size - 6);
  ctx.strokeStyle = 'rgb(78, 98, 44)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -size + 12); ctx.stroke();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const t = 0.1 + (i / (n - 1)) * 0.86;
    const len = 54 * Math.sin(Math.min(1, t * 1.12) * Math.PI) + 8;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(0, -t * (size - 14));
      ctx.rotate(s * (0.95 - t * 0.35));
      ctx.fillStyle = `hsl(${92 + rng() * 16}, ${44 + rng() * 12}%, ${30 + rng() * 12}%)`;
      leafPath(ctx, len, 17);
      ctx.fill();
      ctx.strokeStyle = 'rgba(160, 190, 110, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, len - 4); ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
  return toTexture(canvas, { srgb: true });
}
