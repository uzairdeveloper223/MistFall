/**
 * MistFall — single source of truth for every tunable value.
 * Stage 1: terrain, camera, sky and base rendering.
 */
export const CONFIG = {
  seed: 20261227,

  render: {
    pixelRatioCap: 1.5,
    resolutionScale: 1,           // render scale applied on top of the pixel ratio (1 = full, 0.5 = quarter pixels)
    resolutionOptions: [1, 0.85, 0.75, 0.6, 0.5, 0.35], // choices offered in the HUD resolution menu
    fov: 47,
    near: 0.15,
    far: 420,
    exposure: 1.06,
    toneMapping: 'ACESFilmic',
    antialias: true,
    maxShadowTextureSize: 4096,
    shadowMapType: 'PCFSoftShadowMap',
  },

  world: {
    waterLevel: 0.0,
    bounds: { minX: -48, maxX: 48, minZ: -44, maxZ: 54 },
    terrain: {
      minX: -48,
      maxX: 48,
      minZ: -44,
      maxZ: 54,
      segmentsX: 400,
      segmentsZ: 408,
    },
    pond: { centerX: 0, centerZ: 4.2, radiusX: 9.6, radiusZ: 8.9, depth: 1.95 },
    stream: { startZ: 8.5, fullZ: 12.5, centerAmp1: 1.7, centerAmp2: 0.55 },
    cliff: {
      topBase: 22.6,
      topNotch: 5.65,
      notchWidth: 2.5,
      baseZ: -6.85,
      footZ: -8.6,
      stepBack: 4.7,
      overhang: 5.15,
      overhangCenterV: 0.56,
      overhangWidthV: 0.235,
      xMin: -19.5,
      xMax: 19.5,
      segX: 150,
      segV: 78,
      bottomY: -2.2,
    },
    waterfall: {
      lipY: 18.15,
      lipZ: -11.2,
      impactZ: -6.4,
      width: 2.5,
    },
  },

  camera: {
    // Authored hero framing: pond + cliff chute in the middle third, cliff lip and
    // a band of sky above, stream foreground below (threejs-camera-direction).
    fov: 48,
    near: 0.15,
    far: 420,
    position: [10.8, 5.5, 37.0],
    target: [0.0, 8.8, -6.2],
    damping: 0.055,
    rotateSpeed: 0.55,
    zoomSpeed: 0.7,
    minDistance: 9,
    maxDistance: 64,
    minPolarAngle: 0.5,
    maxPolarAngle: 1.6,
    minAzimuthAngle: -0.72,
    maxAzimuthAngle: 0.84,
    groundClearance: 1.2,
    // Stage 6 — viewpoints offered in the UI (1–6 keys). Every pose stays inside the orbit
    // limits above, so the user can grab the camera and keep orbiting from any preset.
    presets: [
      { id: 'golden', name: 'Golden hour', blurb: 'The opening view — falls, pond and blossom', position: [10.8, 7.5, 37.0], target: [0.0, 8.8, -6.2], fov: 48 },
      { id: 'lakeside', name: 'Lakeside rocks', blurb: 'Sitting on the rocks, watching the lake', position: [3.6, 2.0, 16.4], target: [-1.2, 2.5, -2.6], fov: 50 },
      { id: 'plunge', name: 'The plunge', blurb: 'Close to the spray and the rainbow', position: [3.4, 1.7, 5.2], target: [0.0, 1.0, -3.6], fov: 46 },
      { id: 'pond', name: 'Lily pond', blurb: 'Low over the lilies, koi and petals', position: [-2.2, 2.3, 14.6], target: [1.0, 0.2, 4.6], fov: 42 },
      { id: 'overlook', name: 'Valley overlook', blurb: 'High above the whole basin', position: [15.5, 11.5, 33.0], target: [-1.5, 7.5, -5.0], fov: 44 },
      { id: 'meadow', name: 'Meadow', blurb: 'Wildflowers and blossom on the west bank', position: [-8.0, 3.4, 20.0], target: [2.5, 3.0, 2.0], fov: 48 },
    ],
    tour: {
      dwell: 8.5,            // seconds held on each viewpoint
      transitionMin: 2.0,    // flight time floor (short hops)
      transitionMax: 3.2,    // flight time ceiling (across the valley)
      drift: 0.009,          // radians/second of slow orbit while holding a view during the tour
      lift: 0.08,            // fraction of flight distance added as a gentle crane arc
    },
  },

  sky: {
    // Poly Haven "Industrial Sunset (Pure Sky)" 1k, re-projected so the sun sits at
    // 17° elevation / 30° azimuth from +Z (see public/assets/CREDITS.md).
    hdriUrl: 'assets/hdri/industrial_golden_1k.hdr',
    rotation: [0.0, 0.0, 0.0], // radians, tilts and turns the equirect HDRI
    backgroundIntensity: 0.95,
    // Physical sky-fill calibration (threejs-lighting-and-gi/sun-sky-and-hdri-lighting):
    // E_sky target = sunIntensity * skyToSunRatio; environmentIntensity is derived at
    // runtime from the measured upper-hemisphere radiance of the sun-stripped HDRI.
    skyToSunRatio: 0.21, // golden-hour diffuse/direct (clear-sky anchor ≈ 0.15 at 15°, lifted for a lush fill)
    stripSunRadius: 0.09, // radians of solar disc replaced before PMREM (no second sun)
    envLowerColor: [0.14, 0.115, 0.09], // warm earth bounce replacing the pure-sky lower hemisphere
    sunColor: 0xffd2a0,
    sunIntensity: 4.7,
    sunShadow: {
      mapSize: 4096,
      cameraSize: 40,
      near: 2,
      far: 160,
      bias: -0.00025,
      normalBias: 0.05,
      radius: 2.6,
    },
    // Used only when the HDRI cannot be loaded or is not available offline.
    fallback: {
      zenithColor: 0x2c5f9e,
      horizonColor: 0xffc285,
      groundColor: 0x4a3f34,
      sunDirection: [0.65, 0.22, 0.72],
    },
    // Stage 5 — visible lake-evening sky (src/atmosphere/skyShader.js). The HDRI
    // above still owns lighting; this palette owns what the camera and the pond see.
    golden: {
      intensity: 1.12,
      zenithColor: 0x1f3370,      // deep dusk blue overhead
      midAwayColor: 0x6d7ac2,     // periwinkle on the anti-solar side
      midSunColor: 0xf0a184,      // apricot toward the sun
      horizonAwayColor: 0xf4a78f, // soft peach away from the sun
      horizonSunColor: 0xffb055,  // amber glow toward the sun
      towardPow: 1.35,            // how tightly the warm horizon hugs the sun azimuth
      midHeight: 0.26,            // elevation (sin) where the horizon colour gives way to mid sky
      zenithHeight: 0.86,
      beltColor: 0xe98ca8,        // Belt of Venus rose band
      beltCenter: 0.085,
      beltWidth: 0.08,
      beltStrength: 0.36,
      sunColor: 0xffc178,
      aureoleStrength: 0.5,
      aureolePow: 7.0,
      discColor: 0xffe7c4,
      discIntensity: 16.0,
      discEdge0: 0.9992,
      discEdge1: 0.99972,
      hazeAwayColor: 0xf5b79e,
      hazeSunColor: 0xffcb8c,
      hazeStrength: 0.82,
      hazeTop: 0.2,
      hazeBrightness: 1.1,
      belowColor: 0x9a8f86,
      clouds: {
        scale: 0.6, yStretch: 1.3, drift: [0.0062, 0.0022], offset: [3.7, 9.2],
        cumulusThreshold: 0.045, cumulusSoftness: 0.36, cumulusOpacity: 0.94,
        shadeAway: [0.4, 0.38, 0.62], shadeSun: [0.74, 0.5, 0.56],
        litAway: [0.9, 0.66, 0.7], litSun: [1.0, 0.74, 0.46],
        brightness: 0.97, rimPow: 14.0, rimStrength: 0.55,
        cirrusScale: 0.5, cirrusStretch: 2.7, cirrusThreshold: 0.0, cirrusSoft: 0.4, cirrusOpacity: 0.62,
        cirrusColorAway: [0.84, 0.6, 0.72], cirrusColorSun: [1.0, 0.76, 0.5],
        horizonFade: [0.012, 0.15],
        sunThrough: 0.62,   // how much of the tight sun glow still shows through cloud
        discBlock: 0.55,    // how much cloud hides the solar disc
      },
    },
    // Stage 6 — the day–night slider blends the sky toward this moonlit palette.
    night: {
      intensity: 1.0,
      zenithColor: 0x050a1c,      // deep night blue overhead
      horizonColor: 0x16224a,     // lighter dusk blue on the horizon
      glowColor: 0x5a3a5c,        // last ember of afterglow toward the set sun
      gradientHeight: 0.55,
      starScale: 34.0,            // star cells across the dome projection
      starThreshold: 0.86,        // fraction of cells that carry a star (higher = sparser)
      starIntensity: 0.9,
      moonColor: 0xbcd0ff,        // the sun disc becomes a cool moon
      moonIntensity: 2.6,
      moonGlow: 0.55,             // halo brightness relative to the daylight glow
      cloudShade: [0.05, 0.07, 0.14],
      cloudLit: [0.26, 0.31, 0.5],
      cirrusShade: [0.07, 0.09, 0.16],
      cirrusLit: [0.3, 0.34, 0.52],
      hazeAwayColor: 0x1c2748,
      hazeGlowColor: 0x4a3b5e,
      belowColor: 0x0c1122,
      fogColor: 0x141b33,         // valley fog at night
      sunFactor: 0.095,           // directional (moon)light multiplier vs. the golden-hour sun
      envFactor: 0.16,            // HDRI probe multiplier
      sunColor: 0x9fb8ff,         // cool moonlight tint
      transition: 2.0,            // seconds to ease between day and night
      sssFactor: 0.4,             // foliage backlight multiplier at night (vs. the golden-hour sun)
    },
  },

  rock: {
    textureSize: 512,
    triplanarScale: 0.16,   // near layer: ~6.25 m per tile (8 beds ≈ 0.78 m each)
    macroScale: 0.036,      // macro layer: ~28 m per tile, breaks repetition
    macroNormalMix: 0.35,
    groundUvRotation: 0.7,  // radians: rotates the top-down projection so beds are not parallel rows on the floor
    pom: { steps: 6, depth: 0.022, minViewZ: 0.5 },
    normalStrength: 1.0,
    strata: { strength: 0.06, frequency: 1.25 },
    moss: {
      colorDark: 0x2b3a17,
      colorMid: 0x58702b,
      colorDry: 0x868443,
      amount: 0.95,
      roughness: 0.94,
    },
    wet: {
      startHeight: 1.0,
      fullHeight: 0.05,
      roughness: 0.22,
      tint: [0.46, 0.43, 0.39],
    },
  },

  boulders: [
    // x, z, sx, sy, sz, sink, rotY, variant
    [-5.6, -4.7, 2.1, 1.65, 1.8, 0.35, 0.4, 0],
    [5.5, -5.1, 2.7, 2.3, 2.2, 0.4, 1.9, 1],
    [-8.7, -1.5, 2.3, 2.0, 2.0, 0.35, 2.7, 2],
    [8.2, -2.0, 2.0, 1.7, 2.3, 0.3, 0.9, 3],
    [-4.9, 1.6, 1.15, 0.95, 1.05, 0.25, 4.1, 4],
    [4.7, 2.6, 1.25, 1.05, 1.2, 0.25, 5.0, 0],
    [-6.6, 10.8, 1.55, 1.15, 1.35, 0.22, 1.1, 1],
    [7.6, 11.4, 1.9, 1.4, 1.6, 0.28, 3.7, 2],
    [-4.2, 17.8, 1.3, 1.0, 1.05, 0.24, 0.3, 3],
    [5.8, 16.7, 1.05, 0.8, 0.95, 0.25, 2.2, 4],
    [-1.4, 21.6, 1.35, 1.05, 1.25, 0.3, 4.6, 0],
    [6.8, 23.6, 1.75, 1.25, 1.5, 0.3, 1.4, 1],
    [-6.2, 26.2, 1.8, 1.35, 1.45, 0.32, 5.3, 2],
    [2.6, 30.5, 1.15, 0.9, 1.0, 0.28, 3.4, 3],
    [-3.6, 33.2, 1.9, 1.4, 1.6, 0.35, 0.8, 4],
    [10.6, 19.6, 1.5, 1.2, 1.25, 0.4, 4.0, 0],
    [-12.0, 7.2, 2.5, 2.1, 2.1, 0.5, 2.2, 1],
    [12.8, 5.4, 2.4, 2.0, 2.2, 0.45, 3.9, 2],
    [-9.2, 28.8, 2.7, 2.2, 2.3, 0.5, 1.7, 3],
    [11.4, 34.0, 2.9, 2.3, 2.4, 0.55, 0.2, 4],
  ],
  boulderVariants: 5,
  boulderDetail: 4,

  water: {
    // Flat pond + stream surface at world.waterLevel. The z-buffer resolves the
    // shoreline against the carved terrain bed (no stencil, no extra pass).
    surface: { segX: 120, segZ: 264 },
    // Baked RGBA8 field (R bed height, G depth, B stream flow, A shore foam).
    field: { minX: -14, maxX: 14, minZ: -11, maxZ: 53, texX: 256, texZ: 512 },
    // GPU ripple simulation (TSL compute), covering the plunge pool and pond.
    ripples: {
      grid: 128,
      size: 26,
      center: [0, 2.5],
      impact: [0, -3.4],      // fallback plunge point; createWater passes the waterfall's computed impact
      impactAmp: 0.012,
      impactSigma: 0.85,
      impactHz: 1.55,
      waveSpeed: 1.15,        // m/s
      damping: 0.9968,        // per-step velocity/height retention
      slopeGain: 9.0,         // converts simulated height gradient into shading slope
    },
    waves: {
      // [dirX, dirZ, wavelength m, amplitude m, steepness 0..1]
      bands: [
        [0.78, 0.62, 3.6, 0.010, 0.55],
        [-0.48, 0.88, 2.25, 0.0065, 0.6],
        [0.22, -0.97, 1.4, 0.004, 0.7],
        [0.93, -0.36, 0.98, 0.0028, 0.7],
        [-0.86, -0.5, 0.74, 0.0019, 0.75],
      ],
      micro: [
        [0.6, 0.8, 0.43, 0.0011, 0.8],
        [-0.9, 0.42, 0.28, 0.00065, 0.8],
        [0.2, -0.98, 0.18, 0.0004, 0.85],
      ],
      // stream trains: advected at flowSpeed toward +Z (downstream)
      streamBands: [
        [0.05, 0.999, 2.1, 0.028, 0.85],
        [-0.14, 0.99, 1.25, 0.016, 0.9],
        [0.2, 0.98, 0.68, 0.009, 0.85],
        [-0.07, 0.997, 1.55, 0.013, 0.85],
      ],
      flowSpeed: 1.45,
      amplitude: 1.0,
      microStrength: 1.0,
      streamStrength: 1.0,
      capillary: 7.4e-5,
      displacement: 0.9,
    },
    optics: {
      ior: 1.333,
      f0: 0.0204,                       // ((n - 1) / (n + 1))²
      extinction: [0.95, 0.3, 0.22],    // Beer–Lambert per metre (red absorbed fastest)
      scatter: [0.03, 0.15, 0.14],      // in-scattered teal body radiance
      scatterGain: 1.35,
      reflectionBoost: 0.92,
      minRefractY: 0.25,
      earthReflection: [0.16, 0.13, 0.09],
      cliffReflectZ: -6.1,  // average cliff-wall plane used for the analytic reflection occlusion
      specPower: 260,
      specIntensity: 3.0,
      bodyOpacity: 1.0,
      foam: {
        color: [0.86, 0.9, 0.88],
        shore: 0.7,
        stream: 0.8,
        impact: 1.0,
      },
    },
  },

  waterfall: {
    // Hero fall: launches from the cliff lip at x = 0 and follows a ballistic arc
    // into the pond. Geometry is generated from these numbers (see water/waterfall.js).
    x: 0.0,
    lipY: 18.14,
    lipZ: -9.44,
    flowSpeed: 3.15,       // horizontal speed off the lip, m/s
    gravity: 9.81,
    bottomY: -0.3,         // stop the ribbon just below the waterline
    // Plateau brook feeding the lip. Its surface is fitted to the rocky gully: the
    // extents are found by scanning outward until the bank/cliff top rises above the
    // water level, so the ribbon edges always meet the rock.
    brookLiftUp: 0.82,     // upstream water level above the gully centreline terrain
    brookLiftLip: 0.6,     // water level where the brook starts to drop toward the lip
    brookFullZ: -17.6,     // upstream of this z the level sits at brookLiftUp
    // gentle backwater bulge where the rounding shoulder pinches the channel
    brookNeckLift: 0.25,
    brookNeckZ: -10.68,
    brookNeckWidth: 0.42,
    halfWidthLip: 1.05,
    halfWidthImpact: 1.5,
    sourceZ: -23.0,
    approachZ: -11.3,      // shoulder: start of the lip ramp
    brookScanMax: 1.75,    // max half-extent searched when fitting the brook to its channel
    fallRows: 56,
    sourceRows: 34,
    lipRows: 10,
    cols: 12,
    bow: 0.25,             // outward (+Z) bulge of the falling sheet mid-air, m
    sway: 0.06,            // lateral sway mid-fall, m
    // TSL shading
    streakScaleU: 5.5,
    streakScaleV: 0.55,
    streakSpeed: 1.15,
    noiseScale: 2.6,
    aeration: 1.35,
    brightness: 1.32,
    sunTint: [1.0, 0.93, 0.82],
    shadeTint: [0.62, 0.74, 0.84],
    veilAlpha: 0.12,
    // Upstream brook shading (bright flowing water + white rapids so it reads from above)
    brookDeep: [0.035, 0.19, 0.25],
    brookBright: [0.28, 0.54, 0.62],
    brookFoam: [0.94, 0.97, 0.96],
    brookAlpha: 0.88,
    brookFadeEnd: 0.08,    // fraction of ribbon v used to fade the brook in at its source
    debugView: '',         // diagnostic: 'u' | 'v' | 'fall' | 'aer' | 'streak' | 'thick' | 'brook' ...
    // Impact mist sprites around the plunge pool
    mist: {
      count: 7,
      color: [0.86, 0.87, 0.86],
      opacity: 0.3,
      baseSize: 2.9,
      rise: 1.6,
      spreadX: 1.25,
    },
  },

  vegetation: {
    // Shared gusting wind field: every plant (trees, leaves, grass, reeds, flowers,
    // ferns, vines) samples the same travelling gust so waves cross the valley together.
    wind: {
      dir: [0.86, 0.5],        // XZ direction the gusts travel
      strength: 1.0,
      gustScale: 0.3,          // spatial frequency along the wind (1/m)
      gustSpeed: 0.55,         // temporal frequency (rad/s)
      treeBend: 0.34,          // top-of-crown sway (m) at full gust
      treeFlutterSpeed: 2.4,
      leafFlutterAmp: 0.06,
      grassArc: 1.12,          // blade tip bend angle (rad) at full gust
      grassFlutter: 0.7,
      grassFlutterSpeed: 4.6,
    },
    leaf: {
      roughness: 0.74,
      alphaTest: 0.36,
      sssColor: [0.42, 0.62, 0.16],
      sssGain: 1.35,
      brightness: 1.06,
    },
    bark: {
      roughness: 0.9,
      brightness: 0.86,
    },
    grass: {
      x0: -16.5, x1: 16.5, z0: -9.5, z1: 42.0, cell: 0.27,
      minLush: 0.28,
      height: [0.4, 0.8],
      widthVar: [0.8, 1.32],
      blades: 4,
      bladeWidth: 0.07,
      rootColor: [0.06, 0.1, 0.025],
      tipColor: [0.3, 0.44, 0.085],
      translucency: 0.26,
    },
    reeds: {
      tries: 3600, z0: -5.0, z1: 46.0, count: 620,
      height: [1.2, 2.1],
      blades: 5,
      bladeWidth: 0.075,
      arc: 1.05,
      rootColor: [0.05, 0.08, 0.025],
      tipColor: [0.33, 0.44, 0.11],
      translucency: 0.22,
    },
    flowers: {
      x0: -16.0, x1: 16.0, z0: -9.0, z1: 41.0, cell: 0.4,
      minLush: 0.36, maxCount: 1100,
      height: [0.44, 0.86],
      headSize: 0.3,
      palette: [
        [1.0, 0.96, 0.82],   // cream
        [1.0, 0.72, 0.2],    // buttercup
        [0.86, 0.52, 0.95],  // lupine violet
        [0.98, 0.48, 0.54],  // pink campion
        [0.5, 0.68, 1.0],    // bluebell
        [1.0, 0.42, 0.22],   // poppy
      ],
    },
    ferns: {
      tries: 4200, x0: -17.0, x1: 17.0, z0: -8.2, z1: 30.0, count: 280,
      size: [0.55, 1.15],
      fronds: 7,
      arc: 0.72,
    },
    lilies: {
      padCount: 72, bloomCount: 9,
      padSize: [0.42, 0.78],
    },
    vines: {
      strands: 62,           // hanging curtains on the cliff face
      xRange: [3.5, 18.6],
      vTop: 0.992,
      lengthV: [0.16, 0.5],
      offsetZ: [0.14, 0.3],
      segments: 12,
      width: 0.1,            // thin trailing stems; the leaves make the curtain
      leafSize: [0.72, 1.15],
      leavesPerSegment: 4,
      tint: [0.95, 1.06, 0.86],
    },
  },

  // Stage 4 — weather envelope. `rain` is the live target (0 dry … 1 steady rain);
  // weather.js eases the falling rain and the slower surface wetness toward it.
  weather: {
    rain: 0,                    // set via ?rain=0.8 in the URL (Stage 6 adds the UI toggle)
    rainRiseRate: 0.85,         // per second toward the target
    rainFallRate: 0.5,
    wetnessRiseRate: 0.15,      // ground soak lags behind the rain
    wetnessFallRate: 0.055,
    windTilt: 0.55,             // horizontal drift of falling rain along the shared wind direction
    dropSpeed: 9.0,             // m/s
    wet: {
      amount: 0.85,             // how strongly rain wetness darkens the rock/soil albedo
      tint: [0.58, 0.56, 0.54],
      roughness: 0.28,          // wet rock roughness
    },
    // raindrop rings kicked into the GPU pond ripple simulation
    ripples: { rate: 8.0, density: 0.0018, strength: 0.009 },  // density = chance a grid cell fires per slot; keep sparse so rings stay distinct
  },

  // Stage 4 — ambient + event particles (all shader-animated from CONFIG.seed; no per-frame CPU).
  particles: {
    petals: {
      count: 150, size: [0.09, 0.155], fall: [0.42, 0.78], rest: [1.5, 5.5], drift: 1.15,
      spin: [0.8, 2.4], sway: [0.25, 0.6], alphaTest: 0.36,
      tints: [[1.0, 0.82, 0.88], [1.0, 0.92, 0.93], [0.99, 0.72, 0.82], [1.0, 0.86, 0.78], [0.97, 0.95, 0.98]],
      crown: { radius: [1.4, 4.4], height: [3.2, 8.2] },
    },
    leaves: {
      count: 84, size: [0.15, 0.24], fall: [0.5, 0.9], rest: [1.5, 5.0], drift: 1.0,
      spin: [0.6, 2.0], sway: [0.3, 0.75], alphaTest: 0.34,
      tints: [[0.62, 0.74, 0.3], [0.86, 0.78, 0.26], [0.95, 0.62, 0.2], [0.52, 0.66, 0.3], [0.74, 0.52, 0.24]],
      crown: { radius: [1.2, 3.2], height: [3.0, 7.6] },
    },
    pollen: {
      count: 170, size: [0.022, 0.05], opacity: 0.62, color: [1.0, 0.88, 0.6],
      box: { x: [-15, 15], y: [0.5, 7.5], z: [-7, 30] }, twinkle: [0.6, 1.8],
    },
    fireflies: {
      count: 56, size: [0.055, 0.095], color: [0.78, 1.0, 0.4], intensity: 4.5,
      blinkHz: [0.3, 0.8], wander: [0.3, 0.9], height: [0.35, 2.4],
    },
    spray: {
      // ballistic droplets thrown up from the plunge pool
      droplets: {
        count: 460, size: [0.035, 0.085], speed: [0.35, 1.9], up: [1.0, 3.3], life: [0.8, 1.5],
        spreadX: 1.45, opacity: 0.85, color: [0.93, 0.95, 0.96], gravity: 6.2,
      },
      // slow rolling mist wisps rising off the plunge pool
      mist: {
        count: 90, size: [0.22, 0.6], rise: [0.35, 1.1], drift: [0.1, 0.5], life: [2.6, 5.2],
        opacity: 0.15, spreadX: 1.7, spreadZ: 0.9, color: [0.92, 0.93, 0.92],
      },
    },
    rain: {
      streaks: 1300, box: [24, 13, 24], length: [0.3, 0.56], width: 0.008, opacity: 0.44,
      color: [0.78, 0.84, 0.92],
      splashes: 190, splashSize: [0.06, 0.13], splashLife: [0.22, 0.36], splashOpacity: 0.5,
      splashArea: { x: [-15, 15], z: [-6, 34] },
    },
  },

  // Stage 4 — creatures. CPU moves the bodies (a few dozen transforms), TSL animates the parts.
  creatures: {
    koi: {
      // Pond paths: [cx, cz, rx, rz, dir, phase, depth below surface, body length]
      paths: [
        [0.4, 5.6, 4.6, 3.2, 1, 0.0, 0.34, 0.92],
        [-0.6, 6.0, 3.9, 2.7, 1, 0.9, 0.42, 0.72],
        [0.9, 4.8, 3.3, 2.5, -1, 2.4, 0.5, 0.62],
        [-3.2, 2.6, 2.7, 2.1, 1, 3.6, 0.4, 0.8],
        [-2.6, 3.4, 2.2, 1.8, -1, 5.0, 0.36, 0.58],
        [3.8, 6.6, 2.7, 2.4, -1, 1.4, 0.4, 0.84],
        [4.4, 5.8, 2.1, 1.9, 1, 4.2, 0.52, 0.66],
        [-3.8, 7.4, 2.4, 1.8, -1, 0.5, 0.45, 0.76],
        [0.8, 8.6, 4.2, 1.5, 1, 2.9, 0.38, 0.7],
      ],
      swimSpeed: [0.34, 0.62],      // m/s along the path
      bendAmp: [0.055, 0.085],       // tail sweep in metres (body lengths ~0.7–0.9)
      bendFreq: [3.4, 4.8],          // rad/s of the travelling bend
      bob: 0.035,
      palette: [
        { body: [1.0, 0.95, 0.88], belly: [1.0, 0.98, 0.94], patch: [0.96, 0.28, 0.07], accent: [0.1, 0.09, 0.085] }, // kohaku
        { body: [1.0, 0.6, 0.14], belly: [1.0, 0.8, 0.42], patch: [1.0, 0.78, 0.3], accent: [0.92, 0.36, 0.08] },   // ogon
        { body: [0.98, 0.84, 0.42], belly: [1.0, 0.93, 0.7], patch: [0.95, 0.5, 0.12], accent: [0.35, 0.22, 0.1] },  // yamabuki
        { body: [0.96, 0.93, 0.9], belly: [1.0, 0.98, 0.95], patch: [0.9, 0.22, 0.06], accent: [0.1, 0.09, 0.1] },   // tancho
        { body: [1.0, 0.52, 0.14], belly: [1.0, 0.74, 0.4], patch: [0.16, 0.13, 0.12], accent: [1.0, 0.86, 0.6] },   // orange/black
      ],
    },
    butterflies: {
      count: 22, size: [0.15, 0.24], flapHz: [5.5, 8.5], speed: [0.45, 1.0], hop: [0.35, 1.1],
      restChance: 0.0, tintGain: 1.0,
      // wing palettes (upper, lower, accent)
      species: [
        { upper: [1.0, 0.56, 0.1], lower: [1.0, 0.72, 0.3], accent: [0.12, 0.08, 0.06] },   // monarch
        { upper: [0.3, 0.62, 1.0], lower: [0.52, 0.8, 1.0], accent: [0.06, 0.1, 0.22] },   // blue morpho
        { upper: [1.0, 0.95, 0.8], lower: [1.0, 0.88, 0.55], accent: [0.86, 0.62, 0.2] },   // brimstone
        { upper: [1.0, 0.82, 0.3], lower: [0.98, 0.9, 0.62], accent: [0.42, 0.26, 0.1] },  // meadow yellow
        { upper: [0.86, 0.62, 1.0], lower: [0.94, 0.8, 1.0], accent: [0.3, 0.16, 0.42] },  // violet
      ],
    },
    dragonflies: {
      count: 7, length: 0.2, wingSpan: 0.3, speed: 2.6, hover: [0.7, 2.4], dart: [0.28, 0.6],
      body: [0.08, 0.24, 0.3], tail: [0.1, 0.4, 0.52], wingColor: [0.82, 0.9, 0.96], wingOpacity: 0.4,
    },
    birds: {
      count: 9, span: [1.15, 1.75], speed: [5.5, 8.0], radius: [15, 25], height: [23, 32],
      flapHz: [1.5, 2.4], color: [0.19, 0.15, 0.13], bank: 0.32,
    },
  },

  // Stage 5 — valley haze, mist rainbow and sun shafts.
  atmosphere: {
    fogColor: 0xe9bf9e,       // warm peach haze (was 0xd9c7ae) so far ridges melt into the evening glow
    fogDensity: 0.0036,
    // Subtle spectral bow in the waterfall spray; only reads when the sun is behind
    // the viewer (dot(viewDir, sun) > alignMin), like the real thing.
    rainbow: {
      enabled: true,
      center: [0.05, -0.9, -5.85], // in front of the plunge mist (world x, y, z)
      radius: 3.2,
      span: 2.45,              // radians of arc covered (≈140°)
      bowWidth: 0.17,          // band thickness as a fraction of radius
      tilt: -0.1,              // radians, leans the arc with the morning/evening sun
      opacity: 0.58,
      intensity: 1.05,
      shimmer: 0.22,           // slow breathing with the mist
      alignMin: 0.05,          // needs the sun behind the camera
      hiddenBelowY: -2.25,     // arc ends sink beneath the plunge pool
    },
    // Screen-space crepuscular rays from the sun's shadow map (visible when facing the sun).
    godrays: {
      enabled: true,
      density: 0.34,
      maxDensity: 0.4,
      distanceAttenuation: 1.6,
      raymarchSteps: 24,
      resolutionScale: 0.4,
      strength: 0.55,
      color: 0xffd49a,
    },
  },

  // Stage 5 — HDR post pipeline (scene pass → GTAO → god rays → DOF → HDR bloom →
  // auto exposure → single tone map → display grade → lens traits).
  post: {
    enabled: true,
    // tone mapping and base exposure are owned by CONFIG.render (toneMapping / exposure)
    ao: {
      enabled: true,
      radius: 1.15,             // metres — contact scale for rocks, trunks, bank grass
      thickness: 0.85,
      samples: 10,
      resolutionScale: 0.65,
      distanceExponent: 1.4,
      distanceFallOff: 1.0,
      strength: 0.82,           // multiplier on the AO term (0 = none, 1 = as computed)
      farFade: [20, 46],        // metres over which AO relaxes to 1.0 (keeps the horizon clean)
    },
    bloom: {
      enabled: true,
      strength: 0.38,           // veiling glare energy above the threshold
      radius: 0.62,
      threshold: 1.08,          // scene-referred HDR luminance: sun, disc, waterfall highlights, fireflies
      smoothWidth: 0.45,
    },
    dof: {
      enabled: true,
      focalRange: 34,           // metres from focus plane to full blur
      bokehScale: 0.38,
    },
    autoExposure: {
      enabled: true,
      // the opening view is metered once at start-up and becomes the reference brightness
      min: 0.8,                 // multipliers on post.exposure
      max: 1.26,
      speedUp: 1.2,
      speedDown: 0.6,
      interval: 10,             // frames between meter readbacks
      deadband: 0.03,
    },
    grade: {
      enabled: true,
      contrast: 1.05,           // applied around mid grey in display space
      saturation: 1.06,
      vibrance: 0.16,           // extra chroma on the least saturated pixels
      shadowTint: [0.975, 0.985, 1.035],   // cool violet lift in the shadows
      highlightTint: [1.035, 1.012, 0.972], // warm golden highlights
      tintStrength: 0.8,
      vignette: 0.2,
      grain: 0.014,             // luminance-weighted sensor grain (stronger in shadows)
      warmth: 0.02,             // red/blue axis shift for the whole frame
    },
  },

  // Stage 6 — procedural Web Audio soundscape (src/audio/soundscape.js). No samples:
  // filtered noise beds, granular bubbles, scheduled bird phrases and pond plips.
  audio: {
    masterVolume: 0.72,       // default when nothing is stored in localStorage
    fallGain: 0.62,           // waterfall roar at its reference distance
    fallRef: 7.5,             // metres — distance at which the fall is at ~half gain
    brookGain: 0.26,
    brookRef: 5.0,
    windBase: 0.05,           // calm-air leaf bed
    windGain: 0.16,           // extra level driven by the shared gust field
    rainGain: 0.30,
    birdGain: 0.085,          // peak gain of a single note
    plipGain: 0.05,           // koi / pond bubbles
    bubbleRate: 9.0,          // brook bubbles per second when right beside the stream
    plipMin: 1.4, plipMax: 5.0,
    birdMin: 2.4, birdMax: 6.8,
  },

  // Low-FPS fallback (src/filmFallback.js): if the valley cannot hold `minFps` after a warm-up,
  // offer the making-of film hosted on the Internet Archive instead of a slideshow.
  fallback: {
    minFps: 10,
    warmupSeconds: 5,      // shader compilation and first uploads do not count
    windowSeconds: 4,      // frames are averaged over a real window, not a single slow frame
    monitorSeconds: 40,    // stop watching after this long (extra windows after the first)
    embed: 'https://archive.org/embed/mistfall-uzairdeveloper223',
    details: 'https://archive.org/details/mistfall-uzairdeveloper223',
  },

  debug: {
    showFps: true,
    logRenderer: true,
  },
};
