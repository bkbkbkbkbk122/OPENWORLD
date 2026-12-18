// Day/night cycle and dynamic weather: sun & moon, sky scattering and clouds, fog, rain with
// wet reflective roads and puddles, thunderstorms with lightning, wind that drives all vegetation.
import * as THREE from 'three';
import { G, clamp, lerp, smooth, damp } from './core.js';

export const WEATHERS = {
  clear:  { cloud: 0.18, density: 0.35, fog: 0.00055, rain: 0, wind: 0.2, sunMul: 1.0, label: 'Clear' },
  cloudy: { cloud: 0.7, density: 0.7, fog: 0.0008, rain: 0, wind: 0.4, sunMul: 0.55, label: 'Overcast' },
  rain:   { cloud: 0.92, density: 0.85, fog: 0.0016, rain: 0.7, wind: 0.6, sunMul: 0.3, label: 'Rain' },
  storm:  { cloud: 1.0, density: 1.0, fog: 0.0022, rain: 1.0, wind: 1.0, sunMul: 0.18, label: 'Thunderstorm' },
  fog:    { cloud: 0.6, density: 0.5, fog: 0.0065, rain: 0, wind: 0.08, sunMul: 0.45, label: 'Fog' },
};

export class Weather {
  constructor(engine) {
    this.E = engine;
    this.hour = 17.2;            // start in golden hour
    this.daySpeed = 24 / (24 * 60); // game hours per real second (24 min day)
    this.kind = 'clear'; this.target = 'clear';
    this.cur = { ...WEATHERS.clear };
    this.nextChange = 240 + Math.random() * 240;
    this.lightningT = 0; this.flash = 0; this.nextBolt = 5;
    this.envTimer = 0; this.lastEnvKey = '';
    this.frozen = false;
    this.makeRain();
    // lightning light
    this.bolt = new THREE.DirectionalLight(0xc8d8ff, 0); G.scene.add(this.bolt);
    // headlight-style night fill so the world never goes pitch black
    this.moonColor = new THREE.Color(0.55, 0.65, 1.0);
    this.makeNightSky();
  }
  makeNightSky() {
    const m = new THREE.ShaderMaterial({
      uniforms: { uNight: { value: 0 }, uMoon: { value: new THREE.Vector3(0, 1, 0) }, uTime: G.U.uTime },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */`
        uniform float uNight, uTime; uniform vec3 uMoon; varying vec3 vD;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          vec3 d = normalize(vD); if (uNight < .01) discard;
          float up = clamp(d.y, 0., 1.);
          vec3 col = mix(vec3(.035,.045,.09), vec3(.006,.009,.025), pow(up,.5));
          col += vec3(.06,.03,.05) * (1.-smoothstep(0.,.25,up)); // city light pollution glow
          vec3 c = floor(d*420.); float s = h(c); float tw = .6+.4*sin(uTime*3.+s*40.);
          col += vec3(.9,.95,1.) * step(.9975, s) * tw * smoothstep(.02,.25,up) * 1.6;
          vec3 md = normalize(uMoon + vec3(0.,.25,0.)); float mdot = dot(d, md);
          col += vec3(.9,.93,1.) * smoothstep(.9994,.9997,mdot) * 3.;
          col += vec3(.25,.3,.45) * pow(max(mdot,0.), 60.) * .4;
          gl_FragColor = vec4(col * uNight, uNight);
        }`,
      transparent: true, depthWrite: false, side: THREE.BackSide,
    });
    this.nightSky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), m);
    this.nightSky.frustumCulled = false; this.nightSky.renderOrder = -9;
    G.scene.add(this.nightSky);
  }
  set(kind, instant = false) {
    if (!WEATHERS[kind]) return; this.target = kind;
    if (instant) { this.kind = kind; Object.assign(this.cur, WEATHERS[kind]); G.U.uWet.value = WEATHERS[kind].rain > 0 ? 0.9 : 0; }
  }
  makeRain() {
    const n = 7000;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.012, 0, 0, 0.012, 0, 0, 0.012, 1, 0, -0.012, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const off = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) off[i] = Math.random();
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); geo.instanceCount = n;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: G.U.uTime, uCamPos: G.U.uCamPos, uRain: { value: 0 }, uWindDir: G.U.uWindDir, uWind: G.U.uWind, uAmbient: G.U.uAmbient },
      vertexShader: /* glsl */`
        uniform float uTime, uRain, uWind; uniform vec3 uCamPos; uniform vec2 uWindDir; attribute vec4 aOff; varying float vA;
        void main(){
          float R = 38.; float H = 30.;
          vec3 c = uCamPos;
          float fall = 22.; float y = mod(aOff.y*H - uTime*fall*(0.8+aOff.w*.4) - c.y, H) - H*.35 + c.y;
          vec2 xz = c.xz + mod(aOff.xz*R*2. - c.xz + R, R*2.) - R;
          vec2 slant = uWindDir * uWind * 0.45;
          vec3 p = vec3(xz.x, y, xz.y);
          float len = 0.9 + aOff.w*0.6;
          vec3 base = p + vec3(position.x, 0., 0.);
          // billboard the streak sideways toward camera
          vec3 toC = normalize(cameraPosition - p); vec3 side = normalize(cross(vec3(0.,1.,0.), toC));
          vec3 wp = p + side*position.x*(1.+aOff.z) + vec3(slant.x, 1., slant.y)*position.y*len;
          vA = step(aOff.x, uRain) * (1. - smoothstep(R*.6, R, length(xz - c.xz)));
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.);
        }`,
      fragmentShader: `uniform vec3 uAmbient; varying float vA; void main(){ if (vA < .01) discard; gl_FragColor = vec4(uAmbient*1.6+.15, .32*vA); }`,
      transparent: true, depthWrite: false,
    });
    this.rain = new THREE.Mesh(geo, this.rainMat); this.rain.frustumCulled = false; this.rain.renderOrder = 5;
    G.scene.add(this.rain);
  }
  timeString() { const h = Math.floor(this.hour) % 24, m = Math.floor((this.hour % 1) * 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; }
  update(dt) {
    const E = this.E, U = G.U;
    if (!this.frozen) this.hour = (this.hour + dt * this.daySpeed) % 24;
    // weather scheduling
    if (!this.frozen) {
      this.nextChange -= dt;
      if (this.nextChange <= 0) {
        const r = Math.random();
        this.target = r < 0.45 ? 'clear' : r < 0.65 ? 'cloudy' : r < 0.82 ? 'rain' : r < 0.92 ? 'storm' : 'fog';
        this.nextChange = 200 + Math.random() * 300;
      }
    }
    const T = WEATHERS[this.target], c = this.cur, k = 0.25;
    for (const key of ['cloud', 'density', 'fog', 'rain', 'wind', 'sunMul']) c[key] = damp(c[key], T[key], k, dt);
    this.kind = this.target;
    // wetness builds while raining, dries slowly
    U.uWet.value = clamp(U.uWet.value + (c.rain > 0.1 ? dt * 0.06 * c.rain : -dt * 0.008), 0, 1);
    U.uWind.value = c.wind;
    const wa = G.time * 0.01; U.uWindDir.value.set(Math.cos(wa) * 0.9 + 0.3, Math.sin(wa) * 0.5 + 0.2).normalize();
    // sun position
    const h = this.hour;
    const dayT = (h - 6) / 12; // 0 sunrise .. 1 sunset
    const elev = Math.sin(dayT * Math.PI) * 1.15 - 0.08; // radians-ish
    const az = Math.PI * (0.15 + dayT * 0.7);
    const sunDir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), -Math.sin(az) * Math.cos(elev) * 0.6 + 0.35).normalize();
    // keep sunsets over the ocean-side horizon hugging west/east axis
    sunDir.x = Math.cos(dayT * Math.PI) * Math.cos(elev); sunDir.z = 0.35 * Math.cos(elev); sunDir.y = Math.sin(elev); sunDir.normalize();
    const sunUp = smooth(-0.12, 0.12, sunDir.y);
    U.uNight.value = 1 - smooth(-0.18, 0.06, sunDir.y);
    const su = E.sky.material.uniforms;
    su.sunPosition.value.copy(sunDir);
    su.cloudCoverage.value = c.cloud; su.cloudDensity.value = c.density;
    su.rayleigh.value = lerp(1.6, 1.9, 1 - smooth(0, 0.35, sunDir.y)) * lerp(1, 0.4, c.cloud > 0.8 ? (c.cloud - 0.8) * 5 : 0);
    su.mieCoefficient.value = lerp(0.0025, 0.02, c.cloud * 0.6 + (1 - sunUp) * 0.3);
    su.time.value = G.time;
    // sun / moon light
    const sun = E.sun;
    const lowSun = 1 - smooth(0.0, 0.45, sunDir.y);
    const sunCol = new THREE.Color(1, 0.96, 0.9).lerp(new THREE.Color(1, 0.55, 0.28), lowSun);
    const night = U.uNight.value;
    let lightDir = sunDir.clone();
    if (sunDir.y < 0.02) lightDir.set(-sunDir.x * 0.6 + 0.2, Math.max(0.35, -sunDir.y), 0.4).normalize(); // moon
    sun.color.copy(sunCol).lerp(this.moonColor, night);
    sun.intensity = lerp(lerp(0, 5.2, sunUp) * c.sunMul, 0.35, night);
    U.uSunDir.value.copy(lightDir);
    U.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity / 5.2 * 1.2 * E.renderer.toneMappingExposure);
    E.hemi.intensity = lerp(0.25, 0.1, night) * lerp(1, 1.8, c.cloud);
    E.hemi.color.setRGB(0.7, 0.8, 1).lerp(new THREE.Color(0.25, 0.32, 0.55), night);
    G.scene.environmentIntensity = lerp(0.2, 0.1, night) * lerp(1, 1.4, c.cloud) * lerp(1, 0.75, lowSun);
    U.uAmbient.value.copy(E.hemi.color).multiplyScalar(E.hemi.intensity + G.scene.environmentIntensity * 0.4);
    // fog colour follows the horizon
    const fogDay = new THREE.Color(0.72, 0.8, 0.88).lerp(new THREE.Color(0.62, 0.64, 0.68), c.cloud);
    const fogSunset = new THREE.Color(0.95, 0.62, 0.45);
    const fogNight = new THREE.Color(0.04, 0.05, 0.09);
    const fc = fogDay.clone().lerp(fogSunset, lowSun * sunUp * (1 - c.cloud * 0.7)).lerp(fogNight, night);
    G.scene.fog.color.copy(fc);
    G.scene.fog.density = c.fog;
    E.renderer.toneMappingExposure = lerp(lerp(0.5, 0.75, lowSun), 1.25, night) * lerp(1, 1.5, c.cloud * (1 - night));
    // rain + lightning
    this.rainMat.uniforms.uRain.value = c.rain;
    this.rain.visible = c.rain > 0.02;
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.target === 'storm' && c.rain > 0.6) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) { this.flash = 1; this.nextBolt = 4 + Math.random() * 12; G.audio && G.audio.thunder(0.5 + Math.random() * 2.5); }
    }
    const fl = this.flash > 0 ? this.flash * (0.6 + 0.4 * Math.sin(G.time * 60)) : 0;
    this.bolt.intensity = fl * 6; this.bolt.position.set(Math.random() - .5, 1, Math.random() - .5);
    U.uLightning.value = fl;
    if (E.grade) E.grade.uniforms.uFlash.value = fl * 0.25;
    // street furniture emissives
    const w = G.world;
    if (w) {
      if (w.lampHeadMat) w.lampHeadMat.emissiveIntensity = night * 6;
      if (w.neonMats) for (const m of w.neonMats) m.emissiveIntensity = 0.5 + night * 4.5 * (0.9 + 0.1 * Math.sin(G.time * 13 + m.id));
      if (w.adMats) for (const m of w.adMats) m.emissiveIntensity = 0.2 + night * 1.6;
    }
    if (E.bloom) { E.bloom.enabled = E.preset.bloom && night > 0.08; E.bloom.strength = 0.42 * smooth(0.08, 0.6, night); E.bloom.threshold = 1.6; E.bloom.radius = 0.45; }
    this.nightSky.material.uniforms.uNight.value = night; this.nightSky.material.uniforms.uMoon.value.copy(sunDir).negate(); this.nightSky.position.copy(G.camera.position);
    // re-bake reflections when the sky changed enough
    this.envTimer -= dt;
    const key = Math.round(sunDir.y * 30) + ':' + Math.round(sunDir.x * 10) + ':' + Math.round(c.cloud * 8);
    if (this.envTimer <= 0 && key !== this.lastEnvKey) { this.envTimer = 1.5; this.lastEnvKey = key; E.updateEnv(); }
    // shadow camera follows the camera target
    const tgt = G.focus || G.camera.position;
    sun.position.set(tgt.x + lightDir.x * 300, tgt.y + lightDir.y * 300, tgt.z + lightDir.z * 300);
    sun.target.position.set(tgt.x, tgt.y, tgt.z);
    // stabilise shadows by snapping to texel grid
    sun.castShadow = E.preset.shadows && sun.intensity > 0.3;
  }
}
