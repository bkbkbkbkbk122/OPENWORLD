// Pedestrians, dog walkers, bench sitters, beachgoers and seagulls with simple routines and reactions.
import * as THREE from 'three';
import { G, WORLD, clamp, rng, pick, damp, wrapAngle } from './core.js';
import { HALF_ROAD, blockType, T, groundHeight, terrainHeight, inCityBounds, ISLAND } from './world.js';
import { buildHuman, animateHuman, randomOutfit, buildDog, animateDog } from './characters.js';

const { N, CELL, ORIGIN, MAX, CURB } = WORLD;
const SW = HALF_ROAD + 2.0; // sidewalk centre line offset from road centre

let umbrellaGeo = null, umbrellaMat = null;
function umbrella() {
  if (!umbrellaGeo) { umbrellaGeo = new THREE.ConeGeometry(0.55, 0.28, 10, 1, true); umbrellaGeo.translate(0, 2.05, 0); umbrellaMat = new THREE.MeshStandardMaterial({ color: 0x1d2b44, roughness: 0.6, side: THREE.DoubleSide }); }
  const m = new THREE.Mesh(umbrellaGeo, umbrellaMat.clone()); m.material.color.setHSL(Math.random(), 0.5, 0.35);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.0), umbrellaMat); stick.position.set(0, 1.6, 0); m.add(stick); return m;
}

class Ped {
  constructor(seed, opts = {}) {
    this.seed = seed; this.outfit = opts.outfit || randomOutfit(seed);
    this.h = buildHuman(this.outfit); this.root = this.h.root; G.scene.add(this.root);
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0; this.speed = 0; this.isVehicle = false;
    this.state = 'walk'; this.down = false; this.health = 100; this.downT = 0; this.vx = 0; this.vz = 0;
    this.kind = opts.kind || 'walker'; this.cop = !!opts.cop;
  }
  hit(by, dmg, impulse) {
    this.health -= dmg; this.down = true; this.downT = this.health > 0 ? 6 + Math.random() * 6 : 40; this.state = 'down';
    if (impulse) { this.vx = impulse.x; this.vz = impulse.z; }
    G.events.dispatchEvent({ type: 'pedhit', ped: this, by, dead: this.health <= 0 });
  }
  dispose() { G.scene.remove(this.root); if (this.dog) G.scene.remove(this.dog.root); }
}

export class Peds {
  constructor() { this.list = []; this.r = rng(777); this.spawnT = 0; this.target = 30; this.birds = []; this.makeBirds(); }
  setDensity(m) { this.target = Math.round(({ low: 12, medium: 22, high: 32, ultra: 46 }[G.quality] || 26) * m); }
  // ------------------------------------------------------------ spawning
  spawn(px, pz) {
    const r = this.r;
    for (let tries = 0; tries < 8; tries++) {
      const ang = r() * Math.PI * 2, dist = 35 + r() * 85;
      let x = px + Math.cos(ang) * dist, z = pz + Math.sin(ang) * dist;
      let kind = 'walker', p;
      // beach?
      if (x > MAX + 12 && x < MAX + 80 && z < 290 && terrainHeight(x, z) > WORLD.SEA + 0.3) kind = 'beach';
      else if (!inCityBounds(x, z, -2)) continue;
      const seed = (r() * 1e9) | 0;
      const ped = new Ped(seed);
      if (kind === 'beach') { ped.kind = 'beach'; ped.x = x; ped.z = z; ped.wp = { x: MAX + 15 + r() * 70, z: z + (r() - 0.5) * 80 }; ped.want = 1.1; }
      else {
        // snap to a block perimeter
        const i = clamp(Math.floor((x - ORIGIN) / CELL), 0, N - 1), j = clamp(Math.floor((z - ORIGIN) / CELL), 0, N - 1);
        const bt = blockType(i, j);
        ped.bi = i; ped.bj = j; ped.perim = r() * 4; ped.pdir = r() < 0.5 ? 1 : -1;
        const roll = r();
        ped.kind = roll < 0.12 ? 'jogger' : roll < 0.22 ? 'dog' : roll < 0.32 ? 'phone' : roll < 0.4 && bt === T.PARK ? 'park' : 'walker';
        ped.want = ped.kind === 'jogger' ? 3.2 : 1.0 + r() * 0.5;
        if (ped.kind === 'park' || bt === T.PARK) { ped.kind = 'park'; const L = CELL - 2 * SW; ped.x = ORIGIN + i * CELL + SW + 6 + r() * (L - 12); ped.z = ORIGIN + j * CELL + SW + 6 + r() * (L - 12); ped.wp = null; }
        else { const pos = this.perimPos(ped); ped.x = pos.x; ped.z = pos.z; }
        if (ped.kind === 'dog') { ped.dog = buildDog(seed); G.scene.add(ped.dog.root); ped.dogPos = { x: ped.x, z: ped.z }; }
        if (ped.kind === 'phone' && r() < 0.5) { ped.idle = 6 + r() * 20; }
      }
      // sit some on benches
      if (kind === 'walker' && r() < 0.12 && G.world.benches) {
        const near = G.world.benches.filter(b => Math.hypot(b.x - x, b.z - z) < 60 && !b.taken);
        if (near.length) { const b = pick(r, near); b.taken = ped; ped.kind = 'sit'; ped.bench = b; ped.x = b.x; ped.z = b.z; ped.heading = b.r + Math.PI; }
      }
      ped.y = groundHeight(ped.x, ped.z);
      if (Math.hypot(ped.x - px, ped.z - pz) < 25) { ped.dispose(); continue; }
      this.list.push(ped); G.peds.push(ped);
      return ped;
    }
  }
  spawnCop(x, z) {
    const outfit = { ...randomOutfit((Math.random() * 1e9) | 0), shirt: '#1b2a4a', pants: '#14203a', jacket: null, shoes: '#111', hairStyle: 'cap', hair: '#14203a', skirt: false, shorts: false, backpack: false };
    const ped = new Ped(1, { outfit, cop: true }); ped.kind = 'cop'; ped.x = x; ped.z = z; ped.y = groundHeight(x, z); ped.want = 4.5; ped.shootT = 1;
    this.list.push(ped); G.peds.push(ped); return ped;
  }
  remove(p) { p.dispose(); if (p.bench) p.bench.taken = null; let i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); i = G.peds.indexOf(p); if (i >= 0) G.peds.splice(i, 1); }
  perimPos(p) { // position along the sidewalk ring of block (bi,bj); perim in [0,4)
    const x0 = ORIGIN + p.bi * CELL + SW, z0 = ORIGIN + p.bj * CELL + SW, L = CELL - 2 * SW;
    const s = ((p.perim % 4) + 4) % 4, e = Math.floor(s), f = s - e;
    if (e === 0) return { x: x0 + f * L, z: z0, h: Math.PI / 2 };
    if (e === 1) return { x: x0 + L, z: z0 + f * L, h: 0 };
    if (e === 2) return { x: x0 + L - f * L, z: z0 + L, h: -Math.PI / 2 };
    return { x: x0, z: z0 + L - f * L, h: Math.PI };
  }
  // ------------------------------------------------------------ update
  update(dt, player) {
    const f = G.focus || G.camera.position; const px = f.x, pz = f.z;
    this.spawnT -= dt;
    const civilians = this.list.filter(p => !p.cop).length;
    if (this.spawnT <= 0 && civilians < this.target) { this.spawnT = 0.25; this.spawn(px, pz); }
    const raining = G.weather && G.weather.cur.rain > 0.3;
    const pv = player.vehicle;
    for (const p of [...this.list]) {
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d > 170 || (p.down && p.downT <= 0 && p.health <= 0 && d > 40)) { this.remove(p); continue; }
      const far = d > 70; p.root.visible = d < 150;
      if (far && (G.frame + p.seed) % 3) continue; // update far peds every 3rd frame
      const sdt = far ? dt * 3 : dt;
      this.think(p, sdt, player, pv);
      // vehicle impacts
      for (const v of G.vehicles) {
        if (v.kinematic && !v.ai) continue; if (p.down) break;
        const dx = p.x - v.x, dz = p.z - v.z; const dd = Math.hypot(dx, dz);
        if (dd < v.dims.L * 0.5 + 0.3 && Math.abs(v.y - p.y) < 1.5) {
          const fx = Math.sin(v.heading), fz = Math.cos(v.heading); const lat = Math.abs(dx * fz - dz * fx);
          if (lat < v.dims.W * 0.5 + 0.3 && v.speed > 2.5) { p.hit(v.driver === 'player' ? 'player-car' : 'car', v.speed * 6, { x: v.vx * 0.8 + dx, z: v.vz * 0.8 + dz }); p.vy = Math.min(6, v.speed * 0.3); G.audio && G.audio.crash(0.25); if (v.driver === 'player') v.damage(v.speed * 2); }
        }
      }
      if (p.dog) this.dogFollow(p, sdt);
      // umbrella
      if (raining && !p.down && !p.umb && p.kind !== 'jogger' && p.kind !== 'cop' && Math.random() < 0.5) { p.umb = umbrella(); p.root.add(p.umb); }
      if (p.umb) p.umb.visible = raining && !p.down && p.state !== 'flee';
      p.root.position.set(p.x, p.y, p.z); p.root.rotation.y = p.heading;
      if (!far || G.frame % 2 === 0) animateHuman(p.h, { speed: p.speed, mode: p.down ? 'down' : p.kind === 'sit' && p.state !== 'flee' ? 'sit' : 'walk', phone: p.kind === 'phone' && p.state !== 'flee', umbrella: p.umb && p.umb.visible, flee: p.state === 'flee' && p.speed > 3, aim: p.cop && p.aiming, wave: p.waveT > 0 }, sdt);
    }
    this.updateBirds(dt, px, pz);
  }
  think(p, dt, player, pv) {
    // threats: gunshots, fast player car nearby
    if (p.down) {
      p.downT -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= Math.exp(-dt * 4); p.vz *= Math.exp(-dt * 4); p.y = groundHeight(p.x, p.z);
      if (p.downT <= 0 && p.health > 0) { p.down = false; p.state = 'flee'; p.fleeT = 8; p.fleeFrom = { x: player.x, z: player.z }; }
      p.speed = 0; return;
    }
    if (p.cop) return this.copAI(p, dt, player);
    if (pv && pv.speed > 6) { const dx = p.x - pv.x, dz = p.z - pv.z, dd = Math.hypot(dx, dz); const fx = Math.sin(pv.heading), fz = Math.cos(pv.heading); const ahead = dx * fx + dz * fz; if (dd < 14 && ahead > 0) { const lat = dx * fz - dz * fx; p.dodge = { x: fz * Math.sign(lat || 1), z: -fx * Math.sign(lat || 1), t: 0.8 }; } }
    if (p.dodge) { p.dodge.t -= dt; const sp = 5; p.x += p.dodge.x * sp * dt; p.z += p.dodge.z * sp * dt; p.heading = Math.atan2(p.dodge.x, p.dodge.z); p.speed = sp; if (p.dodge.t <= 0) { p.dodge = null; p.state = 'flee'; p.fleeT = 4; p.fleeFrom = { x: pv ? pv.x : player.x, z: pv ? pv.z : player.z }; } this.collide(p); return; }
    if (p.state === 'flee') {
      p.fleeT -= dt; const dx = p.x - p.fleeFrom.x, dz = p.z - p.fleeFrom.z, l = Math.hypot(dx, dz) || 1;
      const want = Math.atan2(dx / l, dz / l); p.heading += wrapAngle(want - p.heading) * Math.min(1, dt * 6);
      p.speed = damp(p.speed, 5.2, 4, dt); p.x += Math.sin(p.heading) * p.speed * dt; p.z += Math.cos(p.heading) * p.speed * dt;
      if (p.bench) { p.bench.taken = null; p.bench = null; p.kind = 'walker'; }
      this.collide(p); p.y = groundHeight(p.x, p.z);
      if (p.fleeT <= 0) { p.state = 'walk'; this.resnap(p); }
      return;
    }
    if (p.kind === 'sit') { p.speed = 0; p.y = groundHeight(p.x, p.z) - 0.0; return; }
    if (p.idle > 0) { p.idle -= dt; p.speed = damp(p.speed, 0, 6, dt); return; }
    if (p.kind === 'beach' || p.kind === 'park') {
      if (!p.wp || Math.hypot(p.wp.x - p.x, p.wp.z - p.z) < 1.5) {
        if (p.kind === 'park') { const L = CELL - 2 * SW; p.wp = { x: ORIGIN + p.bi * CELL + SW + 6 + Math.random() * (L - 12), z: ORIGIN + p.bj * CELL + SW + 6 + Math.random() * (L - 12) }; }
        else p.wp = { x: MAX + 15 + Math.random() * 70, z: clamp(p.z + (Math.random() - 0.5) * 80, -880, 280) };
        if (Math.random() < 0.3) p.idle = 3 + Math.random() * 8;
      }
      const want = Math.atan2(p.wp.x - p.x, p.wp.z - p.z); p.heading += wrapAngle(want - p.heading) * Math.min(1, dt * 3);
      p.speed = damp(p.speed, p.want, 3, dt); p.x += Math.sin(p.heading) * p.speed * dt; p.z += Math.cos(p.heading) * p.speed * dt;
      this.collide(p); p.y = groundHeight(p.x, p.z); return;
    }
    // sidewalk loop with occasional street crossing at corners
    const L = CELL - 2 * SW;
    p.speed = damp(p.speed, p.want, 3, dt);
    if (p.crossing) {
      const c = p.crossing; const want = Math.atan2(c.x - p.x, c.z - p.z); p.heading = want; p.onRoad = true;
      p.x += Math.sin(want) * p.speed * dt; p.z += Math.cos(want) * p.speed * dt; p.y = groundHeight(p.x, p.z);
      if (Math.hypot(c.x - p.x, c.z - p.z) < 0.5) { p.crossing = null; p.onRoad = false; p.bi = c.bi; p.bj = c.bj; p.perim = c.perim; }
      return;
    }
    const before = Math.floor(p.perim);
    p.perim += p.pdir * p.speed * dt / L;
    const after = Math.floor(p.perim);
    if (before !== after && Math.random() < 0.35) { // at a corner: cross to the neighbouring block
      const corner = ((p.pdir > 0 ? after : before) % 4 + 4) % 4;
      const opts = this.crossOptions(p, corner);
      if (opts.length) { const o = pick(Math.random, opts); const pos = this.perimPos({ bi: o.bi, bj: o.bj, perim: o.perim }); p.crossing = { x: pos.x, z: pos.z, bi: o.bi, bj: o.bj, perim: o.perim }; return; }
    }
    const pos = this.perimPos(p); const tgtH = p.pdir > 0 ? pos.h : pos.h + Math.PI;
    p.heading += wrapAngle(tgtH - p.heading) * Math.min(1, dt * 8);
    p.x = damp(p.x, pos.x, 8, dt); p.z = damp(p.z, pos.z, 8, dt); p.y = groundHeight(p.x, p.z);
  }
  crossOptions(p, corner) { // corners: 0=(x0,z0) 1=(x1,z0) 2=(x1,z1) 3=(x0,z1)
    const out = []; const { bi, bj } = p;
    const add = (di, dj, perim) => { const i = bi + di, j = bj + dj; if (i >= 0 && j >= 0 && i < N && j < N && blockType(i, j) !== T.PARK) out.push({ bi: i, bj: j, perim }); };
    if (corner === 0) { add(-1, 0, 1); add(0, -1, 3); } if (corner === 1) { add(1, 0, 0); add(0, -1, 2); }
    if (corner === 2) { add(1, 0, 3); add(0, 1, 1); } if (corner === 3) { add(-1, 0, 2); add(0, 1, 0); }
    return out;
  }
  resnap(p) { if (p.kind === 'beach' || p.kind === 'park') { p.wp = null; return; } p.bi = clamp(Math.floor((p.x - ORIGIN) / CELL), 0, N - 1); p.bj = clamp(Math.floor((p.z - ORIGIN) / CELL), 0, N - 1); p.perim = Math.random() * 4; p.crossing = null; }
  collide(p) { const r = G.world.collision.resolve(p.x, p.z, 0.3, p.y + 0.3, 1.5); if (r.hit) { p.x = r.x; p.z = r.z; } }
  dogFollow(p, dt) {
    const d = p.dog; const side = { x: Math.cos(p.heading) * 0.9, z: -Math.sin(p.heading) * 0.9 };
    const tx = p.x + side.x - Math.sin(p.heading) * 0.6, tz = p.z + side.z - Math.cos(p.heading) * 0.6;
    const dx = tx - p.dogPos.x, dz = tz - p.dogPos.z, dd = Math.hypot(dx, dz);
    const sp = Math.min(6, dd * 3); if (dd > 0.05) { p.dogPos.x += dx / dd * sp * dt; p.dogPos.z += dz / dd * sp * dt; d.root.rotation.y = Math.atan2(dx, dz); }
    d.root.position.set(p.dogPos.x, groundHeight(p.dogPos.x, p.dogPos.z), p.dogPos.z); animateDog(d, sp, dt);
  }
  // ------------------------------------------------------------ police on foot
  copAI(p, dt, player) {
    const tx = player.vehicle ? player.vehicle.x : player.x, tz = player.vehicle ? player.vehicle.z : player.z;
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz); p.heading += wrapAngle(want - p.heading) * Math.min(1, dt * 6);
    const wanted = G.state.wanted;
    p.aiming = wanted >= 2 && d < 35;
    const stop = wanted >= 2 ? 12 : 1.4;
    p.speed = damp(p.speed, d > stop ? p.want : 0, 5, dt);
    p.x += Math.sin(p.heading) * p.speed * dt; p.z += Math.cos(p.heading) * p.speed * dt; this.collide(p); p.y = groundHeight(p.x, p.z);
    if (p.aiming) { p.shootT -= dt; if (p.shootT <= 0) { p.shootT = 0.9 + Math.random() * 0.9; G.fx.muzzle(p.x + Math.sin(p.heading) * 0.6, p.y + 1.4, p.z + Math.cos(p.heading) * 0.6); G.audio && G.audio.gunshot(d); const hitChance = 0.35 - d * 0.006; if (Math.random() < hitChance) { if (player.vehicle) player.vehicle.damage(30); else player.hurt(8 + wanted, 'police'); } } }
    if (wanted === 1 && d < 1.8 && !player.vehicle && player.speed < 2.5) { p.arrestT = (p.arrestT || 0) + dt; if (p.arrestT > 1.6) G.events.dispatchEvent({ type: 'busted' }); } else p.arrestT = 0;
  }
  // ------------------------------------------------------------ seagulls / pigeons
  makeBirds() {
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.15, -0.45, 0.05, -0.05, 0, 0, -0.15, 0, 0, 0.15, 0.45, 0.05, -0.05, 0, 0, -0.15], 3)); geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, side: THREE.DoubleSide, roughness: 0.8 });
    for (let k = 0; k < 24; k++) { const m = new THREE.Mesh(geo, mat); m.scale.setScalar(1.2); G.scene.add(m); this.birds.push({ m, a: Math.random() * 6, r: 15 + Math.random() * 40, h: 12 + Math.random() * 25, cx: MAX + 50 + Math.random() * 120, cz: -700 + Math.random() * 900, sp: 0.2 + Math.random() * 0.3, flap: Math.random() * 6 }); }
  }
  updateBirds(dt, px, pz) {
    for (const b of this.birds) {
      b.a += b.sp * dt; b.flap += dt * 9;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r, y = b.h + Math.sin(b.a * 3) * 2;
      b.m.position.set(x, y, z); b.m.rotation.set(0, -b.a, Math.sin(b.a) * 0.2); b.m.scale.y = 1 + Math.sin(b.flap) * 1.5; b.m.visible = Math.hypot(x - px, z - pz) < 500;
    }
  }
}
