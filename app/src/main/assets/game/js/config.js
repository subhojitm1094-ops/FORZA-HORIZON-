export const ASSET_MANIFEST = {
  // User-picked files streamed natively from Android ContentResolver
  userEndpoints: {
    map: '/user-assets/map',
    car: '/user-assets/car',
    driver: '/user-assets/driver',
    sky: '/user-assets/sky',
  },
  // Pre-bundled project asset paths matching user's exact filenames
  bundledEndpoints: {
    map: '/assets/forest dirt map with road.glb',
    car: '/assets/car.glb',
    driver: '/assets/3d Model with rigged.glb',
    skyCandidates: [
      '/assets/sky.hdr',
      '/assets/sky.exr',
      '/assets/sky.jpg',
      '/assets/sky.png',
      '/assets/environment.hdr',
    ],
  },
  dracoDecoderPath: 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/',
};

export const ATMOSPHERE_PRESETS = {
  NEON_DUSK: {
    id: 'NEON_DUSK',
    label: 'Neon Dusk',
    skyZenith: '#071424',
    skyMid: '#132D42',
    skyHorizon: '#D47B46',
    sunColor: '#FFB370',
    sunIntensity: 3.1,
    sunElevationDeg: 14,
    sunAzimuthDeg: 222,
    hemiSky: '#5EA2CC',
    hemiGround: '#101D17',
    hemiIntensity: 0.95,
    fogColor: '#122230',
    fogDensity: 0.0052,
    exposure: 1.12,
    bloomStrength: 0.52,
    bloomThreshold: 0.86,
    bloomRadius: 0.58,
  },
  GOLDEN_DAWN: {
    id: 'GOLDEN_DAWN',
    label: 'Golden Dawn',
    skyZenith: '#183C5E',
    skyMid: '#528099',
    skyHorizon: '#F4B06A',
    sunColor: '#FFD699',
    sunIntensity: 3.6,
    sunElevationDeg: 22,
    sunAzimuthDeg: 135,
    hemiSky: '#9FD0EB',
    hemiGround: '#1F2E1E',
    hemiIntensity: 1.15,
    fogColor: '#3D5663',
    fogDensity: 0.0038,
    exposure: 1.08,
    bloomStrength: 0.36,
    bloomThreshold: 0.92,
    bloomRadius: 0.45,
  },
  MIDNIGHT_OVERDRIVE: {
    id: 'MIDNIGHT_OVERDRIVE',
    label: 'Midnight Neon',
    skyZenith: '#030811',
    skyMid: '#071525',
    skyHorizon: '#0B2F44',
    sunColor: '#56C8FF',
    sunIntensity: 1.25,
    sunElevationDeg: 28,
    sunAzimuthDeg: 300,
    hemiSky: '#23597A',
    hemiGround: '#071012',
    hemiIntensity: 0.62,
    fogColor: '#071521',
    fogDensity: 0.0068,
    exposure: 1.22,
    bloomStrength: 0.72,
    bloomThreshold: 0.76,
    bloomRadius: 0.65,
  },
};

export const CAMERA_MODES = ['CHASE', 'COCKPIT', 'HOOD', 'ORBIT'];

export const DEFAULT_GRAPHICS_CONFIG = {
  bloomEnabled: true,
  aaMode: 'FXAA', // 'FXAA' | 'SMAA' | 'OFF'
  fogEnabled: true,
  clearcoatEnabled: true,
  shadowsEnabled: true,
  atmosphere: 'NEON_DUSK',
};
