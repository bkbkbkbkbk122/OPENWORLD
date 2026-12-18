// Street furniture and landmarks: lamps, traffic signals, benches, hydrants, the cable-stayed bridge,
// helipads, rooftop billboards, neon hotel signs, plaza fountain.
import * as THREE from 'three';
import { G, WORLD, rng, pick } from './core.js';
import { HALF_ROAD, BRIDGE, bridgeHeight, groundHeight, ISLAND } from './world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { N, CELL, ORIGIN, MAX, CURB } = WORLD;

export function instancedChunks(group, list, geo, mat, { shadow = true, chunk = 950 } = {}) {
  const by = new Map(); const meshes = [];
  for (const it of list) { const k = Math.floor(it.x / chunk) + ',' + Math.floor(it.z / chunk); let a = by.get(k); if (!a) by.set(k, a = []); a.push(it); }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const arr of by.values()) {
    const im = new THREE.InstancedMesh(geo, mat, arr.length);
    arr.forEach((it, i) => { q.setFromAxisAngle(up, it.r || 0); s.setScalar(it.s || 1); p.set(it.x, it.y, it.z); m4.compose(p, q, s); im.setMatrixAt(i, m4); it._mesh = im; it._i = i; });
    im.computeBoundingSphere(); im.castShadow = shadow; im.receiveShadow = true; group.add(im); meshes.push(im);
  }
  return meshes;
}

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

const ADS = [
  ['SPRUNKLE', 'stay electric', '#00e08a', '#06281a'], ['VICE AIR', 'fly the bay', '#ff3d8b', '#1a0614'], ['BURGER SHOT', 'flame grilled', '#ffc94a', '#3a0d06'],
  ['NOVA MOBILE', 'the future, now', '#29e3d8', '#041a24'], ['PALMETTO', 'beach resort & spa', '#ffb36b', '#2a1206'], ['TURBOFUEL', 'go further', '#ff5a3a', '#160606'],
  ['ECLIPSE', 'luxury towers', '#c7a6ff', '#120a24'], ['WAVE 103.4', 'number one for hits', '#5ab0ff', '#06122a'],
];

export function buildProps(world) {
  const scene = G.scene; const group = new THREE.Group(); group.name = 'props'; scene.add(group);
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.45, metalness: 0.8 });
  // ---------------- street lamps
  const pole = new THREE.CylinderGeometry(0.09, 0.14, 8, 5, 1, true).translate(0, 4, 0);
  const arm = new THREE.BoxGeometry(2.4, 0.12, 0.12).translate(-1.2, 7.9, 0);
  const lampGeo = mergeGeometries([pole, arm]);
  const headGeo = new THREE.BoxGeometry(0.9, 0.18, 0.42).translate(-2.3, 7.8, 0);
  const headMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc890, emissiveIntensity: 0 });
  world.lampHeadMat = headMat;
  const lamps = [];
  for (let r = 0; r <= N; r++) {
    const X = ORIGIN + r * CELL;
    for (let k = 0; k < N * 4; k++) {
      const a = ORIGIN + 12.5 + k * 25; const la = ((a - ORIGIN) % CELL + CELL) % CELL;
      if (Math.min(la, CELL - la) < HALF_ROAD + 2) continue;
      for (const sd of [-1, 1]) {
        const off = HALF_ROAD + 1.0;
        if (!(r === N && sd > 0)) lamps.push({ x: X + sd * off, y: CURB, z: a, r: sd > 0 ? 0 : Math.PI });
        if (!(r === N && sd > 0)) lamps.push({ x: a, y: CURB, z: X + sd * off, r: sd > 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
    }
  }
  instancedChunks(group, lamps, lampGeo, metal, { shadow: false });
  instancedChunks(group, lamps, headGeo, headMat, { shadow: false });
  for (const l of lamps) world.collision.add(l.x - .15, l.z - .15, l.x + .15, l.z + .15, CURB + 8, 'pole');
  // ---------------- traffic signals: a post on each corner, light colours driven per frame
  const sigPost = mergeGeometries([new THREE.CylinderGeometry(0.1, 0.12, 5.5, 5, 1, true).translate(0, 2.75, 0), new THREE.BoxGeometry(0.35, 1.05, 0.3).translate(0, 5.1, 0)].map(g => g.toNonIndexed()));
  const sigs = []; const lights = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const X = ORIGIN + i * CELL, Z = ORIGIN + j * CELL; const o = HALF_ROAD + 0.8;
    // each corner post faces traffic approaching along one axis
    const corners = [[X + o, Z + o, 0, 'z'], [X - o, Z - o, Math.PI, 'z'], [X - o, Z + o, Math.PI / 2, 'x'], [X + o, Z - o, -Math.PI / 2, 'x']];
    for (const [x, z, rot, axis] of corners) {
      if (x > MAX + 1 || x < ORIGIN - 1 || z > MAX + 1 || z < ORIGIN - 1) continue;
      sigs.push({ x, y: CURB, z, r: rot });
      const dx = Math.sin(rot) * 0.18, dz = Math.cos(rot) * 0.18;
      for (let c = 0; c < 3; c++) lights.push({ x: x + dx, y: CURB + 5.45 - c * 0.33, z: z + dz, r: rot, i, j, axis, c });
    }
  }
  instancedChunks(group, sigs, sigPost, new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.6 }), { shadow: false });
  const bulbGeo = new THREE.IcosahedronGeometry(0.12, 0);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const bulbs = instancedChunks(group, lights, bulbGeo, bulbMat, { shadow: false });
  const OFF = new THREE.Color(0.06, 0.06, 0.06), RED = new THREE.Color(4, 0.2, 0.15), YEL = new THREE.Color(4, 2.4, 0.2), GRN = new THREE.Color(0.2, 4, 1.2);
  for (const l of lights) l._mesh.setColorAt(l._i, OFF);
  world.signalLights = lights;
  world.updateSignals = (px, pz) => {
    for (const l of lights) {
      if (Math.abs(l.x - px) > 320 || Math.abs(l.z - pz) > 320) continue;
      const s = signalState(l.i, l.j, l.axis);
      const on = (l.c === 0 && s === 'red') || (l.c === 1 && s === 'yellow') || (l.c === 2 && s === 'green');
      l._mesh.setColorAt(l._i, on ? (l.c === 0 ? RED : l.c === 1 ? YEL : GRN) : OFF);
    }
    for (const b of bulbs) b.instanceColor.needsUpdate = true;
  };
  // ---------------- benches, bins, hydrants
  const benchGeo = mergeGeometries([new THREE.BoxGeometry(1.8, 0.08, 0.45).translate(0, 0.45, 0), new THREE.BoxGeometry(1.8, 0.45, 0.06).translate(0, 0.75, -0.2), new THREE.BoxGeometry(0.06, 0.45, 0.4).translate(-0.8, 0.22, 0), new THREE.BoxGeometry(0.06, 0.45, 0.4).translate(0.8, 0.22, 0)]);
  const binGeo = new THREE.CylinderGeometry(0.3, 0.26, 0.9, 10).translate(0, 0.45, 0);
  const hydGeo = mergeGeometries([new THREE.CylinderGeometry(0.15, 0.18, 0.7, 8).translate(0, 0.35, 0), new THREE.SphereGeometry(0.16, 8, 6).translate(0, 0.72, 0), new THREE.CylinderGeometry(0.06, 0.06, 0.45, 6).rotateZ(Math.PI / 2).translate(0, 0.45, 0)]);
  const benches = [], bins = [], hyd = []; const r = rng(31);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x0 = ORIGIN + i * CELL + HALF_ROAD + 2.6, z0 = ORIGIN + j * CELL + HALF_ROAD + 2.6, L = CELL - WORLD.ROAD - 5.2;
    if (r() < 0.6) benches.push({ x: x0 + 20 + r() * 30, y: CURB, z: z0, r: 0 });
    if (r() < 0.6) benches.push({ x: x0, y: CURB, z: z0 + 20 + r() * 30, r: Math.PI / 2 });
    bins.push({ x: x0 + 6, y: CURB, z: z0 - 0.6 }); bins.push({ x: x0 + L - 6, y: CURB, z: z0 + L + 0.6 });
    hyd.push({ x: x0 - 0.8, y: CURB, z: z0 + 12 }); hyd.push({ x: x0 + L + 0.8, y: CURB, z: z0 + L - 12 });
  }
  instancedChunks(group, benches, benchGeo, new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.8 }), { shadow: false });
  instancedChunks(group, bins, binGeo, new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.6, metalness: 0.4 }));
  instancedChunks(group, hyd, hydGeo, new THREE.MeshStandardMaterial({ color: 0xc0281e, roughness: 0.5, metalness: 0.3 }));
  world.benches = benches;
  // ---------------- bridge
  buildBridge(group, world);
  // ---------------- helipads
  const heliTex = canvasTex(256, 256, (x, w) => { x.fillStyle = '#2b2e33'; x.fillRect(0, 0, w, w); x.strokeStyle = '#f2c230'; x.lineWidth = 10; x.beginPath(); x.arc(128, 128, 110, 0, 7); x.stroke(); x.fillStyle = '#fff'; x.font = 'bold 150px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('H', 128, 136); });
  const heliMat = new THREE.MeshStandardMaterial({ map: heliTex, roughness: 0.7 });
  for (const h of world.helipads) { const m = new THREE.Mesh(new THREE.BoxGeometry(h.s, 0.3, h.s), heliMat); m.position.set(h.x, h.y + 0.15, h.z); m.receiveShadow = true; group.add(m); }
  // ---------------- billboards
  const adMats = ADS.map(([t, s, c, bg]) => {
    const tex = canvasTex(512, 192, (x, w, h) => {
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, bg); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = c; x.font = 'italic 900 84px sans-serif'; x.textBaseline = 'middle'; x.fillText(t, 26, 82);
      x.fillStyle = '#fff'; x.font = '600 30px sans-serif'; x.fillText(s.toUpperCase(), 30, 150); x.fillStyle = c; x.fillRect(0, h - 10, w, 10);
    });
    return new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.6 });
  });
  world.adMats = adMats;
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5, metalness: 0.7 });
  const frames = [], panels = adMats.map(() => []);
  const m4 = new THREE.Matrix4();
  for (const b of world.billboards) {
    const w = Math.min(16, b.w * 0.8), h = w * 0.375;
    const rot = Math.floor(b.seed * 4) * Math.PI / 2;
    m4.makeRotationY(rot).setPosition(b.x, b.y, b.z);
    const add = (geo, list) => { geo.applyMatrix4(m4); list.push(geo.index ? geo.toNonIndexed() : geo); };
    add(new THREE.PlaneGeometry(w, h).translate(0, 4 + h / 2, 0), panels[Math.floor(b.seed * 97) % adMats.length]);
    add(new THREE.BoxGeometry(w + 0.4, h + 0.4, 0.3).translate(0, 4 + h / 2, -0.2), frames);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.3, 4.5, 0.3).translate(s * w * 0.35, 2.25, -0.3), frames);
  }
  if (frames.length) { const fm = new THREE.Mesh(mergeGeometries(frames.map(g => { g.deleteAttribute('uv'); return g; })), frameMat); fm.castShadow = true; group.add(fm); }
  panels.forEach((list, i) => { if (list.length) group.add(new THREE.Mesh(mergeGeometries(list), adMats[i])); });
  // ---------------- neon hotel signs (Ocean Drive)
  const neonNames = ['CORAL', 'FLAMINGO', 'MARLIN', 'BLUMOON', 'STARLITE', 'PALMS', 'AVALON', 'NEPTUNE', 'COLONY', 'SUNSET'];
  const neonCols = ['#ff3d8b', '#29e3d8', '#c46bff', '#ffd24a', '#5ab0ff', '#ff7a3a'];
  world.neonMats = [];
  world.neon.forEach((n, k) => {
    const name = neonNames[k % neonNames.length], c = neonCols[k % neonCols.length];
    const tex = canvasTex(128, 512, (x, w, h) => {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      x.shadowColor = c; x.shadowBlur = 18; x.fillStyle = c; x.font = '900 64px sans-serif'; x.textAlign = 'center';
      const letters = name.slice(0, 7);
      for (let i = 0; i < letters.length; i++) x.fillText(letters[i], 64, 70 + i * 66);
    });
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.4 });
    world.neonMats.push(mat);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 9, 2.4), [frameMat, mat, frameMat, frameMat, frameMat, frameMat]);
    m.position.set(n.x + 0.2, n.y, n.z); group.add(m);
  });
  // ---------------- plaza fountain + park gazebos
  for (const p of world.plazas) {
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(9, 9.4, 0.8, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.5, side: THREE.DoubleSide }));
    basin.position.set(p.x, CURB + 0.4, p.z); group.add(basin);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(9.2, 0.35, 8, 40).rotateX(Math.PI / 2), basin.material); rim.position.set(p.x, CURB + 0.8, p.z); group.add(rim);
    world.pools.push({ x: p.x, z: p.z, y: CURB + 0.2, w: 12.5, d: 12.5, round: true });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 4, 16), basin.material); col.position.set(p.x, CURB + 2, p.z); group.add(col);
    world.collision.add(p.x - 9, p.z - 9, p.x + 9, p.z + 9, CURB + 0.8, 'fountain');
    world.fountains = world.fountains || []; world.fountains.push({ x: p.x, y: CURB + 4, z: p.z });
  }
  for (const p of world.parks) {
    const g = new THREE.Group(); const wood = new THREE.MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.7 });
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; const c = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.2, 8), wood); c.position.set(Math.cos(a) * 4, 1.6, Math.sin(a) * 4); g.add(c); }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(5.4, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x3d5a4a, roughness: 0.6 })); roof.position.y = 4.3; g.add(roof);
    const fl = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.3, 8), wood); fl.position.y = 0.15; g.add(fl);
    g.position.set(p.x, CURB, p.z); g.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); group.add(g);
    world.collision.add(p.x - 4.6, p.z - 4.6, p.x + 4.6, p.z + 4.6, CURB + 0.3, 'deck');
  }
  return group;
}

// traffic signal phase: 'green' | 'yellow' | 'red' for traffic travelling along axis ('z' = road of constant x)
export function signalState(i, j, axis) {
  const cycle = 26, t = (G.time + ((i * 7 + j * 13) % 26)) % cycle;
  const zGreen = t < 11 ? 'green' : t < 13 ? 'yellow' : 'red';
  const xGreen = t >= 13 && t < 24 ? 'green' : (t >= 24 ? 'yellow' : 'red');
  return axis === 'z' ? zGreen : xGreen;
}

function buildBridge(group, world) {
  const { x0, x1, z } = BRIDGE;
  const conc = new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4, metalness: 0.3 });
  const deckGeos = [];
  const step = 6;
  for (let x = x0; x < x1 + 60; x += step) {
    const h0 = bridgeHeight(x, z), h1 = bridgeHeight(x + step, z); if (h0 === null || h1 === null) continue;
    const ang = Math.atan2(h1 - h0, step), len = Math.hypot(step, h1 - h0) + 0.05;
    const g = new THREE.BoxGeometry(len, 1.2, 18); g.rotateZ(ang); g.translate(x + step / 2, (h0 + h1) / 2 - 0.6, z); deckGeos.push(g);
    for (const s of [-1, 1]) { const rg = new THREE.BoxGeometry(len, 1.0, 0.35); rg.rotateZ(ang); rg.translate(x + step / 2, (h0 + h1) / 2 + 0.5, z + s * 8.8); deckGeos.push(rg); }
  }
  const deck = new THREE.Mesh(mergeGeometries(deckGeos), conc); deck.castShadow = deck.receiveShadow = true; group.add(deck);
  // road surface on the deck uses the ground shader (marked as bridge in the shader)
  const roadGeos = [];
  for (let x = x0; x < x1 + 60; x += step) {
    const h0 = bridgeHeight(x, z), h1 = bridgeHeight(x + step, z); if (h0 === null || h1 === null) continue;
    const g = new THREE.PlaneGeometry(step + 0.05, 16, 1, 1).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const lx = p.getX(k); p.setXYZ(k, x + step / 2 + lx, (lx < 0 ? h0 : h1) + 0.02, z + p.getZ(k)); }
    g.computeVertexNormals(); roadGeos.push(g);
  }
  const road = new THREE.Mesh(mergeGeometries(roadGeos), world.groundMat); road.receiveShadow = true; group.add(road);
  // pylons + stay cables
  const pyl = [];
  const cables = [];
  for (const px of [1060, 1200]) {
    for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(2.2, 78, 2.2); g.translate(0, 39, 0); g.rotateX(s * 0.07); g.translate(px, WORLD.SEA - 2, z + s * 10.5); pyl.push(g); }
    const cap = new THREE.BoxGeometry(2.4, 3, 18); cap.translate(px, 70, z); pyl.push(cap);
    const pier = new THREE.BoxGeometry(6, 14, 26); pier.translate(px, WORLD.SEA + 2, z); pyl.push(pier);
    for (let k = 1; k <= 7; k++) for (const dir of [-1, 1]) for (const s of [-1, 1]) {
      const a = new THREE.Vector3(px, 66 - k * 2.5, z + s * 9.3); const b = new THREE.Vector3(px + dir * k * 11, BRIDGE.deck + 0.8, z + s * 8.6);
      const len = a.distanceTo(b); const c = new THREE.CylinderGeometry(0.07, 0.07, len, 4); c.translate(0, len / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); c.applyQuaternion(q); c.translate(a.x, a.y, a.z); cables.push(c);
    }
  }
  for (let x = x0 + 120; x < x1; x += 60) { if (Math.abs(x - 1060) < 20 || Math.abs(x - 1200) < 20) continue; const g = new THREE.CylinderGeometry(1.4, 1.6, BRIDGE.deck - WORLD.SEA + 4, 10); g.translate(x, (BRIDGE.deck + WORLD.SEA - 4) / 2 - 0.6, z); pyl.push(g); }
  const pm = new THREE.Mesh(mergeGeometries(pyl), white); pm.castShadow = pm.receiveShadow = true; group.add(pm);
  const cm = new THREE.Mesh(mergeGeometries(cables), white); group.add(cm);
  for (const px of [1060, 1200]) for (const s of [-1, 1]) world.collision.add(px - 1.2, z + s * 10.5 - 1.2, px + 1.2, z + s * 10.5 + 1.2, 80, 'pylon');
  // invisible rails so cars stay on the deck
  for (const s of [-1, 1]) world.collision.add(x0 + 45, z + s * 9.0 - 0.2, x1 + 30, z + s * 9.0 + 0.2, BRIDGE.deck + 1.2, 'rail', 3);
}
