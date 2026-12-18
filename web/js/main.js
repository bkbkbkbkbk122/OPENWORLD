// Boot sequence, main loop and game-state orchestration.
import * as THREE from 'three';
import { G, WORLD } from './core.js';
import { initEngine, detectQuality, PRESETS } from './engine.js';
import { Collision, makeBlockTexture, makeGroundMaterial, buildGround, groundHeight } from './world.js';
import { generateBuildings } from './buildings.js';
import { buildProps } from './props.js';
import { buildWater, addPools } from './water.js';
import { buildVegetation } from './vegetation.js';
import { Weather } from './weather.js';

const params = new URLSearchParams(location.search);
G.debug = params.has('debug');
const step = async (pct, text) => {
  document.getElementById('loadbar').style.width = pct + '%';
  document.getElementById('loadtext').textContent = text;
  await new Promise(r => setTimeout(r, 0));
};

let modules = {};
async function boot() {
  const E = initEngine(document.getElementById('game'));
  const saved = JSON.parse(localStorage.getItem('ow_settings') || 'null');
  if (saved) Object.assign(G.settings, saved);
  const q = params.get('q') || (G.settings.quality !== 'auto' ? G.settings.quality : detectQuality(E.renderer));
  E.applyQuality(q);
  await step(5, 'Laying out Vice Bay…');
  const world = {
    collision: new Collision(), specials: [], helipads: [], towers: [], lights: [], billboards: [], neon: [], pools: [],
    mansions: [], houses: [], parks: [], plazas: [], fountains: [], climbables: [], ladders: [],
    reserved: new Set(['10,12', '7,12', '12,6', '9,6']),
  };
  G.world = world;
  const blockTex = makeBlockTexture();
  world.groundMat = makeGroundMaterial(blockTex);
  buildGround(G.scene, world.groundMat);
  await step(15, 'Raising skyscrapers…');
  const b = generateBuildings(world);
  G.scene.add(b.group); world.buildingMat = b.mat;
  await step(35, 'Wiring street lights and signals…');
  buildProps(world);
  await step(45, 'Filling the ocean…');
  const water = buildWater(G.scene); world.water = water;
  addPools(G.scene, world.pools, water.poolMat);
  await step(55, 'Growing palms, trees and grass…');
  world.veg = buildVegetation(world, E.preset);
  await step(70, 'Sky and weather…');
  G.weather = new Weather(E);
  // optional gameplay modules (loaded if present)
  await step(75, 'Vehicles, people and traffic…');
  try { modules.game = await import('./game.js'); await modules.game.initGame(step); } catch (e) { console.warn('game module', e); if (G.debug) console.error(e); }
  await step(100, 'Ready');
  // debug camera / screenshot hooks
  window.__ow = {
    G, THREE,
    cam(x, y, z, tx, ty, tz) { G.camera.position.set(x, y, z); G.camera.lookAt(tx, ty, tz); G.focus = new THREE.Vector3(tx, ty, tz); G.freeCam = true; },
    hour(h) { G.weather.hour = h; G.weather.frozen = true; G.weather.envTimer = 0; },
    weather(k) { G.weather.set(k, true); },
    tick(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) frame(dt, true); },
    play() { G.freeCam = false; document.getElementById('mainmenu').classList.add('hidden'); document.getElementById('hud').classList.remove('hidden'); G.paused = false; },
  };
  if (params.has('hour')) __ow.hour(parseFloat(params.get('hour')));
  if (params.has('weather')) __ow.weather(params.get('weather'));
  document.getElementById('loading').classList.add('hidden');
  if (modules.game && modules.game.showMenu && !params.has('nomenu')) modules.game.showMenu();
  E.updateEnv();
  last = performance.now();
  if (!params.has('noloop')) requestAnimationFrame(loop);
}

let last = 0, acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const cap = G.settings.fpsCap || 60;
  const elapsed = now - last;
  if (cap < 60 && elapsed < 1000 / cap - 2) return;
  const dt = Math.min(0.05, elapsed / 1000); last = now;
  frame(dt, false);
}
function frame(dt, forced) {
  G.dt = dt; G.time += dt; G.frame++;
  G.U.uTime.value = G.time;
  if (modules.game && modules.game.update && (!G.paused || forced && !G.freeCam)) modules.game.update(dt);
  else if (modules.game && modules.game.updateIdle) modules.game.updateIdle(dt);
  G.weather.update(dt);
  G.U.uCamPos.value.copy(G.camera.position);
  if (G.world.updateSignals && G.frame % 8 === 0) { const f = G.focus || G.camera.position; G.world.updateSignals(f.x, f.z); }
  G.engine.render();
}
boot().catch(e => { console.error(e); document.getElementById('loadtext').textContent = 'Error: ' + e.message; });
export { frame };
