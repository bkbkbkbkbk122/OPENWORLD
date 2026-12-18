// Wanted level and police response: crimes raise heat, units are dispatched with sirens, chase AI drives
// toward the player, officers deploy on foot, and the player escapes by breaking line of sight long enough.
import * as THREE from 'three';
import { G, WORLD, clamp, wrapAngle, notify } from './core.js';
import { HALF_ROAD, groundHeight, inCityBounds, nearestRoadLine } from './world.js';
import { Vehicle } from './vehicles/vehicle.js';
import { byId } from './vehicles/models.js';

const { CELL, ORIGIN, MAX } = WORLD;

export class Police {
  constructor() { this.units = []; this.search = 0; this.dispatchT = 0; this.seenT = 0; this.copsOnFoot = []; this.ambulances = []; }
  crime(kind, x, z) {
    const st = G.state; let add = 0;
    switch (kind) {
      case 'carjack': add = Math.random() < 0.45 || this.copNear(x, z, 60) ? 1 : 0; break;
      case 'pedhit': add = 1; break; case 'pedkill': add = 1; break;
      case 'gunshot': add = this.copNear(x, z, 90) || Math.random() < 0.04 ? 1 : 0; if (st.wanted === 0 && add === 0) return; break;
      case 'copattack': add = 2; break; case 'explosion': add = 1; break; case 'copcar': add = 1; break; case 'bank': add = 4; break; case 'steal': add = 2; break;
    }
    if (!add) return;
    const before = st.wanted;
    st.wanted = clamp(Math.max(st.wanted, Math.min(5, st.wanted + add)), 0, 5);
    this.heat = Math.min(5, (this.heat || 0) + add);
    this.search = 0; this.lastSeen = { x, z };
    if (st.wanted > before) { notify(`Wanted level ${'★'.repeat(st.wanted)}`); G.ui && G.ui.flashStars(); }
  }
  copNear(x, z, r) { return [...this.units, ...G.vehicles.filter(v => v.spec.police)].some(u => Math.hypot(u.x - x, u.z - z) < r) || G.peds.some(p => p.cop && Math.hypot(p.x - x, p.z - z) < r); }
  setWanted(n) { G.state.wanted = n; if (n === 0) this.clear(); }
  clear() {
    for (const u of this.units) { u.siren = false; u.chase = false; u.keep = false; if (u.driver !== 'player') { u.driver = null; u.kinematic = false; u.throttle = 0; u.brakeIn = 1; } }
    this.units = []; for (const c of G.peds.filter(p => p.cop)) { c.cop = false; c.kind = 'walker'; c.state = 'walk'; G.npc.resnap(c); }
  }
  spawnUnit(px, pz) {
    // spawn on a road ~110m away, out of sight
    for (let t = 0; t < 10; t++) {
      const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 60;
      let x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      if (inCityBounds(px, pz, 50)) { if (Math.random() < 0.5) x = nearestRoadLine(x) + (Math.random() < .5 ? 3.5 : -3.5); else z = nearestRoadLine(z) + (Math.random() < .5 ? 3.5 : -3.5); }
      if (G.world.collision.resolve(x, z, 2.6, groundHeight(x, z) + 0.3, 1.4).hit) continue;
      if (groundHeight(x, z) < WORLD.SEA - 0.5) continue;
      const spec = byId[G.state.wanted >= 3 && Math.random() < 0.5 ? 'policesuv' : 'police'];
      const v = new Vehicle(spec, null, x, z, Math.atan2(px - x, pz - z));
      v.driver = 'cop'; v.kinematic = false; v.siren = true; v.chase = true; v.keep = true; v.lightsOn = true; v.stuckT = 0;
      G.vehicles.push(v); this.units.push(v); return v;
    }
  }
  update(dt, player) {
    const st = G.state; const tgt = player.vehicle || player; const px = tgt.x, pz = tgt.z;
    // escape logic: if no unit has line of sight within range, the search timer runs
    let seen = false;
    for (const u of this.units) { if (u.dead) continue; const d = Math.hypot(u.x - px, u.z - pz); if (d < 150) { const dx = px - u.x, dz = pz - u.z; const blocked = G.world.collision.raycast(u.x, u.z, dx / d, dz / d, d) < d - 3; if (!blocked || d < 25) seen = true; } }
    for (const c of G.peds) if (c.cop && !c.down && Math.hypot(c.x - px, c.z - pz) < 50) seen = true;
    if (st.wanted > 0) {
      if (seen) { this.search = 0; this.lastSeen = { x: px, z: pz }; } else this.search += dt;
      const need = 10 + st.wanted * 5;
      G.ui && G.ui.setStarsSearching(!seen);
      if (this.search > need) { notify('You lost the cops.'); st.wanted = 0; this.clear(); G.events.dispatchEvent({ type: 'evaded' }); }
      // dispatch
      this.dispatchT -= dt; const want = Math.min(7, Math.ceil(st.wanted * 1.4));
      this.units = this.units.filter(u => { const keep = !u.dead && Math.hypot(u.x - px, u.z - pz) < 420; if (!keep && u.driver !== 'player') { u.keep = false; this.dropUnit(u); } return keep; });
      if (this.dispatchT <= 0 && this.units.length < want) { this.dispatchT = 3; this.spawnUnit(px, pz); }
      // foot officers when the player is on foot
      if (!player.vehicle && st.wanted >= 1) { const cops = G.peds.filter(p => p.cop).length; if (cops < Math.min(6, st.wanted * 2) && Math.random() < dt * 0.8) { const a = Math.random() * 6.28; const x = px + Math.cos(a) * 45, z = pz + Math.sin(a) * 45; if (!G.world.collision.resolve(x, z, 0.5, groundHeight(x, z) + 0.3, 1.5).hit) G.npc.spawnCop(x, z); } }
    } else G.ui && G.ui.setStarsSearching(false);
    for (const u of this.units) this.drive(u, dt, player);
    // nearest siren for audio
    let sd = 9999; for (const v of G.vehicles) if (v.siren) sd = Math.min(sd, Math.hypot(v.x - px, v.z - pz)); this.sirenDist = sd;
  }
  dropUnit(u) { const i = G.vehicles.indexOf(u); if (i >= 0) G.vehicles.splice(i, 1); u.dispose(); }
  drive(u, dt, player) {
    if (u.dead || u.driver === 'player') return;
    const tgt = player.vehicle || player; const tv = player.vehicle;
    // aim ahead of the target; fall back to last seen position while searching
    const look = this.search > 0 && this.lastSeen ? this.lastSeen : { x: tgt.x + (tv ? tv.vx * 0.8 : 0), z: tgt.z + (tv ? tv.vz * 0.8 : 0) };
    let dx = look.x - u.x, dz = look.z - u.z; const d = Math.hypot(dx, dz);
    // follow the road grid when the target isn't in line of sight
    const blocked = G.world.collision.raycast(u.x, u.z, dx / (d || 1), dz / (d || 1), Math.min(d, 60)) < Math.min(d, 60) - 2;
    if (blocked && inCityBounds(u.x, u.z, 0)) {
      const rx = nearestRoadLine(u.x), rz = nearestRoadLine(u.z);
      const onX = Math.abs(u.x - rx) < HALF_ROAD, onZ = Math.abs(u.z - rz) < HALF_ROAD;
      if (onX && onZ) { if (Math.abs(dx) > Math.abs(dz)) { dz = 0; } else { dx = 0; } }
      else if (onX) { dx = (rx - u.x) * 2; dz = Math.sign(dz || 1) * 30; }
      else if (onZ) { dz = (rz - u.z) * 2; dx = Math.sign(dx || 1) * 30; }
      else { dx = rx - u.x; dz = rz - u.z; }
    }
    const want = Math.atan2(dx, dz); const err = wrapAngle(want - u.heading);
    const fwdSpeed = u.vx * Math.sin(u.heading) + u.vz * Math.cos(u.heading);
    let gas = 1, brake = 0, steer = -err * 2.2;
    if (Math.abs(err) > 1.2 && fwdSpeed > 12) { gas = 0.2; brake = 0.6; }
    if (d < 10 && !tv) { gas = 0; brake = 1; } // officer stops near player on foot
    // unstick: reverse when pinned against something
    if (u.speed < 1 && gas > 0.5) u.stuckT += dt; else u.stuckT = Math.max(0, u.stuckT - dt);
    if (u.stuckT > 1.5) { u.revT = 1.2; u.stuckT = 0; }
    if (u.revT > 0) { u.revT -= dt; gas = 0; brake = 1; steer = err * 2; }
    u.control(dt, { gas, brake, steer: Math.max(-1, Math.min(1, steer)), handbrake: false });
    u.update(dt);
    // ramming + PIT: contact damage handled by traffic.contact through G.vehicles physics
    if (tv && Math.hypot(tv.x - u.x, tv.z - u.z) < (tv.dims.L + u.dims.L) * 0.42) G.traffic.contact(u, tv, (tv.x - u.x) / (Math.hypot(tv.x - u.x, tv.z - u.z) || 1), (tv.z - u.z) / (Math.hypot(tv.x - u.x, tv.z - u.z) || 1), 0.05);
    // deploy officers when stopped near a player on foot
    if (!tv && d < 14 && u.speed < 1 && !u.deployed) { u.deployed = true; u.siren = true; G.npc.spawnCop(u.x + Math.cos(u.heading) * 2, u.z - Math.sin(u.heading) * 2); }
  }
}
