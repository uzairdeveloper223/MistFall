/**
 * Rock + ground material: one TSL node graph shared by terrain, hero cliff and boulders.
 *
 *   - near layer: triplanar albedo / normal / ORMH with unrolled parallax occlusion
 *     (one shared view march per projection axis, all channels sampled at the hit UV)
 *   - macro layer: second triplanar sample at ~1/4.5 frequency to break tile repetition
 *   - whiteout normal blending in world space (pbr-scans-projection-and-ranges)
 *   - world-space bedding tint, moss on up-facing surfaces and lowland patches,
 *     damp earth on the valley floor and a glossy wet band around the waterline
 *
 * Guidance applied from:
 *   .agents/skills/threejs-procedural-materials (whiteout triplanar, multi-scale,
 *     physical albedo/roughness ranges, causal wetness/moss coupling)
 *   .agents/skills/threejs-parallax-occlusion-mapping (single marched UV per axis)
 *   .agents/skills/threejs-terrain-and-landscapes (slope/elevation material masks)
 */
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, vec2, vec3, color, float, texture,
  positionWorld, normalWorldGeometry, cameraPosition, cameraViewMatrix, transformNormalByViewMatrix,
  mix, clamp, abs, pow, max, normalize, smoothstep, dot, step, sin,
  mx_noise_float, mx_fractal_noise_float,
} from 'three/tsl';
import { CONFIG } from '../config.js';

const R = CONFIG.rock;

/** Portable "1 at lo, 0 at hi" falloff (avoids reversed-edge smoothstep). */
const falloff = (lo, hi, x) => float(1.0).sub(smoothstep(lo, hi, x));

/* Tangents of the top-down projection rotated about Y by groundUvRotation, so the
 * sedimentary beds do not run as parallel rows across the valley floor. */
const GROUND_C = Math.cos(R.groundUvRotation);
const GROUND_S = Math.sin(R.groundUvRotation);

/** Steep parallax + one linear refinement step, unrolled for the TSL builder. */
function makePom(heightMap, steps) {
  return Fn(([uvIn, ray]) => {
    const layer = 1 / steps;
    const delta = ray.mul(layer);
    const curUV = uvIn.toVar();
    const prevUV = uvIn.toVar();
    const curH = texture(heightMap, curUV).b.toVar();
    const curDepth = float(0).toVar();

    for (let i = 0; i < steps; i++) {
      const take = step(curDepth, curH);
      const nextUV = curUV.sub(delta.mul(take)).toVar();
      const nextH = texture(heightMap, nextUV).b;
      prevUV.assign(mix(prevUV, curUV, take));
      curUV.assign(nextUV);
      curH.assign(nextH);
      curDepth.assign(curDepth.add(layer));
    }

    const beforeH = texture(heightMap, prevUV).b;
    const afterDepth = curH.sub(curDepth);
    const beforeDepth = beforeH.sub(curDepth.sub(layer));
    const weight = clamp(afterDepth.div(afterDepth.sub(beforeDepth).add(1e-5)), 0.0, 1.0);
    return mix(curUV, prevUV, weight);
  });
}

export function createRockMaterial(maps, weather = null) {
  const material = new MeshStandardNodeMaterial();
  material.name = 'MistFallRock';

  const p = positionWorld;
  const nGeo = normalize(normalWorldGeometry);
  const V = normalize(cameraPosition.sub(p));

  /* ---------- triplanar weights: sharpness 6 keeps moss/rock blends crisp on ledges ---------- */
  const wRaw = pow(abs(nGeo), vec3(6.0));
  const w = wRaw.div(wRaw.x.add(wRaw.y).add(wRaw.z));

  const S = R.triplanarScale;   // near: ~1 tile per 6 m
  const SM = R.macroScale;      // macro: ~1 tile per 28 m
  const nStr = R.normalStrength;

  // projection frames per axis: (tangent U, bitangent V, outward normal)
  const TX = vec3(0, 0, 1), BX = vec3(0, 1, 0), NX = vec3(1, 0, 0);
  const TY = vec3(GROUND_C, 0, GROUND_S), BY = vec3(-GROUND_S, 0, GROUND_C), NY = vec3(0, 1, 0);
  const TZ = vec3(1, 0, 0), BZ = vec3(0, 1, 0), NZ = vec3(0, 0, 1);

  const uvX = vec2(p.z, p.y).mul(S);
  const uvY = vec2(dot(p, TY), dot(p, BY)).mul(S);
  const uvZ = vec2(p.x, p.y).mul(S);
  const uvXM = vec2(p.z, p.y).mul(SM);
  const uvYM = vec2(dot(p, TY), dot(p, BY)).mul(SM);
  const uvZM = vec2(p.x, p.y).mul(SM);

  /* ---------- near layer: parallax occlusion, one march per projection axis ---------- */
  const pomUV = makePom(maps.ormh, R.pom.steps);
  const pomDepth = R.pom.depth;
  const minZ = R.pom.minViewZ;

  const sampleNear = (uvRaw, T, B, N) => {
    // hidden surfaces carry an outward-facing projection normal
    const vT = dot(V, T), vB = dot(V, B), vN = dot(V, N);
    const ray = vec2(vT, vB).div(max(abs(vN), minZ)).mul(pomDepth);
    const uv = pomUV(uvRaw, ray);

    const a = texture(maps.albedo, uv).rgb;
    const o = texture(maps.ormh, uv);
    const tn = texture(maps.normal, uv).xyz.mul(2.0).sub(1.0);
    return { a, ao: o.x, rough: o.y, height: o.z, tn };
  };

  const sX = sampleNear(uvX, TX, BX, NX);
  const sY = sampleNear(uvY, TY, BY, NY);
  const sZ = sampleNear(uvZ, TZ, BZ, NZ);

  const nearCol = sX.a.mul(w.x).add(sY.a.mul(w.y)).add(sZ.a.mul(w.z));
  const nearAO = sX.ao.mul(w.x).add(sY.ao.mul(w.y)).add(sZ.ao.mul(w.z));
  const nearRough = sX.rough.mul(w.x).add(sY.rough.mul(w.y)).add(sZ.rough.mul(w.z));
  const nearHeight = sX.height.mul(w.x).add(sY.height.mul(w.y)).add(sZ.height.mul(w.z));

  /* ---------- macro layer: plain triplanar sample for large-scale breakup ---------- */
  const macroCol = texture(maps.albedo, uvXM).rgb.mul(w.x)
    .add(texture(maps.albedo, uvYM).rgb.mul(w.y))
    .add(texture(maps.albedo, uvZM).rgb.mul(w.z));
  const macroAO = texture(maps.ormh, uvXM).x.mul(w.x)
    .add(texture(maps.ormh, uvYM).x.mul(w.y))
    .add(texture(maps.ormh, uvZM).x.mul(w.z));
  const macroRough = texture(maps.ormh, uvXM).y.mul(w.x)
    .add(texture(maps.ormh, uvYM).y.mul(w.y))
    .add(texture(maps.ormh, uvZM).y.mul(w.z));
  const txM = texture(maps.normal, uvXM).xyz.mul(2.0).sub(1.0);
  const tyM = texture(maps.normal, uvYM).xyz.mul(2.0).sub(1.0);
  const tzM = texture(maps.normal, uvZM).xyz.mul(2.0).sub(1.0);

  /* ---------- whiteout normal blending (world space, shared by both layers) ----------
   * Each projection rebuilds a world normal in its own tangent frame:
   *   T·(tn.x·s + nGeo·T) + B·(tn.y·s + nGeo·B) + N·(|tn.z|·nGeo·N)
   * so the rotated ground frame and all three axes stay consistent. */
  const axisNormal = (tn, T, B, N, s) => T
    .mul(tn.x.mul(s).add(dot(nGeo, T)))
    .add(B.mul(tn.y.mul(s).add(dot(nGeo, B))))
    .add(N.mul(abs(tn.z).mul(dot(nGeo, N))));

  const whiteout = (tx, ty, tz, s) => {
    const nx = axisNormal(tx, TX, BX, NX, s);
    const ny = axisNormal(ty, TY, BY, NY, s);
    const nz = axisNormal(tz, TZ, BZ, NZ, s);
    return normalize(nx.mul(w.x).add(ny.mul(w.y)).add(nz.mul(w.z)));
  };
  const nNear = whiteout(sX.tn, sY.tn, sZ.tn, nStr);
  const nMacro = whiteout(txM, tyM, tzM, float(nStr).mul(0.85));
  const nRock = normalize(nNear.add(nMacro.mul(R.macroNormalMix)));

  /* ---------- rock albedo: physical range, restrained strata + mineral drift ---------- */
  const rockAlbedo = nearCol.mul(0.82).add(macroCol.mul(0.26));
  const bedding = sin(p.y.mul(R.strata.frequency).add(mx_noise_float(p.mul(0.22)).mul(3.4)));
  const beddingTint = vec3(
    float(1.0).add(bedding.mul(R.strata.strength).mul(0.5)),
    float(1.0).add(bedding.mul(R.strata.strength).mul(0.18)),
    float(1.0).sub(bedding.mul(R.strata.strength).mul(0.34)),
  );
  const toneDrift = mx_fractal_noise_float(p.mul(0.12), 3).mul(0.13).add(1.0);
  const fineGrain = mx_noise_float(p.mul(4.2));
  const baseCol = rockAlbedo
    .mul(beddingTint)
    .mul(toneDrift)
    .mul(float(1.0).add(fineGrain.mul(0.055)))
    .mul(float(1.0).add(nearHeight.sub(0.5).mul(0.3)));

  /* ---------- identity fields: moss, damp earth, wet band ---------- */
  const mossNoise = clamp(mx_fractal_noise_float(p.mul(vec3(0.19, 0.12, 0.19)), 3).mul(0.5).add(0.5), 0.0, 1.0);
  const microMoss = clamp(mx_noise_float(p.mul(2.3)).mul(0.5).add(0.5), 0.0, 1.0);

  const flat = smoothstep(0.5, 0.9, nGeo.y);
  const lowland = falloff(1.0, 7.5, p.y);                 // 1 at pond level → 0 above ~7.5 m
  const topness = smoothstep(0.3, 0.78, nGeo.y.add(mossNoise.sub(0.5).mul(0.45)));
  const patch = smoothstep(0.44, 0.62, mossNoise.add(microMoss.mul(0.14)));
  const mossAmount = clamp(
    topness.mul(patch.mul(0.88).add(lowland.mul(0.36))).mul(R.moss.amount),
    0.0, 0.95,
  );

  // valley-floor earth between moss patches (flat, low ground only)
  const soilCol = mix(color(0x4b3b25), color(0x6a5638), microMoss).mul(toneDrift);
  const earthMask = clamp(flat.mul(lowland).mul(0.95).sub(mossAmount.mul(0.1)), 0.0, 0.92);

  // moss colour: dark damp green → mid moss → dry ochre-green on exposed patches
  const mossCol = mix(color(R.moss.colorDark), color(R.moss.colorMid), microMoss)
    .mul(mix(float(1.0), float(0.62), smoothstep(0.6, 0.92, mossNoise)))
    .mul(microMoss.mul(0.34).add(0.8));

  let col = mix(baseCol, soilCol, earthMask);
  col = mix(col, mossCol, mossAmount);

  const wet = falloff(R.wet.fullHeight, R.wet.startHeight, p.y.add(mx_noise_float(p.mul(0.6)).mul(0.22)));
  const wetTint = vec3(R.wet.tint[0], R.wet.tint[1], R.wet.tint[2]);
  col = mix(col, col.mul(wetTint).add(vec3(0.004, 0.006, 0.006)), wet.mul(0.9));

  // rain wetness (Stage 4 weather envelope): the whole surface darkens as it soaks
  const rainSoak = weather ? weather.uWetness.mul(CONFIG.weather.wet.amount) : float(0);
  const rainTint = vec3(CONFIG.weather.wet.tint[0], CONFIG.weather.wet.tint[1], CONFIG.weather.wet.tint[2]);
  col = mix(col, col.mul(rainTint), rainSoak);

  /* ---------- roughness / AO / normal coupling ---------- */
  const rockRough = nearRough.mul(0.78).add(macroRough.mul(0.22)).add(fineGrain.mul(0.035)).add(nearHeight.sub(0.5).mul(0.1));
  let rough = mix(rockRough, float(0.95), earthMask);
  rough = mix(rough, float(R.moss.roughness), mossAmount.mul(0.85));
  rough = mix(rough, float(R.wet.roughness), wet.mul(0.9));
  rough = mix(rough, float(CONFIG.weather.wet.roughness), rainSoak.mul(0.9));

  const ao = clamp(
    nearAO.mul(macroAO.mul(0.5).add(0.5)).mul(mix(float(1.0), float(0.82), mossAmount)),
    0.3, 1.0,
  );

  const softMask = clamp(mossAmount.mul(0.55).add(earthMask.mul(0.45)).add(wet.mul(0.22)), 0.0, 0.82);
  const nFinal = normalize(mix(nRock, nGeo, softMask));

  material.colorNode = col;
  material.roughnessNode = clamp(rough, 0.14, 1.0);
  material.metalnessNode = float(0.0);
  material.aoNode = ao;
  // nFinal is already world space, so only the view rotation is applied here
  // (transformNormalToView would apply the model normal matrix a second time,
  // which breaks every rotated / non-uniformly scaled mesh such as boulders).
  material.normalNode = transformNormalByViewMatrix(nFinal, cameraViewMatrix);

  return material;
}
