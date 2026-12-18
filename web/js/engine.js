// Renderer, camera, lights, sky, environment reflections, post-processing and quality presets.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { G } from './core.js';

export const PRESETS = {
  low:    { pixelRatio: 0.75, shadows: false, shadowSize: 0,    bloom: false, physical: false, grass: 5000,  far: 900,  trees: 0.5, post: false, envRes: 64 },
  medium: { pixelRatio: 1.0,  shadows: true,  shadowSize: 1024, bloom: true,  physical: false, grass: 18000, far: 1400, trees: 0.8, post: true,  envRes: 128 },
  high:   { pixelRatio: 1.5,  shadows: true,  shadowSize: 2048, bloom: true,  physical: true,  grass: 36000, far: 2200, trees: 1.0, post: true,  envRes: 256 },
  ultra:  { pixelRatio: 2.0,  shadows: true,  shadowSize: 4096, bloom: true,  physical: true,  grass: 60000, far: 3200, trees: 1.0, post: true,  envRes: 256 },
};

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSpeed: { value: 0 }, uTime: { value: 0 }, uDamage: { value: 0 }, uFlash: { value: 0 }, uWanted: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uSpeed, uTime, uDamage, uFlash, uWanted; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 c = vUv - .5; float r = length(c);
      // speed radial blur + subtle chromatic aberration at the edges
      vec3 col = vec3(0.);
      float blur = uSpeed * 0.035 * smoothstep(.15,.7,r);
      for(int i=0;i<6;i++){ float t = float(i)/5.; vec2 o = c*blur*t; col += texture2D(tDiffuse, vUv - o).rgb; }
      col /= 6.;
      float ca = .0018 * r + uSpeed*.003*r;
      col.r = mix(col.r, texture2D(tDiffuse, vUv + c*ca).r, .7);
      col.b = mix(col.b, texture2D(tDiffuse, vUv - c*ca).b, .7);
      // grade: gentle s-curve, warm highlights, teal shadows, saturation
      float l = dot(col, vec3(.299,.587,.114));
      col = mix(vec3(l), col, 1.12);
      col = mix(col, col*col*(3.-2.*col), .18);
      col += vec3(.012,.0,-.006) * smoothstep(.5,1.,l) + vec3(-.006,.004,.012)*(1.-smoothstep(0.,.35,l));
      // vignette
      col *= mix(1., smoothstep(.95,.25,r), .55);
      // damage red pulse / wanted flash / lightning
      col = mix(col, col*vec3(1.3,.35,.35), uDamage*smoothstep(.2,.8,r));
      col += uFlash;
      col += (h(vUv*uRes + uTime) - .5) * .018; // film grain
      gl_FragColor = vec4(col, 1.);
    }`,
};

export function detectQuality(renderer) {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const mem = navigator.deviceMemory || 4;
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  if (/SwiftShader|llvmpipe|Software/i.test(gpu)) return 'medium';
  if (!mobile) return 'high';
  if (/Adreno \(TM\) (7[3-9]\d|8\d\d)|Mali-G7[1-9]|Mali-G[7-9]\d\d|Immortalis|Xclipse/i.test(gpu) && mem >= 6) return 'high';
  if (mem <= 3 || /Adreno \(TM\) [3-5]\d\d|Mali-[TG][3-5]/i.test(gpu)) return 'low';
  return 'medium';
}

// Clamp extreme HDR highlights (mirror-like sun glints) so the half-float buffer and bloom never overflow.
THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace('gl_FragColor = vec4( outgoingLight,', 'outgoingLight = clamp(outgoingLight, vec3(0.0), vec3(40.0));\ngl_FragColor = vec4( outgoingLight,');

export function initEngine(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  G.renderer = renderer;

  const scene = new THREE.Scene();
  G.scene = scene;
  scene.fog = new THREE.FogExp2(0xbfd4e6, 0.0009);

  const camera = new THREE.PerspectiveCamera(62, 1, 0.2, 3500);
  camera.position.set(0, 30, 60);
  G.camera = camera;

  // Sun + sky light
  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.castShadow = true;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  const sc = sun.shadow.camera; sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110; sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xbfdcff, 0x4a4036, 0.5);
  scene.add(hemi);

  // Skydome (follows camera, always at far plane)
  const sky = new Sky();
  sky.scale.setScalar(2000);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  const su = sky.material.uniforms;
  su.mieCoefficient.value = 0.005; su.mieDirectionalG.value = 0.8; su.rayleigh.value = 1.2;
  su.cloudCoverage.value = 0.35; su.cloudDensity.value = 0.5; su.cloudScale.value = 0.00025; su.cloudSpeed.value = 0.00003;
  scene.add(sky);

  // Environment reflections from a sky-only scene
  const envScene = new THREE.Scene();
  const envSky = new Sky(); envSky.scale.setScalar(100);
  envScene.add(envSky);
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(40, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x404448 }));
  envGround.position.y = -2; envScene.add(envGround);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT = null;

  const E = {
    renderer, scene, camera, sun, hemi, sky, pmrem, envScene, envGround,
    composer: null, bloom: null, grade: null, fxaa: null, preset: null,
    updateEnv() {
      const eu = envSky.material.uniforms;
      for (const k of ['rayleigh','mieCoefficient','mieDirectionalG','sunPosition','cloudCoverage','cloudDensity','cloudScale','cloudElevation','time','mieColor','absorptionScale']) {
        const v = su[k].value; if (v && v.copy) eu[k].value.copy(v); else eu[k].value = v;
      }
      eu.showSunDisc.value = 0;
      const prev = su.showSunDisc.value;
      const old = envRT;
      envRT = pmrem.fromScene(envScene, 0, 0.1, 500, { size: E.preset ? E.preset.envRes : 128 });
      scene.environment = envRT.texture;
      if (old) old.dispose();
      su.showSunDisc.value = prev;
    },
    applyQuality(name) {
      const p = PRESETS[name] || PRESETS.medium;
      G.quality = name; E.preset = p;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixelRatio));
      renderer.shadowMap.enabled = p.shadows;
      sun.castShadow = p.shadows;
      if (p.shadows) { sun.shadow.mapSize.set(p.shadowSize, p.shadowSize); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
      camera.far = p.far + 300; camera.updateProjectionMatrix();
      if (p.post) {
        if (!E.composer) {
          const composer = new EffectComposer(renderer);
          composer.addPass(new RenderPass(scene, camera));
          E.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.55, 0.92);
          composer.addPass(E.bloom);
          composer.addPass(new OutputPass());
          E.grade = new ShaderPass(GradeShader); composer.addPass(E.grade);
          E.fxaa = new ShaderPass(FXAAShader); composer.addPass(E.fxaa);
          E.composer = composer;
        }
        E.bloom.enabled = p.bloom;
      }
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      E.resize();
      scene.traverse(o => { if (o.material && o.material.needsUpdate !== undefined && !o.isSky) o.material.needsUpdate = true; });
      G.events.dispatchEvent({ type: 'quality', preset: p, name });
    },
    resize() {
      const w = window.innerWidth, h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w / h < 1 ? 75 : 62;
      camera.updateProjectionMatrix();
      if (E.composer) {
        const pr = renderer.getPixelRatio();
        E.composer.setPixelRatio(pr);
        E.composer.setSize(w, h);
        E.fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
        E.grade.uniforms.uRes.value.set(w * pr, h * pr);
        E.bloom.resolution.set(w * pr * 0.5, h * pr * 0.5);
      }
    },
    render() {
      sky.position.copy(camera.position);
      if (E.preset && E.preset.post && E.composer) {
        E.grade.uniforms.uTime.value = G.time;
        E.composer.render(G.dt);
      } else renderer.render(scene, camera);
    },
  };
  window.addEventListener('resize', () => E.resize());
  G.engine = E;
  return E;
}
