// Vegetation: GPU grass that bends in wind and parts around the player and vehicles,
// leaf-card broadleaf trees, palms with alpha fronds, conifers and bushes. All sway in the wind.
import * as THREE from 'three';
import { G, WORLD, rng, fbm, hash2, clamp, GLSL_COMMON } from './core.js';
import { T, blockType, terrainHeight, groundHeight, isRoad, ISLAND, HALF_ROAD, AIRPORT } from './world.js';

const { N, CELL, ORIGIN, MAX, CURB } = WORLD;
const MASK = { x0: -1700, z0: -1700, size: 3600, res: 768 };

// --------------------------------------------------------------- canvas textures
function leafTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const r = rng(11);
  for (let k = 0; k < 220; k++) {
    const px = 128 + (r() - .5) * 220 * Math.sqrt(r()), py = 128 + (r() - .5) * 220 * Math.sqrt(r());
    if (Math.hypot(px - 128, py - 128) > 118) continue;
    const g = 70 + r() * 90, a = r() * Math.PI;
    x.fillStyle = `rgb(${30 + r() * 40},${g},${20 + r() * 25})`;
    x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.ellipse(0, 0, 9 + r() * 6, 4 + r() * 2, 0, 0, Math.PI * 2); x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function barkTexture(palm) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d'); const r = rng(palm ? 3 : 4);
  x.fillStyle = palm ? '#8d7b62' : '#4e3d2e'; x.fillRect(0, 0, 64, 256);
  if (palm) for (let y = 0; y < 256; y += 9) { x.fillStyle = `rgba(40,30,20,${0.35 + r() * 0.3})`; x.fillRect(0, y, 64, 3); x.fillStyle = 'rgba(200,180,150,.25)'; x.fillRect(0, y + 3, 64, 2); }
  else for (let k = 0; k < 90; k++) { x.fillStyle = `rgba(20,14,10,${0.3 + r() * 0.4})`; x.fillRect(r() * 64, r() * 256, 2 + r() * 3, 10 + r() * 40); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, palm ? 4 : 2); return t;
}
function frondTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.strokeStyle = '#4a5a22'; x.lineWidth = 5; x.beginPath(); x.moveTo(0, 64); x.lineTo(512, 64); x.stroke();
  for (let i = 4; i < 500; i += 7) {
    const len = 58 * Math.sin(Math.PI * Math.min(1, i / 480)) + 6;
    const g = 90 + (i % 21) * 3;
    x.strokeStyle = `rgb(${40 + (i % 13)},${g},${30})`; x.lineWidth = 4;
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(i, 64); x.quadraticCurveTo(i + 10, 64 + s * len * 0.5, i + 22, 64 + s * len); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// --------------------------------------------------------------- grass density/height mask
export function grassAt(x, z, world) {
  if (x > MAX + 6) { // island interior only
    const d = Math.hypot(x - ISLAND.x, z - ISLAND.z); if (d > ISLAND.r * 0.8) return 0;
    return terrainHeight(x, z) > 3.2 ? 0.8 : 0;
  }
  const inCity = x > ORIGIN - 8 && x < MAX + 8 && z > ORIGIN - 8 && z < MAX + 8;
  if (inCity) {
    if (isRoad(x, z)) return 0;
    const lx = ((x - ORIGIN) % CELL + CELL) % CELL, lz = ((z - ORIGIN) % CELL + CELL) % CELL;
    const e = Math.min(lx, CELL - lx, lz, CELL - lz) - HALF_ROAD;
    if (e < WORLD.WALK + 0.5) return 0;
    const t = blockType(Math.floor((x - ORIGIN) / CELL), Math.floor((z - ORIGIN) / CELL));
    if (t === T.PARK) {
      const p1 = Math.abs(((x + z) / 70 % 1 + 1) % 1 - .5) * 70, p2 = Math.abs(((x - z) / 70 % 1 + 1) % 1 - .5) * 70;
      return Math.min(p1, p2) < 2.2 ? 0 : 1;
    }
    if (t === T.SUBURB || t === T.VILLA) return 0.9;
    if (t === T.POOR) return fbm(x * .1, z * .1, 2) > 0.5 ? 0.6 : 0;
    return 0;
  }
  if (z > AIRPORT.z0 && z < AIRPORT.z1 && x > AIRPORT.x0 && x < AIRPORT.x1) {
    if (Math.abs(z - AIRPORT.runwayZ) < 40 || Math.abs(z - (AIRPORT.runwayZ - 110)) < 16 || z < AIRPORT.z0 + 150) return 0;
    return 0.7;
  }
  if (Math.abs(x) < HALF_ROAD + 1 || Math.abs(z) < HALF_ROAD + 1) return 0;
  const h = terrainHeight(x, z);
  if (h > 150) return 0;
  const dirt = fbm(x * 0.013, z * 0.013, 3);
  return dirt > 0.6 ? 0.15 : 0.95;
}

function buildMask(world) {
  const { res, x0, z0, size } = MASK;
  const data = new Uint16Array(res * res * 4);
  const toH = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = x0 + (i + .5) / res * size, z = z0 + (j + .5) / res * size;
    const g = grassAt(x, z, world);
    const h = g > 0 ? groundHeight(x, z) : 0;
    const o = (j * res + i) * 4;
    data[o] = toH(g); data[o + 1] = toH(h); data[o + 2] = toH(fbm(x * .02, z * .02, 2)); data[o + 3] = toH(1);
  }
  // knock out building footprints
  for (const b of world.collision.boxes) {
    const i0 = Math.floor((b.minX - x0) / size * res), i1 = Math.ceil((b.maxX - x0) / size * res);
    const j0 = Math.floor((b.minZ - z0) / size * res), j1 = Math.ceil((b.maxZ - z0) / size * res);
    for (let j = Math.max(0, j0); j <= Math.min(res - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(res - 1, i1); i++) data[(j * res + i) * 4] = 0;
  }
  const tex = new THREE.DataTexture(data, res, res, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

// --------------------------------------------------------------- grass
function makeGrass(world, count) {
  const tile = count > 60000 ? 110 : count > 30000 ? 90 : count > 10000 ? 70 : 50;
  // blade: 4 segments, tapered
  // a clump of 3 thin curved blades per instance
  const segs = 4, blade = new THREE.InstancedBufferGeometry();
  const pos = [], uvs = [], idx = [];
  for (let b = 0; b < 3; b++) {
    const a = b * 2.1, ox = Math.cos(a * 1.7) * 0.07, oz = Math.sin(a * 1.3) * 0.07, base = pos.length / 3;
    const ca = Math.cos(a), sa = Math.sin(a), hs = 0.75 + b * 0.15;
    for (let sgm = 0; sgm <= segs; sgm++) { const t = sgm / segs, w = 0.028 * (1 - t * 0.9); const lean = t * t * 0.12;
      for (const sd of [-1, 1]) { pos.push(ox + ca * w * sd + lean * sa, t * hs, oz + sa * w * sd - lean * ca); uvs.push(sd < 0 ? 0 : 1, t); } }
    for (let sgm = 0; sgm < segs; sgm++) { const q = base + sgm * 2; idx.push(q, q + 1, q + 3, q, q + 3, q + 2); }
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  blade.setIndex(idx);
  const off = new Float32Array(count * 4); const r = rng(5);
  for (let k = 0; k < count; k++) { off[k * 4] = r() * tile; off[k * 4 + 1] = r() * tile; off[k * 4 + 2] = r(); off[k * 4 + 3] = r(); }
  blade.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
  blade.instanceCount = count;
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMask: { value: world.grassMask }, uTile: { value: tile } }]),
    vertexShader: /* glsl */`
      uniform sampler2D uMask; uniform float uTile, uTime, uWind; uniform vec2 uWindDir; uniform vec4 uInteract[4]; uniform vec3 uCamPos;
      attribute vec4 aOff; varying vec2 vUv; varying float vShade; varying float vDry; varying vec3 vWP;
      #include <fog_pars_vertex>
      void main(){
        vec2 c = floor(uCamPos.xz);
        vec2 wp = c + mod(aOff.xy - c + uTile*.5, uTile) - uTile*.5;
        vec2 muv = (wp - vec2(${MASK.x0.toFixed(1)}, ${MASK.z0.toFixed(1)})) / ${MASK.size.toFixed(1)};
        vec4 m = texture2D(uMask, muv);
        float dens = m.r; float d = length(wp - uCamPos.xz);
        float fade = 1. - smoothstep(uTile*.32, uTile*.5, d);
        float hgt = (0.28 + aOff.z*0.32) * step(aOff.w, dens) * smoothstep(0.5, 0.75, dens) * fade * (0.75 + 0.5*m.b);
        float ang = aOff.w * 6.2831;
        vec3 p = position * step(0.02, hgt); p.y *= hgt;
        float t = clamp(position.y, 0., 1.); // 0..1 along blade
        // wind: gusts travelling across the field
        float gust = sin(dot(wp, uWindDir)*0.15 - uTime*(1.2+uWind*2.) + aOff.z*2.)*.5+.5;
        float sway = (0.15 + uWind*0.9) * (0.4 + 0.6*gust) + sin(uTime*3. + aOff.w*20.)*0.05*(1.+uWind*2.);
        vec2 bend = uWindDir * sway;
        // push away from player / vehicles
        float flatF = 0.;
        for (int i=0;i<4;i++){ vec4 I = uInteract[i]; vec2 dv = wp - I.xz; float dl = length(dv); float f = 1. - smoothstep(I.w*0.4, I.w, dl);
          if (abs(I.y - m.g) < 3.) { bend += normalize(dv + 1e-4) * f * 1.6; flatF = max(flatF, f); } }
        float bt = t*t;
        vec3 world = vec3(wp.x, m.g, wp.y);
        vec3 local = vec3(cos(ang)*p.x - sin(ang)*p.z, p.y*(1.-flatF*.6), sin(ang)*p.x + cos(ang)*p.z);
        local.xz += bend * bt * hgt;
        local.y -= length(bend)*bt*hgt*.35;
        vec4 mvPosition = modelViewMatrix * vec4(world + local, 1.);
        vUv = uv; vShade = 0.55 + 0.45*t; vDry = m.b; vWP = world + local;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uSunDir, uSunColor, uAmbient; uniform float uNight, uWet;
      varying vec2 vUv; varying float vShade; varying float vDry; varying vec3 vWP;
      #include <fog_pars_fragment>
      void main(){
        vec3 base = mix(vec3(.08,.15,.03), vec3(.24,.34,.09), vUv.y);
        base = mix(base, vec3(.42,.42,.18), smoothstep(.5,.8,vDry)*.6*vUv.y);
        base *= mix(1., .7, uWet);
        float sunUp = clamp(uSunDir.y*3., 0., 1.);
        vec3 light = uAmbient*0.9 + uSunColor*(0.55 + 0.35*vUv.y)*sunUp;
        vec3 col = base * light * vShade;
        gl_FragColor = vec4(col, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    side: THREE.DoubleSide, fog: true,
  });
  for (const k of ['uTime', 'uWind', 'uWindDir', 'uInteract', 'uCamPos', 'uSunDir', 'uSunColor', 'uAmbient', 'uNight', 'uWet']) mat.uniforms[k] = G.U[k];
  const mesh = new THREE.Mesh(blade, mat); mesh.frustumCulled = false; mesh.name = 'grass';
  return mesh;
}

// --------------------------------------------------------------- tree geometry
function leafCardsGeo(seed, radius = 3.2, cards = 34, yc = 6) {
  const r = rng(seed); const geos = [];
  for (let k = 0; k < cards; k++) {
    const g = new THREE.PlaneGeometry(2.6, 2.6);
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1), rr = radius * (0.45 + 0.55 * Math.cbrt(r()));
    g.rotateX(r() * Math.PI); g.rotateY(r() * Math.PI); g.rotateZ(r() * Math.PI);
    g.translate(Math.sin(ph) * Math.cos(th) * rr, yc + Math.cos(ph) * rr * 0.75, Math.sin(ph) * Math.sin(th) * rr);
    geos.push(g);
  }
  const ico = new THREE.IcosahedronGeometry(radius * 0.72, 1); ico.translate(0, yc, 0);
  ico.deleteAttribute('uv'); ico.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ico.attributes.position.count * 2).fill(0.5), 2));
  geos.push(ico.toNonIndexed());
  const flat = geos.map(g => g.index ? g.toNonIndexed() : g);
  return mergeNonIndexed(flat);
}
function mergeNonIndexed(geos) {
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const p = new Float32Array(n * 3), no = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of geos) { p.set(g.attributes.position.array, o * 3); no.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(no, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
function trunkGeo(h, r0, r1, lean = 0, seg = 8, rings = 6) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, rings, true); g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) { const y = p.getY(k) / h; p.setX(k, p.getX(k) + Math.sin(y * 1.6) * lean); }
  g.computeVertexNormals(); return g.toNonIndexed();
}
function palmCrownGeo(seed) {
  const r = rng(seed); const geos = [];
  const fronds = 11;
  for (let f = 0; f < fronds; f++) {
    const a = f / fronds * Math.PI * 2 + r() * .3, droop = 0.35 + r() * 0.55, len = 4.2 + r() * 1.4;
    const segs = 7; const pos = [], uv = [], idx = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs; const along = t * len;
      const y = Math.sin(t * Math.PI * 0.55) * 1.2 - t * t * droop * 4.2;
      const w = 0.95 * Math.sin(Math.PI * Math.min(1, t * 1.05 + .05));
      // fold leaflets into a V for depth
      pos.push(along, y - w * 0.18, -w, along, y + 0.05, 0, along, y - w * 0.18, w);
      uv.push(t, 0, t, 0.5, t, 1);
    }
    for (let s = 0; s < segs; s++) { const b = s * 3; idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 4, b + 1, b + 4, b + 2, b + 2, b + 4, b + 5); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    g.computeVertexNormals(); g.rotateY(a); geos.push(g.toNonIndexed());
  }
  // coconuts
  for (let k = 0; k < 3; k++) { const s = new THREE.IcosahedronGeometry(0.16, 0); s.translate(Math.cos(k * 1.7) * .28, -0.25, Math.sin(k * 1.7) * .28); s.deleteAttribute('uv'); s.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(s.attributes.position.count * 2).fill(0.02), 2)); geos.push(s.toNonIndexed()); }
  return mergeNonIndexed(geos);
}
function coniferGeo(seed) {
  const r = rng(seed); const geos = [];
  for (let k = 0; k < 4; k++) {
    const g = new THREE.ConeGeometry(2.6 - k * 0.55, 3.6, 9, 2, true); g.translate(0, 2.4 + k * 2.1, 0);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const j = 1 + (r() - .5) * .25; p.setX(i, p.getX(i) * j); p.setZ(i, p.getZ(i) * j); }
    g.computeVertexNormals(); geos.push(g.toNonIndexed());
  }
  return mergeNonIndexed(geos);
}

function swayMaterial(params, { leaves = false, interact = false } = {}) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.U.uTime; sh.uniforms.uWind = G.U.uWind; sh.uniforms.uWindDir = G.U.uWindDir; sh.uniforms.uInteract = G.U.uInteract;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uWind; uniform vec2 uWindDir; uniform vec4 uInteract[4];')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 iOrg = (modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.)).xyz;
        #else
          vec3 iOrg = (modelMatrix * vec4(0.,0.,0.,1.)).xyz;
        #endif
        float hy = max(transformed.y, 0.) * 0.12;
        float ph = iOrg.x*0.05 + iOrg.z*0.07;
        float s = (sin(uTime*(0.9+uWind*1.6) + ph) * (0.08 + uWind*0.55) + sin(uTime*2.3 + ph*3.)*0.03*(1.+uWind)) * hy * hy;
        transformed.x += uWindDir.x * s * 3.; transformed.z += uWindDir.y * s * 3.;
        ${leaves ? 'transformed += normal * sin(uTime*(4.+uWind*6.) + position.x*3. + position.z*2.) * 0.04 * (0.3+uWind);' : ''}
        ${interact ? `for(int i=0;i<4;i++){ vec2 dv = iOrg.xz - uInteract[i].xz; float f = 1. - smoothstep(0., uInteract[i].w*0.9, length(dv));
            transformed.xz += normalize(dv+1e-4) * f * 0.5 * transformed.y; transformed.x += sin(uTime*18.)*f*0.08*transformed.y; }` : ''}`);
  };
  return m;
}

// --------------------------------------------------------------- placement
export function buildVegetation(world, preset) {
  const scene = G.scene;
  world.grassMask = buildMask(world);
  const group = new THREE.Group(); group.name = 'vegetation'; scene.add(group);
  const leafTex = leafTexture(), frondTex = frondTexture();
  const barkMat = swayMaterial({ map: barkTexture(false), roughness: 0.95 });
  const palmBarkMat = swayMaterial({ map: barkTexture(true), roughness: 0.9 });
  const leafMat = swayMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, color: 0xc8e0a8 }, { leaves: true });
  const frondMat = swayMaterial({ map: frondTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.7, color: 0xd8f0b0 }, { leaves: true });
  const coniferMat = swayMaterial({ color: 0x2c4a2a, roughness: 0.9, flatShading: true });
  const bushMat = swayMaterial({ map: leafTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.85, color: 0xb0d090 }, { leaves: true, interact: true });

  const types = {
    oak: { parts: [[trunkGeo(5.5, 0.38, 0.22, 0.2), barkMat], [leafCardsGeo(3), leafMat]] },
    palm: { parts: [[trunkGeo(9, 0.32, 0.22, 0.9, 8, 10), palmBarkMat], [palmCrownGeo(9).translate(0.6 + 0.9 * Math.sin(1.6) * 0, 9, 0), frondMat]] },
    conifer: { parts: [[trunkGeo(3, 0.3, 0.2), barkMat], [coniferGeo(4), coniferMat]] },
    bush: { parts: [[leafCardsGeo(8, 1.0, 12, 0.8), bushMat]] },
  };
  // palm crown should sit on the leaning trunk top
  { const lean = 0.9 * Math.sin(1.6); types.palm.parts[1][0].translate(lean - 0.6, 0, 0); }

  const inst = { oak: [], palm: [], conifer: [], bush: [] };
  const r = rng(77);
  const clearOf = (x, z, rad) => { for (const b of world.collision.query(x, z, rad)) if (x > b.minX - rad && x < b.maxX + rad && z > b.minZ - rad && z < b.maxZ + rad) return false; return true; };
  const add = (type, x, z, s = 1) => { const y = groundHeight(x, z); inst[type].push([x, y, z, s * (0.8 + r() * 0.45), r() * Math.PI * 2]); if (type !== 'bush') world.collision.add(x - .35, z - .35, x + .35, z + .35, y + 6, 'tree'); };
  const td = preset.trees;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const t = blockType(i, j);
    const x0 = ORIGIN + i * CELL, z0 = ORIGIN + j * CELL;
    // street palms along sidewalks in nice districts
    if (t === T.DOWNTOWN || t === T.LUXURY || t === T.MIDTOWN || t === T.PLAZA || t === T.VILLA) {
      for (let k = 0; k < 3; k++) {
        const a = 25 + k * 25;
        for (const [px, pz] of [[x0 + a, z0 + HALF_ROAD + 1.4], [x0 + a, z0 + CELL - HALF_ROAD - 1.4], [x0 + HALF_ROAD + 1.4, z0 + a], [x0 + CELL - HALF_ROAD - 1.4, z0 + a]])
          if (r() < 0.55 * td && clearOf(px, pz, 1)) add('palm', px + 0, pz, 0.9 + r() * 0.3);
      }
    }
    const L = CELL - WORLD.ROAD - WORLD.WALK * 2, bx = x0 + HALF_ROAD + WORLD.WALK, bz = z0 + HALF_ROAD + WORLD.WALK;
    let nOak = 0, nBush = 0;
    if (t === T.PARK) { nOak = 28; nBush = 30; }
    else if (t === T.SUBURB) { nOak = 9; nBush = 22; }
    else if (t === T.VILLA) { nOak = 4; nBush = 18; for (let k = 0; k < 8; k++) { const x = bx + r() * L, z = bz + r() * L; if (clearOf(x, z, 2)) add('palm', x, z, 1.1); } }
    else if (t === T.POOR) { nOak = 3; nBush = 6; }
    for (let k = 0; k < nOak * td; k++) { const x = bx + r() * L, z = bz + r() * L; if (grassAt(x, z, world) > 0 && clearOf(x, z, 3.5)) add('oak', x, z); }
    for (let k = 0; k < nBush * td; k++) { const x = bx + r() * L, z = bz + r() * L; if (clearOf(x, z, 1.2)) add('bush', x, z); }
  }
  // beach palms + island
  for (let k = 0; k < 260 * td; k++) { const x = MAX + 20 + r() * 70, z = -880 + r() * 1170; if (terrainHeight(x, z) > WORLD.SEA + 0.6) add('palm', x, z, 0.9 + r() * 0.5); }
  for (let k = 0; k < 220 * td; k++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * ISLAND.r * 0.9; const x = ISLAND.x + Math.cos(a) * d, z = ISLAND.z + Math.sin(a) * d; if (terrainHeight(x, z) > 0.6 && Math.abs(z - (-100)) > 10) add(r() < .7 ? 'palm' : 'bush', x, z, 1); }
  // countryside forests
  for (let k = 0; k < 9000 * td; k++) {
    const x = -2600 + r() * 3500, z = -2600 + r() * 4600;
    if (x > ORIGIN - 40 && x < MAX + 40 && z > ORIGIN - 40 && z < MAX + 60) continue;
    if (z > AIRPORT.z0 - 60 && x > AIRPORT.x0 - 60 && x < AIRPORT.x1 + 60) continue;
    if (Math.abs(x) < 20 || Math.abs(z) < 20) continue;
    const h = terrainHeight(x, z); if (h < 2 || h > 170) continue;
    if (fbm(x * 0.004, z * 0.004, 3) < 0.48) continue;
    add(h > 40 || r() < 0.6 ? 'conifer' : 'oak', x, z, 1 + r() * 0.4);
  }
  // build chunked instanced meshes
  const CH = 900; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const [type, list] of Object.entries(inst)) {
    const byChunk = new Map();
    for (const it of list) { const k = Math.floor(it[0] / CH) + ',' + Math.floor(it[2] / CH); let a = byChunk.get(k); if (!a) byChunk.set(k, a = []); a.push(it); }
    for (const arr of byChunk.values()) for (const [geo, mat] of types[type].parts) {
      const im = new THREE.InstancedMesh(geo, mat, arr.length);
      arr.forEach((it, i) => { q.setFromAxisAngle(up, it[4]); sv.setScalar(it[3]); pv.set(it[0], it[1] - 0.1, it[2]); m4.compose(pv, q, sv); im.setMatrixAt(i, m4); });
      im.computeBoundingSphere(); const cc = im.boundingSphere.center; const urban = cc.x > ORIGIN - 150 && cc.x < MAX + 300 && cc.z > ORIGIN - 150 && cc.z < MAX + 150;
      im.castShadow = type !== 'bush' && type !== 'conifer' && urban; im.receiveShadow = true;
      group.add(im);
    }
  }
  const grass = preset.grass > 0 ? makeGrass(world, preset.grass) : null;
  if (grass) scene.add(grass);
  return { group, grass, counts: Object.fromEntries(Object.entries(inst).map(([k, v]) => [k, v.length])), rebuildGrass(p) {
    if (this.grass) { scene.remove(this.grass); this.grass.geometry.dispose(); this.grass = null; }
    if (p.grass > 0) { this.grass = makeGrass(world, p.grass); scene.add(this.grass); }
  } };
}
