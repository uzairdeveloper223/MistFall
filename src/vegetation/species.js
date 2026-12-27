/**
 * Botanical species tables (metres) for the MistFall valley.
 *
 * Three tree archetypes plus the flowering tier tree:
 *   oak      — broadleaf round: domed crown, wide sinuous limbs, 4 levels
 *   birch    — slender columnar broadleaf, light bark, small leaves
 *   spruce   — conifer: leader trunk with horizontal needle-spray whorls
 *   blossom  — flowering tree: short trunk, wide horizontal tiers, blossom clusters
 *
 * Tables follow the structured growth contract (levels → sections → radial
 * segments, stratified lateral children + terminal continuation, gnarliness
 * amplified as 1/sqrt(radius), tropism ∝ force / radius).
 */

export const LEAF_CELLS = {
  broadleaf: [0.0, 0.5, 0.5, 1.0],   // u0, v0, u1, v1 in the baked atlas (uv.y up)
  conifer: [0.5, 0.5, 1.0, 1.0],
  birch: [0.0, 0.0, 0.5, 0.5],
  blossom: [0.5, 0.0, 1.0, 0.5],
};

export const SPECIES = {
  oak: {
    kind: 'branching',
    barkWraps: 0.55, flare: 0.55, tropism: 0.016,
    levels: [
      { len: 3.7, radius: 0.34, sections: 9, radial: 10, children: 5, childStart: 0.34, childAngle: 50, gnarl: 0.035, twist: 0.07, taper: 0.42 },
      { len: 2.8, radiusFactor: 0.64, sections: 7, radial: 7, children: 4, childStart: 0.24, childAngle: 52, gnarl: 0.2, twist: -0.05, taper: 0.62 },
      { len: 1.85, radiusFactor: 0.68, sections: 5, radial: 5, children: 3, childStart: 0.28, childAngle: 62, gnarl: 0.18, twist: 0, taper: 0.66 },
      { len: 1.1, radiusFactor: 0.72, sections: 3, radial: 4, children: 0, childStart: 0, childAngle: 0, gnarl: 0.14, twist: 0, taper: 0.7 },
    ],
    leaf: { cell: 'broadleaf', perBranch: 8, start: 0.1, angle: 56, size: 0.8, sizeVar: 0.28, double: true },
  },

  birch: {
    kind: 'branching',
    barkWraps: 0.5, flare: 0.3, tropism: 0.024,
    levels: [
      { len: 4.3, radius: 0.17, sections: 10, radial: 8, children: 7, childStart: 0.3, childAngle: 40, gnarl: 0.05, twist: 0.05, taper: 0.3 },
      { len: 2.1, radiusFactor: 0.6, sections: 6, radial: 5, children: 3, childStart: 0.26, childAngle: 46, gnarl: 0.18, twist: 0, taper: 0.55 },
      { len: 1.35, radiusFactor: 0.68, sections: 4, radial: 4, children: 2, childStart: 0.3, childAngle: 50, gnarl: 0.16, twist: 0, taper: 0.65 },
      { len: 0.9, radiusFactor: 0.74, sections: 3, radial: 3, children: 0, childStart: 0, childAngle: 0, gnarl: 0.12, twist: 0, taper: 0.7 },
    ],
    leaf: { cell: 'birch', perBranch: 9, start: 0.06, angle: 38, size: 0.58, sizeVar: 0.28, double: true },
  },

  spruce: {
    kind: 'conifer',
    barkWraps: 0.5, flare: 0.35, tropism: 0.02,
    trunk: { len: 12.5, radius: 0.3, sections: 18, radial: 8, taper: 0.82, gnarl: 0.025 },
    // whorls: branches every whorlStep metres, length follows a cone profile
    whorl: { start: 0.14, end: 0.97, step: 0.03, perWhorl: 7, lengthBase: 2.35, lengthPow: 0.95, droop: 0.22, curl: 0.24, radial: 4, sections: 5 },
    leaf: { cell: 'conifer', perBranch: 9, start: 0.08, size: 1.3, sizeVar: 0.24, angle: 8, tilt: 1.15 },
  },

  blossom: {
    kind: 'branching',
    barkWraps: 0.55, flare: 0.4, tropism: 0.014,
    levels: [
      { len: 1.5, radius: 0.2, sections: 5, radial: 9, children: 5, childStart: 0.58, childAngle: 68, gnarl: 0.07, twist: 0.06, taper: 0.3 },
      { len: 2.5, radiusFactor: 0.62, sections: 7, radial: 6, children: 4, childStart: 0.28, childAngle: 46, gnarl: 0.17, twist: 0, taper: 0.58 },
      { len: 1.6, radiusFactor: 0.68, sections: 5, radial: 4, children: 3, childStart: 0.28, childAngle: 52, gnarl: 0.16, twist: 0, taper: 0.62 },
      { len: 0.85, radiusFactor: 0.74, sections: 3, radial: 3, children: 0, childStart: 0, childAngle: 0, gnarl: 0.13, twist: 0, taper: 0.7 },
    ],
    leaf: { cell: 'blossom', perBranch: 8, start: 0.05, angle: 50, size: 0.68, sizeVar: 0.28, double: true, leafMix: 0.3 },
  },
};
