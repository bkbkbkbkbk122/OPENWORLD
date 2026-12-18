// Unified input: keyboard + mouse (pointer lock) + touchscreen (stick, look-drag, buttons) + gamepad.
// Touch buttons can be repositioned and resized; the layout is saved per device.
import { G, clamp } from './core.js';

const DEFAULT_LAYOUT = { // right/bottom offsets in px, size multiplier; mode visibility
  shoot:  { r: 28,  b: 28,  s: 1.15, modes: ['foot'] },
  jump:   { r: 120, b: 112, s: 1, modes: ['foot'] },
  sprint: { r: 128, b: 22,  s: 1, modes: ['foot'] },
  act:    { r: 30,  b: 128, s: .9, modes: ['foot'] },
  enter:  { r: 212, b: 22,  s: .9, modes: ['foot'] },
  cam:    { r: 214, b: 104, s: .75, modes: ['car', 'foot'] },
  gas:    { r: 26,  b: 26,  s: 1.35, modes: ['car'] },
  brake:  { r: 136, b: 18,  s: 1.1, modes: ['car'] },
  hbrake: { r: 138, b: 112, s: .9, modes: ['car'] },
  horn:   { r: 292, b: 18,  s: .75, modes: ['car'] },
  steerL: { l: 40,  b: 40,  s: 1.25, modes: ['car-buttons'] },
  steerR: { l: 150, b: 40,  s: 1.25, modes: ['car-buttons'] },
  stick:  { l: 210, b: 26,  s: 1, modes: ['foot', 'car'] },
};
export class Input {
  constructor() {
    this.keys = new Set(); this.pressed = new Set();
    this.move = { x: 0, y: 0 }; this.look = { x: 0, y: 0 };
    this.btn = {}; this.touchMode = false; this.mode = 'foot';
    this.steerMode = localStorage.getItem('ow_steer') || 'stick'; // 'stick' | 'buttons' | 'tilt'
    this.layout = (localStorage.getItem('ow_layout_v') === '2' && JSON.parse(localStorage.getItem('ow_layout') || 'null')) || JSON.parse(JSON.stringify(DEFAULT_LAYOUT)); localStorage.setItem('ow_layout_v', '2');
    for (const k in DEFAULT_LAYOUT) if (!this.layout[k]) this.layout[k] = { ...DEFAULT_LAYOUT[k] };
    this.editing = false; this.tilt = 0;
    this.bindKeyboard(); this.bindTouch(); this.applyLayout();
  }
  bindKeyboard() {
    addEventListener('keydown', e => {
      if (e.repeat) return; const k = e.code; this.keys.add(k); this.pressed.add(k);
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(k)) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    const cv = document.getElementById('game');
    cv.addEventListener('mousedown', e => {
      if (this.touchMode || G.paused) return;
      if (document.pointerLockElement !== cv) { cv.requestPointerLock && cv.requestPointerLock(); return; }
      if (e.button === 0) this.pressed.add('Mouse0'), this.keys.add('Mouse0');
      if (e.button === 2) this.keys.add('Mouse2');
    });
    addEventListener('mouseup', e => { if (e.button === 0) this.keys.delete('Mouse0'); if (e.button === 2) this.keys.delete('Mouse2'); });
    addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('mousemove', e => { if (document.pointerLockElement === cv) { this.look.x += e.movementX * 0.0025; this.look.y += e.movementY * 0.0025; } });
    addEventListener('wheel', e => { this.wheel = (this.wheel || 0) + Math.sign(e.deltaY); });
  }
  bindTouch() {
    const touch = document.getElementById('touch');
    const stick = document.getElementById('stick'), knob = document.getElementById('knob');
    const look = document.getElementById('lookzone');
    let stickId = null, sc = { x: 0, y: 0 }, lookId = null, lp = { x: 0, y: 0 };
    const enableTouch = () => { if (!this.touchMode) { this.touchMode = true; document.body.classList.add('touch'); if (!G.paused) touch.classList.remove('hidden'); this.applyLayout(); } };
    addEventListener('touchstart', enableTouch, { passive: true });
    if (matchMedia('(pointer: coarse)').matches) enableTouch();
    stick.addEventListener('touchstart', e => {
      e.preventDefault(); if (this.editing) return this.startDrag(e, stick);
      const t = e.changedTouches[0]; stickId = t.identifier; const r = stick.getBoundingClientRect(); sc = { x: r.left + r.width / 2, y: r.top + r.height / 2, R: r.width / 2 };
      this.updStick(t.clientX - sc.x, t.clientY - sc.y, sc.R, knob);
    }, { passive: false });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) this.updStick(t.clientX - sc.x, t.clientY - sc.y, sc.R, knob);
        if (t.identifier === lookId) { const s = 0.006 * G.settings.sensitivity; this.look.x += (t.clientX - lp.x) * s; this.look.y += (t.clientY - lp.y) * s; lp = { x: t.clientX, y: t.clientY }; }
      }
    }, { passive: true });
    const end = e => { for (const t of e.changedTouches) { if (t.identifier === stickId) { stickId = null; this.move.x = this.move.y = 0; knob.style.transform = ''; } if (t.identifier === lookId) lookId = null; } };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
    look.addEventListener('touchstart', e => { const t = e.changedTouches[0]; lookId = t.identifier; lp = { x: t.clientX, y: t.clientY }; }, { passive: true });
    for (const b of document.querySelectorAll('.tbtn')) {
      const k = b.dataset.k;
      b.addEventListener('touchstart', e => { e.preventDefault(); if (this.editing) return this.startDrag(e, b); this.btn[k] = true; this.pressed.add('T_' + k); b.classList.add('on'); }, { passive: false });
      const up = e => { e.preventDefault(); this.btn[k] = false; b.classList.remove('on'); };
      b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
    }
    // tilt steering
    addEventListener('deviceorientation', e => { if (e.gamma == null) return; const landscape = Math.abs(window.orientation || (screen.orientation && screen.orientation.angle) || 0) === 90; this.tilt = clamp((landscape ? e.beta : e.gamma) / 28, -1, 1) * ((window.orientation === -90) ? -1 : 1); });
  }
  updStick(dx, dy, R, knob) {
    const l = Math.hypot(dx, dy), m = Math.min(l, R);
    const nx = l > 0 ? dx / l * m : 0, ny = l > 0 ? dy / l * m : 0;
    knob.style.transform = `translate(${nx}px, ${ny}px)`;
    this.move.x = nx / R; this.move.y = -ny / R;
  }
  startDrag(e, el) {
    const t = e.changedTouches[0]; const id = el.dataset.id; const L = this.layout[id];
    const sx = t.clientX, sy = t.clientY, r0 = { ...L };
    const now = performance.now();
    if (this._lastTap && this._lastTap.id === id && now - this._lastTap.t < 300) { L.s = L.s >= 1.5 ? 0.7 : +(L.s + 0.2).toFixed(1); this.applyLayout(); this.saveLayout(); }
    this._lastTap = { id, t: now };
    const mv = ev => { const tt = [...ev.changedTouches].find(x => x.identifier === t.identifier); if (!tt) return;
      if (r0.r !== undefined) L.r = Math.max(0, r0.r - (tt.clientX - sx)); else L.l = Math.max(0, r0.l + (tt.clientX - sx));
      L.b = Math.max(0, r0.b - (tt.clientY - sy)); this.applyLayout(); };
    const up = () => { removeEventListener('touchmove', mv); removeEventListener('touchend', up); this.saveLayout(); };
    addEventListener('touchmove', mv, { passive: true }); addEventListener('touchend', up);
  }
  saveLayout() { localStorage.setItem('ow_layout', JSON.stringify(this.layout)); }
  resetLayout() { this.layout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT)); this.saveLayout(); this.applyLayout(); }
  setEditing(on) { this.editing = on; document.getElementById('touch').classList.toggle('editing', on); this.applyLayout(); }
  setMode(mode) { this.mode = mode; this.applyLayout(); }
  applyLayout() {
    const small = innerHeight < 500 ? 0.8 : 1;
    for (const el of document.querySelectorAll('#touch .tctl')) {
      const id = el.dataset.id, L = this.layout[id]; if (!L) continue;
      const modes = L.modes || [];
      let vis = this.editing || modes.includes(this.mode) || (this.mode === 'car' && this.steerMode === 'buttons' && modes.includes('car-buttons')) || (id === 'enter' && this.mode === 'car');
      if (id === 'stick' && this.mode === 'car' && this.steerMode !== 'stick' && !this.editing) vis = false;
      el.style.display = vis ? '' : 'none';
      const base = id === 'stick' ? 150 : 72; const sz = base * L.s * small;
      el.style.width = el.style.height = sz + 'px';
      el.style.left = L.l !== undefined ? `calc(${L.l * small}px + env(safe-area-inset-left))` : 'auto';
      el.style.right = L.r !== undefined ? `calc(${L.r * small}px + env(safe-area-inset-right))` : 'auto';
      el.style.bottom = (L.b * small) + 'px';
    }
  }
  down(...codes) { return codes.some(c => this.keys.has(c)); }
  hit(...codes) { return codes.some(c => this.pressed.has(c)); }
  // high-level queries
  get sprint() { return this.down('ShiftLeft', 'ShiftRight') || this.btn.sprint || this.padBtn(10); }
  get jump() { return this.hit('Space', 'T_jump') || this.padHit(0); }
  get enter() { return this.hit('KeyF', 'Enter', 'T_enter') || this.padHit(3); }
  get act() { return this.hit('KeyE', 'T_act') || this.padHit(2); }
  get shoot() { return this.down('Mouse0', 'KeyQ') || this.btn.shoot || this.padAxis(7) > 0.5; }
  get aim() { return this.down('Mouse2') || this.padAxis(6) > 0.5; }
  get camHit() { return this.hit('KeyC', 'T_cam') || this.padHit(4); }
  get horn() { return this.down('KeyH') || this.btn.horn || this.padBtn(9); }
  get gas() { return Math.max(this.down('KeyW', 'ArrowUp') ? 1 : 0, this.btn.gas ? 1 : 0, this.touchMode && this.steerMode === 'stick' && !this.btn.gas ? Math.max(0, this.move.y) : 0, this.padAxis(7)); }
  get brake() { return Math.max(this.down('KeyS', 'ArrowDown') ? 1 : 0, this.btn.brake ? 1 : 0, this.touchMode && this.steerMode === 'stick' && !this.btn.gas ? Math.max(0, -this.move.y) : 0, this.padAxis(6)); }
  get handbrake() { return this.down('Space') || this.btn.hbrake || this.padBtn(1); }
  get steer() {
    let s = (this.down('KeyA', 'ArrowLeft') ? -1 : 0) + (this.down('KeyD', 'ArrowRight') ? 1 : 0);
    if (this.touchMode) {
      if (this.steerMode === 'buttons') s += (this.btn.steerL ? -1 : 0) + (this.btn.steerR ? 1 : 0);
      else if (this.steerMode === 'tilt') s += this.tilt;
      else s += this.move.x;
    }
    const p = this.pad(); if (p) s += Math.abs(p.axes[0]) > 0.12 ? p.axes[0] : 0;
    return clamp(s, -1, 1);
  }
  get moveVec() {
    let x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0) + this.move.x;
    let y = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0) + this.move.y;
    const p = this.pad(); if (p) { if (Math.abs(p.axes[0]) > 0.15) x += p.axes[0]; if (Math.abs(p.axes[1]) > 0.15) y -= p.axes[1]; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return { x, y };
  }
  pad() { const ps = navigator.getGamepads ? navigator.getGamepads() : []; return ps && ps[0]; }
  padBtn(i) { const p = this.pad(); return !!(p && p.buttons[i] && p.buttons[i].pressed); }
  padAxis(i) { const p = this.pad(); return p && p.buttons[i] ? p.buttons[i].value : 0; }
  padHit(i) { const now = this.padBtn(i); const was = this._pp && this._pp[i]; (this._pp || (this._pp = {}))[i] = now; return now && !was; }
  consumeLook() {
    const p = this.pad(); if (p) { if (Math.abs(p.axes[2]) > 0.12) this.look.x += p.axes[2] * 0.05; if (Math.abs(p.axes[3]) > 0.12) this.look.y += p.axes[3] * 0.04; }
    const l = { x: this.look.x, y: this.look.y }; this.look.x = this.look.y = 0; return l;
  }
  endFrame() { this.pressed.clear(); this.wheel = 0; }
}
