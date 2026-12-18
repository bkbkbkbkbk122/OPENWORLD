// Ocean and swimming pools: physically based reflective water with animated wave normals,
// shoreline foam, depth tint and rain ripples.
import * as THREE from 'three';
import { G, WORLD, GLSL_COMMON } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const WATER_GLSL = /* glsl */`
${GLSL_COMMON}
uniform float uTime, uWet, uWind, uNight;
varying vec3 vWP;
vec3 waveN(vec2 p, float t, float amp){
  vec2 g = vec2(0.);
  // directional swell + chop, analytic derivatives
  vec2 d1 = normalize(vec2(-1.,.25)), d2 = normalize(vec2(-.6,-.8)), d3 = normalize(vec2(-.9,.6)), d4 = normalize(vec2(.3,1.));
  g += d1 * cos(dot(d1,p)*0.09 + t*0.9) * 0.09 * 1.0;
  g += d2 * cos(dot(d2,p)*0.21 + t*1.5) * 0.21 * 0.35;
  g += d3 * cos(dot(d3,p)*0.53 + t*2.3) * 0.53 * 0.12;
  g += d4 * cos(dot(d4,p)*1.31 + t*3.4) * 1.31 * 0.04;
  vec2 q = p*0.9 + vec2(t*.3, t*.2);
  g += (vec2(vn(q), vn(q+17.3)) - .5) * .35;
  g += (vec2(vn(p*3.1 - t*.7), vn(p*3.1+9.1 + t*.5)) - .5) * .18;
  return normalize(vec3(-g.x*amp, 1., -g.y*amp));
}
`;

export function makeWaterMaterial(opts = {}) {
  const pool = !!opts.pool;
  const mat = new THREE.MeshPhysicalMaterial({
    color: pool ? 0x3fd0e6 : 0x0b3a4a, roughness: 0.03, metalness: 0.0, transparent: true, opacity: 1,
    ior: 1.333, reflectivity: 0.6, specularIntensity: 1, clearcoat: 0,
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = G.U.uTime; sh.uniforms.uWet = G.U.uWet; sh.uniforms.uWind = G.U.uWind; sh.uniforms.uNight = G.U.uNight;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix*vec4(position,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + WATER_GLSL + '\nfloat wFoam; float wDepth;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        ${pool ? `wDepth = 1.; wFoam = 0.;
        vec2 tq = vWP.xz*2.; vec2 tg = abs(fract(tq)-.5);
        float caust = pow(vn(vWP.xz*1.7 + uTime*.6)*vn(vWP.xz*2.3 - uTime*.5), 1.5)*2.;
        diffuseColor.rgb = mix(vec3(.25,.75,.85), vec3(.1,.5,.7), smoothstep(.45,.5,max(tg.x,tg.y))*.3) + caust*.25;
        diffuseColor.a = .85;` : `
        // depth from the beach slope (sea floor rises toward x≈1010) and island
        float shore = clamp((vWP.x - 1010.) / 140., 0., 1.);
        float di = length(vWP.xz - vec2(1560.,-120.)); float isl = clamp((di - 250.)/110., 0., 1.);
        wDepth = vWP.z > 300. && vWP.x < 1100. ? 1. : min(shore, isl);
        vec3 deep = vec3(.01,.06,.09), mid = vec3(.02,.2,.24), shallow = vec3(.15,.45,.42);
        vec3 wc = mix(shallow, mid, smoothstep(0., .25, wDepth)); wc = mix(wc, deep, smoothstep(.25,1.,wDepth));
        float fz = vn(vWP.xz*.35 + uTime*vec2(.2,.1)) * vn(vWP.xz*1.4 - uTime*.3);
        float edge = 1. - smoothstep(0., .05, wDepth);
        float bands = smoothstep(.5,.9, sin(wDepth*120. - uTime*1.7)*.5+.5) * (1.-smoothstep(.02,.12,wDepth));
        wFoam = clamp(edge*.9 + bands*.7 + smoothstep(.6,.8,fz)*.12*uWind, 0., 1.) * (.6+.4*fz);
        diffuseColor.rgb = mix(wc, vec3(.95), wFoam);
        diffuseColor.a = mix(.55, 1., smoothstep(0., .08, wDepth)) ;
        diffuseColor.a = max(diffuseColor.a, wFoam);`}
      `)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${pool ? '.02' : 'mix(.035, .5, wFoam) + uWet*.04'};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 wn = waveN(vWP.xz, uTime, ${pool ? '.08' : '(.55 + uWind*.9)'});
        if (uWet > .1) { vec2 rq = vWP.xz*1.5; vec2 ci = floor(rq); vec2 cf = fract(rq)-.5; float ph = fract(uTime*1.7+h21(ci));
          float rr = length(cf); float ring = sin((rr-ph*.5)*45.)*smoothstep(.5,.0,ph)*smoothstep(.25,.0,abs(rr-ph*.5)); wn.xz += cf*ring*uWet*.8; wn = normalize(wn); }
        normal = normalize((viewMatrix*vec4(wn,0.)).xyz);`);
  };
  return mat;
}

export function buildWater(scene) {
  const geo = new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2);
  const ocean = new THREE.Mesh(geo, makeWaterMaterial());
  ocean.position.set(WORLD.MAX + 4000, WORLD.SEA, 0);
  ocean.renderOrder = 2; ocean.name = 'ocean';
  ocean.receiveShadow = false;
  scene.add(ocean);
  return { ocean, poolMat: makeWaterMaterial({ pool: true }) };
}

export function addPools(scene, pools, poolMat) {
  // all rims in one mesh, all water surfaces in another: 2 draw calls for every pool in the city
  const tile = new THREE.MeshStandardMaterial({ color: 0xe8f4f6, roughness: 0.4 });
  const rims = [], waters = [];
  for (const p of pools) {
    const r = p.round ? new THREE.CylinderGeometry(p.w / 2 + 0.6, p.w / 2 + 0.6, 0.35, 32) : new THREE.BoxGeometry(p.w + 1.2, 0.35, p.d + 1.2);
    r.translate(p.x, p.y + 0.17, p.z); rims.push(r.index ? r.toNonIndexed() : r);
    const w = p.round ? new THREE.CircleGeometry(p.w / 2, 32).rotateX(-Math.PI / 2) : new THREE.PlaneGeometry(p.w, p.d).rotateX(-Math.PI / 2);
    w.translate(p.x, p.y + 0.36, p.z); waters.push(w.index ? w.toNonIndexed() : w);
  }
  const g = new THREE.Group();
  if (rims.length) { const rm = new THREE.Mesh(mergeGeometries(rims), tile); rm.receiveShadow = true; g.add(rm); const wm = new THREE.Mesh(mergeGeometries(waters), poolMat); g.add(wm); }
  scene.add(g);
  return g;
}
