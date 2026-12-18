// AI traffic on the road grid: right-hand lanes, traffic-light obedience, turns through intersections,
// car following with gaps, driver personalities, honking, reacting to the player, parked cars, and
// switching to full physics when hit (wrecks behave physically).
import * as THREE from 'three';
import { G, WORLD, clamp, lerp, rng, pick, damp, wrapAngle } from './core.js';
import { HALF_ROAD, blockType, T, groundHeight, inCityBounds } from './world.js';
import { signalState } from './props.js';
import { Vehicle } from './vehicles/vehicle.js';
import { byId, CATALOG } from './vehicles/models.js';

const { N, CELL, ORIGIN, MAX, CURB } = WORLD;
const LANES = [1.9, 5.5];
const POOLS = {
  any: ['commuter', 'commuter', 'velo', 'urbana', 'mover', 'paragon', 'prairie', 'baron', 'meridian', 'courier', 'taxi', 'hachi', 'brawler', 'atlas'],
  lux: ['aurelia', 'meridian', 'baron', 'atlas', 'ignis', 'zephyr', 'corsa', 'bolt', 'mako', 'stellato', 'kestrel', 'taxi'],
  poor: ['commuter', 'velo', 'dominus', 'prairie', 'mover', 'courier', 'urbana', 'hachi', 'ravager'],
  ind: ['courier', 'ironhide', 'prairie', 'courier', 'mountaineer', 'commuter'],
};

function poolFor(x, z) {
  const t = blockType(Math.floor((x - ORIGIN) / CELL), Math.floor((z - ORIGIN) / CELL));
  if (t === T.DOWNTOWN || t === T.LUXURY || t === T.VILLA) return POOLS.lux;
  if (t === T.POOR) return POOLS.poor; if (t === T.INDUSTRIAL) return POOLS.ind; return POOLS.any;
}
const roadCoord = (k) => ORIGIN + k * CELL;

export class Traffic {
  constructor() {
    this.cars = []; this.parked = []; this.r = rng(1234); this.spawnT = 0;
    this.target = 22;
  }
  setDensity(mult) { this.target = Math.round(({ low: 10, medium: 16, high: 22, ultra: 30 }[G.quality] || 18) * mult); }
  // -------------------------------------------------------------- spawning
  spawnCar(px, pz, minD = 90, maxD = 230, forceId) {
    const r = this.r;
    for (let tries = 0; tries < 12; tries++) {
      const axis = r() < 0.5 ? 'z' : 'x';        // 'z' = road of constant x, travel along z
      const k = Math.floor(r() * (N + 1)); const dir = r() < 0.5 ? 1 : -1; const lane = r() < 0.6 ? 0 : 1;
      const c = roadCoord(k);
      let s = (axis === 'z' ? pz : px) + (r() - 0.5) * maxD * 2;
      s = clamp(s, ORIGIN + 10, MAX - 10);
      const li = ((s - ORIGIN) % CELL + CELL) % CELL; if (li < HALF_ROAD + 6 || li > CELL - HALF_ROAD - 6) continue; // not inside intersections
      const off = LANES[lane] * (axis === 'z' ? -dir : dir);
      const x = axis === 'z' ? c + off : s, z = axis === 'z' ? s : c + off;
      const d = Math.hypot(x - px, z - pz); if (d < minD || d > maxD) continue;
      if (this.cars.some(o => Math.hypot(o.x - x, o.z - z) < 12)) continue;
      const id = forceId || pick(r, poolFor(x, z)); const spec = byId[id];
      const v = new Vehicle(spec, pick(r, spec.colors), x, z, axis === 'z' ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2));
      v.driver = 'ai'; v.kinematic = true;
      v.ai = { axis, k, dir, lane, s, speed: 8, want: (10 + r() * 5) * (0.85 + r() * 0.35), personality: r(), turn: null, arc: null, blockedT: 0, hornT: 0 };
      if (spec.police) { v.ai.patrol = true; }
      this.chooseTurn(v);
      this.cars.push(v); G.vehicles.push(v);
      return v;
    }
    return null;
  }
  spawnParked(px, pz) {
    const r = this.r;
    // driveways in suburbs/villas, lots in industrial + beach parking
    for (let tries = 0; tries < 10; tries++) {
      const i = Math.floor((px - ORIGIN) / CELL + (r() - 0.5) * 4), j = Math.floor((pz - ORIGIN) / CELL + (r() - 0.5) * 4);
      const t = blockType(i, j); if (t < 0) continue;
      const x0 = ORIGIN + i * CELL, z0 = ORIGIN + j * CELL;
      // park along the inside edge of the sidewalk ring, nose-in
      const side = Math.floor(r() * 4), a = 18 + r() * 64, inset = HALF_ROAD + WORLD.WALK + 3.2;
      let x, z, h;
      if (side === 0) { x = x0 + a; z = z0 + inset; h = Math.PI; } else if (side === 1) { x = x0 + a; z = z0 + CELL - inset; h = 0; }
      else if (side === 2) { x = x0 + inset; z = z0 + a; h = -Math.PI / 2; } else { x = x0 + CELL - inset; z = z0 + a; h = Math.PI / 2; }
      const d = Math.hypot(x - px, z - pz); if (d < 40 || d > 160) continue;
      const hit = G.world.collision.resolve(x, z, 2.6, CURB + 0.2, 1.4); if (hit.hit) continue;
      if (G.vehicles.some(o => Math.hypot(o.x - x, o.z - z) < 6)) continue;
      const pool = t === T.VILLA || t === T.LUXURY || t === T.DOWNTOWN ? [...POOLS.lux, 'vortex', 'raptora', 'specter', 'tempest', 'stallion'] : t === T.POOR ? [...POOLS.poor, 'cruiser', 'dirt', 'scooter'] : [...POOLS.any, 'shrike', 'scooter', 'ravager', 'stallion', 'tempest', 'mountaineer'];
      const spec = byId[pick(r, pool)];
      const v = new Vehicle(spec, pick(r, spec.colors), x, z, h + (r() - 0.5) * 0.08);
      v.kinematic = true; v.parked = true; v.driver = null; v.y = groundHeight(x, z); v.sync(0);
      this.parked.push(v); G.vehicles.push(v);
      return v;
    }
  }
  remove(v) {
    v.dispose();
    const i = G.vehicles.indexOf(v); if (i >= 0) G.vehicles.splice(i, 1);
    let k = this.cars.indexOf(v); if (k >= 0) this.cars.splice(k, 1);
    k = this.parked.indexOf(v); if (k >= 0) this.parked.splice(k, 1);
  }
  // -------------------------------------------------------------- routing
  nextIntersection(ai) { // coordinate along travel axis of the next crossing ahead
    const s = ai.s, d = ai.dir; const kk = d > 0 ? Math.floor((s - ORIGIN) / CELL) + 1 : Math.ceil((s - ORIGIN) / CELL) - 1;
    return { k: kk, s: roadCoord(kk) };
  }
  chooseTurn(v) {
    const ai = v.ai, r = this.r, nx = this.nextIntersection(ai);
    const opts = ['straight'];
    const cross = ai.k; // index of our road on the perpendicular axis
    // left/right availability: after turning we'd travel along the other axis from road index nx.k
    const canDir = (dir2) => { const c = cross + dir2; return c >= 0 && c <= N; };
    // turning right when heading +z on x-road means heading -x ... compute new dir in perpendicular axis
    const rightDir = ai.axis === 'z' ? -ai.dir : ai.dir, leftDir = -rightDir;
    if (canDir(rightDir)) opts.push('right', 'right'); if (canDir(leftDir)) opts.push('left');
    if (nx.k <= 0 || nx.k >= N) { const i = opts.indexOf('straight'); if (i >= 0 && opts.length > 1) opts.splice(i, 1); }
    ai.turn = pick(r, opts); ai.nextK = nx.k; ai.nextS = nx.s;
    v.indicator = ai.turn === 'left' ? -1 : ai.turn === 'right' ? 1 : 0;
  }
  // -------------------------------------------------------------- per frame
  update(dt, player) {
    const p = G.focus || G.camera.position; const px = p.x, pz = p.z;
    this.spawnT -= dt;
    const inCity = inCityBounds(px, pz, 150);
    if (this.spawnT <= 0 && inCity) {
      this.spawnT = 0.35;
      if (this.cars.length < this.target) this.spawnCar(px, pz, this.cars.length < this.target * 0.5 ? 70 : 110);
      if (this.parked.length < 10) this.spawnParked(px, pz);
    }
    for (const v of [...this.cars, ...this.parked]) {
      const d = Math.hypot(v.x - px, v.z - pz);
      const keep = v.driver === 'player' || v.keep || (G.player && G.player.lastVehicle === v && d < 400);
      if (!keep && d > (v.parked ? 220 : 300)) { this.remove(v); continue; }
    }
    // spatial buckets per lane for following
    const buckets = new Map();
    for (const v of this.cars) { if (!v.ai || v.ai.arc) continue; const key = v.ai.axis + v.ai.k + ':' + v.ai.dir + ':' + v.ai.lane; let a = buckets.get(key); if (!a) buckets.set(key, a = []); a.push(v); }
    for (const v of this.cars) {
      if (v.driver === 'player') continue;
      if (!v.ai || !v.kinematic) { v.update(dt); if (v.dynamicT !== undefined) v.dynamicT += dt; continue; }
      this.drive(v, dt, buckets, player);
      v.update(dt);
    }
    for (const v of this.parked) if (v.driver !== 'player') v.update(dt);
    // contact between player vehicle and AI cars -> make them physical
    const pv = player && player.vehicle;
    if (pv) for (const v of G.vehicles) {
      if (v === pv) continue; const dx = v.x - pv.x, dz = v.z - pv.z; const d = Math.hypot(dx, dz); const R = (v.dims.L + pv.dims.L) * 0.32 + (v.dims.W + pv.dims.W) * 0.12;
      if (d < R && Math.abs(v.y - pv.y) < 2) this.contact(pv, v, dx / (d || 1), dz / (d || 1), R - d);
    }
  }
  contact(a, b, nx, nz, pen) {
    if (b.kinematic) { b.kinematic = false; b.ai = null; b.vx = b.vx || 0; b.vz = b.vz || 0; b.parked = false; b.hazard = true; if (b.driver === 'ai') b.driver = 'ai-wrecked'; }
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    const ma = a.mass, mb = b.mass;
    a.x -= nx * pen * mb / (ma + mb); a.z -= nz * pen * mb / (ma + mb); b.x += nx * pen * ma / (ma + mb); b.z += nz * pen * ma / (ma + mb);
    if (rv < 0) {
      const j = -(1.3) * rv / (1 / ma + 1 / mb);
      a.vx -= j / ma * nx; a.vz -= j / ma * nz; b.vx += j / mb * nx; b.vz += j / mb * nz;
      b.yawRate += (Math.random() - 0.5) * Math.min(3, -rv * 0.15);
      const impact = -rv;
      if (impact > 3) { a.damage(impact * impact * 1.4); b.damage(impact * impact * 1.8); b.lastHitBy = 'player';
        a.onImpact(impact * 0.6, (a.x + b.x) / 2, (a.z + b.z) / 2, null); b.onImpact(impact * 0.6, (a.x + b.x) / 2, (a.z + b.z) / 2, null);
        G.events.dispatchEvent({ type: 'carhit', vehicle: b, impact }); }
    }
  }
  drive(v, dt, buckets, player) {
    const ai = v.ai;
    // ---- turning along an arc through the intersection
    if (ai.arc) {
      const A = ai.arc; A.t += (ai.speed * dt) / A.len; const t = Math.min(1, A.t), u = 1 - t;
      v.x = u * u * A.p0.x + 2 * u * t * A.c.x + t * t * A.p1.x; v.z = u * u * A.p0.z + 2 * u * t * A.c.z + t * t * A.p1.z;
      const tx = 2 * u * (A.c.x - A.p0.x) + 2 * t * (A.p1.x - A.c.x), tz = 2 * u * (A.c.z - A.p0.z) + 2 * t * (A.p1.z - A.c.z);
      v.heading = Math.atan2(tx, tz);
      ai.speed = damp(ai.speed, Math.min(ai.want, 7), 2, dt);
      if (t >= 1) { ai.arc = null; ai.axis = A.axis; ai.k = A.k; ai.dir = A.dir; ai.s = A.s; this.chooseTurn(v); }
      this.finish(v, dt); return;
    }
    if (ai.straight) { // crossing straight through
      ai.s += ai.dir * ai.speed * dt; if ((ai.s - ai.straight.end) * ai.dir >= 0) { ai.straight = null; this.chooseTurn(v); }
      this.placeOnLane(v); this.finish(v, dt); return;
    }
    // ---- approach next intersection
    const nxS = ai.nextS; const entry = nxS - ai.dir * (HALF_ROAD + 1.0);
    const distToEntry = (entry - ai.s) * ai.dir;
    let target = ai.want;
    // traffic light (stop line ~5m before the box)
    const ii = ai.axis === 'z' ? ai.k : ai.nextK, jj = ai.axis === 'z' ? ai.nextK : ai.k;
    const sig = (ai.nextK >= 0 && ai.nextK <= N) ? signalState(ii, jj, ai.axis) : 'green';
    const stopDist = distToEntry - 4.5;
    if ((sig === 'red' || (sig === 'yellow' && stopDist > 8)) && stopDist > -1) target = Math.min(target, Math.max(0, stopDist * 0.55));
    if (ai.turn !== 'straight') target = Math.min(target, Math.max(6.5, distToEntry * 0.45));
    // car ahead in lane
    const key = ai.axis + ai.k + ':' + ai.dir + ':' + ai.lane; const lane = buckets.get(key) || [];
    let gap = 999;
    for (const o of lane) { if (o === v) continue; const ds = (o.ai.s - ai.s) * ai.dir; if (ds > 0 && ds < gap) gap = ds; }
    // anything else directly ahead (player, wrecks, peds)
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const check = (x, z, rad) => { const dx = x - v.x, dz = z - v.z; const along = dx * fx + dz * fz; const lat = Math.abs(dx * fz - dz * fx); if (along > 0 && along < 30 && lat < rad) gap = Math.min(gap, along); };
    if (player) { if (player.vehicle) check(player.vehicle.x, player.vehicle.z, 2.4); else check(player.x, player.z, 1.6); }
    for (const o of G.vehicles) if (!o.kinematic && o.driver !== 'player') check(o.x, o.z, 2.4);
    for (const ped of G.peds) if (ped.onRoad) check(ped.x, ped.z, 1.4);
    const safe = 5 + v.dims.L + ai.speed * 0.9;
    if (gap < safe) target = Math.min(target, Math.max(0, (gap - v.dims.L - 2.5) * 0.7));
    // honk when stuck behind the player
    if (target < 0.5 && gap < 12 && player && (player.vehicle || player.mode === 'foot')) { ai.blockedT += dt; if (ai.blockedT > 3 && (ai.hornT -= dt) < 0) { ai.hornT = 2 + Math.random() * 3; if (Math.hypot(v.x - player.x, v.z - player.z) < 40) G.audio && G.audio.tone(415, 0.35, 'square', 0.06); } } else ai.blockedT = 0;
    const accel = target > ai.speed ? 2.2 + ai.personality * 1.5 : 7;
    ai.speed = Math.max(0, damp(ai.speed, target, accel * 0.35, dt));
    v.brakeIn = target < ai.speed - 0.5 || target < 0.3 ? 1 : 0;
    ai.s += ai.dir * ai.speed * dt;
    // enter intersection
    if ((ai.s - entry) * ai.dir >= 0) {
      if (ai.turn === 'straight') { ai.straight = { end: nxS + ai.dir * (HALF_ROAD + 1.0) }; ai.k = ai.k; }
      else this.startArc(v, ai, nxS);
    }
    this.placeOnLane(v); this.finish(v, dt);
  }
  startArc(v, ai, nxS) {
    // compute incoming point and outgoing road
    const right = ai.turn === 'right';
    const newAxis = ai.axis === 'z' ? 'x' : 'z';
    const newDir = right ? (ai.axis === 'z' ? -ai.dir : ai.dir) : (ai.axis === 'z' ? ai.dir : -ai.dir);
    const crossK = ai.nextK; const newK = crossK; // new road index on the other axis
    const laneOff = LANES[ai.lane];
    const inOff = laneOff * (ai.axis === 'z' ? -ai.dir : ai.dir);
    const c = roadCoord(ai.k), cross = roadCoord(crossK);
    const entry = nxS - ai.dir * (HALF_ROAD + 1.0);
    const p0 = ai.axis === 'z' ? { x: c + inOff, z: entry } : { x: entry, z: c + inOff };
    const outOff = laneOff * (newAxis === 'z' ? -newDir : newDir);
    const exitS = c + newDir * (HALF_ROAD + 1.0);
    const p1 = newAxis === 'z' ? { x: cross + outOff, z: exitS } : { x: exitS, z: cross + outOff };
    const ctrl = ai.axis === 'z' ? { x: p0.x, z: p1.z } : { x: p1.x, z: p0.z };
    const len = Math.hypot(ctrl.x - p0.x, ctrl.z - p0.z) + Math.hypot(p1.x - ctrl.x, p1.z - ctrl.z);
    ai.arc = { p0, p1, c: ctrl, t: 0, len: Math.max(1, len * 0.85), axis: newAxis, k: newK, dir: newDir, s: exitS };
  }
  placeOnLane(v) {
    const ai = v.ai; const off = LANES[ai.lane] * (ai.axis === 'z' ? -ai.dir : ai.dir); const c = roadCoord(ai.k);
    if (ai.axis === 'z') { v.x = c + off; v.z = ai.s; v.heading = ai.dir > 0 ? 0 : Math.PI; }
    else { v.x = ai.s; v.z = c + off; v.heading = ai.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
  }
  finish(v, dt) {
    v.speed = v.ai.speed; v.vx = Math.sin(v.heading) * v.speed; v.vz = Math.cos(v.heading) * v.speed;
    v.y = groundHeight(v.x, v.z); v.throttle = v.brakeIn ? 0 : 0.3; v.siren = !!(v.ai.patrol && v.ai.siren);
    v.rpm = v.idle + v.speed * 120;
  }
}
