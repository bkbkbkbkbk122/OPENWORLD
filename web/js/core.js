// Shared game state, constants and helpers.
import * as THREE from 'three';

export const G = {
  scene: null, camera: null, renderer: null, composer: null,
  dt: 0, time: 0, frame: 0,
  quality: 'high',
  settings: { quality: 'auto', traffic: 1, peds: 1, fpsCap: 60, sensitivity: 1, sound: 0.8, music: 0.5, units: 'mph', showFps: false },
  // shared uniforms for every custom shader in the game
  U: {
    uTime: { value: 0 },
    uNight: { value: 0 },        // 0 day .. 1 full night
    uWet: { value: 0 },          // road wetness
    uWind: { value: 0.3 },       // 0..1
    uWindDir: { value: new THREE.Vector2(1, 0.3).normalize() },
    uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0.2) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uAmbient: { value: new THREE.Color(0.4, 0.5, 0.6) },
    uInteract: { value: [new THREE.Vector4(0, -999, 0, 1), new THREE.Vector4(0, -999, 0, 1), new THREE.Vector4(0, -999, 0, 1), new THREE.Vector4(0, -999, 0, 1)] },
    uCamPos: { value: new THREE.Vector3() },
    uLightning: { value: 0 },
    uHead: { value: new THREE.Vector4(0, 0, 0, 0) },   // player headlights: x, z, heading, intensity
  },
  input: null, world: null, player: null, vehicles: [], peds: [], ui: null, audio: null,
  state: { cash: 2500, wanted: 0, health: 100, stamina: 100, owned: [], garage: [], properties: [], missionsDone: [], outfit: null, stats: { distance: 0, crashes: 0, races: 0, earned: 0, jumps: 0 }, collect: [] },
  paused: true,
  events: new THREE.EventDispatcher(),
};

export const WORLD = {
  N: 18,            // city grid cells per side
  CELL: 100,        // road pitch
  ROAD: 16,         // road width
  WALK: 4,          // sidewalk width
  ORIGIN: -900,     // x/z of first road centerline
  SEA: -0.6,        // sea level
  CURB: 0.15,
};
WORLD.MAX = WORLD.ORIGIN + WORLD.N * WORLD.CELL; // 900

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, t) => { t = clamp((t - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapAngle = a => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export function hash2(x, y) { // deterministic 0..1
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
export function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
export const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

// GLSL helpers shared across shaders
export const GLSL_COMMON = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float h11(float p){ return fract(sin(p*127.1)*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float fbm3(vec2 p){ return vn(p)*.5 + vn(p*2.03)*.25 + vn(p*4.07)*.125; }
`;

export function notify(msg, ms = 3500) { G.ui && G.ui.notify(msg, ms); }
export function fmtMoney(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
