// Procedural humans and dogs: one skinned mesh per character (one draw call), rigid-skinned parts with
// vertex colours (skin, clothes, hair, face), and procedural animation for walk, run, idle, sit, drive,
// swim, aim, phone, jump, fall/knocked down and dog trots.
import * as THREE from 'three';
import { G, rng, pick, clamp, lerp, damp } from './core.js';

const SKIN = ['#f3d2b8', '#e8b796', '#d09b74', '#b07a52', '#8d5a3a', '#6a4129', '#4a2c1c'];
const HAIRC = ['#1a1410', '#2b1d14', '#4a3020', '#7a5230', '#b08850', '#d8c090', '#8a8a8a', '#c43a1a', '#e6e0d6'];
export const SHIRTS = ['#f5f5f5', '#1f1f1f', '#2b4c7e', '#c0392b', '#27ae60', '#f39c12', '#8e44ad', '#16a085', '#e84393', '#7f8c8d', '#f1c40f', '#ff7675', '#74b9ff', '#a29bfe', '#fab1a0', '#55efc4'];
export const PANTS = ['#2d3436', '#1e3799', '#34495e', '#6d4c41', '#c8b89a', '#111111', '#4b6584', '#3d3d3d', '#7a6a55'];
const SHOES = ['#f5f5f5', '#111', '#5a3a22', '#c0392b', '#2980b9', '#7f8c8d'];

const B = { hips: 0, spine: 1, chest: 2, head: 3, uArmL: 4, fArmL: 5, uArmR: 6, fArmR: 7, thighL: 8, shinL: 9, thighR: 10, shinR: 11 };
let sharedMat = null;
function mat() { return sharedMat || (sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })); }

function part(geo, bone, color, list) {
  const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute && g.attributes.uv && g.deleteAttribute('uv');
  const n = g.attributes.position.count; const c = new THREE.Color(color);
  const cols = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; si[i * 4] = bone; sw[i * 4] = 1; }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  list.push(g);
}
const cap = (r, len, seg = 7) => new THREE.CapsuleGeometry(r, len, 3, seg);
function merge(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry(); const names = ['position', 'normal', 'color', 'skinIndex', 'skinWeight'];
  for (const nm of names) {
    const s = list[0].attributes[nm].itemSize; const Arr = nm === 'skinIndex' ? Uint16Array : Float32Array; const a = new Arr(n * s); let o = 0;
    for (const g of list) { a.set(g.attributes[nm].array, o); o += g.attributes[nm].array.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(a, s));
  }
  out.computeBoundingSphere(); return out;
}

export function randomOutfit(seed) {
  const r = rng(seed);
  const female = r() < 0.5;
  return {
    female, skin: pick(r, SKIN), hair: pick(r, HAIRC), hairStyle: female ? pick(r, ['long', 'bun', 'pony', 'bob', 'long']) : pick(r, ['short', 'short', 'buzz', 'bald', 'cap', 'curly']),
    shirt: pick(r, SHIRTS), pants: pick(r, PANTS), shoes: pick(r, SHOES), shorts: r() < 0.3, skirt: female && r() < 0.3, jacket: r() < 0.2 ? pick(r, ['#222', '#3b2a22', '#1e3a5f', '#556b2f']) : null,
    glasses: r() < 0.2, beard: !female && r() < 0.25, build: 0.9 + r() * 0.2, height: (female ? 0.94 : 1.0) * (0.95 + r() * 0.1), backpack: r() < 0.1,
  };
}

export function buildHuman(o) {
  const parts = []; const s = o.height || 1, bw = o.build || 1, f = o.female;
  const shirt = o.shirt, pants = o.pants, skin = o.skin, jacket = o.jacket;
  // joint positions (rest pose, metres)
  const J = { hips: 0.98 * s, chest: 1.32 * s, neck: 1.5 * s, head: 1.62 * s, sh: 1.43 * s, shW: (f ? 0.18 : 0.21) * bw, hipW: (f ? 0.1 : 0.095) * bw, knee: 0.52 * s, elbow: 1.16 * s };
  // torso
  const torso = new THREE.CylinderGeometry((f ? 0.15 : 0.17) * bw, (f ? 0.14 : 0.15) * bw, 0.36 * s, 10, 1); torso.scale(1, 1, 0.62); torso.translate(0, J.chest - 0.02, 0); part(torso, B.chest, jacket || shirt, parts);
  const chestTop = new THREE.SphereGeometry((f ? 0.15 : 0.17) * bw, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); chestTop.scale(1.05, 0.45, 0.62); chestTop.translate(0, J.chest + 0.16 * s, 0); part(chestTop, B.chest, jacket || shirt, parts);
  if (f) { for (const sd of [-1, 1]) { const bst = new THREE.SphereGeometry(0.058 * bw, 8, 6); bst.translate(sd * 0.065, J.chest + 0.05, 0.075); part(bst, B.chest, jacket || shirt, parts); } }
  const belly = new THREE.CylinderGeometry((f ? 0.14 : 0.15) * bw, (f ? 0.16 : 0.15) * bw, 0.2 * s, 10); belly.scale(1, 1, 0.64); belly.translate(0, J.hips + 0.12 * s, 0); part(belly, B.spine, shirt, parts);
  const pelvis = new THREE.CylinderGeometry((f ? 0.165 : 0.155) * bw, (f ? 0.15 : 0.14) * bw, 0.16 * s, 10); pelvis.scale(1, 1, 0.66); pelvis.translate(0, J.hips - 0.02, 0); part(pelvis, B.hips, o.skirt ? shirt : pants, parts);
  if (o.skirt) { const sk = new THREE.CylinderGeometry(0.16 * bw, 0.25 * bw, 0.42 * s, 12, 1, true); sk.scale(1, 1, 0.75); sk.translate(0, J.hips - 0.22 * s, 0); part(sk, B.hips, pants, parts); }
  if (o.backpack) { const bp = new THREE.BoxGeometry(0.26, 0.34, 0.14); bp.translate(0, J.chest, -0.15); part(bp, B.chest, '#2c3e50', parts); }
  // neck + head
  const neck = cap(0.05 * bw, 0.07 * s); neck.translate(0, J.neck, 0); part(neck, B.head, skin, parts);
  const head = new THREE.SphereGeometry(0.105, 14, 10); head.scale(0.88, 1.08, 0.98); head.translate(0, J.head + 0.04, 0.0); part(head, B.head, skin, parts);
  const jaw = new THREE.SphereGeometry(0.08, 10, 6); jaw.scale(1, 0.75, 1); jaw.translate(0, J.head - 0.03, 0.02); part(jaw, B.head, skin, parts);
  const nose = new THREE.ConeGeometry(0.016, 0.045, 6); nose.rotateX(Math.PI / 2 + 0.3); nose.translate(0, J.head + 0.025, 0.105); part(nose, B.head, skin, parts);
  for (const sd of [-1, 1]) {
    const eyeW = new THREE.SphereGeometry(0.017, 8, 6); eyeW.scale(1.2, 0.8, 0.5); eyeW.translate(sd * 0.038, J.head + 0.055, 0.09); part(eyeW, B.head, '#f4f2ee', parts);
    const iris = new THREE.SphereGeometry(0.0095, 6, 5); iris.translate(sd * 0.038, J.head + 0.055, 0.1); part(iris, B.head, '#2a1a10', parts);
    const brow = new THREE.BoxGeometry(0.036, 0.007, 0.01); brow.rotateZ(sd * -0.12); brow.translate(sd * 0.04, J.head + 0.08, 0.098); part(brow, B.head, o.hair, parts);
    const ear = new THREE.SphereGeometry(0.022, 6, 5); ear.scale(0.5, 1, 0.8); ear.translate(sd * 0.093, J.head + 0.04, 0); part(ear, B.head, skin, parts);
  }
  const lips = new THREE.BoxGeometry(0.04, 0.009, 0.012); lips.translate(0, J.head - 0.012, 0.096); part(lips, B.head, f ? '#a8434d' : '#9a6a5a', parts);
  if (o.beard) { const bd = new THREE.SphereGeometry(0.085, 10, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5); bd.scale(0.95, 1, 1.05); bd.translate(0, J.head + 0.0, 0.012); part(bd, B.head, o.hair, parts); }
  if (o.glasses) { const gl = new THREE.BoxGeometry(0.15, 0.03, 0.01); gl.translate(0, J.head + 0.055, 0.108); part(gl, B.head, '#111', parts); }
  // hair styles
  const hs = o.hairStyle; const hc = o.hair;
  if (hs !== 'bald') {
    const cap1 = new THREE.SphereGeometry(0.112, 14, 8, 0, Math.PI * 2, 0, hs === 'buzz' ? Math.PI * 0.42 : Math.PI * 0.52); cap1.scale(0.92, 1.05, 1.02); cap1.translate(0, J.head + 0.045, -0.006); part(cap1, B.head, hs === 'cap' ? pick(rng(hc.length), ['#c0392b', '#2c3e50', '#111', '#f5f5f5']) : hc, parts);
    if (hs === 'cap') { const brim = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12, 1, false, -Math.PI / 2, Math.PI); brim.scale(1, 1, 1.4); brim.translate(0, J.head + 0.1, 0.06); part(brim, B.head, '#222', parts); }
    if (hs === 'long' || hs === 'bob') { const back = new THREE.CylinderGeometry(0.11, hs === 'long' ? 0.12 : 0.11, hs === 'long' ? 0.32 : 0.16, 12, 1, true, Math.PI * 0.6, Math.PI * 1.8); back.translate(0, J.head - (hs === 'long' ? 0.09 : 0.02), -0.012); part(back, B.head, hc, parts); }
    if (hs === 'bun') { const bun = new THREE.SphereGeometry(0.05, 8, 6); bun.translate(0, J.head + 0.14, -0.07); part(bun, B.head, hc, parts); }
    if (hs === 'pony') { const pt = cap(0.03, 0.18); pt.rotateX(0.4); pt.translate(0, J.head - 0.02, -0.13); part(pt, B.head, hc, parts); }
    if (hs === 'curly') { for (let k = 0; k < 9; k++) { const c = new THREE.SphereGeometry(0.04, 6, 5); const a = k / 9 * Math.PI * 2; c.translate(Math.cos(a) * 0.07, J.head + 0.12 + Math.sin(k) * 0.01, Math.sin(a) * 0.07); part(c, B.head, hc, parts); } }
  }
  // arms (A-pose: hanging down)
  for (const [sd, ua, fa] of [[1, B.uArmL, B.fArmL], [-1, B.uArmR, B.fArmR]]) {
    const x = sd * J.shW;
    const sh = new THREE.SphereGeometry(0.06 * bw, 8, 6); sh.translate(x, J.sh, 0); part(sh, B.chest, jacket || shirt, parts);
    const up = cap(0.045 * bw, 0.2 * s); up.translate(x, (J.sh + J.elbow) / 2, 0); part(up, ua, jacket || (o.shirtSleeves === false ? skin : shirt), parts);
    const fo = cap(0.038 * bw, 0.2 * s); fo.translate(x, J.elbow - 0.13 * s, 0); part(fo, fa, jacket ? jacket : skin, parts);
    const hand = new THREE.SphereGeometry(0.045, 8, 6); hand.scale(0.8, 1.15, 0.5); hand.translate(x, J.elbow - 0.29 * s, 0.005); part(hand, fa, skin, parts);
  }
  // legs
  for (const [sd, th, sh] of [[1, B.thighL, B.shinL], [-1, B.thighR, B.shinR]]) {
    const x = sd * J.hipW;
    const thigh = cap(0.068 * bw, 0.34 * s); thigh.translate(x, (J.hips + J.knee) / 2 - 0.02, 0); part(thigh, th, o.skirt ? skin : pants, parts);
    const shin = cap(0.052 * bw, 0.36 * s); shin.translate(x, J.knee / 2 + 0.02, 0); part(shin, sh, o.shorts || o.skirt ? skin : pants, parts);
    const shoe = new THREE.BoxGeometry(0.1, 0.075, 0.25); shoe.translate(x, 0.04, 0.045); part(shoe, sh, o.shoes, parts);
  }
  const geo = merge(parts);
  // skeleton
  const bones = []; const mk = (name, x, y, z, parent) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); if (parent !== undefined) bones[parent].add(b); bones.push(b); return b; };
  mk('hips', 0, J.hips, 0);
  mk('spine', 0, 0.1 * s, 0, 0);
  mk('chest', 0, J.chest - J.hips - 0.1 * s - 0.1, 0, 1);
  mk('head', 0, J.neck - (J.chest - 0.1) - 0.02, 0, 2);
  const chestY = J.chest - 0.1;
  mk('uArmL', J.shW, J.sh - chestY, 0, 2); mk('fArmL', 0, J.elbow - J.sh, 0, 4);
  mk('uArmR', -J.shW, J.sh - chestY, 0, 2); mk('fArmR', 0, J.elbow - J.sh, 0, 6);
  mk('thighL', J.hipW, -0.02, 0, 0); mk('shinL', 0, J.knee - J.hips + 0.02, 0, 8);
  mk('thighR', -J.hipW, -0.02, 0, 0); mk('shinR', 0, J.knee - J.hips + 0.02, 0, 10);
  const skel = new THREE.Skeleton(bones);
  const mesh = new THREE.SkinnedMesh(geo, mat());
  mesh.add(bones[0]); mesh.bind(skel);
  mesh.castShadow = true; mesh.frustumCulled = false;
  const root = new THREE.Group(); root.add(mesh);
  const h = { root, mesh, bones, outfit: o, phase: Math.random() * 6, height: 1.75 * s, held: null };
  return h;
}

// pose helpers --------------------------------------------------------------
const R = (b, x = 0, y = 0, z = 0) => b.rotation.set(x, y, z);
export function animateHuman(h, st, dt) {
  const b = h.bones; const sp = st.speed || 0;
  h.phase += dt * (sp > 0.1 ? 2.2 + sp * 1.25 : 0);
  const p = h.phase; const run = clamp((sp - 2.2) / 3, 0, 1); const walk = clamp(sp / 1.4, 0, 1);
  const idleB = Math.sin(G.time * 1.6 + h.phase) * 0.02;
  const mode = st.mode || 'walk';
  b[0].position.y = h.bones0y || (h.bones0y = b[0].position.y); b[0].position.z = 0; b[0].position.x = 0;
  for (const bn of b) bn.rotation.set(0, 0, 0);
  if (mode === 'drive' || mode === 'sit' || mode === 'bike') {
    const legsUp = mode === 'bike' ? 1.2 : 1.45;
    R(b[B.thighL], -legsUp, 0, 0.08); R(b[B.thighR], -legsUp, 0, -0.08); R(b[B.shinL], legsUp - (mode === 'bike' ? 0.3 : 0.1)); R(b[B.shinR], legsUp - (mode === 'bike' ? 0.3 : 0.1));
    b[0].position.y = h.bones0y - (mode === 'bike' ? 0.05 : 0.42);
    if (mode === 'drive' || mode === 'bike') { const st2 = st.steer || 0; R(b[B.uArmL], -1.05 - st2 * 0.15, 0, -0.2); R(b[B.uArmR], -1.05 + st2 * 0.15, 0, 0.2); R(b[B.fArmL], -0.5); R(b[B.fArmR], -0.5); R(b[B.spine], mode === 'bike' ? 0.45 : -0.05); }
    else { R(b[B.uArmL], -0.3, 0, -0.1); R(b[B.uArmR], -0.3, 0, 0.1); R(b[B.fArmL], -0.9); R(b[B.fArmR], -0.9); R(b[B.spine], -0.1); }
    return;
  }
  if (mode === 'down') { // knocked down / lying
    b[0].position.y = 0.14; R(b[0], -Math.PI / 2 + 0.1, 0, 0.2); R(b[B.uArmL], 0, 0, -1.2); R(b[B.uArmR], 0, 0, 1.4); R(b[B.thighL], 0.1, 0, 0.2); R(b[B.shinR], 0.4); return;
  }
  if (mode === 'swim') {
    b[0].position.y = h.bones0y - 0.55; R(b[0], 1.35, 0, 0);
    const s2 = p * 0.8; R(b[B.uArmL], -Math.PI + Math.sin(s2) * 1.6, 0, -0.3); R(b[B.uArmR], -Math.PI + Math.sin(s2 + Math.PI) * 1.6, 0, 0.3);
    R(b[B.thighL], Math.sin(p * 2) * 0.35); R(b[B.thighR], -Math.sin(p * 2) * 0.35); R(b[B.head], -1.0); return;
  }
  if (mode === 'air') { R(b[B.thighL], -0.7); R(b[B.thighR], -0.2); R(b[B.shinL], 1.1); R(b[B.shinR], 0.5); R(b[B.uArmL], -0.4, 0, -0.6); R(b[B.uArmR], -0.4, 0, 0.6); return; }
  if (mode === 'climb') { const c = Math.sin(p * 2); R(b[B.uArmL], -2.6 + c * 0.4, 0, -0.1); R(b[B.uArmR], -2.6 - c * 0.4, 0, 0.1); R(b[B.thighL], -0.8 - c * 0.4); R(b[B.thighR], -0.8 + c * 0.4); R(b[B.shinL], 1.0); R(b[B.shinR], 1.0); return; }
  // locomotion blend
  const A = lerp(0.42, 0.85, run) * walk, K = lerp(0.6, 1.4, run) * walk;
  const sL = Math.sin(p), sR = Math.sin(p + Math.PI);
  R(b[B.thighL], -sL * A); R(b[B.thighR], -sR * A);
  R(b[B.shinL], Math.max(0, Math.sin(p - 1.2)) * K + 0.05); R(b[B.shinR], Math.max(0, Math.sin(p + Math.PI - 1.2)) * K + 0.05);
  const armA = lerp(0.35, 0.9, run) * walk;
  R(b[B.uArmL], sR * armA, 0, -0.08); R(b[B.uArmR], sL * armA, 0, 0.08);
  R(b[B.fArmL], -0.15 - run * 1.1 - walk * 0.15); R(b[B.fArmR], -0.15 - run * 1.1 - walk * 0.15);
  R(b[B.spine], run * 0.22 + idleB, Math.sin(p) * 0.06 * walk, 0);
  R(b[B.chest], 0, -Math.sin(p) * 0.1 * walk, 0);
  b[0].position.y = h.bones0y + Math.abs(Math.cos(p)) * 0.04 * walk * (1 + run) - 0.02 * walk + idleB * 0.3;
  if (st.phone) { R(b[B.uArmR], -0.3, 0, 0.5); R(b[B.fArmR], -2.3, 0.3, 0); }
  if (st.umbrella) { R(b[B.uArmR], -0.9, 0, 0.25); R(b[B.fArmR], -1.2); }
  if (st.aim) { R(b[B.uArmR], -Math.PI / 2 + (st.aimPitch || 0), 0, 0.12); R(b[B.fArmR], 0); R(b[B.uArmL], -1.3, 0, -0.7); R(b[B.fArmL], -0.6); R(b[B.head], st.aimPitch || 0); }
  if (st.wave) { R(b[B.uArmL], -2.8, 0, -0.3); R(b[B.fArmL], -0.5 + Math.sin(G.time * 10) * 0.4); }
  if (st.flee) { R(b[B.uArmL], -2.6, 0, -0.4); R(b[B.uArmR], -2.6, 0, 0.4); }
}

// dogs ------------------------------------------------------------------------
export function buildDog(seed) {
  const r = rng(seed); const col = pick(r, ['#d2a35a', '#3a2a1a', '#f0e6d8', '#8a6a4a', '#222', '#c9c0b0']); const s = 0.7 + r() * 0.5;
  const parts = []; const BB = { body: 0, head: 1, fl: 2, fr: 3, bl: 4, br: 5, tail: 6 };
  const body = cap(0.14 * s, 0.45 * s); body.rotateX(Math.PI / 2); body.translate(0, 0.45 * s, 0); part(body, BB.body, col, parts);
  const head = new THREE.SphereGeometry(0.12 * s, 10, 8); head.translate(0, 0.62 * s, 0.38 * s); part(head, BB.head, col, parts);
  const snout = new THREE.BoxGeometry(0.08 * s, 0.07 * s, 0.14 * s); snout.translate(0, 0.59 * s, 0.5 * s); part(snout, BB.head, col, parts);
  const noseG = new THREE.SphereGeometry(0.022 * s, 6, 5); noseG.translate(0, 0.61 * s, 0.57 * s); part(noseG, BB.head, '#111', parts);
  for (const sd of [-1, 1]) { const ear = new THREE.ConeGeometry(0.04 * s, 0.1 * s, 4); ear.translate(sd * 0.07 * s, 0.73 * s, 0.34 * s); part(ear, BB.head, col, parts); const eye = new THREE.SphereGeometry(0.014 * s, 5, 4); eye.translate(sd * 0.05 * s, 0.66 * s, 0.47 * s); part(eye, BB.head, '#111', parts); }
  for (const [x, z, bi] of [[1, 1, BB.fl], [-1, 1, BB.fr], [1, -1, BB.bl], [-1, -1, BB.br]]) { const leg = cap(0.035 * s, 0.3 * s); leg.translate(x * 0.08 * s, 0.2 * s, z * 0.22 * s); part(leg, bi, col, parts); }
  const tail = cap(0.025 * s, 0.2 * s); tail.rotateX(-0.8); tail.translate(0, 0.55 * s, -0.36 * s); part(tail, BB.tail, col, parts);
  const geo = merge(parts);
  const bones = []; const mk = (x, y, z, parent) => { const b = new THREE.Bone(); b.position.set(x, y, z); if (parent !== undefined) bones[parent].add(b); bones.push(b); };
  mk(0, 0.45 * s, 0); mk(0, 0.12 * s, 0.3 * s, 0);
  mk(0.08 * s, -0.05 * s, 0.22 * s, 0); mk(-0.08 * s, -0.05 * s, 0.22 * s, 0); mk(0.08 * s, -0.05 * s, -0.22 * s, 0); mk(-0.08 * s, -0.05 * s, -0.22 * s, 0); mk(0, 0.1 * s, -0.3 * s, 0);
  const sk = new THREE.Skeleton(bones); const mesh = new THREE.SkinnedMesh(geo, mat()); mesh.add(bones[0]); mesh.bind(sk); mesh.castShadow = true; mesh.frustumCulled = false;
  const root = new THREE.Group(); root.add(mesh);
  return { root, mesh, bones, phase: r() * 6, dog: true };
}
export function animateDog(d, speed, dt) {
  d.phase += dt * (3 + speed * 3); const p = d.phase, a = Math.min(1, speed / 1.5) * 0.6;
  const b = d.bones; b[2].rotation.x = Math.sin(p) * a; b[5].rotation.x = Math.sin(p) * a; b[3].rotation.x = -Math.sin(p) * a; b[4].rotation.x = -Math.sin(p) * a;
  b[6].rotation.y = Math.sin(G.time * 12) * 0.5; b[1].rotation.x = Math.sin(p * 2) * 0.05; b[0].position.y = b[0].userData.y || (b[0].userData.y = b[0].position.y); b[0].position.y += Math.abs(Math.sin(p)) * 0.02 * a;
}
