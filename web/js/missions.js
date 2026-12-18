// Story missions and side activities: races, stunt jumps, hidden packages, taxi fares, car export,
// fishing, gym, nightclub/cinema time-skips. Objectives drive the HUD, GPS and world markers.
import * as THREE from 'three';
import { G, WORLD, clamp, rng, fmtMoney, notify } from './core.js';
import { groundHeight, RAMPS, HALF_ROAD } from './world.js';
import { Vehicle } from './vehicles/vehicle.js';
import { byId } from './vehicles/models.js';

const { CELL, ORIGIN, MAX, CURB } = WORLD;

export class Missions {
  constructor() {
    this.cur = null; this.step = 0; this.timer = 0; this.markers = new THREE.Group(); G.scene.add(this.markers);
    this.beam = this.makeBeam(); this.beam.visible = false;
    this.cpBeams = [];
  }
  makeBeam(color = 0xffc94a) {
    const g = new THREE.CylinderGeometry(2.2, 2.2, 140, 24, 1, true); g.translate(0, 70, 0);
    const m = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(color) }, uTime: G.U.uTime },
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 uC; uniform float uTime; varying float vY; void main(){ float a = (1. - smoothstep(0.,140.,vY)) * (.35 + .15*sin(uTime*4. - vY*.1)); gl_FragColor = vec4(uC*2., a); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const b = new THREE.Mesh(g, m); b.renderOrder = 5; this.markers.add(b); return b;
  }
  // ------------------------------------------------------------------ definitions
  get list() {
    const S = G.shops; const pt = (k) => S.points.find(p => p.kind === k) || { x: 0, z: 0 };
    const plaza = G.world.plazas[0] || { x: -40, z: -40 };
    const mansion = G.world.mansions[0] || { x: -300, z: -760, w: 10, d: 10 };
    const bank = pt('bank'), mods = pt('mods'), exportP = pt('export'), elev = pt('elevator');
    return [
      { id: 'm1', name: 'Welcome to Vice Bay', reward: 1500, desc: 'Meet your contact at Central Plaza and get some wheels.', start: { x: plaza.x + 14, z: plaza.z + 14 }, steps: [
        { type: 'goto', x: plaza.x + 14, z: plaza.z + 14, text: 'Meet <b>Rico</b> at Central Plaza' },
        { type: 'spawn', id: 'commuter', x: plaza.x + 14, z: plaza.z + 32, text: '' },
        { type: 'enter', text: 'Get in the <b>Commuter LX</b>' },
        { type: 'deliver', x: mods.x, z: mods.z, text: 'Drive it to <b>Bay Customs</b> for a tune-up' },
      ] },
      { id: 'm2', name: 'Exotic Export', reward: 9000, desc: 'A buyer wants a Kestrel RS-R. One is parked in Vista Hills.', start: { x: mansion.x, z: mansion.z + mansion.d / 2 + 12 }, steps: [
        { type: 'goto', x: mansion.x, z: mansion.z + mansion.d / 2 + 12, text: 'Go to the mansion in <b>Vista Hills</b>' },
        { type: 'spawn', id: 'kestrel', x: mansion.x + 6, z: mansion.z + mansion.d / 2 + 7, h: 1.57, text: '' },
        { type: 'enter', text: 'Steal the <b>Kestrel RS-R</b>', onDone: () => G.police.crime('steal', mansion.x, mansion.z) },
        { type: 'deliver', x: exportP.x, z: exportP.z, minHealth: 400, text: 'Deliver it to the <b>Port Vice</b> docks — keep it in one piece' },
      ] },
      { id: 'm3', name: 'Above the Clouds', reward: 6000, desc: 'Pick up a briefcase from a skyscraper rooftop.', start: { x: elev.x, z: elev.z }, steps: [
        { type: 'goto', x: elev.x, z: elev.z, text: 'Take the <b>elevator</b> in the tower (press USE at the marker)' },
        { type: 'collect', tower: elev.tower, text: 'Grab the <b>briefcase</b> on the rooftop' },
        { type: 'goto', x: WORLD.MAX - 20, z: -320, text: 'Bring it to the <b>Ocean Drive</b> hotel' },
      ] },
      { id: 'm4', name: 'Heat Wave', reward: 7000, desc: 'Draw the cops away from a deal. Survive a 3-star chase.', start: { x: 112, z: -190 }, steps: [
        { type: 'goto', x: 112, z: -190, text: 'Drive past <b>VBPD Headquarters</b>', needVehicle: true },
        { type: 'wanted', n: 3, text: '' },
        { type: 'lose', text: '<b>Lose the cops</b>' },
      ] },
      { id: 'm5', name: 'Island Run', reward: 8000, desc: 'Race a speedboat around Paradise Key against the clock.', start: { x: 1015, z: -60 }, steps: [
        { type: 'goto', x: 1003, z: -60, text: 'Go to the <b>marina</b> by the bridge' },
        { type: 'spawn', id: 'speedboat', x: 1030, z: -40, h: 1.57, text: '' },
        { type: 'enter', text: 'Get in the <b>speedboat</b>' },
        { type: 'race', time: 140, cps: [[1150, -40], [1330, 60], [1560, 170], [1760, 40], [1800, -200], [1600, -420], [1350, -330], [1150, -200], [1040, -60]], text: 'Hit every <b>checkpoint</b>' },
      ] },
      { id: 'm6', name: 'The Big Score', reward: 50000, desc: 'Crack the Bank of Vice Bay vault terminal and escape.', start: { x: bank.x, z: bank.z }, needDone: ['m4'], steps: [
        { type: 'goto', x: bank.x, z: bank.z, text: 'Go to the <b>Bank of Vice Bay</b>' },
        { type: 'hold', x: bank.x, z: bank.z, seconds: 6, text: 'Hold <b>USE</b> to crack the vault terminal' },
        { type: 'wanted', n: 4, text: '' },
        { type: 'deliver', x: 760, z: 520, text: 'Escape to the <b>Port Vice</b> lock-up', anyVehicleOrFoot: true },
        { type: 'lose', text: '<b>Lose the cops</b> to finish the job' },
      ] },
    ];
  }
  available() { const done = G.state.missionsDone; return this.list.filter(m => !done.includes(m.id) && (!m.needDone || m.needDone.every(d => done.includes(d)))); }
  nextStart() { const a = this.available(); return a.length ? a[0] : null; }
  start(m) {
    this.cur = m; this.step = 0; this.timer = 0; this.spawned = null; this.cpi = 0;
    G.ui.bigMessage(m.name.toUpperCase(), 'MISSION', 2600); G.audio && G.audio.ui();
    this.enterStep();
  }
  enterStep() {
    const s = this.cur.steps[this.step]; if (!s) return this.complete();
    G.ui.objective(s.text || '');
    if (s.type === 'spawn') {
      const spec = byId[s.id]; const v = new Vehicle(spec, null, s.x, s.z, s.h || 0); v.keep = true; v.driver = null; v.kinematic = spec.boat ? false : true; v.mission = true;
      if (spec.boat) { v.kinematic = false; }
      G.vehicles.push(v); this.spawned = v; this.step++; return this.enterStep();
    }
    if (s.type === 'wanted') { G.police.crime('bank', G.player.x, G.player.z); G.state.wanted = Math.max(G.state.wanted, s.n); G.ui.flashStars(); this.step++; return this.enterStep(); }
    if (s.type === 'collect') { const t = s.tower; this.item = this.makeItem(t.x + 3, t.top + 0.6, t.z); }
    if (s.type === 'race') { this.cpi = 0; this.timer = s.time; this.placeCP(s); }
    this.setBeam(s);
  }
  setBeam(s) {
    let x, z, y = 0;
    if (s.type === 'goto' || s.type === 'deliver' || s.type === 'hold') { x = s.x; z = s.z; }
    else if (s.type === 'enter' && this.spawned) { x = this.spawned.x; z = this.spawned.z; }
    else if (s.type === 'collect' && this.item) { x = this.item.position.x; z = this.item.position.z; y = this.item.position.y - 1; }
    else if (s.type === 'race') { const c = s.cps[this.cpi]; x = c[0]; z = c[1]; }
    if (x === undefined) { this.beam.visible = false; G.gps = null; return; }
    this.beam.visible = true; this.beam.position.set(x, y || (s.type === 'race' ? WORLD.SEA : groundHeight(x, z)), z);
    G.gps = { x, z, mission: true };
  }
  placeCP(s) { const c = s.cps[this.cpi]; this.beam.material.uniforms.uC.value.set(0x29e3d8); this.setBeam(s); }
  makeItem(x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.18), new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.4, metalness: 0.3, emissive: 0x442200, emissiveIntensity: 0.6 })); m.position.set(x, y, z); this.markers.add(m); return m; }
  fail(reason) { G.ui.bigMessage('MISSION FAILED', reason, 3000); this.cleanup(); }
  complete() {
    const m = this.cur; G.state.missionsDone.push(m.id); G.game.addCash(m.reward);
    G.ui.bigMessage('MISSION PASSED', fmtMoney(m.reward), 3500); G.audio && G.audio.cash(); this.cleanup(); G.game.save();
  }
  cleanup() { if (this.spawned && this.spawned.driver !== 'player') this.spawned.keep = false; this.cur = null; this.beam.visible = false; G.gps = G.userWaypoint || null; G.ui.objective(''); if (this.item) { this.markers.remove(this.item); this.item = null; } this.beam.material.uniforms.uC.value.set(0xffc94a); }
  // ------------------------------------------------------------------ per frame
  update(dt, player, input) {
    const px = player.vehicle ? player.vehicle.x : player.x, pz = player.vehicle ? player.vehicle.z : player.z, py = player.vehicle ? player.vehicle.y : player.y;
    if (this.item) this.item.rotation.y += dt * 2;
    if (!this.cur) { this.updateStarts(dt, px, pz, input, player); this.updateActivities(dt, player, input, px, pz, py); return; }
    const s = this.cur.steps[this.step];
    if (!s) return;
    if (G.state.health <= 0) return;
    if (this.spawned && this.spawned.dead && (s.type === 'enter' || s.type === 'deliver' || s.type === 'race')) return this.fail('The vehicle was destroyed');
    const near = (x, z, r) => Math.hypot(px - x, pz - z) < r;
    let done = false;
    switch (s.type) {
      case 'goto': done = near(s.x, s.z, player.vehicle ? 7 : 3.5) && (!s.needVehicle || player.vehicle); break;
      case 'enter': done = player.vehicle && player.vehicle === this.spawned; if (this.spawned) { this.beam.position.set(this.spawned.x, this.spawned.y, this.spawned.z); G.gps = { x: this.spawned.x, z: this.spawned.z, mission: true }; } break;
      case 'deliver': {
        if (!s.anyVehicleOrFoot && this.spawned && player.vehicle !== this.spawned) { G.ui.objective('Get back in the vehicle'); this.lostCar = true; break; }
        if (this.lostCar) { this.lostCar = false; G.ui.objective(s.text); }
        if (near(s.x, s.z, 8)) { if (s.minHealth && this.spawned && this.spawned.health < s.minHealth) return this.fail('The car is too damaged'); done = !player.vehicle || player.vehicle.speed < 4 || s.anyVehicleOrFoot; if (!done) G.ui.prompt('Stop the vehicle'); }
        break;
      }
      case 'collect': if (this.item && Math.hypot(this.item.position.x - player.x, this.item.position.z - player.z) < 1.6 && Math.abs(this.item.position.y - player.y - 0.6) < 2) { this.markers.remove(this.item); this.item = null; done = true; notify('Got the briefcase!'); } break;
      case 'lose': done = G.state.wanted === 0; break;
      case 'hold': if (near(s.x, s.z, 3)) { G.ui.prompt(`Hold USE — ${Math.max(0, s.seconds - this.timer).toFixed(1)}s`); if (input.btn.act || input.down('KeyE')) { this.timer += dt; G.ui.progress(this.timer / s.seconds); } } if (this.timer >= s.seconds) { done = true; this.timer = 0; G.ui.progress(0); } break;
      case 'race': {
        this.timer -= dt; G.ui.objective(`${s.text} — ${this.cpi}/${s.cps.length} — <b>${this.timer.toFixed(1)}s</b>`);
        const c = s.cps[this.cpi]; if (near(c[0], c[1], 14)) { this.cpi++; G.audio && G.audio.tone(990, 0.12, 'triangle', 0.15); if (this.cpi >= s.cps.length) done = true; else this.setBeam(s); }
        if (this.timer <= 0) return this.fail('Out of time');
        if (player.vehicle !== this.spawned && this.spawned) return this.fail('You left the boat');
        break;
      }
    }
    if (done) { if (s.onDone) s.onDone(); this.step++; this.timer = 0; this.enterStep(); }
  }
  updateStarts(dt, px, pz, input, player) {
    // mission start markers: nearest available mission shown on map; start when walking into it
    const m = this.nextStart(); this.startPoint = m && m.start;
    if (m) {
      if (!this.startBeam) { this.startBeam = this.makeBeam(0xff3d8b); }
      this.startBeam.visible = true; this.startBeam.position.set(m.start.x, groundHeight(m.start.x, m.start.z), m.start.z);
      const d = Math.hypot(px - m.start.x, pz - m.start.z);
      if (d < 6) { G.ui.prompt(`<kbd>E</kbd> Start mission: ${m.name}`); if (input.act) { this.startBeam.visible = false; this.start(m); } }
    } else if (this.startBeam) this.startBeam.visible = false;
  }
  // ------------------------------------------------------------------ side activities
  initActivities() {
    // stunt ramps
    const ramps = [[0, 140, 0], [-300, -48, Math.PI / 2], [400, 340, Math.PI], [-200, 1000, Math.PI / 2], [WORLD.MAX + 2, 160, Math.PI]];
    const mat = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.8 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.6 });
    this.jumps = [];
    for (const [x, z, h] of ramps) {
      const r = { x, z, h, len: 9, w: 5, ht: 2.4, base: groundHeight(x, z) }; RAMPS.push(r);
      const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(r.len, r.ht); shape.lineTo(r.len, 0); shape.lineTo(0, 0);
      const g = new THREE.ExtrudeGeometry(shape, { depth: r.w, bevelEnabled: false }); g.translate(0, 0, -r.w / 2); g.rotateY(-Math.PI / 2);
      const m = new THREE.Mesh(g, mat); m.position.set(x, r.base, z); m.rotation.y = h; m.castShadow = m.receiveShadow = true; this.markers.add(m);
      const s = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.05, 0.4), stripe); s.position.set(x + Math.sin(h) * r.len, r.base + r.ht + 0.02, z + Math.cos(h) * r.len); s.rotation.y = h; this.markers.add(s);
      this.jumps.push(r);
    }
    // races (time trials)
    this.races = [
      { id: 'r1', name: 'Downtown Sprint', start: [-100, 300], target: 70, cps: [[-100, 100], [-100, -100], [100, -100], [300, -100], [300, 100], [100, 300], [-100, 300]] },
      { id: 'r2', name: 'Coastal Run', start: [900, -800], target: 85, cps: [[900, -500], [900, -200], [1100, -100], [1330, -100], [1500, -60], [1330, -100], [900, -100], [900, 200], [700, 300]] },
      { id: 'r3', name: 'Sierra Hill Climb', start: [0, -900], target: 95, cps: [[0, -1100], [0, -1400], [0, -1700], [0, -2000], [0, -1600], [0, -1000]] },
    ];
    // hidden packages
    const spots = [...(G.world.packageSpots || [])];
    for (const h of G.world.helipads.slice(0, 6)) spots.push([h.x + 3, h.y + 1, h.z + 3]);
    spots.push([ISLX(), 9, -120], [1720, 40, -165], [1100, WORLD.SEA + 0.8, -100], [-200, 0.8, 1200], [200, 53, 1060], [-600, 17, 1080], [0, 1, -2000], [960, 4.5, 860], [WORLD.MAX + 60, 1, 250], [-890, 1, -890], [890, 1, -890], [-890, 1, 890]);
    this.packages = spots.slice(0, 40).map(([x, y, z], i) => ({ i, x, y: Math.max(y, groundHeight(x, z) + 0.8), z }));
    const pg = new THREE.OctahedronGeometry(0.4); const pm = new THREE.MeshStandardMaterial({ color: 0x2bff88, emissive: 0x15ff70, emissiveIntensity: 1.5, roughness: 0.3 });
    this.pkgMesh = new THREE.InstancedMesh(pg, pm, this.packages.length); this.pkgMesh.frustumCulled = false; this.markers.add(this.pkgMesh);
    for (const p of this.packages) p.live = !G.state.collect.includes(p.i);
    this.taxi = null; this.fish = null;
  }
  updateActivities(dt, player, input, px, pz, py) {
    // packages
    const m4 = this._m4 || (this._m4 = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), pos = new THREE.Vector3();
    for (const p of this.packages) { pos.set(p.x, p.y + Math.sin(G.time * 2 + p.i) * 0.15, p.z); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), G.time * 2 + p.i); m4.compose(pos, q, p.live ? one : zero); this.pkgMesh.setMatrixAt(p.i, m4); }
    this.pkgMesh.instanceMatrix.needsUpdate = true;
    for (const p of this.packages) { if (!p.live) continue; if (Math.hypot(p.x - px, p.z - pz) < 1.8 && Math.abs(p.y - py - 1) < 2.2) { p.live = false; G.state.collect.push(p.i); const n = G.state.collect.length; G.game.addCash(250); notify(`Hidden package ${n}/${this.packages.length} (+$250)`); G.audio && G.audio.cash(); if (n === this.packages.length) { G.game.addCash(25000); G.ui.bigMessage('ALL PACKAGES FOUND', '+$25,000', 4000); } } }
    // races
    if (this.race) return this.updateRace(dt, player, px, pz);
    if (player.vehicle) for (const r of this.races) { if (Math.hypot(r.start[0] - px, r.start[1] - pz) < 8) { G.ui.prompt(`<kbd>E</kbd> Race: ${r.name} (target ${r.target}s)`); if (input.act) { this.race = { r, cpi: 0, t: 0 }; G.ui.bigMessage(r.name.toUpperCase(), '3… 2… 1… GO!', 1800); this.beam.material.uniforms.uC.value.set(0x29e3d8); const c = r.cps[0]; this.beam.visible = true; this.beam.position.set(c[0], groundHeight(c[0], c[1]), c[1]); G.gps = { x: c[0], z: c[1], mission: true }; } } }
    // taxi fares
    const v = player.vehicle;
    if (v && v.spec.taxi) this.updateTaxi(dt, v, px, pz);
    else if (this.taxi) { this.taxi = null; G.ui.objective(''); }
  }
  updateRace(dt, player, px, pz) {
    const R = this.race; R.t += dt; const c = R.r.cps[R.cpi];
    G.ui.objective(`${R.r.name} — ${R.cpi}/${R.r.cps.length} — <b>${R.t.toFixed(1)}s</b> (target ${R.r.target}s)`);
    if (Math.hypot(c[0] - px, c[1] - pz) < 14) {
      R.cpi++; G.audio && G.audio.tone(990, 0.12, 'triangle', 0.15);
      if (R.cpi >= R.r.cps.length) {
        const best = (G.state.races || (G.state.races = {}))[R.r.id]; const won = R.t <= R.r.target;
        if (!best || R.t < best) G.state.races[R.r.id] = R.t;
        G.state.stats.races++;
        const pay = won ? 3000 : 500; G.game.addCash(pay); G.ui.bigMessage(won ? 'RACE WON' : 'FINISHED', `${R.t.toFixed(1)}s  +${fmtMoney(pay)}`, 3500);
        this.race = null; this.beam.visible = false; G.gps = G.userWaypoint || null; G.ui.objective(''); return;
      }
      const n = R.r.cps[R.cpi]; this.beam.position.set(n[0], groundHeight(n[0], n[1]), n[1]); G.gps = { x: n[0], z: n[1], mission: true };
    }
    if (!player.vehicle || R.t > R.r.target * 2.5) { this.race = null; this.beam.visible = false; G.ui.objective(''); G.ui.bigMessage('RACE ABANDONED', '', 2000); }
  }
  updateTaxi(dt, v, px, pz) {
    if (!this.taxi) { const a = Math.random() * 6.28; this.taxi = { stage: 'pickup', x: Math.round((px + Math.cos(a) * 120 - ORIGIN) / CELL) * CELL + ORIGIN + HALF_ROAD + 2, z: pz + Math.sin(a) * 120 }; G.ui.objective('Taxi: pick up the <b>fare</b>'); }
    const T = this.taxi; G.gps = { x: T.x, z: T.z, mission: true }; this.beam.visible = true; this.beam.position.set(T.x, groundHeight(T.x, T.z), T.z);
    if (Math.hypot(T.x - px, T.z - pz) < 8 && v.speed < 3) {
      if (T.stage === 'pickup') { const a = Math.random() * 6.28, d = 250 + Math.random() * 400; T.stage = 'drop'; T.from = { x: T.x, z: T.z }; T.x = clamp(px + Math.cos(a) * d, ORIGIN + 20, MAX - 20); T.z = clamp(pz + Math.sin(a) * d, ORIGIN + 20, MAX - 20); T.x = Math.round((T.x - ORIGIN) / CELL) * CELL + ORIGIN + HALF_ROAD + 2; T.t = 0; G.ui.objective('Taxi: drive the fare to the <b>destination</b>'); notify('"Take me there, and step on it!"'); }
      else { const pay = Math.round(40 + Math.hypot(T.x - T.from.x, T.z - T.from.z) * 0.12 + Math.max(0, 60 - T.t) * 2); G.game.addCash(pay); notify(`Fare paid ${fmtMoney(pay)}`); G.audio.cash(); this.taxi = null; this.beam.visible = false; G.gps = G.userWaypoint || null; }
    }
    if (T.stage === 'drop') T.t += dt;
  }
  onJump(air) {
    if (air < 1.0) return; G.state.stats.jumps++;
    const pay = Math.round(air * 300); G.game.addCash(pay); G.ui.bigMessage('STUNT JUMP', `${air.toFixed(1)}s airtime  +${fmtMoney(pay)}`, 2500);
  }
}
function ISLX() { return 1560; }
