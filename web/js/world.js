// City layout, terrain height, collision and the procedural ground/road surface shader.
import * as THREE from 'three';
import { G, WORLD, clamp, smooth, fbm, hash2, GLSL_COMMON } from './core.js';

export const T = { DOWNTOWN: 0, MIDTOWN: 1, LUXURY: 2, SUBURB: 3, POOR: 4, INDUSTRIAL: 5, PARK: 6, PLAZA: 7, VILLA: 8 };
export const DISTRICT_NAMES = ['Downtown', 'Midtown', 'Ocean Drive', 'Palm Grove', 'Little Havana Heights', 'Port Vice', 'Bayfront Park', 'Central Plaza', 'Vista Hills'];
export const DISTRICT_COLORS = ['#3a4a66', '#4a5060', '#d58aa6', '#5d7a4c', '#7a5a46', '#5a5a52', '#3f7a3a', '#6a6a78', '#7aa36a'];

const { N, CELL, ROAD, WALK, ORIGIN, MAX, CURB, SEA } = WORLD;
const HALF_ROAD = ROAD / 2;

export function blockType(i, j) {
  if (i < 0 || j < 0 || i >= N || j >= N) return -1;
  if ((i === 8 || i === 9) && j === 2) return T.PARK;
  if (i === 13 && j === 9) return T.PARK;
  if (i === 3 && j === 13) return T.PARK;
  if (i === 8 && j === 8) return T.PLAZA;
  const cx = i - 8.5, cz = j - 8.5, d = Math.max(Math.abs(cx), Math.abs(cz));
  if (d < 3) return T.DOWNTOWN;
  if (i >= 15 && j <= 11) return T.LUXURY;
  if (i >= 13 && j >= 12) return T.INDUSTRIAL;
  if (j <= 2) return T.VILLA;
  if (i <= 4 && j >= 3 && j <= 11) return T.POOR;
  if ((i <= 6 && j >= 12) || j >= 15) return T.SUBURB;
  return T.MIDTOWN;
}

// --- island / bridge / airport geometry ---------------------------------------------
export const ISLAND = { x: 1560, z: -120, r: 250 };
export const BRIDGE = { z: -100, x0: 912, x1: 1330, deck: 10, ramp: 95 };
export const AIRPORT = { x0: -720, x1: 520, z0: 990, z1: 1480, runwayZ: 1250, runwayW: 46 };
const DOCK_Z = 300; // shore south of this z is concrete docks

export function districtAt(x, z) {
  if (x > MAX + 8) { const d = Math.hypot(x - ISLAND.x, z - ISLAND.z); return d < ISLAND.r + 40 ? 'Paradise Key' : 'Vice Bay'; }
  if (z > MAX + 40 && x > AIRPORT.x0 - 60 && x < AIRPORT.x1 + 60) return 'Vice Bay International';
  const i = Math.floor((x - ORIGIN) / CELL), j = Math.floor((z - ORIGIN) / CELL);
  const t = blockType(i, j);
  return t < 0 ? 'Sierra Countryside' : DISTRICT_NAMES[t];
}

function terrainRaw(x, z) {
  // countryside hills outside the flat city/airport zone, ocean to the east
  if (x > MAX + 8) {
    const di = Math.hypot(x - ISLAND.x, z - ISLAND.z);
    let h;
    if (z < DOCK_Z || x > 1100) {
      h = CURB - (x - (MAX + 8)) * 0.0085;              // beach slope
      h = Math.max(h, -14 + 0 * x);
      if (x > 1060) h = Math.min(h, -0.75 - (x - 1060) * 0.05);
      h = Math.max(h, -16);
    } else {
      h = x < 995 ? CURB + 0.85 : -12;                    // docks quay
    }
    // island
    const isl = 1 - smooth(ISLAND.r - 60, ISLAND.r + 60, di);
    if (isl > 0) {
      const top = 2.2 + fbm(x * 0.01, z * 0.01, 3) * 8 * smooth(ISLAND.r * 0.9, 0, di);
      h = Math.max(h, -16 + (top + 16) * isl);
    }
    return h;
  }
  // distance outside the flat zone
  let dx = 0, dz = 0;
  const inAirX = x > AIRPORT.x0 - 80 && x < AIRPORT.x1 + 80;
  const zMax = inAirX ? AIRPORT.z1 + 80 : MAX + 30;
  if (x < ORIGIN - 30) dx = ORIGIN - 30 - x;
  if (z < ORIGIN - 30) dz = ORIGIN - 30 - z;
  else if (z > zMax) dz = z - zMax;
  let out = Math.hypot(dx, dz);
  // keep extended highways flat
  const roadFlat = Math.min(Math.abs(x - 0), Math.abs(z - 0));
  const ramp = smooth(0, 380, out);
  let h = ramp * (fbm(x * 0.0022 + 3.1, z * 0.0022 - 1.7, 5) * 140 + smooth(250, 1400, out) * 260 * fbm(x * 0.0009, z * 0.0009, 3));
  const fl = smooth(30, 70, roadFlat);
  h = h * fl;
  return h;
}

export function bridgeHeight(x, z) {
  if (Math.abs(z - BRIDGE.z) > 9 || x < BRIDGE.x0 || x > BRIDGE.x1 + 60) return null;
  const { x0, x1, deck, ramp } = BRIDGE;
  if (x < x0 + ramp) return CURB + (deck - CURB) * smooth(x0, x0 + ramp, x);
  if (x < x1) return deck;
  const isl = terrainRaw(x, z);
  return Math.max(isl, deck + (isl - deck) * smooth(x1, x1 + 60, x));
}

// stunt ramps: {x, z, h (heading), len, w, ht}
export const RAMPS = [];
function rampHeight(x, z) {
  for (const r of RAMPS) {
    const dx = x - r.x, dz = z - r.z; const fx = Math.sin(r.h), fz = Math.cos(r.h);
    const a = dx * fx + dz * fz, l = dx * fz - dz * fx;
    if (a > 0 && a < r.len && Math.abs(l) < r.w / 2) return r.base + r.ht * (a / r.len);
  }
  return null;
}
// Gameplay ground height (what wheels and feet stand on)
export function groundHeight(x, z) {
  const b = bridgeHeight(x, z); if (b !== null) return b;
  if (RAMPS.length) { const rh = rampHeight(x, z); if (rh !== null) return rh; }
  if (x >= ORIGIN - 8 && x <= MAX + 8 && z >= ORIGIN - 8 && z <= MAX + 8) {
    const lx = ((x - ORIGIN) % CELL + CELL) % CELL, lz = ((z - ORIGIN) % CELL + CELL) % CELL;
    const inBlock = lx > HALF_ROAD && lx < CELL - HALF_ROAD && lz > HALF_ROAD && lz < CELL - HALF_ROAD;
    if (inBlock && x > ORIGIN && x < MAX && z > ORIGIN && z < MAX) return CURB;
    return 0;
  }
  return terrainRaw(x, z);
}
export const terrainHeight = terrainRaw;

export function isRoad(x, z) {
  if (x >= ORIGIN - 8 && x <= MAX + 8 && z >= ORIGIN - 8 && z <= MAX + 8) {
    const lx = ((x - ORIGIN) % CELL + CELL) % CELL, lz = ((z - ORIGIN) % CELL + CELL) % CELL;
    return lx < HALF_ROAD || lx > CELL - HALF_ROAD || lz < HALF_ROAD || lz > CELL - HALF_ROAD;
  }
  return Math.abs(x) < HALF_ROAD || Math.abs(z) < HALF_ROAD;
}

// ------------------------------------------------------------------ collision
export class Collision {
  constructor() { this.cell = 25; this.map = new Map(); this.boxes = []; }
  key(cx, cz) { return cx * 100000 + cz; }
  add(minX, minZ, maxX, maxZ, h = 100, tag = 'b', minY = -100) {
    const b = { minX, minZ, maxX, maxZ, h, minY, tag, id: this.boxes.length };
    this.boxes.push(b);
    const c = this.cell;
    for (let cx = Math.floor(minX / c); cx <= Math.floor(maxX / c); cx++)
      for (let cz = Math.floor(minZ / c); cz <= Math.floor(maxZ / c); cz++) {
        const k = this.key(cx, cz); let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(b);
      }
    return b;
  }
  query(x, z, r, out = []) {
    out.length = 0; const c = this.cell; const seen = Collision._seen || (Collision._seen = new Set()); seen.clear();
    for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++)
      for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++) {
        const a = this.map.get(this.key(cx, cz)); if (!a) continue;
        for (const b of a) if (!seen.has(b.id)) { seen.add(b.id); out.push(b); }
      }
    return out;
  }
  // push a circle (x,z,r) at height y out of boxes. returns {x,z,nx,nz,hit}
  resolve(x, z, r, y = 0, height = 1.8) {
    const res = { x, z, nx: 0, nz: 0, hit: false, box: null };
    const list = this.query(x, z, r + 1, Collision._tmp || (Collision._tmp = []));
    for (const b of list) {
      if (y > b.h - 0.05 || y + height < b.minY) continue;
      const px = clamp(res.x, b.minX, b.maxX), pz = clamp(res.z, b.minZ, b.maxZ);
      let dx = res.x - px, dz = res.z - pz; const d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        let d = Math.sqrt(d2), nx, nz;
        if (d < 1e-4) { // center inside: push out along smallest axis
          const l = res.x - b.minX, rr = b.maxX - res.x, t = res.z - b.minZ, bb = b.maxZ - res.z; const m = Math.min(l, rr, t, bb);
          if (m === l) { nx = -1; nz = 0; d = -l; } else if (m === rr) { nx = 1; nz = 0; d = -rr; } else if (m === t) { nx = 0; nz = -1; d = -t; } else { nx = 0; nz = 1; d = -bb; }
        } else { nx = dx / d; nz = dz / d; }
        const push = r - d; res.x += nx * push; res.z += nz * push;
        res.nx += nx; res.nz += nz; res.hit = true; res.box = b;
      }
    }
    if (res.hit) { const l = Math.hypot(res.nx, res.nz) || 1; res.nx /= l; res.nz /= l; }
    return res;
  }
  // highest box top under point (for standing on roofs/props)
  topAt(x, z, y) {
    let top = -Infinity;
    for (const b of this.query(x, z, 0.5, Collision._tmp2 || (Collision._tmp2 = [])))
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.h <= y + 0.6 && b.h > top) top = b.h;
    return top;
  }
  raycast(ox, oz, dx, dz, maxD) { // 2D ray vs boxes, returns distance
    let best = maxD; const steps = Math.ceil(maxD / 10);
    for (let s = 0; s <= steps; s++) {
      const px = ox + dx * s * 10, pz = oz + dz * s * 10;
      for (const b of this.query(px, pz, 8, Collision._tmp3 || (Collision._tmp3 = []))) {
        const tx1 = (b.minX - ox) / (dx || 1e-9), tx2 = (b.maxX - ox) / (dx || 1e-9);
        const tz1 = (b.minZ - oz) / (dz || 1e-9), tz2 = (b.maxZ - oz) / (dz || 1e-9);
        const tmin = Math.max(Math.min(tx1, tx2), Math.min(tz1, tz2)), tmax = Math.min(Math.max(tx1, tx2), Math.max(tz1, tz2));
        if (tmax >= Math.max(0, tmin) && tmin < best && tmin >= 0) best = tmin;
      }
      if (best < s * 10) break;
    }
    return best;
  }
}

// ------------------------------------------------------------------ ground shader
export function makeBlockTexture() {
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = (j * N + i) * 4; data[o] = blockType(i, j) * 20; data[o + 3] = 255; }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t;
}

export const GROUND_GLSL = /* glsl */`
uniform sampler2D uBlocks;
uniform float uTime, uNight, uWet; uniform vec4 uHead;
varying vec3 vWP; varying vec3 vWN;
${GLSL_COMMON}
const float ORIGIN = ${ORIGIN.toFixed(1)}; const float CELLW = ${CELL.toFixed(1)}; const float MAXC = ${MAX.toFixed(1)};
const float HR = ${HALF_ROAD.toFixed(1)}; const float WALKW = ${WALK.toFixed(1)};

// returns albedo, roughness in .w ; emissive out param; puddle mask out
vec4 groundSurface(vec3 p, vec3 n, out vec3 emis, out float puddle, out float metal){
  emis = vec3(0.); puddle = 0.; metal = 0.;
  vec2 q = p.xz;
  float lx = mod(q.x - ORIGIN, CELLW), lz = mod(q.y - ORIGIN, CELLW);
  bool inCity = q.x > ORIGIN-HR && q.x < MAXC+HR && q.y > ORIGIN-HR && q.y < MAXC+HR;
  float dX = min(lx, CELLW-lx), dZ = min(lz, CELLW-lz);   // distance to nearest road centerline
  bool roadX = inCity && dX < HR;  // road running along z (constant x)
  bool roadZ = inCity && dZ < HR;
  bool hwy = !inCity && (abs(q.x) < HR && q.y < -800. || abs(q.y) < HR && q.x < -800. || abs(q.x) < HR && q.y > 890. && q.y < 1000.);
  bool bridgeDeck = abs(q.y - (${BRIDGE.z.toFixed(1)})) < 8.1 && q.x > MAXC + 7. && q.x < 1395. && p.y > 0.14;
  hwy = hwy || bridgeDeck;
  bool airport = q.y > ${AIRPORT.z0.toFixed(1)} && q.y < ${AIRPORT.z1.toFixed(1)} && q.x > ${AIRPORT.x0.toFixed(1)} && q.x < ${AIRPORT.x1.toFixed(1)};
  float n1 = fbm3(q*0.35), n2 = vn(q*3.1), n3 = fbm3(q*0.02);
  vec3 col; float rough;
  bool onSlab = p.y > 0.08 && inCity && !(roadX||roadZ);
  if ((roadX || roadZ || hwy) && !onSlab && !(airport && !hwy)) {
    // asphalt
    col = vec3(0.085,0.088,0.095) * (0.75 + 0.5*n1) * (0.9+0.2*n2);
    col = mix(col, vec3(0.06), smoothstep(.62,.7,fbm3(q*0.08)) * .6);   // patches
    rough = 0.82 - n2*0.1;
    float lat = roadX && !roadZ ? q.x - (q.x - lx + (lx > CELLW*.5 ? CELLW : 0.)) : q.y - (q.y - lz + (lz > CELLW*.5 ? CELLW : 0.));
    float along = roadX && !roadZ ? q.y : q.x;
    if (hwy) { lat = abs(q.x) < HR ? q.x : q.y; along = abs(q.x) < HR ? q.y : q.x; }
    if (bridgeDeck) { lat = q.y - (${BRIDGE.z.toFixed(1)}); along = q.x; }
    float al = abs(lat);
    bool inter = roadX && roadZ;
    vec3 white = vec3(0.78), yellow = vec3(0.85,0.62,0.12);
    if (!inter) {
      // tyre wear darkening in wheel tracks
      col *= 1. - 0.18*smoothstep(1.2,0.,abs(mod(al,4.)-2.0+0.9)) - 0.18*smoothstep(1.2,0.,abs(mod(al,4.)-2.0-0.9));
      float m = 0.;
      m += step(abs(al-0.18),0.08);                       // double yellow center
      float yl = m;
      m += step(abs(al-4.0),0.08)*step(fract(along/9.),0.45); // lane divider dashes
      m += step(abs(al-7.45),0.09);                        // edge lines
      // crosswalks near intersections
      float dAlong = roadX && !roadZ ? dZ : dX;
      if (dAlong > HR+0.4 && dAlong < HR+4.2 && al < 7.3) m += step(fract(along*0. + lat/1.3),0.55);
      if (dAlong > HR+4.8 && dAlong < HR+5.3 && al < 7.3 && al > 0.4) m += 1.;  // stop lines
      m = clamp(m,0.,1.) * (0.75 + 0.25*n2) * (1. - smoothstep(.55,.8,fbm3(q*0.9))*.5);
      col = mix(col, yl > 0. ? yellow : white, m*0.92); rough = mix(rough, 0.6, m);
    }
    // wet roads: darker + puddles in the low spots
    float pd = smoothstep(0.55, 0.68, fbm3(q*0.11 + 7.3) + n2*0.05) * uWet;
    puddle = pd;
    col *= mix(1., 0.55, uWet);
    rough = mix(rough, 0.25, uWet*0.8);
    rough = mix(rough, 0.03, pd);
    col = mix(col, col*0.6, pd);
  } else if (onSlab) {
    // block surface: sidewalk ring, then lot depending on district
    float ex = min(lx, CELLW-lx) - HR, ez = min(lz, CELLW-lz) - HR;   // distance from curb
    float e = min(ex, ez);
    vec2 bi = floor((q - ORIGIN)/CELLW);
    float bt = floor(texture2D(uBlocks, (bi+.5)/${N.toFixed(1)}).r*255./20. + .5);
    if (e < WALKW) {
      vec2 tq = q/1.5; vec2 g = abs(fract(tq)-.5);
      float joint = smoothstep(.47,.5,max(g.x,g.y));
      col = vec3(0.4,0.39,0.37) * (0.85+0.25*h21(floor(tq))) * (0.9+0.15*n1);
      col = mix(col, vec3(0.3), joint*.5);
      if (e < 0.35) col = vec3(0.5,0.49,0.46)*(0.9+0.1*n2);  // curb stone
      rough = 0.85;
    } else if (bt == 6.) { // park: grass with paths
      col = mix(vec3(0.16,0.25,0.07), vec3(0.24,0.32,0.1), n1) * (0.85+0.3*n3);
      float path = min(abs(fract((q.x+q.y)/70.)-.5)*70., abs(fract((q.x-q.y)/70.)-.5)*70.);
      if (path < 1.6) col = vec3(0.55,0.5,0.4)*(0.85+0.2*n2);
      rough = 0.95;
    } else if (bt == 3. || bt == 8.) { // lawns
      col = mix(vec3(0.17,0.27,0.08), vec3(0.26,0.34,0.12), n1) * (0.85+0.3*n3);
      rough = 0.95;
    } else if (bt == 4.) { // patchy dirt + concrete
      col = mix(vec3(0.33,0.29,0.22), vec3(0.2,0.24,0.1), smoothstep(.4,.6,n1)) * (0.8+0.3*n2);
      rough = 0.95;
    } else if (bt == 5.) { // industrial concrete
      col = vec3(0.4,0.39,0.36) * (0.75+0.35*n1);
      col = mix(col, col*0.5, smoothstep(.6,.75,fbm3(q*0.05))*.6);
      float ln = step(abs(fract(q.x/6.)-.5)*6., 0.08);
      col = mix(col, vec3(0.8,0.65,0.1), ln*.6*step(fract(q.y/40.),.3));
      rough = 0.9;
    } else if (bt == 2.) { // ocean drive pavers
      vec2 tq = q*vec2(1.,2.); tq.x += floor(tq.y)*.5; vec2 g = abs(fract(tq)-.5);
      col = mix(vec3(0.55,0.46,0.4), vec3(0.45,0.36,0.33), h21(floor(tq))) * (0.85+0.2*n1);
      col *= 1. - smoothstep(.44,.5,max(g.x,g.y))*.35; rough = .8;
    } else { // plaza stone
      vec2 tq = q/3.; vec2 g = abs(fract(tq)-.5);
      col = mix(vec3(0.46,0.44,0.4), vec3(0.38,0.36,0.34), h21(floor(tq))) * (0.85+0.2*n1);
      col *= 1. - smoothstep(.47,.5,max(g.x,g.y))*.4; rough = .7;
    }
    col *= mix(1., 0.62, uWet); rough = mix(rough, 0.35, uWet*.7);
  } else if (airport) {
    col = vec3(0.32,0.33,0.33) * (0.8+0.3*n1); rough = .85;
    float rz = abs(q.y - ${AIRPORT.runwayZ.toFixed(1)});
    if (rz < ${(AIRPORT.runwayW / 2).toFixed(1)}) {
      col = vec3(0.11)*(0.8+0.4*n1);
      float m = step(rz, 0.5)*step(fract(q.x/30.),.5) + step(abs(rz-21.),.4);
      float th = step(abs(q.x-(${AIRPORT.x0.toFixed(1)}+60.)),15.) + step(abs(q.x-(${AIRPORT.x1.toFixed(1)}-60.)),15.);
      m += th*step(fract(q.y/3.),.5)*step(rz,18.);
      col = mix(col, vec3(.85), clamp(m,0.,1.));
    } else if (abs(q.y - ${(AIRPORT.runwayZ - 110).toFixed(1)}) < 12.) {
      col = vec3(0.14)*(0.8+0.4*n1); col = mix(col, vec3(.85,.65,.1), step(abs(q.y-${(AIRPORT.runwayZ - 110).toFixed(1)}),.2));
    } else if (q.y < ${(AIRPORT.z0 + 140).toFixed(1)}) {
      col = vec3(0.36,0.36,0.35)*(0.85+0.2*n1);
    } else { col = mix(vec3(0.11,0.18,0.05), vec3(0.2,0.26,0.08), n1); rough = .95; }
    col *= mix(1., 0.6, uWet); rough = mix(rough, .3, uWet*.7);
  } else {
    // natural terrain: sand near the coast, grass, dirt, rock on steep slopes
    float slope = 1. - n.y;
    vec3 grass = mix(vec3(0.1,0.17,0.04), vec3(0.22,0.26,0.09), n1) * (0.8 + 0.4*n3);
    vec3 dirt = vec3(0.32,0.26,0.19)*(0.8+0.3*n2);
    vec3 rock = vec3(0.4,0.39,0.37)*(0.7+0.5*fbm3(q*0.2));
    col = mix(grass, dirt, smoothstep(.55,.7,fbm3(q*0.013)));
    col = mix(col, rock, smoothstep(.18,.35,slope));
    col = mix(col, vec3(0.92), smoothstep(160.,200.,p.y + n3*30.) * smoothstep(.35,.2,slope)); // snow caps
    rough = .95;
    float sand = q.x > MAXC + 6. ? 1. : 0.;
    if (sand > 0.) {
      vec3 dry = vec3(0.52,0.45,0.34) * (0.9+0.12*n2) * (0.93+0.1*n1);
      vec3 wetS = vec3(0.55,0.47,0.36);
      float wetness = smoothstep(${(SEA + 0.9).toFixed(2)}, ${(SEA + 0.1).toFixed(2)}, p.y);
      col = mix(dry, wetS, wetness);
      rough = mix(.95, .35, wetness);
      if (p.y > ${(CURB + 0.5).toFixed(2)} && q.y > ${DOCK_Z.toFixed(1)} && q.x < 1000.) { col = vec3(0.42,0.41,0.39)*(0.8+0.3*n1); rough=.9; } // dock concrete
      col = mix(col, vec3(0.35,0.45,0.2)*(0.8+0.3*n1), smoothstep(3.,4.5,p.y)*step(1100.,q.x)); // island vegetation
    }
    col *= mix(1., 0.7, uWet); rough = mix(rough, 0.5, uWet*.6);
  }
  // night: street lamp light pools along every road
  if (uNight > 0.01 && inCity) {
    float lampAlongX = mod(q.y - ORIGIN - 12.5, 25.) - 12.5;  // lamps every 25m along z on x-roads
    float lampAlongZ = mod(q.x - ORIGIN - 12.5, 25.) - 12.5;
    float sideX = dX - (HR + 1.0); float sideZ = dZ - (HR + 1.0);
    float l1 = exp(-(sideX*sideX + lampAlongX*lampAlongX)/60.);
    float l2 = exp(-(sideZ*sideZ + lampAlongZ*lampAlongZ)/60.);
    vec3 lampCol = vec3(1.0,0.72,0.42);
    emis += lampCol * (l1 + l2) * col * 3.2 * uNight;
  }
  // player car headlights projected onto the ground
  if (uHead.w > 0.01) {
    vec2 d = q - uHead.xy; vec2 f = vec2(sin(uHead.z), cos(uHead.z)); float along = dot(d, f); float lat = dot(d, vec2(f.y, -f.x));
    if (along > 0.5 && along < 60.) {
      float cone = smoothstep(along * 0.42 + 1.2, along * 0.12, abs(lat));
      float fall = smoothstep(60., 6., along) * smoothstep(0.5, 4., along);
      emis += vec3(1., .95, .85) * col * cone * fall * uHead.w * 5.;
    }
  }
  return vec4(col, rough);
}
`;

export function makeGroundMaterial(blockTex) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBlocks = { value: blockTex };
    sh.uniforms.uTime = G.U.uTime; sh.uniforms.uNight = G.U.uNight; sh.uniforms.uWet = G.U.uWet; sh.uniforms.uHead = G.U.uHead;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix*vec4(position,1.)).xyz; vWN = normalize(mat3(modelMatrix)*normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GROUND_GLSL + '\nvec3 gEmis; float gPud; float gMetal; vec4 gSurf;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ngSurf = groundSurface(vWP, normalize(vWN), gEmis, gPud, gMetal); diffuseColor.rgb = gSurf.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gSurf.w;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gPud > 0.01 && uWet > 0.05) { // raindrop ripples in puddles
          vec2 rq = vWP.xz*2.0; vec2 ci = floor(rq); vec2 cf = fract(rq)-.5;
          float ph = fract(uTime*1.3 + h21(ci)); float rr = length(cf - (vec2(h21(ci+3.1),h21(ci+7.7))-.5)*.5);
          float ring = sin((rr - ph*.6)*40.) * smoothstep(.6,.0,ph) * smoothstep(.3,.0,abs(rr-ph*.6));
          normal = normalize(normal + (viewMatrix*vec4(cf.x*ring*.6,0.,cf.y*ring*.6,0.)).xyz * gPud);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gEmis;');
  };
  return mat;
}

export function buildGround(scene, mat) {
  // big terrain sheet (rings of decreasing detail would be nicer; one grid keeps it simple and fast)
  const size = 7000, seg = 350;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), z = pos.getZ(k);
    pos.setY(k, terrainRaw(x, z) - (x > ORIGIN - 9 && x < MAX + 9 && z > ORIGIN - 9 && z < MAX + 9 ? 0.0 : 0));
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.name = 'terrain';
  scene.add(mesh);
  // finer beach strip so the shoreline is smooth
  const bgeo = new THREE.PlaneGeometry(320, 1300, 80, 130).rotateX(-Math.PI / 2);
  const bp = bgeo.attributes.position;
  for (let k = 0; k < bp.count; k++) { const x = bp.getX(k) + MAX + 8 + 160, z = bp.getZ(k) - 350; bp.setXYZ(k, x, terrainRaw(x, z) + 0.03, z); }
  bgeo.computeVertexNormals();
  const beach = new THREE.Mesh(bgeo, mat); beach.receiveShadow = true; scene.add(beach);
  // raised block slabs (sidewalks + lots), one merged mesh
  const slabs = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = ORIGIN + i * CELL + HALF_ROAD, z0 = ORIGIN + j * CELL + HALF_ROAD, w = CELL - ROAD;
    const g = new THREE.BoxGeometry(w, CURB, w, 1, 1, 1); g.translate(x0 + w / 2, CURB / 2, z0 + w / 2); slabs.push(g);
  }
  const slabGeo = mergeSimple(slabs);
  const slab = new THREE.Mesh(slabGeo, mat); slab.receiveShadow = true; scene.add(slab);
  return { terrain: mesh, slab };
}

// cheap merge for non-indexed or indexed geometries with identical attribute sets
export function mergeSimple(geos) {
  const attrs = Object.keys(geos[0].attributes);
  let vCount = 0, iCount = 0;
  for (const g of geos) { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  const arrays = {};
  for (const a of attrs) arrays[a] = new Float32Array(vCount * geos[0].attributes[a].itemSize);
  const index = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const g of geos) {
    for (const a of attrs) { const src = g.attributes[a]; arrays[a].set(src.array, vo * src.itemSize); }
    if (g.index) { for (let k = 0; k < g.index.count; k++) index[io++] = g.index.array[k] + vo; }
    else for (let k = 0; k < g.attributes.position.count; k++) index[io++] = k + vo;
    vo += g.attributes.position.count;
  }
  for (const a of attrs) out.setAttribute(a, new THREE.BufferAttribute(arrays[a], geos[0].attributes[a].itemSize));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

// road graph helpers (intersections at every road crossing)
export function nearestRoadLine(v) { return Math.round((v - ORIGIN) / CELL) * CELL + ORIGIN; }
export function inCityBounds(x, z, m = 0) { return x > ORIGIN - m && x < MAX + m && z > ORIGIN - m && z < MAX + m; }
export { HALF_ROAD };
