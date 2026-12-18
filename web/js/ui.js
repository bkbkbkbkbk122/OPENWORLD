// HUD, minimap + GPS, world map with waypoints, menus (pause, settings, stats, missions, shops, phone).
import * as THREE from 'three';
import { G, WORLD, clamp, fmtMoney } from './core.js';
import { blockType, T, DISTRICT_COLORS, districtAt, ISLAND, BRIDGE, AIRPORT, HALF_ROAD, terrainHeight } from './world.js';

const { N, CELL, ORIGIN, MAX } = WORLD;
const MAP = { x0: -1500, z0: -1500, size: 3400, px: 1700 }; // map canvas covers this square
const $ = (id) => document.getElementById(id);

export class UI {
  constructor() {
    this.el = { cash: $('cash'), stars: $('stars'), clock: $('clock'), hp: $('hp'), stam: $('stam'), speedo: $('speedo'), spd: $('spd'), gear: $('gear'), carname: $('carname'), dmg: $('dmgbar'), obj: $('objective'), notify: $('notify'), prompt: $('prompt'), big: $('bigmsg'), radio: $('radio'), overlay: $('overlay') };
    this.mini = $('minimap'); this.mctx = this.mini.getContext('2d');
    this.promptText = ''; this.promptSet = false; this.searching = false;
    this.buildMap();
    $('btn-pause').onclick = () => this.pause(); $('btn-map').onclick = () => this.showMap(); $('btn-phone').onclick = () => this.phone();
    addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') { if (!this.el.overlay.classList.contains('hidden')) this.close(); else if (!G.paused) this.pause(); } if (e.code === 'KeyM' && !G.paused) this.showMap(); if (e.code === 'Tab' && !G.paused) { e.preventDefault(); this.phone(); } });
  }
  // ------------------------------------------------------------- HUD
  update(dt) {
    const st = G.state, p = G.player;
    this.el.cash.textContent = fmtMoney(st.cash);
    const stars = [...Array(5)].map((_, i) => `<span class="${i < st.wanted ? 'on' : 'off'}">★</span>`).join('');
    if (this._stars !== stars) { this.el.stars.innerHTML = stars; this._stars = stars; }
    this.el.stars.classList.toggle('flash', this.searching && st.wanted > 0);
    this.el.clock.textContent = `${G.weather.timeString()}  ·  ${districtAt(p.vehicle ? p.vehicle.x : p.x, p.vehicle ? p.vehicle.z : p.z)}`;
    this.el.hp.style.width = st.health + '%'; this.el.stam.style.width = st.stamina + '%';
    if (p.vehicle) {
      const v = p.vehicle; const kmh = v.speed * 3.6; const mph = G.settings.units === 'mph';
      this.el.spd.textContent = Math.round(mph ? kmh * 0.621 : kmh); document.querySelector('#speedo .unit').textContent = mph ? 'MPH' : 'KM/H';
      this.el.gear.textContent = v.isBoat ? '⚓' : v.reverse ? 'R' : v.speed < 0.3 && v.throttle < 0.1 ? 'N' : v.gear;
      this.el.dmg.style.width = (v.health / 10) + '%'; this.el.dmg.style.background = v.health > 500 ? '#29e3d8' : v.health > 250 ? '#ffc94a' : '#ff3d3d';
    }
    if (!this.promptSet) { if (this.promptText) { this.el.prompt.classList.add('hidden'); this.promptText = ''; } }
    this.promptSet = false;
    if (G.engine.grade) G.engine.grade.uniforms.uDamage.value = Math.max(G.engine.grade.uniforms.uDamage.value * Math.exp(-dt * 2), st.health < 30 ? 0.35 + Math.sin(G.time * 5) * 0.1 : 0);
    this.drawMini();
  }
  prompt(html) { this.promptSet = true; if (html !== this.promptText) { this.promptText = html; this.el.prompt.innerHTML = G.input.touchMode ? html.replace(/<kbd>[^<]*<\/kbd>/g, '<kbd>USE</kbd>') : html; this.el.prompt.classList.remove('hidden'); } }
  progress(f) { let b = $('progbar'); if (!b) { b = document.createElement('div'); b.id = 'progbar'; b.style.cssText = 'position:absolute;left:50%;top:68%;width:240px;height:6px;margin-left:-120px;background:rgba(0,0,0,.5);border-radius:3px;overflow:hidden'; b.innerHTML = '<div style="height:100%;width:0;background:#ffc94a"></div>'; $('hud').appendChild(b); } b.style.display = f > 0 ? '' : 'none'; b.firstChild.style.width = (f * 100) + '%'; }
  objective(html) { this.el.obj.innerHTML = html || ''; }
  notify(msg, ms = 3500) { const d = document.createElement('div'); d.className = 'note'; d.innerHTML = msg; this.el.notify.prepend(d); while (this.el.notify.children.length > 4) this.el.notify.lastChild.remove(); setTimeout(() => d.remove(), ms); }
  bigMessage(t, sub = '', ms = 2500) { const b = this.el.big; b.innerHTML = `${t}<small>${sub}</small>`; b.classList.remove('hidden'); clearTimeout(this._bt); this._bt = setTimeout(() => b.classList.add('hidden'), ms); }
  radio(text) { const r = this.el.radio; r.textContent = '📻 ' + text; r.classList.remove('hidden'); clearTimeout(this._rt); this._rt = setTimeout(() => r.classList.add('hidden'), 2500); }
  showCar(v) { this.el.speedo.classList.toggle('hidden', !v); if (v) { this.el.carname.textContent = v.spec.name; } }
  flashStars() { this.el.stars.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 400 }); }
  setStarsSearching(on) { this.searching = on; }
  // ------------------------------------------------------------- maps
  buildMap() {
    const c = document.createElement('canvas'); c.width = c.height = MAP.px; const x = c.getContext('2d'); const s = MAP.px / MAP.size;
    const X = (wx) => (wx - MAP.x0) * s, Z = (wz) => (wz - MAP.z0) * s;
    // terrain
    const img = x.createImageData(MAP.px / 4, MAP.px / 4);
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
      const wx = MAP.x0 + (i + .5) * 4 / s, wz = MAP.z0 + (j + .5) * 4 / s; const h = terrainHeight(wx, wz); const o = (j * img.width + i) * 4;
      let col = h < WORLD.SEA ? [28, 92, 122] : h < 1.2 && wx > MAX ? [214, 196, 150] : h > 120 ? [150, 150, 140] : [60 + h * 0.3, 95 + h * 0.15, 55];
      if (h < WORLD.SEA) { const d = clamp((WORLD.SEA - h) / 14, 0, 1); col = [40 - d * 20, 130 - d * 50, 160 - d * 40]; }
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
    const tmp = document.createElement('canvas'); tmp.width = img.width; tmp.height = img.height; tmp.getContext('2d').putImageData(img, 0, 0);
    x.imageSmoothingEnabled = true; x.drawImage(tmp, 0, 0, MAP.px, MAP.px);
    // blocks
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const t = blockType(i, j); x.fillStyle = DISTRICT_COLORS[t] || '#555'; x.fillRect(X(ORIGIN + i * CELL + 8), Z(ORIGIN + j * CELL + 8), (CELL - 16) * s, (CELL - 16) * s); }
    // building footprints
    x.fillStyle = 'rgba(20,24,32,.55)';
    for (const b of G.world.collision.boxes) if (b.tag === 'b' && b.maxX - b.minX > 4) x.fillRect(X(b.minX), Z(b.minZ), (b.maxX - b.minX) * s, (b.maxZ - b.minZ) * s);
    // roads
    x.strokeStyle = '#d9dde3'; x.lineWidth = 16 * s;
    for (let k = 0; k <= N; k++) { const c2 = ORIGIN + k * CELL; x.beginPath(); x.moveTo(X(c2), Z(ORIGIN - 8)); x.lineTo(X(c2), Z(MAX + 8)); x.stroke(); x.beginPath(); x.moveTo(X(ORIGIN - 8), Z(c2)); x.lineTo(X(MAX + 8), Z(c2)); x.stroke(); }
    x.beginPath(); x.moveTo(X(0), Z(-1500)); x.lineTo(X(0), Z(ORIGIN)); x.moveTo(X(-1500), Z(0)); x.lineTo(X(ORIGIN), Z(0)); x.moveTo(X(0), Z(MAX)); x.lineTo(X(0), Z(1000)); x.stroke();
    x.beginPath(); x.moveTo(X(BRIDGE.x0), Z(BRIDGE.z)); x.lineTo(X(BRIDGE.x1 + 60), Z(BRIDGE.z)); x.stroke();
    x.fillStyle = '#9aa'; x.fillRect(X(AIRPORT.x0 + 40), Z(AIRPORT.runwayZ - 23), (AIRPORT.x1 - AIRPORT.x0 - 80) * s, 46 * s);
    x.fillStyle = 'rgba(255,255,255,.85)'; x.font = `bold ${Math.round(30 * s)}px sans-serif`; x.textAlign = 'center';
    const lbl = (t, wx, wz) => { x.fillStyle = 'rgba(0,0,0,.5)'; x.fillText(t, X(wx) + 2, Z(wz) + 2); x.fillStyle = '#fff'; x.fillText(t, X(wx), Z(wz)); };
    lbl('DOWNTOWN', 0, 0); lbl('OCEAN DRIVE', 760, -400); lbl('PORT VICE', 780, 600); lbl('PALM GROVE', -500, 650); lbl('VISTA HILLS', -100, -800); lbl('LITTLE HAVANA', -700, -300); lbl('PARADISE KEY', ISLAND.x, ISLAND.z + 40); lbl('VICE BAY INTL', -100, 1300); lbl('SIERRA', -1100, -1100);
    this.mapCanvas = c; this.mapScale = s;
  }
  w2m(wx, wz) { return [(wx - MAP.x0) * this.mapScale, (wz - MAP.z0) * this.mapScale]; }
  drawMini() {
    const ctx = this.mctx, W = this.mini.width, p = G.player; const px = p.vehicle ? p.vehicle.x : p.x, pz = p.vehicle ? p.vehicle.z : p.z;
    const spd = p.vehicle ? p.vehicle.speed : 0; const zoom = clamp(2.2 - spd * 0.025, 1.1, 2.2);
    const camYaw = Math.atan2(G.camera.position.x - px, G.camera.position.z - pz);
    ctx.save(); ctx.clearRect(0, 0, W, W); ctx.beginPath(); ctx.arc(W / 2, W / 2, W / 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#1c4f66'; ctx.fillRect(0, 0, W, W);
    ctx.translate(W / 2, W / 2); ctx.rotate(camYaw); ctx.scale(zoom, zoom);
    const [mx, mz] = this.w2m(px, pz); ctx.drawImage(this.mapCanvas, -mx, -mz);
    // gps route
    if (G.gps) { const route = this.route(px, pz, G.gps.x, G.gps.z); ctx.strokeStyle = G.gps.mission ? '#ffc94a' : '#c46bff'; ctx.lineWidth = 3.5 / zoom; ctx.beginPath(); route.forEach((q, i) => { const [a, b] = this.w2m(q[0], q[1]); i ? ctx.lineTo(a - mx, b - mz) : ctx.moveTo(a - mx, b - mz); }); ctx.stroke(); }
    // blips
    const dot = (wx, wz, col, r = 3.5) => { const [a, b] = this.w2m(wx, wz); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(a - mx, b - mz, r / zoom * 1.4, 0, 7); ctx.fill(); };
    for (const s of G.shops.points) if (Math.hypot(s.x - px, s.z - pz) < 400 && s.kind !== 'elevatorDown') dot(s.x, s.z, s.kind === 'property' ? '#3bd16f' : s.kind === 'dealer' || s.kind === 'mods' ? '#29e3d8' : '#ffc94a', 2.6);
    if (G.missions.startPoint) dot(G.missions.startPoint.x, G.missions.startPoint.z, '#ff3d8b', 4.5);
    for (const v of G.vehicles) if (v.siren && v.chase) dot(v.x, v.z, Math.sin(G.time * 12) > 0 ? '#ff3030' : '#3070ff', 3.5);
    for (const c of G.peds) if (c.cop) dot(c.x, c.z, '#3070ff', 2.2);
    if (G.gps) dot(G.gps.x, G.gps.z, G.gps.mission ? '#ffc94a' : '#c46bff', 4.5);
    ctx.restore();
    // player arrow (always up = camera forward)
    const head = (p.vehicle ? p.vehicle.heading : p.heading) - camYaw;
    ctx.save(); ctx.translate(W / 2, W / 2); ctx.rotate(Math.PI - head); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    if (G.state.wanted > 0) { ctx.strokeStyle = Math.sin(G.time * 8) > 0 ? 'rgba(255,40,40,.8)' : 'rgba(40,90,255,.8)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(W / 2, W / 2, W / 2 - 3, 0, 7); ctx.stroke(); }
  }
  // A* on the intersection grid
  route(sx, sz, tx, tz) {
    const key = `${Math.round(sx / 20)},${Math.round(sz / 20)},${Math.round(tx)},${Math.round(tz)}`; if (this._rk === key) return this._route; this._rk = key;
    const node = (x, z) => [clamp(Math.round((x - ORIGIN) / CELL), 0, N), clamp(Math.round((z - ORIGIN) / CELL), 0, N)];
    let goal = [tx, tz], tail = [];
    if (tx > MAX + 10) { tail = [[BRIDGE.x1 + 60, BRIDGE.z], [tx, tz]]; goal = [MAX, BRIDGE.z]; }
    else if (tz > MAX + 10) { tail = [[0, tz], [tx, tz]]; goal = [0, MAX]; }
    else if (tz < ORIGIN - 10) { tail = [[0, tz], [tx, tz]]; goal = [0, ORIGIN]; }
    else if (tx < ORIGIN - 10) { tail = [[tx, 0], [tx, tz]]; goal = [ORIGIN, 0]; }
    const a = node(sx, sz), b = node(goal[0], goal[1]);
    const open = [[a[0], a[1], 0, null]]; const seen = new Map(); seen.set(a + '', null); let found = null; const q = open;
    while (q.length) { const cur = q.shift(); if (cur[0] === b[0] && cur[1] === b[1]) { found = cur; break; } for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [cur[0] + dx, cur[1] + dz]; if (n[0] < 0 || n[1] < 0 || n[0] > N || n[1] > N || seen.has(n + '')) continue; seen.set(n + '', cur); q.push([n[0], n[1]]); } }
    const pts = []; let k = b; while (k) { pts.unshift([ORIGIN + k[0] * CELL, ORIGIN + k[1] * CELL]); k = seen.get(k + ''); }
    const out = [[sx, sz], ...pts, ...(tail.length ? tail : [[tx, tz]])];
    this._route = out; return out;
  }
  // ------------------------------------------------------------- overlays
  open(html, onclose) { this.el.overlay.innerHTML = html; this.el.overlay.classList.remove('hidden'); G.paused = true; this.onclose = onclose; G.audio && G.audio.ui(); if (document.pointerLockElement) document.exitPointerLock(); }
  close() { this.el.overlay.classList.add('hidden'); this.el.overlay.innerHTML = ''; G.paused = false; if (this.onclose) { const f = this.onclose; this.onclose = null; f(); } }
  pause() {
    const st = G.state;
    this.open(`<div class="panel"><h2>PAUSED <span>·</span> VICE BAY</h2><div class="desc">${G.weather.timeString()} · ${G.weather.cur && G.weather.target} · ${fmtMoney(st.cash)}</div>
      <div class="row"><button class="pbtn" data-a="resume">Resume</button><button class="pbtn ghost" data-a="map">Map</button><button class="pbtn ghost" data-a="missions">Missions</button><button class="pbtn ghost" data-a="stats">Stats</button><button class="pbtn ghost" data-a="settings">Settings</button><button class="pbtn ghost" data-a="save">Save</button><button class="pbtn ghost" data-a="menu">Main menu</button></div></div>`);
    this.bind({ resume: () => this.close(), map: () => this.showMap(), missions: () => this.missionsPanel(), stats: () => this.statsPanel(), settings: () => this.settingsPanel(), save: () => { G.game.save(); this.notify('Game saved'); this.close(); }, menu: () => { G.game.save(); location.reload(); } });
  }
  bind(map) { for (const b of this.el.overlay.querySelectorAll('[data-a]')) b.onclick = () => { const f = map[b.dataset.a]; if (f) f(b); }; }
  missionsPanel() {
    const done = G.state.missionsDone; const list = G.missions.list;
    this.open(`<div class="panel"><h2>MISSIONS</h2><div class="desc">Walk into the pink beam on the map to start the next one.</div><div class="grid">${list.map(m => `<div class="item ${done.includes(m.id) ? 'owned' : ''}">${m.name}<div class="meta">${m.desc}</div><div class="price">${done.includes(m.id) ? 'COMPLETED' : fmtMoney(m.reward)}</div></div>`).join('')}</div>
      <h2 style="margin-top:18px;font-size:22px">ACTIVITIES</h2><div class="grid">${G.missions.races.map(r => `<div class="item">${r.name}<div class="meta">Best: ${(G.state.races || {})[r.id] ? G.state.races[r.id].toFixed(1) + 's' : '—'} · Target ${r.target}s</div></div>`).join('')}
      <div class="item">Hidden packages<div class="meta">${G.state.collect.length}/${G.missions.packages.length} found</div></div><div class="item">Stunt jumps<div class="meta">${G.state.stats.jumps} landed · 5 ramps</div></div><div class="item">Taxi fares<div class="meta">Drive a taxi</div></div><div class="item">Car export<div class="meta">${(G.state.exported || []).length} models delivered</div></div></div>
      <div class="row"><button class="pbtn" data-a="back">Back</button></div></div>`);
    this.bind({ back: () => this.pause() });
  }
  statsPanel() {
    const s = G.state.stats; const rows = [['Money earned', fmtMoney(s.earned)], ['Distance driven', (s.distance / 1000).toFixed(1) + ' km'], ['Crashes', s.crashes], ['Races finished', s.races], ['Stunt jumps', s.jumps], ['Vehicles owned', G.state.garage.length], ['Properties', G.state.properties.length], ['Missions', `${G.state.missionsDone.length}/6`], ['Packages', `${G.state.collect.length}/${G.missions.packages.length}`], ['Quality preset', G.quality]];
    this.open(`<div class="panel"><h2>STATS</h2>${rows.map(r => `<div class="stat"><span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}<div class="row"><button class="pbtn" data-a="back">Back</button></div></div>`);
    this.bind({ back: () => this.pause() });
  }
  settingsPanel() {
    const S = G.settings; const seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-s="${k}" data-v="${v}" class="${String(S[k]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    this.open(`<div class="panel"><h2>SETTINGS</h2>
      <div class="set">Graphics quality ${seg('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['ultra', 'Ultra']])}</div>
      <div class="set">FPS limit ${seg('fpsCap', [[30, '30'], [45, '45'], [60, '60']])}</div>
      <div class="set">Traffic density ${seg('traffic', [[0.5, 'Low'], [1, 'Normal'], [1.5, 'High']])}</div>
      <div class="set">Pedestrian density ${seg('peds', [[0.5, 'Low'], [1, 'Normal'], [1.5, 'High']])}</div>
      <div class="set">Steering (touch) ${seg('steer', [['stick', 'Stick'], ['buttons', 'Buttons'], ['tilt', 'Tilt']])}</div>
      <div class="set">Look sensitivity ${seg('sensitivity', [[0.6, 'Low'], [1, 'Mid'], [1.5, 'High']])}</div>
      <div class="set">Sound volume ${seg('sound', [[0, 'Off'], [0.4, 'Low'], [0.8, 'High']])}</div>
      <div class="set">Radio volume ${seg('music', [[0, 'Off'], [0.3, 'Low'], [0.6, 'High']])}</div>
      <div class="set">Speed units ${seg('units', [['mph', 'MPH'], ['kmh', 'KM/H']])}</div>
      <div class="set">Battery saver (30 fps, low res) ${seg('battery', [[false, 'Off'], [true, 'On']])}</div>
      <div class="row"><button class="pbtn" data-a="layout">Edit touch layout</button><button class="pbtn ghost" data-a="resetlayout">Reset layout</button><button class="pbtn ghost" data-a="back">Back</button></div></div>`);
    for (const b of this.el.overlay.querySelectorAll('[data-s]')) b.onclick = () => {
      const k = b.dataset.s; let v = b.dataset.v; if (v === 'true') v = true; else if (v === 'false') v = false; else if (!isNaN(+v)) v = +v;
      if (k === 'steer') { G.input.steerMode = v; localStorage.setItem('ow_steer', v); } else S[k] = v;
      G.game.applySettings(k); localStorage.setItem('ow_settings', JSON.stringify(S)); this.settingsPanel();
    };
    this.bind({ back: () => this.pause(), layout: () => { this.close(); G.paused = true; G.input.setEditing(true); this.notify('Drag buttons to move them, double-tap to resize. Tap DONE when finished.', 6000); const d = document.createElement('button'); d.className = 'pbtn'; d.textContent = 'DONE'; d.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:40'; d.onclick = () => { G.input.setEditing(false); d.remove(); G.paused = false; }; document.body.appendChild(d); }, resetlayout: () => { G.input.resetLayout(); this.notify('Layout reset'); } });
  }
  showMap() {
    this.open(`<div class="panel" style="width:min(900px,96vw)"><h2>MAP</h2><div class="desc">Tap to set a GPS waypoint. Pink = next mission · Teal = dealership/customs · Green = property · Yellow = shops.</div><canvas id="bigmap" width="900" height="900"></canvas><div class="row"><button class="pbtn" data-a="close">Close</button><button class="pbtn ghost" data-a="clear">Clear waypoint</button></div></div>`);
    const cv = $('bigmap'), ctx = cv.getContext('2d'); let zoom = 0.55, cx = 150, cz = 0;
    const draw = () => {
      const W = cv.width, sc = W / MAP.px * zoom * 2.2; ctx.fillStyle = '#123'; ctx.fillRect(0, 0, W, W);
      const [mx, mz] = this.w2m(cx, cz); ctx.save(); ctx.translate(W / 2, W / 2); ctx.scale(sc, sc); ctx.drawImage(this.mapCanvas, -mx, -mz);
      const dot = (wx, wz, col, r) => { const [a, b] = this.w2m(wx, wz); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(a - mx, b - mz, r / sc, 0, 7); ctx.fill(); };
      for (const s of G.shops.points) if (s.kind !== 'elevatorDown') dot(s.x, s.z, s.kind === 'property' ? '#3bd16f' : s.kind === 'dealer' || s.kind === 'mods' ? '#29e3d8' : '#ffc94a', 5);
      if (G.missions.startPoint) dot(G.missions.startPoint.x, G.missions.startPoint.z, '#ff3d8b', 9);
      if (G.gps) dot(G.gps.x, G.gps.z, '#c46bff', 9);
      const pp = G.player.vehicle || G.player; dot(pp.x, pp.z, '#fff', 8);
      ctx.restore();
    };
    draw();
    let drag = null;
    cv.onpointerdown = e => { drag = { x: e.clientX, y: e.clientY, cx, cz, moved: false }; };
    cv.onpointermove = e => { if (!drag) return; const r = cv.getBoundingClientRect(); const k = MAP.size / (cv.width * zoom * 2.2) * (cv.width / r.width); const dx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; cx = drag.cx - dx; cz = drag.cz - dy; draw(); };
    cv.onpointerup = e => { if (drag && !drag.moved) { const r = cv.getBoundingClientRect(); const k = MAP.size / (cv.width * zoom * 2.2) * (cv.width / r.width); const wx = cx + (e.clientX - r.left - r.width / 2) * k, wz = cz + (e.clientY - r.top - r.height / 2) * k; G.userWaypoint = { x: wx, z: wz }; if (!G.missions.cur) G.gps = G.userWaypoint; this.notify('Waypoint set'); draw(); } drag = null; };
    cv.onwheel = e => { zoom = clamp(zoom * (e.deltaY > 0 ? 0.85 : 1.18), 0.5, 6); draw(); };
    this.bind({ close: () => this.close(), clear: () => { G.userWaypoint = null; if (!G.missions.cur) G.gps = null; this.close(); } });
  }
  // generic list menu
  menu(title, desc, items, onPick, opts = {}) {
    this.open(`<div class="panel"><h2>${title}</h2><div class="desc">${desc}</div><div class="grid">${items.map((it, i) => `<button class="item ${it.cls || ''}" data-i="${i}">${it.sw ? `<span class="sw" style="background:${it.sw}"></span>` : ''}${it.name}${it.meta ? `<div class="meta">${it.meta}</div>` : ''}${it.price !== undefined ? `<div class="price">${typeof it.price === 'number' ? fmtMoney(it.price) : it.price}</div>` : ''}</button>`).join('')}</div><div class="row"><button class="pbtn ghost" data-a="close">${opts.closeText || 'Leave'}</button></div></div>`, opts.onclose);
    for (const b of this.el.overlay.querySelectorAll('[data-i]')) b.onclick = () => onPick(items[+b.dataset.i], +b.dataset.i);
    this.bind({ close: () => this.close() });
  }
  phone() {
    const owned = G.state.garage;
    this.menu('PHONE', 'Apps', [
      { name: '🚗 Garage delivery', meta: `${owned.length} owned vehicles` }, { name: '🌦 Weather', meta: 'Change the forecast' }, { name: '🕐 Time', meta: 'Skip ahead' }, { name: '📷 Photo mode', meta: 'Hide HUD & capture' }, { name: '🎯 Missions', meta: 'Mission list' }, { name: '📻 Radio', meta: 'Next station' },
    ], (it, i) => {
      if (i === 0) { if (!owned.length) return this.notify('You don\'t own any vehicles yet. Visit Vice Motors.'); this.menu('GARAGE', 'Your vehicle will be delivered nearby.', owned.map(id => ({ name: G.cat[id].name, meta: G.cat[id].cls })), (it2, k) => { G.game.deliverOwned(owned[k]); this.close(); }); }
      if (i === 1) this.menu('WEATHER', '', ['clear', 'cloudy', 'rain', 'storm', 'fog'].map(k => ({ name: k[0].toUpperCase() + k.slice(1) })), (it2, k) => { G.weather.set(['clear', 'cloudy', 'rain', 'storm', 'fog'][k]); this.close(); });
      if (i === 2) this.menu('TIME', '', [6, 9, 12, 16, 18.5, 21, 0].map(h => ({ name: `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}` })), (it2, k) => { G.weather.hour = [6, 9, 12, 16, 18.5, 21, 0][k]; G.weather.envTimer = 0; this.close(); });
      if (i === 3) { this.close(); G.game.photoMode(); }
      if (i === 4) this.missionsPanel();
      if (i === 5) { this.radio(G.audio.nextRadio()); this.close(); }
    });
  }
}
