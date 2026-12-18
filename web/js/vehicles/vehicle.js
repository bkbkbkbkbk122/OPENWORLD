// Vehicle simulation: tyre slip-angle model with friction circle, weight transfer, engine torque curve,
// automatic gearbox, aero drag tuned to each car's real top speed, handbrake drifting, wet/off-road grip,
// ballistic jumps, building/vehicle collisions with mesh deformation, smoke, fire and explosions.
import * as THREE from 'three';
import { G, WORLD, clamp, lerp, damp, wrapAngle } from '../core.js';
import { groundHeight, isRoad, inCityBounds } from '../world.js';
import { buildVehicle } from './models.js';

const GRAV = 9.81, RHO = 1.2, CRR = 0.012;
const _v = new THREE.Vector3();

export class Vehicle {
  constructor(spec, color, x = 0, z = 0, heading = 0) {
    this.spec = spec; this.color = color || spec.colors[0];
    this.model = buildVehicle(spec, this.color);
    this.root = this.model.root; this.dims = this.model.dims;
    this.x = x; this.z = z; this.heading = heading; this.y = groundHeight(x, z);
    this.vx = 0; this.vz = 0; this.vy = 0; this.yawRate = 0;
    this.pitch = 0; this.roll = 0; this.tPitch = 0; this.tRoll = 0; this.bounce = 0; this.bounceV = 0; this.lean = 0;
    this.steer = 0; this.throttle = 0; this.brakeIn = 0; this.handbrake = false; this.reverse = false;
    this.rpm = spec.sound ? spec.sound.idle || 800 : 800; this.gear = 1; this.shiftT = 0;
    this.health = 1000; this.dead = false; this.burnT = 0; this.onFire = false;
    this.airborne = false; this.airT = 0; this.wheelSpin = 0; this.slip = 0; this.speed = 0;
    this.driver = null; this.kinematic = true; this.dynamicT = 0;
    this.lightsOn = false; this.siren = false; this.sirenT = 0; this.indicator = 0;
    this.upgrades = { engine: 0, grip: 0, brakes: 0 };
    this.isBoat = !!spec.boat; this.isBike = !!spec.bike;
    this.setupPhysics();
    this.sync(0);
    G.scene.add(this.root);
  }
  setupPhysics() {
    const s = this.spec, d = this.dims;
    this.mass = s.kg; this.wb = d.wb || 2.6; this.a = this.wb * 0.5; this.b = this.wb * 0.5; this.cgH = this.isBike ? 0.6 : 0.5;
    this.inertia = this.mass * (d.L * d.L + d.W * d.W) / 12 * 1.15;
    this.power = s.kw * 1000; this.vmax = s.top / 3.6;
    this.red = (s.sound && s.sound.red) || 6500; this.idle = (s.sound && s.sound.idle) || 800;
    const ratios = [3.0, 2.15, 1.65, 1.3, 1.05, 0.86];
    this.gears = s.cls === 'Truck' || s.cls === 'Van' ? ratios.slice(0, 5) : ratios;
    const R = this.isBoat ? 0.35 : (d.R || 0.33); this.R = R;
    this.finalDrive = (this.red * 0.97 * 2 * Math.PI / 60 * R) / (this.vmax * this.gears[this.gears.length - 1]);
    this.torquePeak = this.power / (0.82 * this.red * 2 * Math.PI / 60);
    // aero drag that makes the engine top out exactly at spec speed
    this.cda = Math.max(0.3, 2 * (this.power * 0.86 - CRR * this.mass * GRAV * this.vmax) / (RHO * this.vmax ** 3));
    this.grip = (s.grip || 1) * (this.isBike ? 1.05 : 1);
    this.lock = this.isBike ? 0.5 : s.cls === 'Truck' || s.cls === 'Van' ? 0.55 : 0.62;
    this.brakeForce = this.mass * GRAV * 1.05;
  }
  get v() { return Math.hypot(this.vx, this.vz); }
  forward() { return { x: Math.sin(this.heading), z: Math.cos(this.heading) }; }
  torqueAt(rpm) { const u = rpm / this.red; return this.torquePeak * (u < 0.6 ? 0.72 + 0.28 * (u / 0.6) : 1 - 0.25 * ((u - 0.6) / 0.4) ** 2); }

  // --------------------------------------------------------- controls from player / ai
  control(dt, c) {
    const steerSpeed = 3.2;
    const target = clamp(c.steer || 0, -1, 1);
    this.steerInput = damp(this.steerInput || 0, target, target === 0 ? 7 : steerSpeed, dt);
    const fwdSpeed = this.vx * Math.sin(this.heading) + this.vz * Math.cos(this.heading);
    // gas/brake mapping with automatic reverse
    let thr = c.gas || 0, brk = c.brake || 0;
    if (brk > 0.1 && fwdSpeed < 0.8 && thr < 0.1) { this.reverse = true; }
    if (thr > 0.1 && fwdSpeed > -0.8) this.reverse = false;
    if (this.reverse) { const t = thr; thr = brk; brk = t; }
    this.throttle = this.dead || this.sinking ? 0 : thr; this.brakeIn = brk; this.handbrake = !!c.handbrake;
  }

  // --------------------------------------------------------- dynamics
  physics(dt) {
    if (this.isBoat) return this.boatPhysics(dt);
    const sub = 3, h = dt / sub;
    for (let i = 0; i < sub; i++) this.step(h);
  }
  surfaceMu() {
    const road = isRoad(this.x, this.z) || (inCityBounds(this.x, this.z, 8));
    let mu = road ? 1.0 : (this.spec.offroad ? 0.85 : 0.62);
    mu *= lerp(1, 0.72, G.U.uWet.value);
    return mu;
  }
  step(dt) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = fz, rz = -fx; // lateral axis points LEFT
    let vl = this.vx * fx + this.vz * fz;      // longitudinal
    let vt = this.vx * rx + this.vz * rz;      // lateral (to the right)
    const sp = Math.abs(vl);
    const m = this.mass, L = this.wb;
    const muS = this.surfaceMu() * this.grip * (1 + this.upgrades.grip * 0.06);
    const grounded = !this.airborne;
    // steering angle shrinks with speed for stability
    const maxSteer = this.lock / (1 + sp / 22);
    const delta = -this.steerInput * maxSteer; // +steerInput = right; +delta = left (ISO, y-left)
    this.steer = delta;
    // gearbox
    const wheelRpm = sp / this.R * 60 / (2 * Math.PI);
    const ratio = this.reverse ? 3.2 : this.gears[this.gear - 1];
    let rpm = Math.max(this.idle, wheelRpm * ratio * this.finalDrive);
    if (!grounded || this.slip > 0.6 && this.throttle > 0.5) rpm = lerp(this.rpm, this.idle + (this.red - this.idle) * this.throttle, 0.15);
    this.shiftT -= dt;
    if (!this.reverse && this.shiftT <= 0) {
      if (rpm > this.red * 0.93 && this.gear < this.gears.length) { this.gear++; this.shiftT = 0.35; G.audio && this.driver === 'player' && G.audio.shift(); }
      else if (rpm < this.red * 0.42 && this.gear > 1) { this.gear--; this.shiftT = 0.25; }
    }
    this.rpm = clamp(lerp(this.rpm, rpm, 0.5), this.idle * 0.9, this.red * 1.02);
    // longitudinal forces
    const shifting = this.shiftT > 0.2;
    const powerMul = 1 + this.upgrades.engine * 0.08;
    let drive = shifting ? 0 : this.throttle * this.torqueAt(this.rpm) * ratio * this.finalDrive / this.R * 0.88 * powerMul;
    if (this.reverse) drive = -drive * 0.5;
    if (this.rpm >= this.red * 1.0 && !this.reverse) drive *= 0.2; // limiter
    const dirSign = vl >= 0 ? 1 : -1;
    let brake = this.brakeIn * this.brakeForce * (1 + this.upgrades.brakes * 0.1) * (sp > 0.3 ? dirSign : vl / 0.3);
    const drag = 0.5 * RHO * this.cda * vl * Math.abs(vl) + CRR * m * GRAV * dirSign * Math.min(1, sp);
    // weight transfer
    const ax0 = this.lastAx || 0;
    let Nf = m * GRAV * this.b / L - m * ax0 * this.cgH / L, Nr = m * GRAV * this.a / L + m * ax0 * this.cgH / L;
    Nf = Math.max(Nf, m * GRAV * 0.15); Nr = Math.max(Nr, m * GRAV * 0.15);
    // traction limit on driven wheels
    const drv = this.spec.drive || 'RWD';
    const Ndrive = drv === 'AWD' ? Nf + Nr : drv === 'FWD' ? Nf : Nr;
    const maxT = muS * Ndrive * 1.05;
    let wheelspin = 0;
    if (Math.abs(drive) > maxT) { wheelspin = (Math.abs(drive) - maxT) / maxT; drive = Math.sign(drive) * maxT; }
    let Fx = drive - brake - drag;
    if (this.handbrake) Fx -= dirSign * Math.min(sp * m * 2, Nr * muS * 0.7);
    // lateral tyre forces (slip angles)
    const vs = Math.max(sp, 2.5);
    const af = Math.atan2(vt + this.a * this.yawRate, vs) - delta * Math.sign(vl || 1);
    const ar = Math.atan2(vt - this.b * this.yawRate, vs);
    const Cf = 9.5 * Nf, Cr = 10.5 * Nr;
    const rearMu = muS * (this.handbrake ? 0.35 : 1);
    const fxRear = drv === 'FWD' ? 0 : Math.abs(drive);
    const maxFr = Math.sqrt(Math.max(0.05, (rearMu * Nr) ** 2 - fxRear * fxRear * 0.6));
    const maxFf = muS * Nf;
    const Fyf = -maxFf * Math.tanh(Cf * af / maxFf);
    const Fyr = -maxFr * Math.tanh(Cr * ar / maxFr);
    let Flong = Fx - Fyf * Math.sin(delta);
    let Flat = Fyf * Math.cos(delta) + Fyr;
    let torque = this.a * Fyf * Math.cos(delta) - this.b * Fyr;
    if (!grounded) { Flong = -drag; Flat = 0; torque = 0; }
    // integrate in body frame
    let al = Flong / m, at = Flat / m;
    this.lastAx = al;
    vl += al * dt; vt += at * dt;
    this.yawRate += torque / this.inertia * dt;
    // stability assist + low speed damping (feels good on touch screens)
    if (!this.handbrake) this.yawRate *= Math.exp(-dt * (sp < 3 ? 6 : 0.9));
    if (sp < 1.5 && this.throttle < 0.05) { vl *= Math.exp(-dt * 3); vt *= Math.exp(-dt * 6); this.yawRate *= Math.exp(-dt * 6); }
    if (this.brakeIn > 0 && sp < 0.6 && !this.reverse) vl = 0;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading), nrx = nfz, nrz = -nfx;
    this.vx = nfx * vl + nrx * vt; this.vz = nfz * vl + nrz * vt;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.speed = Math.abs(vl);
    this.slip = clamp(Math.max(Math.abs(ar) * 2.4 - 0.15, wheelspin * 1.0, this.handbrake && sp > 4 ? 0.8 : 0, this.brakeIn > 0.8 && sp > 8 ? 0.35 : 0), 0, 1.5);
    this.accLat = at; this.accLong = al;
  }
  boatPhysics(dt) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let vl = this.vx * fx + this.vz * fz, vt = this.vx * fz - this.vz * fx;
    const thrust = (this.throttle - this.brakeIn * 0.5) * this.power / Math.max(4, Math.abs(vl) + 4) * 0.5;
    vl += (thrust - 0.5 * RHO * this.cda * 5 * vl * Math.abs(vl)) / this.mass * dt - vl * 0.15 * dt;
    vt *= Math.exp(-dt * 2.2);
    this.yawRate = damp(this.yawRate, -this.steerInput * clamp(vl / 8, -1, 1) * 0.9, 3, dt);
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vx = nfx * vl + nfz * vt; this.vz = nfz * vl - nfx * vt;
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    if (groundHeight(nx, nz) > WORLD.SEA - 0.35) { this.vx *= -0.3; this.vz *= -0.3; if (Math.abs(vl) > 5) this.damage(Math.abs(vl) * 10); }
    else { this.x = nx; this.z = nz; }
    this.speed = Math.abs(vl); this.rpm = this.idle + (this.red - this.idle) * Math.min(1, this.speed / this.vmax * 0.8 + this.throttle * 0.3);
    this.slip = 0; this.accLat = vl * this.yawRate; this.accLong = 0;
  }

  // --------------------------------------------------------- ground, collisions
  ground(dt) {
    if (this.isBoat) {
      const t = G.time; const wave = Math.sin(this.x * 0.09 + t * 0.9) * 0.18 + Math.sin(this.z * 0.21 + t * 1.5) * 0.08;
      this.y = WORLD.SEA - 0.05 + wave; this.tPitch = Math.cos(this.x * 0.09 + t) * 0.04 - this.speed * 0.004; this.tRoll = Math.sin(this.z * 0.2 + t * 1.3) * 0.04 + this.yawRate * 0.15;
      return;
    }
    const gh = groundHeight(this.x, this.z);
    if (this.airborne) {
      this.vy -= GRAV * dt; this.y += this.vy * dt; this.airT += dt;
      if (this.y <= gh) {
        const impact = -this.vy; this.y = gh; this.vy = 0; this.airborne = false; this.bounceV -= impact * 0.25;
        if (impact > 7) this.damage((impact - 7) * 25);
        if (this.airT > 0.9 && this.driver === 'player') G.events.dispatchEvent({ type: 'jump', air: this.airT });
        this.airT = 0;
      }
    } else {
      const vy = (gh - this.y) / Math.max(dt, 1e-3);
      if (gh < this.y - 0.18 && this.speed > 6) { this.airborne = true; this.vy = clamp(this.lastVy || 0, -5, 25); }
      else { this.lastVy = clamp(vy, -20, 25); this.y = gh; if (Math.abs(vy) > 3) this.bounceV += clamp(vy, -10, 10) * 0.05; }
    }
    // terrain pitch & roll from probes
    if (!this.airborne) {
      const L = this.dims.L * 0.4, W = this.dims.W * 0.4; const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      const hf = groundHeight(this.x + fx * L, this.z + fz * L), hb = groundHeight(this.x - fx * L, this.z - fz * L);
      const hr = groundHeight(this.x + fz * W, this.z - fx * W), hl = groundHeight(this.x - fz * W, this.z + fx * W);
      this.tPitch = Math.atan2(hf - hb, 2 * L); this.tRoll = Math.atan2(hr - hl, 2 * W); // hr probe is on the left side
    }
    // water: cars sink, boats float
    if (gh < WORLD.SEA - 1.0 && !this.isBoat) {
      this.sinking = true; this.y = Math.max(gh, WORLD.SEA - 1.4 - Math.min(2, (this.sinkT = (this.sinkT || 0) + dt) * 0.3));
      this.vx *= Math.exp(-dt * 2); this.vz *= Math.exp(-dt * 2); this.airborne = false;
      if ((this.sinkT | 0) !== ((this.sinkT - dt) | 0)) G.fx && G.fx.emit('splash', this.x, WORLD.SEA, this.z, 0, 0, 0, 4);
    } else { this.sinking = false; this.sinkT = 0; }
  }
  collide(dt) {
    if (this.isBoat) return;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const r = this.dims.W * 0.5, off = Math.max(0, this.dims.L * 0.5 - r);
    for (const s of [1, -1, 0]) {
      const cx = this.x + fx * off * s, cz = this.z + fz * off * s;
      const res = G.world.collision.resolve(cx, cz, s === 0 ? r * 1.05 : r, this.y + 0.2, 1.2);
      if (!res.hit) continue;
      this.x += res.x - cx; this.z += res.z - cz;
      const vn = this.vx * res.nx + this.vz * res.nz;
      if (vn < 0) {
        const e = 0.25;
        this.vx -= (1 + e) * vn * res.nx; this.vz -= (1 + e) * vn * res.nz;
        // tangential friction + spin from off-centre impact
        this.vx *= 0.9; this.vz *= 0.9;
        const lever = (s * off) * (fx * res.nz - fz * res.nx);
        this.yawRate += lever * -vn * 0.25;
        const impact = -vn;
        if (impact > 2.5) this.onImpact(impact, cx - res.nx * r, cz - res.nz * r, res.box);
      }
    }
  }
  onImpact(impact, px, pz, box) {
    this.damage(impact * impact * 2.2);
    if (G.fx) G.fx.emit('spark', px, this.y + 0.5, pz, 0, 1, 0, Math.min(30, impact * 2 | 0));
    if (G.audio && (this.driver === 'player' || this.near)) G.audio.crash(Math.min(1, impact / 20));
    if (this.driver === 'player') { G.state.stats.crashes++; G.camShake = Math.min(1, impact / 15); }
    if (box && box.tag === 'pole' && impact > 6) G.events.dispatchEvent({ type: 'pole', box });
    // deform the body where it was hit
    const lx = px - this.x, lz = pz - this.z;
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    this.deform(lx * c - lz * s, lz * c + lx * s, Math.min(0.32, impact * 0.018));
  }
  ensureUniqueGeometry() {
    const body = this.model.body; if (!body || body.userData.unique) return;
    body.geometry = body.geometry.clone(); body.userData.unique = true;
    this.basePos = body.geometry.attributes.position.array.slice();
  }
  deform(localX, localZ, amount) {
    const body = this.model.body; if (!body || this.isBike || amount < 0.03) return;
    this.ensureUniqueGeometry();
    // body space: x along length (offset), z lateral. convert (world-local: x right?, z fwd)
    const P = this.model.P; const off = (P.xr + P.xfw) / 2;
    const bx = localZ + off, bz = -localX; // forward -> body x, right -> -body z
    const pos = body.geometry.attributes.position; const a = pos.array; const R = 0.9;
    for (let i = 0; i < pos.count; i++) {
      const dx = a[i * 3] - bx, dz = a[i * 3 + 2] - bz; const d = Math.hypot(dx, dz);
      if (d < R) {
        const f = (1 - d / R) ** 2 * amount;
        const cxv = a[i * 3] - off, czv = a[i * 3 + 2];
        const l = Math.hypot(cxv, czv) || 1;
        a[i * 3] -= cxv / l * f; a[i * 3 + 2] -= czv / l * f; a[i * 3 + 1] -= f * 0.25 * Math.sin(i);
      }
    }
    pos.needsUpdate = true; body.geometry.computeVertexNormals();
    if (bx > P.L * 0.75) this.lightsBroken = true;
  }
  damage(n) {
    if (this.dead) return;
    this.health -= n;
    if (this.health <= 250 && !this.onFire) { this.onFire = this.health <= 0 ? true : false; }
    if (this.health <= 0) { this.health = 0; this.burnT += 0; this.onFire = true; this.fireT = 6; }
  }
  explode() {
    this.dead = true; this.onFire = false;
    G.fx && G.fx.explosion(this.x, this.y, this.z);
    this.model.paint.color.setRGB(0.04, 0.035, 0.03); if (this.model.paint.metalness !== undefined) this.model.paint.metalness = 0.1;
    this.vy = 6; this.airborne = true; this.yawRate += (Math.random() - 0.5) * 3;
    for (const v of G.vehicles) if (v !== this && Math.hypot(v.x - this.x, v.z - this.z) < 8) v.damage(400);
    G.events.dispatchEvent({ type: 'explosion', x: this.x, z: this.z, by: this.lastHitBy });
  }

  // --------------------------------------------------------- per-frame
  update(dt) {
    if (!this.kinematic) {
      this.physics(dt);
      this.ground(dt);
      this.collide(dt);
    }
    // effects
    if (this.health < 300 && !this.dead && Math.random() < dt * 10) G.fx && G.fx.emit(this.health < 120 ? 'darksmoke' : 'smoke', this.x + Math.sin(this.heading) * this.dims.L * 0.35, this.y + 1, this.z + Math.cos(this.heading) * this.dims.L * 0.35, 0, 1, 0);
    if (this.onFire && !this.dead) { this.fireT -= dt; if (Math.random() < dt * 30) G.fx.emit('fire', this.x, this.y + 1, this.z, 0, 1, 0); if (this.fireT <= 0) this.explode(); }
    if (this.slip > 0.55 && this.speed > 3 && !this.airborne && G.fx && Math.random() < dt * 14 * this.slip) {
      const onDirt = !isRoad(this.x, this.z) && !inCityBounds(this.x, this.z, 8);
      const bx = this.x - Math.sin(this.heading) * this.dims.L * 0.35, bz = this.z - Math.cos(this.heading) * this.dims.L * 0.35;
      G.fx.emit(onDirt ? 'dust' : 'smoke', bx, this.y + 0.2, bz, -this.vx * 0.1, 0.3, -this.vz * 0.1);
    } else if (!this.kinematic && this.speed > 8 && !isRoad(this.x, this.z) && !inCityBounds(this.x, this.z, 8) && !this.isBoat && Math.random() < dt * 12) {
      G.fx.emit('dust', this.x - Math.sin(this.heading) * this.dims.L * 0.4, this.y + 0.2, this.z - Math.cos(this.heading) * this.dims.L * 0.4, 0, 0.4, 0);
    }
    if (this.isBoat && this.speed > 3 && Math.random() < dt * 30) G.fx && G.fx.emit('splash', this.x - Math.sin(this.heading) * this.dims.L * 0.45, WORLD.SEA, this.z - Math.cos(this.heading) * this.dims.L * 0.45, 0, 0, 0);
    this.sync(dt);
  }
  setLod(far) {
    const L = this.model.lod; if (!L || L.far === far) return; L.far = far;
    for (const m of L.detail) m.visible = !far; for (const w of L.wheels) w.visible = !far; L.low.visible = far;
    if (this.model.steering) this.model.steering.visible = !far;
  }
  sync(dt) {
    const r = this.root;
    if (this.model.lod) { const c = G.camera.position; const d2 = (c.x - this.x) ** 2 + (c.z - this.z) ** 2; this.setLod(d2 > 75 * 75 && this.driver !== 'player'); }
    r.position.set(this.x, this.y, this.z); r.rotation.y = this.heading;
    // suspension spring for bounce, body pitch/roll from acceleration + terrain
    this.bounceV += (-this.bounce * 120 - this.bounceV * 9) * dt; this.bounce += this.bounceV * dt;
    const accPitch = clamp((this.accLong || 0) * 0.0035, -0.05, 0.05);
    const accRoll = clamp((this.accLat || 0) * 0.006, -0.07, 0.07);
    this.pitch = damp(this.pitch, this.tPitch + (this.isBike ? 0 : accPitch), 8, dt || 1);
    this.roll = damp(this.roll, this.tRoll + (this.isBike ? 0 : accRoll), 8, dt || 1);
    const susp = this.model.susp;
    susp.rotation.set(-this.pitch, 0, this.roll, 'YXZ'); susp.position.y = clamp(this.bounce, -0.12, 0.12);
    if (this.isBike) { this.lean = damp(this.lean, clamp(-this.yawRate * this.speed / GRAV, -0.8, 0.8), 6, dt || 1); this.model.lean.rotation.z = this.lean; }
    // wheels: spin + steer
    this.wheelSpin += (this.speed * (this.reverse ? -1 : 1)) / Math.max(0.2, this.R) * (dt || 0) * (this.slip > 0.6 && this.throttle > 0.5 ? 1.6 : 1);
    for (const w of this.model.wheels) {
      w.spin.rotation.z = this.isBike ? 0 : -this.wheelSpin * (w.side < 0 ? -1 : 1);
      if (this.isBike) w.spin.rotation.z = -this.wheelSpin;
      if (w.front) w.steer.rotation.y = (w.side < 0 ? Math.PI : 0) + (this.isBike ? 0 : this.steer);
      if (w.front && this.isBike) w.steer.rotation.y = this.steer * 0.6;
    }
    if (this.model.steering && !this.isBike) this.model.steering.rotation.x = -(this.steerInput || 0) * 2.2;
    // lights
    const L = this.model.lights; const night = G.U.uNight.value;
    const headOn = !this.dead && !this.lightsBroken && (this.lightsOn || night > 0.4 || G.weather && G.weather.cur.rain > 0.3);
    L.head.emissiveIntensity = headOn ? 7 : 0.0;
    const braking = this.brakeIn > 0.1 && !this.reverse;
    L.tail.emissiveIntensity = this.dead ? 0 : braking ? 9 : headOn ? 3 : 0.4;
    L.rev.emissiveIntensity = this.reverse && this.throttle > 0 ? 5 : 0;
    const blink = Math.sin(G.time * 9) > 0;
    L.indL.emissiveIntensity = (this.indicator < 0 || this.hazard) && blink ? 6 : 0; L.indR.emissiveIntensity = (this.indicator > 0 || this.hazard) && blink ? 6 : 0;
    if (this.model.siren) { const on = this.siren; const ph = Math.sin(G.time * 18) > 0; this.model.siren.red.emissiveIntensity = on && ph ? 12 : 0; this.model.siren.blue.emissiveIntensity = on && !ph ? 12 : 0; }
    if (this.model.paint.userData.u) this.model.paint.userData.u.uDirt.value = this.dirt || 0;
  }
  // warp to a spot (respawn, spawn)
  place(x, z, heading) { this.x = x; this.z = z; this.heading = heading; this.y = groundHeight(x, z); this.vx = this.vz = this.vy = this.yawRate = 0; this.airborne = false; this.sync(0); }
  setInterior(on) { const u = this.model.paint.userData.u; if (u) u.uInterior.value = on ? 1 : 0; }
  dispose() { G.scene.remove(this.root); this.root.traverse(o => { if (o.geometry && o.userData.unique) o.geometry.dispose(); }); }
}
