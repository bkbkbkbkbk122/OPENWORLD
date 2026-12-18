// Gameplay orchestration: module setup, main menu, per-frame update, interactions, crimes, respawns, saves.
import * as THREE from 'three';
import { G, WORLD, clamp, fmtMoney, notify } from './core.js';
import { groundHeight, inCityBounds, HALF_ROAD } from './world.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { FX } from './fx.js';
import { Player } from './player.js';
import { Traffic } from './traffic.js';
import { Peds } from './npc.js';
import { Police } from './police.js';
import { Shops } from './shops.js';
import { Missions } from './missions.js';
import { UI } from './ui.js';
import { Vehicle } from './vehicles/vehicle.js';
import { CATALOG, byId } from './vehicles/models.js';
import { SHIRTS, PANTS } from './characters.js';

const SPAWN = { x: -36, z: -22, h: Math.PI };
const HOSPITAL = { x: -412, z: 205 }, POLICE_HQ = { x: 112, z: -205 };
let started = false;

export async function initGame(step) {
  G.cat = byId;
  G.fx = new FX(G.scene);
  G.input = new Input();
  G.audio = new Audio();
  await step(78, 'Opening shops and services…');
  G.shops = new Shops(); G.shops.build();
  G.missions = new Missions(); G.missions.initActivities();
  await step(86, 'Spawning Vice Bay residents…');
  G.ui = new UI();
  G.player = new Player();
  G.traffic = new Traffic(); G.traffic.setDensity(G.settings.traffic);
  G.npc = new Peds(); G.npc.setDensity(G.settings.peds);
  G.police = new Police();
  G.game = API;
  load();
  const sp = G.state.spawn || SPAWN; G.player.place(sp.x, sp.z, sp.h || 0);
  // dealership display cars
  for (const d of G.shops.displayCars || []) { const v = new Vehicle(byId[d.id], null, d.x, d.z, Math.random() * 6); v.kinematic = true; v.display = true; v.keep = true; v.y = groundHeight(d.x, d.z) + 0.25; v.sync(0); G.vehicles.push(v); }
  // starter car parked outside
  const starter = new Vehicle(byId['velo'], '#d7263d', SPAWN.x - 8, SPAWN.z + 26, Math.PI / 2); starter.kinematic = true; starter.keep = true; G.vehicles.push(starter);
  bindEvents();
  API.applySettings('all');
  // Android hooks: back button -> pause menu, app backgrounded -> save + pause + mute
  window.__owBack = () => { if (!document.getElementById('overlay').classList.contains('hidden')) G.ui.close(); else if (started) G.ui.pause(); return true; };
  window.__owPause = () => { if (started) { save(); if (!G.paused) G.ui.pause(); } if (G.audio.ctx) G.audio.ctx.suspend(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) window.__owPause(); else if (G.audio.ctx) G.audio.ctx.resume(); });
}

// ------------------------------------------------------------------ main menu
export function showMenu() {
  const menu = document.getElementById('mainmenu'); menu.classList.remove('hidden');
  const has = !!localStorage.getItem('ow_save');
  document.getElementById('btn-continue').style.display = has ? '' : 'none';
  const go = (fresh) => {
    if (fresh) { localStorage.removeItem('ow_save'); location.search = '?fresh=1'; return; }
    menu.classList.add('hidden'); document.getElementById('hud').classList.remove('hidden');
    if (G.input.touchMode) document.getElementById('touch').classList.remove('hidden');
    G.audio.init(); G.paused = false; started = true; G.freeCam = false;
    if (!has || new URLSearchParams(location.search).has('fresh')) setTimeout(() => G.ui.bigMessage('VICE BAY', 'Walk into the pink beam to start your first mission', 4500), 400);
    try { if (G.input.touchMode && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {}); } catch (e) {}
  };
  document.getElementById('btn-continue').onclick = () => go(false);
  document.getElementById('btn-new').onclick = () => { if (has) go(true); else go(false); };
  document.getElementById('btn-settings-main').onclick = () => { G.ui.settingsPanel(); };
  if (new URLSearchParams(location.search).has('fresh')) go(false);
}
let menuT = 0;
export function updateIdle(dt) {
  if (started || G.freeCam) return;
  menuT += dt * 0.04;
  const r = 520; G.camera.position.set(Math.cos(menuT) * r, 150 + Math.sin(menuT * 0.7) * 30, Math.sin(menuT) * r);
  G.camera.lookAt(0, 60, 0); G.focus = new THREE.Vector3(0, 0, 0);
  G.fx && G.fx.update(dt);
}

// ------------------------------------------------------------------ per frame
export function update(dt) {
  const P = G.player, input = G.input, st = G.state;
  if (G.photo) { photoUpdate(dt); input.endFrame(); return; }
  P.update(dt, input);
  if (P.vehicle) { P.vehicle.update(dt); P.lastVehicle = P.vehicle; st.stats.distance += P.vehicle.speed * dt; }
  G.traffic.update(dt, P);
  for (const v of G.vehicles) { if (v === P.vehicle || G.traffic.cars.includes(v) || G.traffic.parked.includes(v) || G.police.units.includes(v)) continue; if (v.display) { v.heading += dt * 0.3; v.sync(dt); continue; } v.update(dt); }
  G.npc.update(dt, P);
  G.police.update(dt, P);
  G.missions.update(dt, P, input);
  interactions(dt, P, input);
  G.fx.update(dt);
  // fountain spray
  for (const f of G.world.fountains) if (Math.hypot(f.x - P.x, f.z - P.z) < 120 && Math.random() < dt * 60) G.fx.emit('spray', f.x, f.y, f.z, 0, 6, 0);
  // vegetation interaction points: player, player car, two nearest pedestrians
  const I = G.U.uInteract.value;
  if (P.vehicle) { I[0].set(P.vehicle.x, P.vehicle.y, P.vehicle.z, P.vehicle.dims.W * 0.9 + 0.8); I[1].set(P.vehicle.x - Math.sin(P.vehicle.heading) * P.vehicle.dims.L * 0.4, P.vehicle.y, P.vehicle.z - Math.cos(P.vehicle.heading) * P.vehicle.dims.L * 0.4, P.vehicle.dims.W * 0.9 + 0.6); }
  else { I[0].set(P.x, P.y, P.z, 0.9); I[1].set(0, -999, 0, 1); }
  let k = 2; for (const p of G.npc.list) { if (k > 3) break; if (Math.hypot(p.x - P.x, p.z - P.z) < 30) I[k++].set(p.x, p.y, p.z, 0.7); } for (; k < 4; k++) I[k].set(0, -999, 0, 1);
  // headlights on the road + distance culling of vegetation chunks
  const hv = P.vehicle; const hOn = hv && !hv.dead && !hv.lightsBroken && !hv.isBoat && (hv.lightsOn || G.U.uNight.value > 0.4 || G.weather.cur.rain > 0.3);
  G.U.uHead.value.set(hv ? hv.x : 0, hv ? hv.z : 0, hv ? hv.heading : 0, hOn ? Math.max(G.U.uNight.value, 0.35) : 0);
  if (G.frame % 20 === 0) { const c = G.camera.position, far = G.engine.preset.far * 0.55 + 250; for (const m of G.world.veg.group.children) { const bs = m.boundingSphere; if (!bs) continue; m.visible = Math.hypot(bs.center.x - c.x, bs.center.z - c.z) - bs.radius < far; } }
  // health / stamina regen
  if (st.health > 0 && st.health < 100) st.health = Math.min(100, st.health + dt * (st.health < 30 ? 0.6 : 0.25));
  // audio mix
  const px = P.vehicle ? P.vehicle.x : P.x, pz = P.vehicle ? P.vehicle.z : P.z;
  G.audio.update(dt, { vehicle: P.vehicle, speed: P.vehicle ? P.vehicle.speed : P.speed, slip: P.vehicle ? P.vehicle.slip : 0, cityness: inCityBounds(px, pz, 40) ? 1 : 0.2, oceanness: clamp(1 - Math.abs(px - 990) / 160, 0, 1) + (px > 1100 ? 0.8 : 0), sirenDist: G.police.sirenDist || 9999, horn: P.vehicle && input.horn });
  G.ui.update(dt);
  // autosave every 2 minutes
  API._saveT = (API._saveT || 0) + dt; if (API._saveT > 120) { API._saveT = 0; save(); }
  input.endFrame();
}

function interactions(dt, P, input) {
  if (P.mode === 'ragdoll' || G.state.health <= 0) return;
  const inV = !!P.vehicle; const px = inV ? P.vehicle.x : P.x, pz = inV ? P.vehicle.z : P.z, py = inV ? P.vehicle.y : P.y;
  const pt = G.shops.nearest(px, py, pz, inV);
  if (!inV && !P.climbing) { const lad = P.nearLadder(); if (lad && !pt) { G.ui.prompt('<kbd>SPACE</kbd> Climb ladder'); } }
  if (!pt) { if (!inV) { const near = G.vehicles.find(v => !v.dead && Math.hypot(v.x - P.x, v.z - P.z) < 3.8 && !v.display); if (near) G.ui.prompt(`<kbd>F</kbd> ${near.driver === 'ai' ? 'Jack' : 'Enter'} ${near.spec.name}`); } return; }
  G.ui.prompt(`<kbd>E</kbd> ${pt.label}`);
  if (!input.act) return;
  open(pt, P);
}

function open(pt, P) {
  const st = G.state, ui = G.ui, v = P.vehicle;
  const pay = (n) => { if (st.cash < n) { ui.notify('Not enough money'); return false; } st.cash -= n; G.audio.cash(); return true; };
  switch (pt.kind) {
    case 'gas': if (v) ui.menu('TURBOFUEL', 'Service station', [{ name: 'Full repair & wash', price: 250 }, { name: 'Wash only', price: 20 }], (it, i) => { if (!pay(it.price)) return; if (i === 0) repairVehicle(v); v.dirt = 0; ui.close(); ui.notify('Vehicle serviced'); }); else ui.menu('TURBOFUEL', 'Mini-mart', [{ name: 'Coffee', meta: '+10 health', price: 4 }, { name: 'Energy drink', meta: 'Full stamina', price: 6 }], (it, i) => { if (!pay(it.price)) return; if (i === 0) st.health = Math.min(100, st.health + 10); else st.stamina = 100; ui.close(); }); break;
    case 'store': ui.menu('24/7 QUIK-E', 'Snacks & supplies', [{ name: 'Sandwich', meta: '+25 health', price: 8 }, { name: 'Sports drink', meta: 'Full stamina', price: 5 }, { name: 'First-aid kit', meta: 'Full health', price: 60 }, { name: 'Ammo box', meta: '+60 rounds', price: 120 }], (it, i) => { if (!pay(it.price)) return; if (i === 0) st.health = Math.min(100, st.health + 25); if (i === 1) st.stamina = 100; if (i === 2) st.health = 100; if (i === 3) P.ammo += 60; ui.notify(`Bought ${it.name}`); }); break;
    case 'food': ui.menu('BAY BURGER', 'Flame grilled since 1986', [{ name: 'Double Bay Burger', meta: '+40 health', price: 12 }, { name: 'Fries & shake', meta: '+20 health', price: 7 }, { name: 'Family feast', meta: 'Full health', price: 30 }], (it, i) => { if (!pay(it.price)) return; st.health = Math.min(100, st.health + [40, 20, 100][i]); ui.notify('Delicious.'); }); break;
    case 'dealer': {
      const items = CATALOG.filter(c => c.price > 0).map(c => ({ name: c.name, meta: `${c.cls} · ${c.top} km/h · ${c.kw} kW`, price: st.garage.includes(c.id) ? 'OWNED' : c.price, cls: st.garage.includes(c.id) ? 'owned' : '', id: c.id }));
      ui.menu('VICE MOTORS', 'New & exotic vehicles. Purchases are delivered outside and stored in your garage.', items, (it) => { if (st.garage.includes(it.id)) { ui.notify('Already owned — request it from your phone.'); return; } if (!pay(it.price)) return; st.garage.push(it.id); ui.close(); deliverOwned(it.id, true); ui.bigMessage('PURCHASED', it.name, 2500); save(); });
      break;
    }
    case 'mods': {
      if (!v) { ui.notify('Drive a vehicle into the garage'); break; }
      const up = v.upgrades; const colors = ['#e8e8ea', '#111214', '#d1001f', '#ff6a00', '#ffcc00', '#00a86b', '#0a84ff', '#1b2a6b', '#7b2cff', '#ff3d8b', '#8a8f96', '#c9a227'];
      const items = [{ name: 'Repair', price: 300 }, ...['Engine', 'Brakes', 'Tyres'].map((n, i) => { const key = ['engine', 'brakes', 'grip'][i]; const lvl = up[key]; return { name: `${n} upgrade L${lvl + 1}`, meta: `current L${lvl}`, price: lvl >= 3 ? 'MAX' : [4000, 9000, 18000][lvl], key }; }), { name: 'Lights on/off', price: 0 }, ...colors.map(c => ({ name: 'Respray', sw: c, price: 500, color: c }))];
      ui.menu('BAY CUSTOMS', v.spec.name, items, (it, i) => {
        if (i === 0) { if (pay(300)) repairVehicle(v); }
        else if (it.key) { if (it.price === 'MAX') return; if (pay(it.price)) { up[it.key]++; ui.notify(`${it.name} installed`); } }
        else if (it.color) { if (pay(500)) { v.model.paint.color.set(it.color); v.color = it.color; } }
        else if (it.price === 0) v.lightsOn = !v.lightsOn;
        open(pt, P);
      });
      break;
    }
    case 'clothes': {
      const items = [...SHIRTS.map(c => ({ name: 'Shirt', sw: c, price: 60, k: 'shirt', c })), ...PANTS.map(c => ({ name: 'Pants', sw: c, price: 80, k: 'pants', c })), { name: 'Leather jacket', sw: '#3b2a22', price: 400, k: 'jacket', c: '#3b2a22' }, { name: 'Denim jacket', sw: '#1e3a5f', price: 250, k: 'jacket', c: '#1e3a5f' }, { name: 'No jacket', price: 0, k: 'jacket', c: null }, { name: 'Shorts on/off', price: 40, k: 'shorts' }, { name: 'Sunglasses on/off', price: 90, k: 'glasses' }, { name: 'Sneakers (white)', sw: '#f5f5f5', price: 120, k: 'shoes', c: '#f5f5f5' }, { name: 'Boots (brown)', sw: '#5a3a22', price: 150, k: 'shoes', c: '#5a3a22' }];
      ui.menu('THREADS', 'Changes apply instantly', items, (it) => { if (!pay(it.price)) return; const o = P.outfit; if (it.k === 'shorts' || it.k === 'glasses') o[it.k] = !o[it.k]; else o[it.k] = it.c; P.rebuildModel(); st.outfit = o; save(); });
      break;
    }
    case 'barber': {
      const styles = [['short', 'Short'], ['buzz', 'Buzz cut'], ['curly', 'Curly'], ['bald', 'Shaved'], ['cap', 'Cap'], ['long', 'Long'], ['bun', 'Bun'], ['pony', 'Ponytail'], ['bob', 'Bob']];
      const colors = ['#1a1410', '#4a3020', '#b08850', '#d8c090', '#c43a1a', '#8a8a8a', '#3b5bdb', '#e84393'];
      ui.menu('FADE BARBER', '', [...styles.map(([k, n]) => ({ name: n, price: 30, s: k })), ...colors.map(c => ({ name: 'Colour', sw: c, price: 45, c })), { name: 'Beard on/off', price: 20, b: 1 }], (it) => { if (!pay(it.price)) return; const o = P.outfit; if (it.s) o.hairStyle = it.s; if (it.c) o.hair = it.c; if (it.b) o.beard = !o.beard; P.rebuildModel(); st.outfit = o; save(); });
      break;
    }
    case 'gym': ui.menu('IRON GYM', 'Training improves stamina and health regen', [{ name: 'Cardio session', meta: 'Full stamina', price: 20 }, { name: 'Strength session', meta: '+ max health regen', price: 50 }], (it) => { if (!pay(it.price)) return; st.stamina = 100; ui.close(); fadeTime(1, 'An hour later…'); }); break;
    case 'club': ui.menu('NEON', 'Dance until sunrise', [{ name: 'Dance the night away', meta: '+3 hours', price: 20 }], (it) => { if (!pay(it.price)) return; ui.close(); fadeTime(3, 'What a night…'); }); break;
    case 'cinema': ui.menu('BAY CINEMA', 'Now showing: "Neon Tide"', [{ name: 'Watch the movie', meta: '+2 hours', price: 15 }], (it) => { if (!pay(it.price)) return; ui.close(); fadeTime(2, 'Two hours later…'); }); break;
    case 'hospital': ui.menu('VICE BAY GENERAL', '', [{ name: 'Treatment', meta: 'Full health', price: 100 }], () => { if (pay(100)) { st.health = 100; ui.close(); } }); break;
    case 'police': ui.menu('VBPD', 'Turn yourself in to clear your wanted level', [{ name: 'Pay the fine', price: 500 * Math.max(1, st.wanted) }], (it) => { if (st.wanted === 0) { ui.notify('You are not wanted.'); return; } if (pay(it.price)) { G.police.setWanted(0); ui.close(); } }); break;
    case 'bank': ui.menu('BANK OF VICE BAY', `Balance: ${fmtMoney(st.cash)}`, [{ name: 'Check balance', price: 0 }], () => ui.close()); break;
    case 'export': {
      if (!v) { ui.notify('Bring a vehicle here to export it'); break; }
      if (v.mission) { ui.notify('Not this one.'); break; }
      st.exported = st.exported || []; const done = st.exported.includes(v.spec.id);
      const value = Math.round(((v.spec.price || 20000) * (done ? 0.02 : 0.08)) * (v.health / 1000));
      ui.menu('PORT VICE EXPORT', done ? 'We already shipped one of these — reduced rate.' : 'Fresh model for the list!', [{ name: `Ship ${v.spec.name}`, meta: `Condition ${Math.round(v.health / 10)}%`, price: value }], () => { const car = v; P.exit(true); if (!done) st.exported.push(car.spec.id); addCash(value); G.traffic.remove(car); const i = G.vehicles.indexOf(car); if (i >= 0) G.vehicles.splice(i, 1); car.dispose(); ui.close(); ui.bigMessage('EXPORTED', fmtMoney(value), 2500); });
      break;
    }
    case 'fishing': fishing(); break;
    case 'elevator': case 'elevatorDown': {
      const t = pt.tower; const up = pt.kind === 'elevator';
      ui.close(); fade(() => { if (up) { P.place(t.x + 2, t.z + 2, 0); P.y = t.top; } else { P.place(t.x, t.z + t.d / 2 + 2.5, 0); } G.audio.tone(660, 0.3, 'sine', 0.1); ui.notify(up ? `Rooftop — ${Math.round(t.top)} m up` : 'Street level'); });
      break;
    }
    case 'property': {
      const p = pt.prop; const owned = st.properties.includes(p.id);
      if (!owned) ui.menu(p.name.toUpperCase(), 'Owning a property gives you a respawn point, a place to save, and garage space.', [{ name: 'Buy property', price: p.price }], () => { if (!pay(p.price)) return; st.properties.push(p.id); st.spawn = { x: p.x, z: p.z, h: 0 }; ui.close(); ui.bigMessage('PROPERTY PURCHASED', p.name, 3000); save(); });
      else ui.menu(p.name.toUpperCase(), 'Your property', [{ name: 'Save game', price: 0 }, { name: 'Sleep (8 hours)', price: 0 }, { name: 'Set as spawn', price: 0 }], (it, i) => { if (i === 0) { save(); ui.notify('Saved'); } if (i === 1) { ui.close(); st.health = 100; fadeTime(8, 'Good morning, Vice Bay.'); } if (i === 2) { st.spawn = { x: p.x, z: p.z, h: 0 }; ui.notify('Spawn set'); } });
      break;
    }
  }
}

function repairVehicle(v) { v.health = 1000; v.onFire = false; v.lightsBroken = false; if (v.basePos) { const a = v.model.body.geometry.attributes.position; a.array.set(v.basePos); a.needsUpdate = true; v.model.body.geometry.computeVertexNormals(); } }
function fade(cb, ms = 600) { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity .35s;z-index:45;pointer-events:none'; document.body.appendChild(d); requestAnimationFrame(() => d.style.opacity = 1); setTimeout(() => { cb(); d.style.opacity = 0; setTimeout(() => d.remove(), 400); }, ms); }
function fadeTime(h, msg) { fade(() => { G.weather.hour = (G.weather.hour + h) % 24; G.weather.envTimer = 0; G.ui.bigMessage(msg, '', 2000); }, 900); }
function fishing() {
  const ui = G.ui; let state = 'wait', t = 1.5 + Math.random() * 4;
  ui.open(`<div class="panel" style="text-align:center"><h2>FISHING</h2><div class="desc" id="fishmsg">Waiting for a bite…</div><div class="row" style="justify-content:center"><button class="pbtn" id="reel">REEL IN</button><button class="pbtn ghost" data-a="close">Leave</button></div></div>`);
  const msg = document.getElementById('fishmsg'), btn = document.getElementById('reel');
  const iv = setInterval(() => { t -= 0.1; if (state === 'wait' && t <= 0) { state = 'bite'; t = 0.9; msg.textContent = '!!! BITE — REEL IN NOW !!!'; G.audio.tone(1200, 0.1, 'square', 0.1); } else if (state === 'bite' && t <= 0) { state = 'wait'; t = 2 + Math.random() * 4; msg.textContent = 'It got away… waiting for a bite.'; } }, 100);
  btn.onclick = () => { if (state === 'bite') { const fish = [['Snapper', 40], ['Grouper', 90], ['Mahi-mahi', 120], ['Tarpon', 160], ['Old boot', 1]][Math.floor(Math.random() * 5)]; addCash(fish[1]); msg.textContent = `Caught a ${fish[0]}! +${fmtMoney(fish[1])}`; state = 'wait'; t = 2 + Math.random() * 4; } else msg.textContent = 'Too early!'; };
  G.ui.bind({ close: () => { clearInterval(iv); ui.close(); } });
  ui.onclose = () => clearInterval(iv);
}

// ------------------------------------------------------------------ events: crimes, deaths
function bindEvents() {
  const E = G.events, P = G.player;
  E.addEventListener('carjack', (e) => { const v = e.vehicle; G.police.crime(v.spec.police ? 'copattack' : 'carjack', v.x, v.z); const ped = G.npc.spawn ? null : null; if (v.ai) v.ai = null; v.hazard = true; if (v.spec.police) G.police.crime('copcar', v.x, v.z); });
  E.addEventListener('pedhit', (e) => { if (e.by === 'player-car' || e.by === P) { G.police.crime(e.ped.cop ? 'copattack' : 'pedhit', e.ped.x, e.ped.z); } for (const p of G.npc.list) if (!p.down && Math.hypot(p.x - e.ped.x, p.z - e.ped.z) < 25) { p.state = 'flee'; p.fleeT = 6; p.fleeFrom = { x: e.ped.x, z: e.ped.z }; } });
  E.addEventListener('gunshot', (e) => { G.police.crime('gunshot', e.x, e.z); for (const p of G.npc.list) if (!p.down && !p.cop && Math.hypot(p.x - e.x, p.z - e.z) < 40) { p.state = 'flee'; p.fleeT = 8; p.fleeFrom = { x: e.x, z: e.z }; } });
  E.addEventListener('explosion', (e) => { if (e.by === 'player') G.police.crime('explosion', e.x, e.z); if (Math.hypot(e.x - P.x, e.z - P.z) < 6 && !P.vehicle) { P.hurt(50, 'explosion'); P.ragdoll(2); } });
  E.addEventListener('carhit', (e) => { if (e.vehicle.spec.police && e.impact > 5) G.police.crime('copcar', e.vehicle.x, e.vehicle.z); });
  E.addEventListener('jump', (e) => G.missions.onJump(e.air));
  E.addEventListener('wasted', () => respawn('WASTED', HOSPITAL, 500));
  E.addEventListener('busted', () => respawn('BUSTED', POLICE_HQ, Math.round(G.state.cash * 0.1)));
}
let respawning = false;
function respawn(title, at, fee) {
  if (respawning) return; respawning = true; const P = G.player;
  G.ui.bigMessage(title, `-${fmtMoney(fee)}`, 3500);
  if (G.engine.grade) G.engine.grade.uniforms.uDamage.value = 1;
  if (G.missions.cur) G.missions.fail(title);
  setTimeout(() => fade(() => {
    if (P.vehicle) P.exit(true);
    G.state.cash = Math.max(0, G.state.cash - fee); G.state.health = 100; G.police.setWanted(0);
    const sp = title === 'WASTED' && G.state.spawn ? G.state.spawn : at; P.place(sp.x, sp.z, 0); P.mode = 'foot'; P.invuln = 3;
    if (title === 'BUSTED') P.ammo = Math.min(P.ammo, 24);
    respawning = false;
  }, 900), 2200);
}

// ------------------------------------------------------------------ helpers / API
function addCash(n) { G.state.cash += n; if (n > 0) { G.state.stats.earned += n; G.fx && G.fx.emit('cash', G.player.x, G.player.y + 1.5, G.player.z, 0, 0, 0, 6); } }
function deliverOwned(id, atShowroom = false) {
  const P = G.player; const spec = byId[id];
  let x, z, h;
  if (atShowroom && G.shops.showroomCenter) { x = G.shops.showroomCenter.x + 26; z = G.shops.showroomCenter.z; h = 0; }
  else { const a = P.heading + Math.PI / 2; x = P.x + Math.sin(a) * 6; z = P.z + Math.cos(a) * 6; h = P.heading; }
  if (spec.boat) { x = WORLD.MAX + 140; z = -60; h = Math.PI / 2; G.ui.notify('Boats are delivered to the marina by the bridge.'); }
  for (let k = 0; k < 8 && G.world.collision.resolve(x, z, 2.4, groundHeight(x, z) + 0.3, 1.4).hit; k++) { x += 4; }
  const v = new Vehicle(spec, null, x, z, h); v.keep = true; v.owned = true; v.kinematic = !spec.boat; v.driver = null; G.vehicles.push(v);
  G.ui.notify(`${spec.name} delivered nearby`); G.gps = { x, z }; setTimeout(() => { if (!G.missions.cur && G.gps && G.gps.x === x) G.gps = G.userWaypoint || null; }, 20000);
}
function save() {
  const P = G.player; const st = G.state;
  st.pos = P.vehicle ? { x: P.vehicle.x, z: P.vehicle.z } : { x: P.x, z: P.z };
  const data = { state: st, hour: G.weather.hour, weather: G.weather.target, ver: 1 };
  try { localStorage.setItem('ow_save', JSON.stringify(data)); } catch (e) {}
}
function load() {
  try {
    if (new URLSearchParams(location.search).has('fresh')) return;
    const d = JSON.parse(localStorage.getItem('ow_save') || 'null'); if (!d) return;
    Object.assign(G.state, d.state); G.state.wanted = 0; G.state.health = Math.max(50, G.state.health);
    G.weather.hour = d.hour; if (d.weather) G.weather.set(d.weather, true);
    if (d.state.pos) G.state.spawn = G.state.spawn || { x: d.state.pos.x, z: d.state.pos.z };
    if (d.state.outfit) { G.player.outfit = d.state.outfit; G.player.rebuildModel(); }
  } catch (e) { console.warn('save corrupt', e); }
}
function applySettings(k) {
  const S = G.settings;
  if (k === 'quality' || k === 'all' || k === 'battery') {
    let q = S.quality === 'auto' ? G.quality : S.quality; if (S.battery) q = 'low';
    if (k !== 'all' && q !== G.quality) { G.engine.applyQuality(q); G.world.veg.rebuildGrass(G.engine.preset); }
    if (S.battery) S.fpsCap = 30;
  }
  if (k === 'traffic' || k === 'all' || k === 'quality') G.traffic.setDensity(S.traffic);
  if (k === 'peds' || k === 'all' || k === 'quality') G.npc.setDensity(S.peds);
}
function photoMode() {
  G.photo = { yaw: G.player.camYaw, pitch: 0.2, dist: 6 };
  document.getElementById('hud').classList.add('hidden'); document.getElementById('touch').classList.add('hidden');
  const bar = document.createElement('div'); bar.id = 'photobar'; bar.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:35;display:flex;gap:10px';
  bar.innerHTML = '<button class="pbtn" id="ph-snap">📷 Capture</button><button class="pbtn ghost" id="ph-exit">Exit</button>'; document.body.appendChild(bar);
  document.getElementById('ph-snap').onclick = () => { G.engine.render(); const url = G.renderer.domElement.toDataURL('image/jpeg', 0.92); const a = document.createElement('a'); a.href = url; a.download = `vicebay_${Date.now()}.jpg`; a.click(); G.audio.tone(1500, 0.05, 'square', 0.1); };
  document.getElementById('ph-exit').onclick = () => { G.photo = null; bar.remove(); document.getElementById('hud').classList.remove('hidden'); if (G.input.touchMode) document.getElementById('touch').classList.remove('hidden'); };
}
function photoUpdate(dt) {
  const ph = G.photo, l = G.input.consumeLook(); ph.yaw -= l.x; ph.pitch = clamp(ph.pitch + l.y, -0.4, 1.3);
  const mv = G.input.moveVec; ph.dist = clamp(ph.dist - mv.y * dt * 8, 2, 40);
  const t = G.player.vehicle || G.player; const c = G.camera;
  c.position.set(t.x + Math.sin(ph.yaw) * Math.cos(ph.pitch) * ph.dist, (t.y || 0) + 1.2 + Math.sin(ph.pitch) * ph.dist, t.z + Math.cos(ph.yaw) * Math.cos(ph.pitch) * ph.dist);
  c.lookAt(t.x, (t.y || 0) + 1, t.z);
}

const API = { addCash, save, load, applySettings, deliverOwned, photoMode };
export { API };
