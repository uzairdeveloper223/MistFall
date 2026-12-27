/**
 * Stage 5 — visible golden-hour / lake-evening sky in TSL.
 *
 * One analytic radiance function serves both the visible backdrop (backgroundNode)
 * and the water reflection, so the pond mirrors the same warm horizon and drifting
 * clouds the viewer sees. Lighting still comes from the calibrated HDRI probe
 * (sun.js / sky.js); this module only owns what the camera sees.
 *
 * Layers, back to front:
 *   1. elevation gradient, warm toward the sun azimuth and cool periwinkle away
 *   2. Belt of Venus — soft rose band above the horizon on the anti-solar side
 *   3. sun aureole + disc (HDR, drives the bloom threshold)
 *   4. high stretched cirrus streaks drifting slowly with the wind
 *   5. soft cumulus bank, lit warm on sun-facing slopes, lavender in shade
 *   6. glowing low haze that melts the horizon into the valley fog
 */
import {
  Fn, vec2, vec3, color, float, mix, smoothstep, pow, max, min, abs, dot, normalize, clamp, exp, sin, floor, fract,
  mx_fractal_noise_float, uniform,
} from 'three/tsl';
import { CONFIG } from '../config.js';

const G = CONFIG.sky.golden;
const C = G.clouds;
const N = CONFIG.sky.night || {};

const v3 = (a) => vec3(a[0], a[1], a[2]);

/**
 * @param {{sunDir: {x:number,y:number,z:number}, time: import('three/tsl').UniformNode<number>,
 *          night?: import('three/tsl').UniformNode<number>}} opts
 * @returns {{ radiance: Function, uniforms: object }} `radiance(dirNode)` → vec3 scene-referred sky colour
 *   `night` blends the same model toward the moonlit sky (stars, moon, dim clouds); 0 = golden hour, 1 = night.
 */
export function createGoldenSky({ sunDir, time, night = uniform(0) }) {
  const sun = normalize(vec3(sunDir.x, sunDir.y, sunDir.z));
  const flatS = normalize(vec3(sun.x, 0.0, sun.z));

  // night palette (Stage 6 day–night slider)
  const nk = {
    intensity: N.intensity ?? 1.0,
    zenith: color(N.zenithColor ?? 0x050a1c),
    horizon: color(N.horizonColor ?? 0x16224a),
    glow: color(N.glowColor ?? 0x5a3a5c),
    gradientHeight: N.gradientHeight ?? 0.55,
    starScale: N.starScale ?? 34.0,
    starThreshold: N.starThreshold ?? 0.86,
    starIntensity: N.starIntensity ?? 0.9,
    moonCol: color(N.moonColor ?? 0xbcd0ff),
    moonIntensity: N.moonIntensity ?? 2.6,
    moonGlow: N.moonGlow ?? 0.55,
    cloudShade: v3(N.cloudShade ?? [0.05, 0.07, 0.14]),
    cloudLit: v3(N.cloudLit ?? [0.26, 0.31, 0.5]),
    cirrusShade: v3(N.cirrusShade ?? [0.07, 0.09, 0.16]),
    cirrusLit: v3(N.cirrusLit ?? [0.3, 0.34, 0.52]),
    hazeAway: color(N.hazeAway ?? 0x1c2748),
    hazeGlow: color(N.hazeGlow ?? 0x4a3b5e),
    below: color(N.belowColor ?? 0x0c1122),
  };

  const zenith = color(G.zenithColor);
  const midAway = color(G.midAwayColor);
  const midSun = color(G.midSunColor);
  const horizAway = color(G.horizonAwayColor);
  const horizSun = color(G.horizonSunColor);
  const beltCol = color(G.beltColor);
  const sunCol = color(G.sunColor);
  const discCol = color(G.discColor);
  const hazeAway = color(G.hazeAwayColor);
  const hazeSun = color(G.hazeSunColor);
  const belowCol = color(G.belowColor);

  // cloud palette as linear uniforms/constants
  const cirAway = v3(C.cirrusColorAway);
  const cirSun = v3(C.cirrusColorSun);
  const shadeAway = v3(C.shadeAway);
  const shadeSun = v3(C.shadeSun);
  const litAway = v3(C.litAway);
  const litSun = v3(C.litSun);

  const radiance = Fn(([dIn]) => {
    const d = normalize(dIn);
    const y = d.y;
    const t = clamp(y, 0.0, 1.0);

    // azimuth relationship to the sun (0 = opposite, 1 = directly toward)
    const flatD = normalize(vec3(d.x, 0.0, d.z).add(vec3(1e-5, 0.0, 0.0)));
    const az = clamp(dot(flatD, flatS).mul(0.5).add(0.5), 0.0, 1.0);
    const toward = pow(az, G.towardPow);
    const sunDot = max(dot(d, sun), 0.0);

    /* 1 — elevation gradient */
    const horizonCol = mix(horizAway, horizSun, toward);
    const midCol = mix(midAway, midSun, toward.mul(0.8));
    let col = mix(horizonCol, midCol, smoothstep(0.0, G.midHeight, t));
    col = mix(col, mix(midCol, zenith, float(0.75)), smoothstep(G.midHeight * 0.55, G.midHeight * 1.9, t));
    col = mix(col, zenith, smoothstep(G.midHeight * 1.2, G.zenithHeight, t));

    /* 2 — Belt of Venus: rose band hugging the horizon away from the sun */
    const beltOff = t.sub(G.beltCenter).div(G.beltWidth);
    const belt = exp(beltOff.mul(beltOff).negate()).mul(float(1.0).sub(toward.mul(0.72))).mul(G.beltStrength);
    col = col.add(beltCol.mul(belt));

    /* 3 — soft aureole (clouds are composited next, then the tight sun glow and
     *     disc are added on top so the sun still blooms through thin cloud) */
    const wideAureole = pow(sunDot, G.aureolePow).mul(G.aureoleStrength);
    col = col.add(sunCol.mul(wideAureole));

    /* 3b — night sky: deep blue gradient, an ember of afterglow toward the sun
     * azimuth and a procedural star field on the dome (faded near the horizon) */
    const nkHorizon = mix(nk.horizon, nk.glow, toward.mul(toward));
    const nkBase = mix(nkHorizon, nk.zenith, smoothstep(0.0, nk.gradientHeight, t));
    const starY = max(y, 0.06);
    const sp = vec2(d.x.div(starY), d.z.div(starY)).mul(nk.starScale);
    const sCell = floor(sp);
    const sF = fract(sp).sub(0.5);
    const sH1 = fract(sin(dot(sCell, vec2(127.1, 311.7))).mul(43758.5453));
    const sH2 = fract(sin(dot(sCell, vec2(269.5, 183.3))).mul(43758.5453));
    const sCore = smoothstep(0.2, 0.02, sF.length());
    const sPresent = smoothstep(nk.starThreshold, nk.starThreshold + 0.05, sH1);
    const sTwinkle = float(0.62).add(sin(time.mul(1.6).add(sH2.mul(43.0))).mul(0.38));
    const sMask = smoothstep(0.03, 0.28, y);
    const stars = sCore.mul(sPresent).mul(sTwinkle).mul(sMask).mul(sH2.mul(0.7).add(0.45));
    col = mix(col, nkBase.add(vec3(stars.mul(nk.starIntensity))), night);

    /* 4 & 5 — clouds on a virtual plane above the valley */
    const cloudMask = smoothstep(C.horizonFade[0], C.horizonFade[1], y);
    const yc = max(y, 0.04);
    const p = vec2(d.x.div(yc), d.z.div(yc));
    const drift = vec2(time.mul(C.drift[0]), time.mul(C.drift[1]));
    const rim = pow(sunDot, C.rimPow);

    // cumulus bank: density + a second tap shifted toward the sun for cheap self-shadowing
    const cuv = vec2(p.x.mul(C.scale), p.y.mul(C.scale * C.yStretch)).add(drift).add(v2(C.offset[0], C.offset[1]));
    const n = mx_fractal_noise_float(cuv, 5, 2.0, 0.5);
    const nSun = mx_fractal_noise_float(cuv.add(vec2(sun.x, sun.z).mul(0.26)), 5, 2.0, 0.5);
    const density = smoothstep(C.cumulusThreshold, C.cumulusThreshold + C.cumulusSoftness, n);
    // thickness term: denser cores read a little darker at their base
    const core = smoothstep(C.cumulusThreshold + 0.1, C.cumulusThreshold + 0.55, n);
    const litAmt = clamp(n.sub(nSun).mul(3.4).add(0.56).sub(core.mul(0.16)), 0.0, 1.0);
    const cloudShade = mix(shadeAway, shadeSun, toward.mul(0.85));
    const cloudLit = mix(litAway, litSun, toward.mul(0.9));
    let cloudCol = mix(cloudShade, cloudLit, litAmt.add(rim.mul(0.3)).clamp(0.0, 1.0)).mul(C.brightness);
    cloudCol = cloudCol.add(sunCol.mul(rim.mul(C.rimStrength)));
    // night: clouds turn dark blue-grey with a cool rim from the moon
    const cloudNight = mix(nk.cloudShade, nk.cloudLit, litAmt.add(rim.mul(0.35)).clamp(0.0, 1.0))
      .add(nk.moonCol.mul(rim.mul(0.22)));
    cloudCol = mix(cloudCol, cloudNight, night);

    // high cirrus: thin, wind-stretched streaks
    const ciUv = vec2(p.x.mul(C.cirrusScale * C.cirrusStretch), p.y.mul(C.cirrusScale))
      .add(drift.mul(1.7)).add(vec2(11.3, 4.1));
    const ciN = mx_fractal_noise_float(ciUv, 4, 2.0, 0.52);
    const ci = smoothstep(C.cirrusThreshold, C.cirrusThreshold + C.cirrusSoft, ciN);
    const ciCol = mix(cirAway, cirSun, toward.mul(0.9)).add(sunCol.mul(pow(sunDot, 5.0).mul(0.45)));
    const ciNight = mix(nk.cirrusShade, nk.cirrusLit, toward.mul(0.55).add(0.15));
    const ciColMT = mix(ciCol, ciNight, night);

    // stars hide behind thick cloud
    const cloudCover = density.mul(cloudMask).mul(C.cumulusOpacity);

    // compose clouds over the gradient: cirrus first (thin veil), then cumulus
    col = mix(col, ciColMT, ci.mul(cloudMask).mul(C.cirrusOpacity));
    col = mix(col, cloudCol, cloudCover);

    /* 5b — tight sun glow + disc shining through / around the clouds; at night
     *     the same disc becomes a cool moon with a softer halo */
    const transmission = float(1.0).sub(cloudCover.mul(C.sunThrough));
    const tightGlow = pow(sunDot, 44.0).mul(0.5).add(pow(sunDot, 360.0).mul(2.2)).mul(transmission);
    const glowCol = mix(sunCol.mul(tightGlow), nk.moonCol.mul(tightGlow.mul(nk.moonGlow)), night);
    col = col.add(glowCol);
    const discVis = float(1.0).sub(cloudCover.mul(C.discBlock));
    const disc = smoothstep(G.discEdge0, G.discEdge1, sunDot).mul(discVis);
    col = col.add(mix(discCol.mul(disc).mul(G.discIntensity), nk.moonCol.mul(disc).mul(nk.moonIntensity), night));

    /* 6 — horizon haze that melts sky into the valley fog */
    const haze = float(1.0).sub(smoothstep(0.0, G.hazeTop, t));
    const hazeCol = mix(mix(hazeAway, hazeSun, toward).mul(G.hazeBrightness), mix(nk.hazeAway, nk.hazeGlow, toward), night);
    col = mix(col, hazeCol, haze.mul(G.hazeStrength));

    /* below the horizon: soft ground/haze tone so the dome never shows a hard seam */
    const below = smoothstep(0.0, -0.1, y);
    col = mix(col, mix(belowCol, nk.below, night), below);

    return col.mul(mix(float(G.intensity), float(nk.intensity), night));
  });

  return { radiance, uniforms: { time, night } };
}

function v2(x, y) {
  return vec2(x, y);
}
