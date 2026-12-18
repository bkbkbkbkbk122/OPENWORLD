// Player controller + camera rig: walking/running/sprinting, jumping, vaulting, ladder climbing,
// swimming, fall damage, entering/carjacking/exiting vehicles, shooting with touch-friendly auto-aim.
import * as THREE from 'three';
import { G, WORLD, clamp, lerp, damp, wrapAngle, notify } from './core.js';
import { groundHeight, isRoad, inCityBounds } from './world.js';
import { buildHuman, animateHuman, randomOutfit } from './characters.js';

const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

export class Player {
  constructor() {
    this.outfit = G.state.outfit || { ...randomOutfit(42), female: false, skin: '#c69072', hair: '#1a1410', hairStyle: 'short', shirt: '#f5f5f5', pants: '#2b3a55', shoes: '#111', jacket: null, shorts: false, skirt: false, glasses: true, beard: true, build: 1.02, height: 1.0, backpack: false };
    this.h = buildHuman(this.outfit); G.scene.add(this.h.root);
    this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vz = 0; this.vy = 0; this.heading = 0;
    this.onGround = true; this.mode = 'foot'; this.vehicle = null; this.speed = 0;
    this.camYaw = Math.PI; this.camPitch = 0.18; this.camDist = 4.4; this.camMode = 0; this.lookOff = 0; this.lookT = 0; this.camPos = new THREE.Vector3();
    this.climbing = null; this.fireT = 0; this.ammo = 120; this.weapon = 'P9 Sidearm'; this.hitFlash = 0; this.invuln = 0;
    this.stepT = 0;
  }
  rebuildModel() { const vis = this.h.root.visible; const parent = this.h.root.parent; parent && parent.remove(this.h.root); this.h = buildHuman(this.outfit); (parent || G.scene).add(this.h.root); this.h.root.visible = vis; }
  get pos() { return _v.set(this.x, this.y, this.z); }
  place(x, z, heading = 0) { this.x = x; this.z = z; this.y = this.groundAt(x, z, 999); this.heading = heading; this.camYaw = heading + Math.PI; this.vx = this.vz = this.vy = 0; }
  groundAt(x, z, y) { const g = groundHeight(x, z); const top = G.world.collision.topAt(x, z, y); return Math.max(g, top); }

  update(dt, input) {
    const look = input.consumeLook();
    if (this.invuln > 0) this.invuln -= dt;
    if (this.mode === 'car') this.updateDriving(dt, input, look);
    else this.updateFoot(dt, input, look);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 2);
  }

  // ------------------------------------------------------------------ on foot
  updateFoot(dt, input, look) {
    this.camYaw -= look.x; this.camPitch = clamp(this.camPitch + look.y, -0.5, 1.1);
    const st = G.state; const mv = input.moveVec;
    const water = groundHeight(this.x, this.z) < WORLD.SEA - 1.1;
    const swimming = water && this.y <= WORLD.SEA - 0.2;
    if (this.mode === 'ragdoll') { this.ragT -= dt; this.vx *= Math.exp(-dt * 3); this.vz *= Math.exp(-dt * 3); this.x += this.vx * dt; this.z += this.vz * dt; this.y = this.groundAt(this.x, this.z, this.y + 1); if (this.ragT <= 0) this.mode = 'foot'; this.syncModel(dt, { mode: 'down' }); this.updateCamFoot(dt); return; }
    // climbing a ladder
    if (this.climbing) return this.updateClimb(dt, input, mv);
    const sprint = input.sprint && st.stamina > 2 && !swimming;
    const touchRun = input.touchMode && Math.hypot(mv.x, mv.y) > 0.92;
    const target = swimming ? (sprint ? 2.6 : 1.5) : sprint ? 7.2 : (touchRun ? 4.6 : (input.touchMode ? 4.6 : 4.6)) * Math.min(1, Math.hypot(mv.x, mv.y) * 1.1);
    const walkSlow = input.down && input.down('AltLeft');
    const sp = walkSlow ? 1.5 : target;
    // camera-relative move direction (camera looks along fwd; right = fwd rotated -90°)
    const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
    const rightX = -fwdZ, rightZ = fwdX;
    const dx = fwdX * mv.y + rightX * mv.x, dz = fwdZ * mv.y + rightZ * mv.x;
    const ml = Math.hypot(dx, dz);
    const aiming = input.aim || input.shoot;
    if (ml > 0.05) { const want = Math.atan2(dx, dz); if (!aiming) this.heading = wrapAngle(this.heading + wrapAngle(want - this.heading) * Math.min(1, dt * 10)); }
    if (aiming) this.heading = wrapAngle(this.heading + wrapAngle(this.camYaw + Math.PI - this.heading) * Math.min(1, dt * 14));
    const tvx = ml > 0.05 ? dx / ml * sp : 0, tvz = ml > 0.05 ? dz / ml * sp : 0;
    const acc = this.onGround || swimming ? 12 : 2;
    this.vx = damp(this.vx, tvx, acc, dt); this.vz = damp(this.vz, tvz, acc, dt);
    st.stamina = clamp(st.stamina + (sprint && ml > 0.1 ? -14 : 9) * dt, 0, 100);
    // vertical
    const g = this.groundAt(this.x, this.z, this.y);
    if (swimming) { this.y = damp(this.y, WORLD.SEA - 0.35, 5, dt); this.vy = 0; this.onGround = false; if (!this.wasSwim) { G.audio && G.audio.splash(); G.fx && G.fx.emit('splash', this.x, WORLD.SEA, this.z, 0, 0, 0, 10); } }
    else {
      if (input.jump && this.onGround) { if (!this.tryVault()) { this.vy = 5.2; this.onGround = false; } }
      this.vy -= 18 * dt; this.y += this.vy * dt;
      if (this.y <= g) {
        if (!this.onGround && this.vy < -15) { this.hurt((-this.vy - 15) * 9, 'fall'); if (this.vy < -22) this.ragdoll(2); }
        this.y = g; this.vy = 0; this.onGround = true;
      } else if (this.y > g + 0.25) this.onGround = false;
      if (this.onGround && g > this.y - 0.5) this.y = g; // step up curbs
    }
    this.wasSwim = swimming;
    // horizontal move + collisions
    this.x += this.vx * dt; this.z += this.vz * dt;
    const res = G.world.collision.resolve(this.x, this.z, 0.32, this.y + 0.35, 1.5);
    if (res.hit) { this.x = res.x; this.z = res.z; this.pushWall = { nx: res.nx, nz: res.nz, box: res.box }; } else this.pushWall = null;
    // vehicles block people
    for (const v of G.vehicles) { if (v === this.vehicle) continue; const d = Math.hypot(v.x - this.x, v.z - this.z); const r = v.dims.W * 0.6 + 0.3; if (d < r && Math.abs(v.y - this.y) < 1.5) { const k = (r - d) / (d || 1); this.x -= (v.x - this.x) * k; this.z -= (v.z - this.z) * k; } }
    this.speed = Math.hypot(this.vx, this.vz);
    // footsteps
    if (this.onGround && this.speed > 1) { this.stepT -= dt * this.speed; if (this.stepT <= 0) { this.stepT = 1.4; G.audio && G.audio.step(isRoad(this.x, this.z) || inCityBounds(this.x, this.z) ? 'hard' : 'grass'); } }
    // weapons
    this.fireT -= dt;
    if (input.shoot && this.fireT <= 0 && !swimming) this.shoot();
    if (input.enter) this.tryEnter();
    const pose = { speed: this.speed, mode: swimming ? 'swim' : (!this.onGround && this.vy > -2 && this.y > g + 0.4 ? 'air' : 'walk'), aim: aiming && !swimming, aimPitch: -this.camPitch * 0.6, phone: this.phoneT > 0, umbrella: false };
    this.syncModel(dt, pose);
    this.updateCamFoot(dt, aiming);
    G.focus = _v.set(this.x, this.y + 1, this.z).clone();
  }
  tryVault() {
    if (!this.pushWall || !this.pushWall.box) return false;
    const b = this.pushWall.box; const top = b.h; const rise = top - this.y;
    if (rise > 0.3 && rise < 1.7 && b.tag !== 'pole') {
      // step onto the box top just inside the edge we pushed against
      this.x -= this.pushWall.nx * 0.7; this.z -= this.pushWall.nz * 0.7; this.y = top; this.vy = 0; this.onGround = true;
      this.climbAnim = 0.4; return true;
    }
    const lad = this.nearLadder(); if (lad) { this.climbing = lad; this.vx = this.vz = 0; return true; }
    return false;
  }
  nearLadder() { for (const l of G.world.ladders || []) if (Math.hypot(l.x - this.x, l.z - this.z) < 1.3 && this.y < l.y1 - 0.5) return l; return null; }
  updateClimb(dt, input, mv) {
    const l = this.climbing; this.x = damp(this.x, l.x + l.nx * 0.45, 10, dt); this.z = damp(this.z, l.z + l.nz * 0.45, 10, dt);
    this.heading = Math.atan2(-l.nx, -l.nz);
    const up = mv.y !== 0 ? mv.y : (input.jump ? 1 : 0.0);
    this.y += up * 2.6 * dt; this.speed = Math.abs(up) * 1.5;
    if (this.y >= l.y1 - 0.05) { this.y = l.y1; this.x -= l.nx * 1.2; this.z -= l.nz * 1.2; this.climbing = null; notify('Reached the roof'); }
    if (this.y <= l.y0) { this.y = l.y0; this.climbing = null; }
    if (input.enter) this.climbing = null;
    this.syncModel(dt, { mode: 'climb', speed: Math.abs(up) * 2 });
    this.updateCamFoot(dt);
  }
  syncModel(dt, pose) {
    const r = this.h.root; r.visible = true;
    if (r.parent !== G.scene) { r.parent && r.parent.remove(r); G.scene.add(r); r.scale.setScalar(1); }
    r.position.set(this.x, this.y, this.z); r.rotation.set(0, this.heading, 0);
    animateHuman(this.h, pose, dt);
  }
  updateCamFoot(dt, aiming = false) {
    const cam = G.camera;
    const dist = aiming ? 2.3 : this.camDist;
    const pivot = new THREE.Vector3(this.x, this.y + (this.mode === 'ragdoll' ? 0.6 : 1.55), this.z);
    const sh = aiming ? 0.55 : 0.0;
    pivot.x += Math.cos(this.camYaw) * sh * -1; pivot.z += -Math.sin(this.camYaw) * sh * -1;
    const cp = Math.cos(this.camPitch);
    let want = new THREE.Vector3(pivot.x + Math.sin(this.camYaw) * cp * dist, pivot.y + Math.sin(this.camPitch) * dist + 0.3, pivot.z + Math.cos(this.camYaw) * cp * dist);
    // keep camera out of buildings
    const dx = want.x - pivot.x, dz = want.z - pivot.z, dl = Math.hypot(dx, dz) || 1;
    const hit = G.world.collision.raycast(pivot.x, pivot.z, dx / dl, dz / dl, dl + 0.4);
    if (hit < dl + 0.3) { const k = Math.max(0.3, hit - 0.4) / dl; want.x = pivot.x + dx * k; want.z = pivot.z + dz * k; }
    want.y = Math.max(want.y, groundHeight(want.x, want.z) + 0.4);
    this.camPos.lerp(want, 1 - Math.exp(-dt * 18));
    cam.position.copy(this.camPos);
    if (G.camShake) { cam.position.x += (Math.random() - .5) * G.camShake * 0.3; cam.position.y += (Math.random() - .5) * G.camShake * 0.3; G.camShake *= Math.exp(-dt * 6); }
    cam.lookAt(pivot.x, pivot.y + 0.1, pivot.z);
    cam.fov = damp(cam.fov, aiming ? 50 : (innerWidth / innerHeight < 1 ? 75 : 62), 6, dt); cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ vehicles
  tryEnter() {
    let best = null, bd = 4.2;
    for (const v of G.vehicles) { if (v.dead) continue; const d = Math.hypot(v.x - this.x, v.z - this.z) - v.dims.L * 0.3; if (d < bd && Math.abs(v.y - this.y) < 2.5) { bd = d; best = v; } }
    if (!best) return;
    this.enter(best);
  }
  enter(v) {
    if (v.driver && v.driver !== 'player') { G.events.dispatchEvent({ type: 'carjack', vehicle: v }); }
    G.events.dispatchEvent({ type: 'enter', vehicle: v });
    this.mode = 'car'; this.vehicle = v; v.driver = 'player'; v.kinematic = false; v.ai = null; v.near = true;
    v.ensureUniqueGeometry(); v.vx = v.vx || 0;
    // seat the character inside (visible through the glass)
    const r = this.h.root; r.parent && r.parent.remove(r);
    const holder = v.model.susp;
    holder.add(r); r.position.copy(v.dims.seat); r.rotation.set(0, 0, 0);
    if (v.isBoat) r.position.set(v.dims.seat.x * 0, 0.55, v.dims.seat.z);
    G.input.setMode('car'); this.camYawCar = v.heading; this.lookOff = 0;
    if (this.camMode === 2) v.setInterior(true);
    G.ui && G.ui.showCar(v);
  }
  exit(force = false) {
    const v = this.vehicle; if (!v) return;
    const speed = v.speed;
    if (speed > 9 && !force) { /* bail out at speed */ }
    v.driver = null; v.setInterior(false);
    if (!v.isBoat) { v.throttle = 0; v.brakeIn = speed < 9 ? 1 : 0; }
    const side = v.isBike ? 0.9 : v.dims.W * 0.5 + 0.6;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    // driver door is on the left (+lateral in vehicle frame = left)
    let ex = v.x + fz * side, ez = v.z - fx * side;
    if (G.world.collision.resolve(ex, ez, 0.3, v.y + 0.3, 1.5).hit) { ex = v.x - fz * side; ez = v.z + fx * side; }
    const r = this.h.root; r.parent && r.parent.remove(r); G.scene.add(r);
    this.mode = 'foot'; this.vehicle = null; this.x = ex; this.z = ez; this.y = v.isBoat ? WORLD.SEA - 0.3 : this.groundAt(ex, ez, v.y + 1); this.heading = v.heading;
    this.vx = v.vx * 0.5; this.vz = v.vz * 0.5; this.camYaw = v.heading + Math.PI;
    if (speed > 9) this.ragdoll(1.6), this.hurt(speed * 1.5, 'bail');
    G.input.setMode('foot'); G.ui && G.ui.showCar(null);
    G.events.dispatchEvent({ type: 'exit', vehicle: v });
  }
  updateDriving(dt, input, look) {
    const v = this.vehicle;
    if (v.dead) { this.exit(true); this.hurt(60, 'explosion'); return; }
    v.control(dt, { gas: input.gas, brake: input.brake, steer: input.steer, handbrake: input.handbrake });
    v.lightsOn = v.lightsOn; v.horn = input.horn;
    if (input.enter) { this.exit(); return; }
    if (input.camHit) { this.camMode = (this.camMode + 1) % 3; v.setInterior(this.camMode === 2); }
    if (input.hit('KeyR')) G.ui && G.ui.radio(G.audio.nextRadio());
    if (input.hit('KeyL')) v.lightsOn = !v.lightsOn;
    if (v.sinking && v.sinkT > 2.5) { notify('Your vehicle is sinking — swim!'); this.exit(true); return; }
    // camera
    if (Math.abs(look.x) + Math.abs(look.y) > 0.0001) { this.lookOff = wrapAngle(this.lookOff - look.x); this.lookPitch = clamp((this.lookPitch || 0) + look.y, -0.3, 0.8); this.lookT = 1.6; }
    else { this.lookT -= dt; if (this.lookT < 0) { this.lookOff = damp(this.lookOff, 0, 3, dt); this.lookPitch = damp(this.lookPitch || 0, 0, 3, dt); } }
    const vel = Math.hypot(v.vx, v.vz);
    const motionH = vel > 3 ? Math.atan2(v.vx, v.vz) : v.heading;
    const fwdSpeed = v.vx * Math.sin(v.heading) + v.vz * Math.cos(v.heading);
    const followH = fwdSpeed < -1 ? v.heading : motionH;
    this.camYawCar = this.camYawCar + wrapAngle(followH - this.camYawCar) * Math.min(1, dt * (v.isBike ? 5 : 3.5));
    const cam = G.camera;
    if (this.camMode === 2) { // cockpit
      v.root.updateMatrixWorld(true);
      const eye = v.dims.eye.clone(); v.model.susp.localToWorld(eye);
      cam.position.copy(eye);
      const h = v.heading + this.lookOff, p = -(this.lookPitch || 0) * 0.6 - 0.05 + v.pitch;
      cam.lookAt(eye.x + Math.sin(h) * 10, eye.y + Math.sin(p) * 10, eye.z + Math.cos(h) * 10);
      cam.rotation.z += v.roll * 0.5 * 0;
    } else {
      const far = this.camMode === 1;
      const L = v.dims.L, H = v.dims.H;
      const dist = (far ? 3.2 : 2.2) + L * (far ? 1.15 : 0.95) + Math.min(3, vel * 0.03);
      const hgt = (far ? 1.6 : 1.0) + H * 0.55 + (this.lookPitch || 0) * 4;
      const yaw = this.camYawCar + this.lookOff;
      const want = new THREE.Vector3(v.x - Math.sin(yaw) * dist, v.y + hgt, v.z - Math.cos(yaw) * dist);
      const dx = want.x - v.x, dz = want.z - v.z, dl = Math.hypot(dx, dz) || 1;
      const hit = G.world.collision.raycast(v.x, v.z, dx / dl, dz / dl, dl + 0.5);
      if (hit < dl) { const k = Math.max(0.35, hit - 0.6) / dl; want.x = v.x + dx * k; want.z = v.z + dz * k; want.y += (1 - k) * 2; }
      want.y = Math.max(want.y, groundHeight(want.x, want.z) + 0.5);
      if (v.isBoat) want.y = Math.max(want.y, WORLD.SEA + 1.5);
      if (this.camPos.distanceTo(want) > 30) this.camPos.copy(want);
      this.camPos.lerp(want, 1 - Math.exp(-dt * 10));
      cam.position.copy(this.camPos);
      const la = new THREE.Vector3(v.x + Math.sin(v.heading) * 1.5, v.y + H * 0.6, v.z + Math.cos(v.heading) * 1.5);
      cam.lookAt(la);
    }
    if (G.camShake) { cam.position.x += (Math.random() - .5) * G.camShake * 0.25; cam.position.y += (Math.random() - .5) * G.camShake * 0.25; G.camShake *= Math.exp(-dt * 6); }
    const baseFov = innerWidth / innerHeight < 1 ? 75 : 62;
    cam.fov = damp(cam.fov, baseFov + Math.min(16, vel * 0.22) - (this.camMode === 2 ? 4 : 0), 3, dt); cam.updateProjectionMatrix();
    if (G.engine.grade) G.engine.grade.uniforms.uSpeed.value = clamp((vel - 25) / 40, 0, 1);
    // seated pose
    this.x = v.x; this.y = v.y; this.z = v.z; this.heading = v.heading;
    animateHuman(this.h, { mode: v.isBike ? 'bike' : 'drive', steer: v.steerInput }, dt);
    this.h.root.visible = this.camMode !== 2 || v.isBike;
    G.focus = new THREE.Vector3(v.x, v.y + 1, v.z);
  }

  // ------------------------------------------------------------------ combat & damage
  shoot() {
    this.fireT = 0.28; if (this.ammo <= 0) { G.audio && G.audio.tone(200, 0.05, 'square', 0.05); return; }
    this.ammo--;
    const cam = G.camera; const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    const origin = new THREE.Vector3(this.x, this.y + 1.4, this.z);
    // auto-aim: nearest target inside a cone in front of the camera
    let best = null, bestScore = 0.965;
    const cands = [...G.peds.filter(p => !p.down && p.root.visible), ...G.vehicles.filter(v => !v.dead && v !== this.vehicle)];
    for (const t of cands) {
      const tx = t.x, ty = (t.y || 0) + (t.isVehicle ? 0.8 : 1.2), tz = t.z;
      const to = new THREE.Vector3(tx - origin.x, ty - origin.y, tz - origin.z); const d = to.length(); if (d > 90) continue;
      to.normalize(); const dot = to.dot(dir) + (input_touch() ? 0.02 : 0) - d * 0.0002;
      if (dot > bestScore) { const blocked = G.world.collision.raycast(origin.x, origin.z, to.x / Math.hypot(to.x, to.z), to.z / Math.hypot(to.x, to.z), Math.hypot(tx - origin.x, tz - origin.z)) < Math.hypot(tx - origin.x, tz - origin.z) - 1.5; if (!blocked) { bestScore = dot; best = t; } }
    }
    const muz = origin.clone().addScaledVector(new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)), 0.6); muz.y -= 0.05;
    G.fx.muzzle(muz.x, muz.y, muz.z); G.audio && G.audio.gunshot(0);
    G.events.dispatchEvent({ type: 'gunshot', x: this.x, z: this.z });
    if (best) {
      if (best.isVehicle) { best.damage(90); best.lastHitBy = 'player'; G.fx.emit('spark', best.x, best.y + 0.8, best.z, 0, 1, 0, 6); }
      else best.hit(this, 34);
    } else {
      // hit the world: puff where the camera ray meets ground/buildings
      const d = Math.min(60, G.world.collision.raycast(origin.x, origin.z, dir.x / Math.hypot(dir.x, dir.z), dir.z / Math.hypot(dir.x, dir.z), 60));
      G.fx.emit('hit', origin.x + dir.x * d, origin.y + dir.y * d, origin.z + dir.z * d, 0, 0, 0, 3);
    }
  }
  hurt(n, cause) {
    if (this.invuln > 0 || G.state.health <= 0) return;
    G.state.health = Math.max(0, G.state.health - n); this.hitFlash = 1;
    if (G.engine.grade) G.engine.grade.uniforms.uDamage.value = 0.6;
    if (G.state.health <= 0) G.events.dispatchEvent({ type: 'wasted', cause });
  }
  ragdoll(t) { if (this.mode === 'car') return; this.mode = 'ragdoll'; this.ragT = t; }
}
function input_touch() { return G.input && G.input.touchMode; }
