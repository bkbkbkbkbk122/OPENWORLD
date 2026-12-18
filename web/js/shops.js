// Businesses with walk-in interiors (gas station, 24/7, diner, dealership, customs garage, clothing,
// barber, gym), a climbable construction site, fire-escape ladders, tower elevators to rooftops,
// purchasable properties and other city services. Interactions open menus through the UI.
import * as THREE from 'three';
import { G, WORLD, rng, pick, fmtMoney, notify } from './core.js';
import { HALF_ROAD, groundHeight } from './world.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CATALOG, byId } from './vehicles/models.js';

const { CELL, ORIGIN, CURB } = WORLD;
const lot = (i, j) => ({ x0: ORIGIN + i * CELL + HALF_ROAD + WORLD.WALK, z0: ORIGIN + j * CELL + HALF_ROAD + WORLD.WALK, L: CELL - WORLD.ROAD - WORLD.WALK * 2 });

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function signMat(text, fg, bg, font = 'italic 900 80px sans-serif') {
  const tex = canvasTex(512, 128, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = fg; x.shadowBlur = 12; x.fillText(text, w / 2, h / 2 + 4); });
  return new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.4 });
}
const M = {};
function mats() {
  if (M.wall) return M;
  M.wall = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.85 });
  M.wallDark = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.7 });
  M.floor = new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (x) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#d8d4cc' : '#bfb9ae'; x.fillRect(i * 32, j * 32, 32, 32); } }), roughness: 0.25 });
  M.floor.map.wrapS = M.floor.map.wrapT = THREE.RepeatWrapping; M.floor.map.repeat.set(4, 4);
  M.wood = new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.6 });
  M.metal = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.8 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28 });
  M.light = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e6, emissiveIntensity: 3 });
  M.fridge = new THREE.MeshStandardMaterial({ color: 0xdfefff, emissive: 0x9fd0ff, emissiveIntensity: 1.2, roughness: 0.2 });
  M.red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
  M.black = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.5 });
  M.asphalt = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.9 });
  M.steel = new THREE.MeshStandardMaterial({ color: 0x6b6f75, roughness: 0.5, metalness: 0.7 });
  M.yellow = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.5, metalness: 0.3 });
  M.goods = [0xe74c3c, 0x3498db, 0xf1c40f, 0x2ecc71, 0x9b59b6, 0xe67e22, 0xecf0f1].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
  return M;
}

export class Shops {
  constructor() { this.points = []; this.group = new THREE.Group(); this.group.name = 'shops'; G.scene.add(this.group); }
  box(w, h, d, mat, x, y, z, collide = true, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    if (collide) { const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry)); const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2; G.world.collision.add(x - hw, z - hd, x + hw, z + hd, y + h / 2, 'shop', y - h / 2); }
    return m;
  }
  point(kind, x, z, label, data = {}) { const p = { kind, x, z, y: groundHeight(x, z), label, ...data }; this.points.push(p); return p; }
  // room with an open front: walls on 3 sides + front wall with a door gap; returns inner frame
  room(cx, cz, w, d, h, facing, name, fg, bg, opts = {}) {
    const m = mats(); const y0 = CURB; const t = 0.25; const g = new THREE.Group(); this.group.add(g);
    // facing: direction the storefront looks ('n','s','e','w')
    const rot = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 }[facing];
    const P = (lx, lz) => ({ x: cx + lx * Math.cos(rot) + lz * Math.sin(rot), z: cz - lx * Math.sin(rot) + lz * Math.cos(rot) });
    const B = (bw, bh, bd, mat, lx, ly, lz, col = true) => { const p = P(lx, lz); return this.box(bw, bh, bd, mat, p.x, y0 + ly, p.z, col, rot); };
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), m.floor); const fp = P(0, 0); floor.position.set(fp.x, y0 + 0.03, fp.z); floor.rotation.y = rot; floor.receiveShadow = false; this.group.add(floor);
    B(w, h, t, opts.wallMat || m.wall, 0, h / 2, -d / 2);                 // back
    B(t, h, d, opts.wallMat || m.wall, -w / 2, h / 2, 0); B(t, h, d, opts.wallMat || m.wall, w / 2, h / 2, 0); // sides
    B(w + 0.4, 0.3, d + 0.4, m.wallDark, 0, h + 0.15, 0);                     // roof slab
    // storefront: glass panes with a central door gap
    const door = opts.door || 2.4; const side = (w - door) / 2;
    B(side, h - 0.6, 0.06, m.glass, -(door / 2 + side / 2), (h - 0.6) / 2, d / 2);
    B(side, h - 0.6, 0.06, m.glass, (door / 2 + side / 2), (h - 0.6) / 2, d / 2);
    B(w, 0.6, t, m.wallDark, 0, h - 0.3, d / 2);
    // ceiling lights
    for (let k = -1; k <= 1; k++) B(w * 0.25, 0.05, 0.6, m.light, k * w * 0.3, h - 0.03, 0, false);
    // sign
    if (name) { const sp = P(0, d / 2 + 0.18); const s = new THREE.Mesh(new THREE.BoxGeometry(Math.min(w * 0.8, 9), 1.1, 0.15), [m.black, m.black, m.black, m.black, signMat(name, fg, bg), m.black]); s.position.set(sp.x, y0 + h + 0.7, sp.z); s.rotation.y = rot; this.group.add(s); }
    return { P, B, y0, rot, w, d, h, door: P(0, d / 2 + 1.2), inside: P(0, 0) };
  }
  build() {
    const m = mats(); const r = rng(5150);
    // ======================= Commerce block (10,12): gas station, 24/7, diner
    {
      const { x0, z0, L } = lot(10, 12);
      // gas station canopy + pumps facing the west road
      const gx = x0 + 18, gz = z0 + 22;
      const asph = new THREE.Mesh(new THREE.BoxGeometry(32, 0.04, 36), m.asphalt); asph.position.set(gx, CURB + 0.02, gz); asph.receiveShadow = true; this.group.add(asph);
      this.box(22, 0.8, 16, signMatPlain('#e8e8e8'), gx, CURB + 6, gz, false);
      const canopyLight = this.box(20, 0.05, 14, m.light, gx, CURB + 5.58, gz, false);
      for (const [dx, dz] of [[-9, -6], [9, -6], [-9, 6], [9, 6]]) this.box(0.5, 5.6, 0.5, m.steel, gx + dx, CURB + 2.8, gz + dz);
      for (const dz of [-3, 3]) for (const dx of [-4, 4]) { this.box(0.8, 1.7, 0.5, m.red, gx + dx, CURB + 0.85, gz + dz); this.box(0.82, 0.4, 0.52, m.light, gx + dx, CURB + 1.5, gz + dz, false); }
      const sign = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.2, 0.3), [m.black, m.black, m.black, m.black, signMat('TURBOFUEL', '#ff5a3a', '#160606'), signMat('TURBOFUEL', '#ff5a3a', '#160606')]); sign.position.set(gx, CURB + 6, gz - 8.2); this.group.add(sign);
      this.point('gas', gx, gz, 'TurboFuel — Repair & Wash');
      // 24/7 convenience store
      const st = this.room(x0 + 52, z0 + 16, 18, 12, 4.2, 'w', '24/7 QUIK-E', '#ffef5a', '#0a3d91');
      for (let row = -1; row <= 1; row++) st.B(0.8, 1.6, 2.6, m.metal, row * 3.5, 0.8, -1);
      for (let row = -1; row <= 1; row++) for (let lvl = 0; lvl < 3; lvl++) for (let k = 0; k < 6; k++) st.B(0.3, 0.32, 0.38, pick(r, m.goods), row * 3.5 + (k % 2 ? 0.25 : -0.25), 0.5 + lvl * 0.5, -2.1 + Math.floor(k / 2) * 0.85, false);
      st.B(8, 2.2, 0.8, m.fridge, 0, 1.1, -5.4); st.B(3.2, 1.05, 0.8, m.wood, 6, 0.53, 3.2); st.B(0.5, 0.5, 0.4, m.black, 6, 1.3, 3.2, false);
      this.point('store', st.inside.x, st.inside.z, '24/7 Quik-E — Snacks & Drinks', { clerk: st.P(6, 4.2) });
      // diner
      const dn = this.room(x0 + 52, z0 + 52, 20, 13, 4.4, 'w', 'BAY BURGER', '#ffd24a', '#8a1010', { wallMat: new THREE.MeshStandardMaterial({ color: 0xf6efe0, roughness: 0.8 }) });
      dn.B(8, 1.1, 1, m.red, 3, 0.55, -3.5); dn.B(9, 1.8, 0.2, signMatPlain('#2a2a2a'), 3, 3.0, -6.3, false);
      for (let k = 0; k < 4; k++) { dn.B(1.4, 0.75, 1.0, m.wood, -6 + k * 3.2, 0.4, 3.6); dn.B(1.5, 0.9, 0.4, m.red, -6 + k * 3.2, 0.45, 2.6); dn.B(1.5, 0.9, 0.4, m.red, -6 + k * 3.2, 0.45, 4.6); }
      this.point('food', dn.inside.x, dn.inside.z, 'Bay Burger — Restores health', { clerk: dn.P(3, -4.3) });
    }
    // ======================= Vice Motors + Bay Customs (7,12)
    {
      const { x0, z0, L } = lot(7, 12);
      const sr = this.room(x0 + 24, z0 + 30, 34, 26, 7.5, 'e', 'VICE MOTORS', '#29e3d8', '#041a24', { door: 6, wallMat: new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.4 }) });
      // replace showroom front glass with a full glass wall: (already glass) + display podiums
      this.displayCars = [];
      const ids = ['vortex', 'stellato', 'specter', 'corsa', 'aurelia'];
      ids.forEach((id, k) => { const p = sr.P(-11 + k * 5.5, -4 + (k % 2) * 6); const pod = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 0.25, 32), new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.2, metalness: 0.6 })); pod.position.set(p.x, CURB + 0.12, p.z); this.group.add(pod); this.displayCars.push({ id, x: p.x, z: p.z }); });
      this.point('dealer', sr.door.x, sr.door.z, 'Vice Motors — Buy vehicles');
      this.showroomCenter = sr.inside;
      // customs garage (drive in through the big door)
      const gr = this.room(x0 + 58, z0 + 56, 16, 14, 6.5, 'e', 'BAY CUSTOMS', '#ff3d8b', '#14060e', { door: 6.5, wallMat: m.wallDark });
      gr.B(0.4, 3, 6, m.steel, -6.5, 1.5, 3); gr.B(6, 0.3, 2.4, m.yellow, 0, 0.15, -1.5, false); gr.B(2, 2, 1, m.red, 5, 1, -5);
      this.point('mods', gr.inside.x, gr.inside.z, 'Bay Customs — Repair, paint, wheels, tint, tuning', { vehicle: true });
    }
    // ======================= Threads + Fade + Iron Gym (12,6)
    {
      const { x0, z0, L } = lot(12, 6);
      const cl = this.room(x0 + 18, z0 + 14, 18, 12, 4.4, 'n', 'THREADS', '#ffffff', '#111111');
      for (let k = 0; k < 6; k++) { const rk = cl.B(2.6, 0.05, 0.05, m.metal, -6 + (k % 3) * 6, 1.7, -2 + Math.floor(k / 3) * 4, false); for (let c = 0; c < 7; c++) cl.B(0.08, 0.9, 0.5, pick(r, m.goods), -7 + (k % 3) * 6 + c * 0.35, 1.2, -2 + Math.floor(k / 3) * 4, false); }
      cl.B(0.1, 2.2, 1.4, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0, metalness: 1 }), 8.7, 1.2, -3);
      this.point('clothes', cl.inside.x, cl.inside.z, 'Threads — Clothing & accessories');
      const bb = this.room(x0 + 56, z0 + 14, 12, 10, 4, 'n', 'FADE BARBER', '#ff3d8b', '#ffffff');
      for (let k = 0; k < 3; k++) { bb.B(0.9, 1.0, 0.9, m.red, -3 + k * 3, 0.5, -2); bb.B(1.2, 1.4, 0.06, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0, metalness: 1 }), -3 + k * 3, 1.8, -4.8, false); }
      this.point('barber', bb.inside.x, bb.inside.z, 'Fade — Haircuts & colour');
      const gy = this.room(x0 + 38, z0 + 52, 22, 14, 5, 'n', 'IRON GYM', '#f1c40f', '#111111', { wallMat: m.wallDark });
      for (let k = 0; k < 4; k++) { gy.B(0.5, 0.5, 1.8, m.black, -7 + k * 4.5, 0.4, -2); gy.B(2.2, 0.08, 0.08, m.metal, -7 + k * 4.5, 1.3, -2.6, false); gy.B(0.4, 0.4, 0.4, m.black, -8.1 + k * 4.5, 1.3, -2.6, false); gy.B(0.4, 0.4, 0.4, m.black, -5.9 + k * 4.5, 1.3, -2.6, false); }
      for (let k = 0; k < 3; k++) gy.B(0.9, 1.3, 2, m.steel, -6 + k * 5, 0.65, 3.8);
      this.point('gym', gy.inside.x, gy.inside.z, 'Iron Gym — Train stamina');
    }
    // ======================= construction site (9,6): climbable tower frame with stairs + crane
    this.buildConstruction();
    // ======================= other services as street markers
    const tw = G.world.towers;
    const near = (x, z) => tw.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a), tw[0]);
    const doorOf = (t) => ({ x: t.x, z: t.z + t.d / 2 + 1.6 });
    const bank = near(-60, -40); const bd = doorOf(bank); this.point('bank', bd.x, bd.z, 'Bank of Vice Bay'); this.sign(bd.x, bd.z - 1.2, 'BANK OF VICE BAY', '#f5d76e', '#0c2340');
    const club = { x: WORLD.MAX - 30, z: -540 }; this.point('club', club.x, club.z, 'NEON Nightclub'); this.sign(club.x, club.z, 'NEON', '#ff3d8b', '#0a0010');
    this.point('cinema', 268, 112, 'Bay Cinema'); this.sign(268, 111, 'BAY CINEMA', '#ffffff', '#7a0000');
    this.point('hospital', -412, 212, 'Vice Bay General Hospital'); this.sign(-412, 211, 'HOSPITAL', '#ffffff', '#c0392b');
    this.point('police', 112, -212, 'VBPD Headquarters'); this.sign(112, -211, 'POLICE', '#ffffff', '#1b2a4a');
    this.point('export', 980, 700, 'Port Vice Export — deliver cars for cash', { vehicle: true });
    this.point('fishing', 1004, 330, 'Pier — Fishing');
    // elevators in three downtown towers
    const chosen = [...tw].filter(t => t.h > 120).slice(0, 3);
    chosen.forEach((t, k) => { const dpt = doorOf(t); this.point('elevator', dpt.x, dpt.z, `Elevator — ${Math.round(t.top)} m rooftop`, { tower: t }); this.point('elevatorDown', t.x, t.z + Math.min(t.w, t.d) * 0.2, 'Elevator — street level', { y: t.top, tower: t }); });
    // properties
    this.props = [
      { id: 'apt', name: 'Ocean Drive Apartment', price: 85000, x: WORLD.MAX - 20, z: -320 },
      { id: 'house', name: 'Palm Grove House', price: 160000, x: -560, z: 560 },
      { id: 'garage', name: 'Port Vice Garage (6 cars)', price: 60000, x: 760, z: 520 },
      { id: 'penthouse', name: 'Downtown Penthouse', price: 450000, x: chosen[0] ? doorOf(chosen[0]).x + 4 : 20, z: chosen[0] ? doorOf(chosen[0]).z : 20 },
      { id: 'mansion', name: 'Vista Hills Mansion', price: 1200000, x: (G.world.mansions[0] || { x: -300 }).x, z: (G.world.mansions[0] || { z: -760 }).z + 14 },
    ];
    for (const p of this.props) this.point('property', p.x, p.z, p.name, { prop: p });
    // fire-escape ladders on mid-rise buildings
    this.buildLadders();
    this.mergeStatic();
    // glowing ground markers for every interaction point
    this.makeMarkers();
  }
  mergeStatic() {
    const by = new Map(); const keep = [];
    this.group.updateMatrixWorld(true);
    for (const o of [...this.group.children]) {
      if (!o.isMesh || Array.isArray(o.material) || o.material.transparent) continue;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld); const k = o.material.uuid;
      let a = by.get(k); if (!a) by.set(k, a = { mat: o.material, geos: [], shadow: o.receiveShadow }); a.geos.push(g.index ? g.toNonIndexed() : g);
      this.group.remove(o);
    }
    for (const { mat, geos, shadow } of by.values()) { const mm = new THREE.Mesh(mergeGeometries(geos), mat); mm.castShadow = true; mm.receiveShadow = shadow; this.group.add(mm); }
  }
  sign(x, z, text, fg, bg) { const m = new THREE.Mesh(new THREE.BoxGeometry(6, 1, 0.2), [mats().black, mats().black, mats().black, mats().black, signMat(text, fg, bg, 'bold 64px sans-serif'), signMat(text, fg, bg, 'bold 64px sans-serif')]); m.position.set(x, CURB + 4.2, z); this.group.add(m); }
  buildConstruction() {
    const m = mats(); const { x0, z0, L } = lot(9, 6); const cx = x0 + L / 2, cz = z0 + L / 2;
    const floors = 12, fh = 4, W = 30;
    const beams = [];
    for (let f = 0; f <= floors; f++) {
      const y = CURB + f * fh;
      // floor slabs (walkable) on the lower floors, open frame on top
      if (f > 0 && f < floors) { const s = new THREE.BoxGeometry(W, 0.3, W); s.translate(cx, y, cz); beams.push(s); G.world.collision.add(cx - W / 2, cz - W / 2, cx + W / 2, cz + W / 2, y + 0.15, 'slab', y - 0.15); }
      for (const dz of [-W / 2, W / 2]) { const g = new THREE.BoxGeometry(W, 0.4, 0.4); g.translate(cx, y + 0.2, cz + dz); beams.push(g); }
      for (const dx of [-W / 2, W / 2]) { const g = new THREE.BoxGeometry(0.4, 0.4, W); g.translate(cx + dx, y + 0.2, cz); beams.push(g); }
    }
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { if (a > 0 && a < 4 && b > 0 && b < 4) continue; const g = new THREE.BoxGeometry(0.5, floors * fh, 0.5); g.translate(cx - W / 2 + a * W / 4, CURB + floors * fh / 2, cz - W / 2 + b * W / 4); beams.push(g); G.world.collision.add(cx - W / 2 + a * W / 4 - .25, cz - W / 2 + b * W / 4 - .25, cx - W / 2 + a * W / 4 + .25, cz - W / 2 + b * W / 4 + .25, CURB + floors * fh, 'beam'); }
    const frame = new THREE.Mesh(mergeGeometries(beams), new THREE.MeshStandardMaterial({ color: 0xb5651d, roughness: 0.6, metalness: 0.4 })); frame.castShadow = frame.receiveShadow = true; this.group.add(frame);
    // stair tower: zig-zag ramps up the outside (walkable via step-up)
    const steps = [];
    for (let f = 0; f < floors - 1; f++) {
      const y = CURB + f * fh, dir = f % 2 ? -1 : 1;
      for (let s = 0; s < 16; s++) { const sy = y + (s + 1) * fh / 16, sx = cx + W / 2 + 1.6, sz = cz + dir * (-6 + s * 0.75);
        const g = new THREE.BoxGeometry(2.4, 0.15, 0.75); g.translate(sx, sy, sz); steps.push(g); G.world.collision.add(sx - 1.2, sz - 0.375, sx + 1.2, sz + 0.375, sy, 'step', sy - 0.3); }
      const land = new THREE.BoxGeometry(2.4, 0.15, 2.4); const ly = y + fh, lz = cz + dir * 6.6; land.translate(cx + W / 2 + 1.6, ly, lz); steps.push(land); G.world.collision.add(cx + W / 2 + 0.4, lz - 1.2, cx + W / 2 + 2.8, lz + 1.2, ly, 'step', ly - 0.3);
    }
    const st = new THREE.Mesh(mergeGeometries(steps), m.steel); st.castShadow = true; this.group.add(st);
    // tower crane
    const crane = []; const kx = cx - W / 2 - 6, kz = cz - W / 2 - 6, kh = floors * fh + 30;
    crane.push(new THREE.BoxGeometry(2, kh, 2).translate(kx, CURB + kh / 2, kz));
    crane.push(new THREE.BoxGeometry(60, 1.4, 1.4).translate(kx + 18, CURB + kh, kz));
    crane.push(new THREE.BoxGeometry(4, 3, 3).translate(kx - 9, CURB + kh - 1, kz));
    crane.push(new THREE.BoxGeometry(0.1, 25, 0.1).translate(kx + 38, CURB + kh - 12.5, kz));
    const cm = new THREE.Mesh(mergeGeometries(crane), m.yellow); cm.castShadow = true; this.group.add(cm);
    G.world.collision.add(kx - 1, kz - 1, kx + 1, kz + 1, CURB + kh, 'crane');
    G.world.ladders.push({ x: kx + 1.3, z: kz, nx: 1, nz: 0, y0: CURB, y1: CURB + kh + 0.7 });
    G.world.collision.add(kx - 3, kz - 0.7, kx + 47, kz + 0.7, CURB + kh + 0.7, 'jib', CURB + kh - 0.7);
    // barriers
    for (let k = 0; k < 8; k++) this.box(3, 1, 0.4, m.yellow, x0 + 4 + k * 9, CURB + 0.5, z0 + 1.5);
    this.construction = { x: cx, z: cz, top: CURB + floors * fh, crane: { x: kx, z: kz, top: CURB + kh } };
    G.world.packageSpots = G.world.packageSpots || []; G.world.packageSpots.push([kx + 40, CURB + kh + 1.5, kz], [cx, CURB + (floors - 1) * fh + 1, cz]);
  }
  buildLadders() {
    const m = mats(); const rails = []; const list = G.world.climbables; const r = rng(31337);
    for (const b of list) {
      // put the ladder on the face that looks at the nearest road
      const lx = ((b.cx - ORIGIN) % CELL + CELL) % CELL, lz = ((b.cz - ORIGIN) % CELL + CELL) % CELL;
      const faces = [[lx, -1, 0], [CELL - lx, 1, 0], [lz, 0, -1], [CELL - lz, 0, 1]].sort((a, c) => a[0] - c[0]);
      const [, nx, nz] = faces[0];
      const x = b.cx + nx * (b.w / 2 + 0.25) + (nz ? (r() - 0.5) * b.w * 0.5 : 0), z = b.cz + nz * (b.d / 2 + 0.25) + (nx ? (r() - 0.5) * b.d * 0.5 : 0);
      const h = b.top - CURB;
      for (const s of [-0.3, 0.3]) rails.push(new THREE.BoxGeometry(nx ? 0.06 : 0.06, h + 1, 0.06).translate(x + (nz ? s : 0), CURB + h / 2 + 0.5, z + (nx ? s : 0)));
      for (let y = 0.4; y < h; y += 0.4) rails.push(new THREE.BoxGeometry(nz ? 0.6 : 0.04, 0.04, nx ? 0.6 : 0.04).translate(x, CURB + y, z));
      // fire-escape landings every 3 floors
      for (let y = 4; y < h - 1; y += 10.2) rails.push(new THREE.BoxGeometry(nz ? 3 : 1.2, 0.08, nx ? 3 : 1.2).translate(x + nx * 0.5, CURB + y, z + nz * 0.5));
      G.world.ladders.push({ x, z, nx, nz, y0: CURB, y1: b.top + 0.05 });
      if (r() < 0.25) (G.world.packageSpots = G.world.packageSpots || []).push([b.cx, b.top + 1, b.cz]);
    }
    if (rails.length) { const lm = new THREE.Mesh(mergeGeometries(rails), new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.7 })); lm.castShadow = true; this.group.add(lm); }
  }
  makeMarkers() {
    const geo = new THREE.CylinderGeometry(1.1, 1.1, 1.6, 32, 1, true); geo.translate(0, 0.8, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: G.U.uTime, uColor: { value: new THREE.Color(1, 0.75, 0.2) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform float uTime; uniform vec3 uColor; varying vec2 vUv; void main(){ float a = (1.-vUv.y) * (.55 + .25*sin(uTime*3. + vUv.y*6.)); gl_FragColor = vec4(uColor*2., a*.7); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    });
    const colors = { dealer: [0.2, 0.9, 1], mods: [1, 0.25, 0.55], property: [0.3, 1, 0.45], elevator: [0.7, 0.6, 1], elevatorDown: [0.7, 0.6, 1], export: [1, 0.6, 0.1], bank: [1, 0.85, 0.3] };
    for (const p of this.points) {
      const mm = mat.clone(); mm.uniforms.uTime = G.U.uTime; const c = colors[p.kind] || [1, 0.75, 0.2]; mm.uniforms.uColor = { value: new THREE.Color(...c) };
      const mk = new THREE.Mesh(geo, mm); mk.position.set(p.x, p.y !== undefined && p.kind === 'elevatorDown' ? p.y : groundHeight(p.x, p.z) + 0.02, p.z); mk.renderOrder = 4; mk.scale.setScalar(p.vehicle ? 2.4 : 1); this.group.add(mk); p.marker = mk;
    }
  }
  // nearest interaction point within reach
  nearest(x, y, z, inVehicle) {
    let best = null, bd = 1e9;
    for (const p of this.points) {
      const py = p.kind === 'elevatorDown' ? p.y : p.y;
      const rad = p.vehicle ? 5 : 2.2; const d = Math.hypot(p.x - x, p.z - z);
      if (d < rad && Math.abs(py - y) < 4 && d < bd && (!inVehicle || p.vehicle)) { bd = d; best = p; }
    }
    return best;
  }
}
function signMatPlain(c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }); }
