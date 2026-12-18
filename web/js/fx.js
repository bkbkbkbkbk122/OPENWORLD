// Particle effects: tyre smoke, dust, sparks, explosions, water splashes, muzzle flashes, fountain spray.
import * as THREE from 'three';
import { G } from './core.js';

const MAX = 1400;
export class FX {
  constructor(scene) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 3); this.col = new Float32Array(MAX * 4); this.size = new Float32Array(MAX);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main(){ vC = aCol; vec4 mv = modelViewMatrix*vec4(position,1.); gl_PointSize = aSize * uScale / max(-mv.z, .1); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord-.5; float r = length(d); if (r > .5) discard; float a = smoothstep(.5,.0,r); gl_FragColor = vec4(vC.rgb, vC.a*a); }`,
      transparent: true, depthWrite: false,
    });
    this.addMat = this.mat.clone(); this.addMat.blending = THREE.AdditiveBlending;
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6; scene.add(this.points);
    // a second additive layer for fire/sparks
    const geo2 = new THREE.BufferGeometry();
    this.pos2 = new Float32Array(MAX * 3); this.col2 = new Float32Array(MAX * 4); this.size2 = new Float32Array(MAX);
    geo2.setAttribute('position', new THREE.BufferAttribute(this.pos2, 3).setUsage(THREE.DynamicDrawUsage));
    geo2.setAttribute('aCol', new THREE.BufferAttribute(this.col2, 4).setUsage(THREE.DynamicDrawUsage));
    geo2.setAttribute('aSize', new THREE.BufferAttribute(this.size2, 1).setUsage(THREE.DynamicDrawUsage));
    this.glow = new THREE.Points(geo2, this.addMat); this.glow.frustumCulled = false; this.glow.renderOrder = 7; scene.add(this.glow);
    this.p = []; this.g = [];
    this.flash = new THREE.PointLight(0xffaa55, 0, 30, 2); scene.add(this.flash); this.flashT = 0;
  }
  emit(kind, x, y, z, vx = 0, vy = 0, vz = 0, n = 1) {
    for (let i = 0; i < n; i++) {
      const r = () => Math.random() - 0.5;
      const P = { x: x + r() * 0.3, y: y + r() * 0.2, z: z + r() * 0.3, vx: vx + r() * 1.5, vy: vy + Math.random() * 0.8, vz: vz + r() * 1.5, t: 0 };
      if (kind === 'smoke') Object.assign(P, { life: 1.8, s0: 0.5, s1: 2.3, c: [0.82, 0.82, 0.84], a: 0.2, drag: 1.5, grav: -0.5 });
      else if (kind === 'dust') Object.assign(P, { life: 1.6, s0: 0.5, s1: 2.5, c: [0.62, 0.53, 0.4], a: 0.35, drag: 2, grav: -0.2 });
      else if (kind === 'darksmoke') Object.assign(P, { life: 3.5, s0: 0.8, s1: 4.5, c: [0.12, 0.12, 0.12], a: 0.5, drag: 1, grav: -1.5 });
      else if (kind === 'splash') Object.assign(P, { life: 0.9, s0: 0.25, s1: 0.6, c: [0.85, 0.92, 1.0], a: 0.6, drag: 0.5, grav: 9.8, vy: vy + 2 + Math.random() * 3 });
      else if (kind === 'spray') Object.assign(P, { life: 1.4, s0: 0.12, s1: 0.3, c: [0.8, 0.9, 1.0], a: 0.5, drag: 0.2, grav: 9.8 });
      else if (kind === 'spark') Object.assign(P, { life: 0.5, s0: 0.12, s1: 0.04, c: [1.0, 0.7, 0.25], a: 1, drag: 0.5, grav: 9.8, add: 1, vx: vx + r() * 8, vy: vy + Math.random() * 5, vz: vz + r() * 8 });
      else if (kind === 'fire') Object.assign(P, { life: 0.8, s0: 1.2, s1: 0.3, c: [1.0, 0.45, 0.1], a: 0.9, drag: 1, grav: -3, add: 1 });
      else if (kind === 'muzzle') Object.assign(P, { life: 0.06, s0: 0.5, s1: 0.2, c: [1.0, 0.8, 0.4], a: 1, drag: 0, grav: 0, add: 1, vx: 0, vy: 0, vz: 0 });
      else if (kind === 'hit') Object.assign(P, { life: 0.3, s0: 0.2, s1: 0.5, c: [0.7, 0.68, 0.62], a: 0.6, drag: 2, grav: 2 });
      else if (kind === 'cash') Object.assign(P, { life: 1.2, s0: 0.25, s1: 0.25, c: [0.4, 1.0, 0.5], a: 1, drag: 1, grav: 3, add: 1, vy: 3 + Math.random() * 2 });
      (P.add ? this.g : this.p).push(P);
      if (this.p.length > MAX) this.p.shift(); if (this.g.length > MAX) this.g.shift();
    }
  }
  explosion(x, y, z) {
    this.emit('fire', x, y + 0.5, z, 0, 2, 0, 60); this.emit('darksmoke', x, y + 1, z, 0, 3, 0, 30); this.emit('spark', x, y + 0.5, z, 0, 4, 0, 40);
    this.flash.position.set(x, y + 2, z); this.flash.intensity = 400; this.flashT = 0.6;
    G.audio && G.audio.crash(1); G.audio && G.audio.burst('lowpass', 1, 120, 2.5);
    if (G.engine.grade) G.engine.grade.uniforms.uFlash.value = 0.4;
  }
  muzzle(x, y, z) { this.emit('muzzle', x, y, z); this.flash.position.set(x, y, z); this.flash.intensity = 40; this.flashT = 0.05; }
  update(dt) {
    const step = (arr, pos, col, size, attrGeo) => {
      let n = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        const P = arr[i]; P.t += dt; if (P.t >= P.life) { arr.splice(i, 1); continue; }
        const k = Math.exp(-P.drag * dt); P.vx *= k; P.vz *= k; P.vy = P.vy * k - P.grav * dt;
        P.x += P.vx * dt; P.y += P.vy * dt; P.z += P.vz * dt;
      }
      for (const P of arr) {
        if (n >= MAX) break; const u = P.t / P.life;
        pos[n * 3] = P.x; pos[n * 3 + 1] = P.y; pos[n * 3 + 2] = P.z;
        col[n * 4] = P.c[0]; col[n * 4 + 1] = P.c[1] * (P.add ? (1 - u * 0.6) : 1); col[n * 4 + 2] = P.c[2] * (P.add ? (1 - u) : 1); col[n * 4 + 3] = P.a * (1 - u) * (u < 0.1 && !P.add ? u * 10 : 1);
        size[n] = P.s0 + (P.s1 - P.s0) * u; n++;
      }
      attrGeo.setDrawRange(0, n);
      attrGeo.attributes.position.needsUpdate = attrGeo.attributes.aCol.needsUpdate = attrGeo.attributes.aSize.needsUpdate = true;
    };
    step(this.p, this.pos, this.col, this.size, this.points.geometry);
    step(this.g, this.pos2, this.col2, this.size2, this.glow.geometry);
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.intensity = 0; else this.flash.intensity *= 0.9; }
    this.mat.uniforms.uScale.value = this.addMat.uniforms.uScale.value = G.renderer.domElement.height * 0.6;
  }
}
