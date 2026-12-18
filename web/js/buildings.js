// Procedural buildings: towers with setbacks, hotels, apartments, houses, warehouses.
// All buildings in a chunk are merged into one mesh; facades are drawn by a shader from world position,
// so windows, mullions, brick and night lighting cost no textures.
import * as THREE from 'three';
import { G, WORLD, rng, pick, GLSL_COMMON } from './core.js';
import { T, blockType, HALF_ROAD } from './world.js';

const { N, CELL, ORIGIN, CURB } = WORLD;
export const STYLE = { GLASS: 0, OFFICE: 1, BRICK: 2, STUCCO: 3, METAL: 4, DECO: 5, DARKGLASS: 6, CONTAINER: 7, ROOF: 8, PLAIN: 9, LIT: 10 };

const PAL = {
  glass: [[0.32, 0.48, 0.62], [0.28, 0.55, 0.58], [0.55, 0.6, 0.66], [0.62, 0.52, 0.36], [0.22, 0.32, 0.45], [0.4, 0.55, 0.7]],
  concrete: [[0.72, 0.7, 0.66], [0.6, 0.6, 0.6], [0.78, 0.74, 0.66], [0.5, 0.52, 0.55], [0.82, 0.8, 0.76]],
  brick: [[0.55, 0.27, 0.19], [0.62, 0.36, 0.25], [0.45, 0.24, 0.2], [0.68, 0.52, 0.38], [0.5, 0.42, 0.36]],
  pastel: [[0.96, 0.78, 0.8], [0.72, 0.9, 0.88], [0.98, 0.92, 0.72], [0.8, 0.85, 0.98], [0.98, 0.98, 0.95], [0.98, 0.84, 0.7], [0.86, 0.96, 0.8]],
  stucco: [[0.93, 0.9, 0.84], [0.9, 0.86, 0.76], [0.84, 0.88, 0.9], [0.95, 0.93, 0.9], [0.86, 0.8, 0.72], [0.8, 0.86, 0.78]],
  metal: [[0.55, 0.58, 0.6], [0.42, 0.5, 0.56], [0.6, 0.55, 0.48], [0.48, 0.52, 0.46]],
  roof: [[0.55, 0.25, 0.18], [0.3, 0.3, 0.33], [0.42, 0.32, 0.26], [0.2, 0.22, 0.26]],
  container: [[0.7, 0.2, 0.15], [0.15, 0.35, 0.6], [0.2, 0.5, 0.3], [0.8, 0.6, 0.15], [0.6, 0.6, 0.62], [0.85, 0.4, 0.1]],
};

// ---------------------------------------------------------------- geometry writer
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.b = []; this.s = []; this.idx = []; this.v = 0; }
  quad(a, b, c, d, nx, ny, nz, col, bld, sty) {
    for (const q of [a, b, c, d]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.b.push(bld[0], bld[1], bld[2], bld[3]); this.s.push(sty[0], sty[1], sty[2]); }
    const v = this.v; this.idx.push(v, v + 1, v + 2, v, v + 2, v + 3); this.v += 4;
  }
  // axis-aligned box (no bottom), cx/cz centre, y0..y1
  box(cx, cz, w, d, y0, y1, col, style, seed, floorH = 3.6, noTop = false) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const bld = [cx, cz, w, d], sty = [style, seed, floorH];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, col, bld, sty);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1, col, bld, sty);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0, col, bld, sty);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, col, bld, sty);
    if (!noTop) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0, col, bld, sty);
  }
  // gable roof along x (ridge parallel to x) or z
  gable(cx, cz, w, d, y0, rh, col, alongX, seed) {
    const bld = [cx, cz, w, d], sty = [STYLE.ROOF, seed, 1];
    const x0 = cx - w / 2 - 0.4, x1 = cx + w / 2 + 0.4, z0 = cz - d / 2 - 0.4, z1 = cz + d / 2 + 0.4, y1 = y0 + rh;
    if (alongX) {
      const s = Math.hypot(rh, d / 2); const ny = (d / 2) / s, nz = rh / s;
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, cz], [x0, y1, cz], 0, ny, nz, col, bld, sty);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, cz], [x1, y1, cz], 0, ny, -nz, col, bld, sty);
      const wc = [col[0] * 0 + 0.9, 0.88, 0.84];
      this.quad([x1 - .4, y0, z1 - .4], [x1 - .4, y0, z0 + .4], [x1 - .4, y1, cz], [x1 - .4, y1, cz], 1, 0, 0, wc, bld, [STYLE.PLAIN, seed, 1]);
      this.quad([x0 + .4, y0, z0 + .4], [x0 + .4, y0, z1 - .4], [x0 + .4, y1, cz], [x0 + .4, y1, cz], -1, 0, 0, wc, bld, [STYLE.PLAIN, seed, 1]);
    } else {
      const s = Math.hypot(rh, w / 2); const ny = (w / 2) / s, nx = rh / s;
      this.quad([x1, y0, z1], [x1, y0, z0], [cx, y1, z0], [cx, y1, z1], nx, ny, 0, col, bld, sty);
      this.quad([x0, y0, z0], [x0, y0, z1], [cx, y1, z1], [cx, y1, z0], -nx, ny, 0, col, bld, sty);
      const wc = [0.9, 0.88, 0.84];
      this.quad([x0 + .4, y0, z1 - .4], [x1 - .4, y0, z1 - .4], [cx, y1, z1 - .4], [cx, y1, z1 - .4], 0, 0, 1, wc, bld, [STYLE.PLAIN, seed, 1]);
      this.quad([x1 - .4, y0, z0 + .4], [x0 + .4, y0, z0 + .4], [cx, y1, z0 + .4], [cx, y1, z0 + .4], 0, 0, -1, wc, bld, [STYLE.PLAIN, seed, 1]);
    }
  }
  cyl(cx, cz, r, y0, y1, col, style, seed, seg = 12) {
    const bld = [cx, cz, r * 2, r * 2], sty = [style, seed, 3.6];
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
      const p0 = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r], p1 = [cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], Math.cos(am), 0, Math.sin(am), col, bld, sty);
      this.quad([cx, y1, cz], [cx, y1, cz], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], 0, 1, 0, col, bld, sty);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aBld', new THREE.Float32BufferAttribute(this.b, 4));
    g.setAttribute('aSty', new THREE.Float32BufferAttribute(this.s, 3));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// ---------------------------------------------------------------- facade shader
const FACADE_GLSL = /* glsl */`
${GLSL_COMMON}
uniform float uNight, uWet, uTime;
varying vec3 vWP; varying vec3 vWN; varying vec4 vBld; varying vec3 vSty;
vec3 fEmis; float fRough; float fMetal;
vec3 facade(vec3 tint0){
  vec3 tint = tint0 * 0.55;
  vec3 p = vWP; vec3 n = normalize(vWN);
  float style = floor(vSty.x+.5), seed = vSty.y, fh = vSty.z;
  fEmis = vec3(0.); fRough = .8; fMetal = 0.;
  float dist = length(cameraPosition - p);
  float lod = smoothstep(120., 500., dist);
  if (style == 9.) { fRough = .7; return tint; }
  if (style == 10.) { fRough = .5; fEmis = tint * (1.2 + uNight*2.5); return tint*.3; }
  if (style == 8.) { // roof tiles / shingles
    float rows = fract(p.y*3.2 + (n.x+n.z)*0.); float sh = smoothstep(.0,.15,rows)*.25+.75;
    fRough = .8; return tint * sh * (.85 + .3*h21(floor(vec2(p.x+p.z, p.y*3.2))));
  }
  if (n.y > .5) { // roofs
    fRough = .9; float nn = fbm3(p.xz*.6);
    return mix(vec3(.17,.17,.18), vec3(.26,.25,.24), nn) * (style==7. ? tint*2. : vec3(1.));
  }
  if (n.y < -.5) return tint*.3;
  bool ax = abs(n.x) > abs(n.z);
  float u = ax ? p.z - vBld.y : p.x - vBld.x;
  float W = ax ? vBld.w : vBld.z;
  float face = ax ? sign(n.x) : 2.*sign(n.z);
  float y = p.y - ${CURB.toFixed(2)};
  float ao = mix(.55, 1., smoothstep(0., 3.5, y));
  if (style == 7.) { // shipping container ribs
    float rib = sin(u*25.); fRough = .6; fMetal = .4; return tint*(.85+.15*rib)*ao;
  }
  float spacing = style==0.||style==6. ? 1.6 : style==1. ? 2.2 : style==2. ? 3.2 : style==3. ? 3.8 : style==5. ? 2.6 : 5.;
  float ncol = max(1., floor(W/spacing)); float cw = W/ncol;
  float cu = (u + W*.5)/cw; float ci = floor(cu); float fx = fract(cu);
  float fy = floor(y/fh); float ry = fract(y/fh);
  float cellH = h21(vec2(ci + face*37. + seed*13.1, fy + seed*7.3));
  bool ground = y < 4.6 && style != 4. && style != 7.;
  float win = 0.; vec3 wall = tint; float frameDark = 0.;
  if (ground) { // storefront: big glass panes, dark frame, sign band
    float gx = fract((u+W*.5)/4.); win = step(.04,gx)*step(gx,.96)*step(.06,y/4.6)*step(y/4.6,.72);
    wall = y > 3.3 ? tint*.55 : vec3(.12,.12,.13);
    float shopLit = h21(vec2(floor((u+W*.5)/4.)+seed, face));
    if (win > 0.) { fRough = .05; fMetal = .1; float shelf = step(.5, fract(y*1.6))*step(y,2.6)*.5; fEmis = vec3(1.,.82,.58)*(.035 + uNight*1.1)*(shopLit>.25?1.:.08)*(1.-shelf*.6); return vec3(.02,.022,.025); }
    fRough = .6; return wall*ao;
  }
  if (style == 0. || style == 6.) { // curtain wall glass
    float mull = step(fx,.035)+step(.965,fx); float slab = step(ry,.1);
    if (mull + slab > 0.) { fRough=.4; fMetal=.8; return (style==6.?vec3(.05):vec3(.25,.27,.3))*ao; }
    // panel waviness so reflections break up like real glass
    fRough = .04 + .06*cellH; fMetal = .95;
    float lit = step(cellH, mix(.0, .32, uNight));
    vec3 interior = mix(vec3(1.,.7,.42), vec3(.7,.82,1.), step(.65,h21(vec2(ci,fy*3.+seed))));
    fEmis = lit*interior*(.35+.9*h21(vec2(fy,ci)))*(.6+.4*ry);
    if (style == 6. && uNight > .05) fEmis += vec3(.3,.7,1.)*step(fx,.04)*uNight*1.6*step(.5,fract(seed*3.7));
    return tint*(style==6.?.35:.75)*(1.-lit*.6);
  }
  if (style == 1.) { // office ribbon windows
    win = step(.32,ry)*step(ry,.9)*step(.015,fx)*step(fx,.985);
  } else if (style == 2.) { // brick with punched windows
    win = step(.22,fx)*step(fx,.78)*step(.28,ry)*step(ry,.82);
    vec2 bq = vec2(u*4.2 + floor(y*13.)*.5, y*13.); vec2 bg = abs(fract(bq)-.5);
    float mortar = max(smoothstep(.42,.5,bg.y), smoothstep(.45,.5,bg.x)) * (1.-lod);
    wall = mix(tint*(.85+.3*h21(floor(bq))), vec3(.6,.58,.55), mortar*.7);
    frameDark = step(.18,fx)*step(fx,.82)*step(.24,ry)*step(ry,.86)*(1.-win);
  } else if (style == 3.) { // stucco
    win = step(.3,fx)*step(fx,.7)*step(.3,ry)*step(ry,.78);
    frameDark = step(.27,fx)*step(fx,.73)*step(.27,ry)*step(ry,.81)*(1.-win);
    wall = tint*(.92+.1*fbm3(p.xy*.5+p.zy*.5));
  } else if (style == 5.) { // art deco hotel
    float grp = mod(ci, 4.);
    win = (grp == 3. ? 0. : 1.)*step(.12,fx)*step(fx,.88)*step(.25,ry)*step(ry,.85);
    wall = grp == 3. ? tint*1.06 : tint;
    float band = step(.0,ry)*step(ry,.12); wall = mix(wall, vec3(.95), band*.6);
    frameDark = 0.;
  } else if (style == 4.) { // corrugated warehouse
    float rib = sin(u*16.); wall = tint*(.82+.18*rib); fMetal = .5; fRough = .5;
    win = step(y, 999.)*step(fh*2.2, y)*step(y, fh*2.2+1.2)*step(.1,fract(cu))*step(fract(cu),.9);
  }
  if (win > .5) {
    float lit = step(cellH, mix(.0, .38, uNight));
    vec3 interior = mix(vec3(1.,.68,.38), vec3(.72,.85,1.), step(.72,h21(vec2(ci*1.3,fy+seed))));
    float curtain = step(.6, h21(vec2(ci+seed, fy*1.7)));
    fEmis = lit*interior*(.35+.9*h21(vec2(fy,ci+3.)))*(.55+.45*ry)*(curtain>0.?.6:1.);
    fRough = .06; fMetal = .2;
    return mix(vec3(.04,.05,.06), vec3(.25,.22,.18), curtain*.3)*ao;
  }
  if (frameDark > .5) { fRough = .5; return vec3(.85)*ao; }
  wall *= mix(1., .72, uWet);
  fRough = mix(fRough, .45, uWet*.6);
  return wall*ao;
}
`;

export function makeBuildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = G.U.uNight; sh.uniforms.uWet = G.U.uWet; sh.uniforms.uTime = G.U.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aBld; attribute vec3 aSty; varying vec3 vWP; varying vec3 vWN; varying vec4 vBld; varying vec3 vSty;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix*vec4(position,1.)).xyz; vWN = normalize(mat3(modelMatrix)*normal); vBld = aBld; vSty = aSty;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FACADE_GLSL)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = facade(vec3(vColor.r, vColor.g, vColor.b));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fEmis;');
  };
  return mat;
}

// ---------------------------------------------------------------- city generation
export function generateBuildings(world) {
  const CH = 3; // blocks per chunk side
  const chunks = new Map();
  const getB = (i, j) => { const k = Math.floor(i / CH) + ',' + Math.floor(j / CH); let b = chunks.get(k); if (!b) chunks.set(k, b = new Builder()); return b; };
  const col = world.collision;
  const specials = world.specials; // places of interest filled for gameplay (shops, elevators...)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const t = blockType(i, j);
    if (world.reserved && world.reserved.has(i + ',' + j)) continue;
    const r = rng(i * 7919 + j * 104729 + 17);
    const bx0 = ORIGIN + i * CELL + HALF_ROAD + WORLD.WALK, bz0 = ORIGIN + j * CELL + HALF_ROAD + WORLD.WALK;
    const L = CELL - WORLD.ROAD - WORLD.WALK * 2; // 76m lot
    const B = getB(i, j);
    const y0 = CURB;
    const addBox = (cx, cz, w, d, h, color, style, seed, fh, solidTo = null) => {
      B.box(cx, cz, w, d, y0, y0 + h, color, style, seed, fh);
      col.add(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, y0 + (solidTo ?? h));
    };
    if (t === T.DOWNTOWN) {
      // 1-4 towers with setbacks and crowns
      const layout = r() < 0.4 ? 1 : r() < 0.7 ? 2 : 4;
      const spots = layout === 1 ? [[0.5, 0.5, 0.72]] : layout === 2 ? (r() < .5 ? [[0.27, 0.5, 0.44], [0.75, 0.5, 0.42]] : [[0.5, 0.27, 0.44], [0.5, 0.75, 0.42]]) : [[0.27, 0.27, 0.4], [0.74, 0.27, 0.4], [0.27, 0.74, 0.4], [0.74, 0.74, 0.4]];
      const centrality = 1 - Math.max(Math.abs(i - 8.5), Math.abs(j - 8.5)) / 3;
      spots.forEach((s, k) => {
        const seed = r();
        const fp = L * s[2] * (0.85 + r() * 0.15);
        const w = fp * (0.8 + r() * 0.2), d = fp * (0.8 + r() * 0.2);
        const h = (60 + r() * 120 + centrality * 140) * (layout === 4 ? 0.6 : 1);
        const style = pick(r, [0, 0, 6, 1, 0, 6, 5]);
        const color = style === 1 ? pick(r, PAL.concrete) : style === 5 ? pick(r, PAL.pastel) : pick(r, PAL.glass);
        const cx = bx0 + L * s[0], cz = bz0 + L * s[1];
        let cur = 0, cw = w, cd = d, segs = 1 + Math.floor(r() * 3);
        const round = r() < 0.15 && style !== 1;
        for (let sgi = 0; sgi < segs; sgi++) {
          const sh = sgi === segs - 1 ? h - cur : (h - cur) * (0.45 + r() * 0.2);
          if (round) B.cyl(cx, cz, Math.min(cw, cd) / 2, y0 + cur, y0 + cur + sh, color, style, seed, 20);
          else B.box(cx, cz, cw, cd, y0 + cur, y0 + cur + sh, color, style, seed + sgi * 0.11, 3.8);
          if (sgi === 0) col.add(cx - cw / 2, cz - cd / 2, cx + cw / 2, cz + cd / 2, y0 + cur + sh);
          else col.add(cx - cw / 2, cz - cd / 2, cx + cw / 2, cz + cd / 2, y0 + cur + sh, 'b', y0 + cur - 0.5);
          cur += sh; cw *= 0.78; cd *= 0.78;
        }
        // podium
        if (layout <= 2 && r() < 0.7) { const pw = Math.min(L * 0.95, w * 1.35), pd = Math.min(L * 0.95, d * 1.35); B.box(cx, cz, pw, pd, y0, y0 + 9, pick(r, PAL.concrete), STYLE.OFFICE, seed + .5, 4.5); col.add(cx - pw / 2, cz - pd / 2, cx + pw / 2, cz + pd / 2, y0 + 9); }
        // crown + rooftop gear
        const top = y0 + cur;
        if (r() < 0.5) { B.box(cx, cz, cw * 1.05, cd * 1.05, top, top + 4, [0.15, 0.15, 0.17], STYLE.PLAIN, seed); }
        if (r() < 0.35) { B.box(cx, cz, 0.6, 0.6, top, top + 25 + r() * 30, [0.7, 0.7, 0.72], STYLE.PLAIN, seed); B.box(cx, cz, 0.9, 0.9, top + 24, top + 25, [1, 0.1, 0.1], STYLE.LIT, seed); }
        const hasHeli = !round && r() < 0.45 && cw > 14;
        if (hasHeli) world.helipads.push({ x: cx, y: top, z: cz, s: Math.min(cw, cd) * 0.8 });
        else for (let a = 0; a < 4; a++) B.box(cx + (r() - .5) * cw * .6, cz + (r() - .5) * cd * .6, 2 + r() * 3, 2 + r() * 3, top, top + 1.5 + r() * 2, [0.55, 0.56, 0.58], STYLE.PLAIN, seed);
        world.towers.push({ x: cx, z: cz, w, d, top, h, base: { w, d } });
        if (!round) world.lights.push([cx, top + 2, cz]);
      });
    } else if (t === T.MIDTOWN || t === T.POOR) {
      const poor = t === T.POOR;
      // perimeter buildings around a courtyard / parking
      const n = poor ? 3 : 2 + Math.floor(r() * 2);
      const side = L / n;
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        if (a > 0 && a < n - 1 && b > 0 && b < n - 1) continue;
        if (r() < 0.12) continue; // lot gap
        const seed = r();
        const w = side * (0.82 + r() * 0.15), d = side * (0.82 + r() * 0.15);
        const style = poor ? pick(r, [2, 2, 3, 3]) : pick(r, [1, 2, 1, 5, 0, 3]);
        const h = poor ? 7 + Math.floor(r() * 4) * 3.4 : 14 + r() * 50;
        const color = style === 2 ? pick(r, PAL.brick) : style === 1 ? pick(r, PAL.concrete) : style === 5 ? pick(r, PAL.pastel) : style === 0 ? pick(r, PAL.glass) : pick(r, PAL.stucco);
        const cx = bx0 + side * (a + 0.5), cz = bz0 + side * (b + 0.5);
        addBox(cx, cz, w, d, h, color, style, seed, style === 2 ? 3.4 : 3.6);
        const top = y0 + h;
        if (h < 45 && r() < 0.35) world.climbables.push({ cx, cz, w, d, top });
        if (r() < 0.5) B.cyl(cx + (r() - .5) * w * .4, cz + (r() - .5) * d * .4, 1.8, top, top + 4, [0.45, 0.35, 0.28], STYLE.PLAIN, seed, 10); // water tank
        for (let k = 0; k < 3; k++) B.box(cx + (r() - .5) * w * .7, cz + (r() - .5) * d * .7, 1.5, 1.2, top, top + 1.1, [0.6, 0.61, 0.62], STYLE.PLAIN, seed);
        if (r() < 0.25) world.billboards.push({ x: cx, z: cz, y: top, w, d, seed });
      }
    } else if (t === T.LUXURY) {
      // ocean drive: art-deco hotels on the beach side, condo towers behind
      const seed = r();
      const hotel = { cx: bx0 + L * 0.72, cz: bz0 + L * 0.5, w: L * 0.42, d: L * 0.8 };
      const hh = 14 + Math.floor(r() * 5) * 3.6;
      addBox(hotel.cx, hotel.cz, hotel.w, hotel.d, hh, pick(r, PAL.pastel), STYLE.DECO, seed, 3.6);
      B.box(hotel.cx, hotel.cz, hotel.w * 0.3, 2, y0 + hh, y0 + hh + 7, [0.98, 0.98, 0.96], STYLE.PLAIN, seed);
      world.neon.push({ x: hotel.cx + hotel.w / 2 + 0.3, y: y0 + hh * 0.6, z: hotel.cz, seed, face: 'east' });
      const th = 50 + r() * 90;
      const tw = L * 0.36;
      addBox(bx0 + L * 0.24, bz0 + L * 0.5, tw, tw, th, pick(r, [[0.9, 0.92, 0.94], ...PAL.glass]), r() < .5 ? STYLE.GLASS : STYLE.DECO, seed + .3, 3.4);
      if (r() < 0.6) world.pools.push({ x: bx0 + L * 0.24, z: bz0 + L * 0.5, y: y0 + th, w: tw * 0.55, d: tw * 0.3 });
    } else if (t === T.SUBURB || t === T.VILLA) {
      const villa = t === T.VILLA;
      const per = villa ? 2 : 3;
      const side = L / per;
      for (let a = 0; a < per; a++) for (let b = 0; b < per; b++) {
        if (!villa && a === 1 && b === 1) continue;
        const seed = r();
        const cx = bx0 + side * (a + 0.5), cz = bz0 + side * (b + 0.5);
        const w = side * (villa ? 0.55 : 0.5) * (0.85 + r() * 0.3), d = side * (villa ? 0.45 : 0.42) * (0.85 + r() * 0.3);
        const floors = villa ? 2 : (r() < 0.45 ? 2 : 1);
        const h = floors * 3.3 + 0.4;
        const color = pick(r, villa ? [[0.96, 0.95, 0.92], [0.92, 0.9, 0.86], ...PAL.stucco] : PAL.stucco);
        addBox(cx, cz, w, d, h, color, STYLE.STUCCO, seed, 3.3);
        if (villa) {
          // modern flat roof with overhang + glass wing + pool
          B.box(cx, cz, w + 3, d + 3, y0 + h, y0 + h + 0.5, [0.95, 0.95, 0.95], STYLE.PLAIN, seed);
          B.box(cx + w * 0.55, cz, w * 0.5, d * 0.8, y0, y0 + 3.6, pick(r, PAL.glass), STYLE.GLASS, seed + .2, 3.6);
          col.add(cx + w * 0.3, cz - d * 0.4, cx + w * 0.8, cz + d * 0.4, y0 + 3.6);
          world.pools.push({ x: cx, z: cz + d / 2 + 6, y: y0 + 0.02, w: w * 0.7, d: 5, ground: true });
          world.mansions.push({ x: cx, z: cz, w, d });
        } else {
          B.gable(cx, cz, w, d, y0 + h, 2.2 + r() * 1.2, pick(r, PAL.roof), w > d, seed);
          if (r() < 0.6) { B.box(cx + w / 2 + 2.5, cz, 4.5, d * 0.7, y0, y0 + 3, color, STYLE.PLAIN, seed); col.add(cx + w / 2 + .25, cz - d * .35, cx + w / 2 + 4.75, cz + d * .35, y0 + 3); }
          world.houses.push({ x: cx, z: cz, w, d });
        }
      }
    } else if (t === T.INDUSTRIAL) {
      const seed = r();
      const two = r() < 0.6;
      const wh = two ? [[0.5, 0.27, 0.9, 0.42], [0.5, 0.75, 0.9, 0.4]] : [[0.5, 0.5, 0.9, 0.75]];
      wh.forEach(s => {
        const w = L * s[2], d = L * s[3], h = 9 + r() * 8;
        addBox(bx0 + L * s[0], bz0 + L * s[1], w, d, h, pick(r, PAL.metal), STYLE.METAL, seed + s[1], 4);
        // sawtooth skylights
        for (let k = 0; k < 4; k++) B.box(bx0 + L * s[0] - w / 2 + w * (k + .5) / 4, bz0 + L * s[1], w / 4 * 0.6, d * 0.9, y0 + h, y0 + h + 1.6, [0.4, 0.42, 0.44], STYLE.PLAIN, seed);
        if (r() < .5) B.cyl(bx0 + L * s[0] + w * .35, bz0 + L * s[1], 1.4, y0 + h, y0 + h + 18, [0.5, 0.48, 0.45], STYLE.PLAIN, seed, 10);
      });
    } else if (t === T.PARK) {
      // pavilion + fountain handled by props
      world.parks.push({ x: bx0 + L / 2, z: bz0 + L / 2, L });
    } else if (t === T.PLAZA) {
      world.plazas.push({ x: bx0 + L / 2, z: bz0 + L / 2, L });
    }
  }
  // docks: containers + gantry cranes along the quay
  {
    const B = getB(N, N - 1);
    const r = rng(999);
    for (let z = 320; z < 880; z += 7) for (let x = 920; x < 975; x += 13) {
      if (r() < 0.25) continue;
      const stack = 1 + Math.floor(r() * 3);
      for (let s = 0; s < stack; s++) B.box(x, z, 12.2, 2.45, CURB + 0.85 + s * 2.6, CURB + 0.85 + (s + 1) * 2.6 - 0.05, pick(r, PAL.container), STYLE.CONTAINER, r(), 3);
      col.add(x - 6.1, z - 1.23, x + 6.1, z + 1.23, CURB + 0.85 + stack * 2.6);
    }
    for (let z = 360; z < 880; z += 130) {
      const y = CURB + 0.85, c = [0.85, 0.25, 0.12];
      for (const dz of [-8, 8]) { B.box(982, z + dz, 1.4, 1.4, y, y + 38, c, STYLE.PLAIN, 0); B.box(1008, z + dz, 1.4, 1.4, y - 14, y + 38, c, STYLE.PLAIN, 0); col.add(981.3, z + dz - .7, 982.7, z + dz + .7, y + 38); }
      B.box(990, z, 70, 2.5, y + 38, y + 41, c, STYLE.PLAIN, 0); B.box(990, z - 8, 70, 1.2, y + 38, y + 39.5, c, STYLE.PLAIN, 0); B.box(990, z + 8, 70, 1.2, y + 38, y + 39.5, c, STYLE.PLAIN, 0);
      B.box(975, z, 5, 5, y + 33, y + 38, [0.95, 0.85, 0.2], STYLE.PLAIN, 0);
    }
  }
  // airport: terminal + hangars + tower
  {
    const B = getB(-2, N + 2); const y = 0;
    const r = rng(4242);
    const tx = -100, tz = 1050;
    B.box(tx, tz, 260, 50, y, y + 18, [0.35, 0.5, 0.6], STYLE.GLASS, 0.3, 4.5);
    B.box(tx, tz, 270, 60, y + 18, y + 19.5, [0.9, 0.9, 0.92], STYLE.PLAIN, 0.3);
    col.add(tx - 130, tz - 25, tx + 130, tz + 25, y + 19.5);
    B.cyl(200, 1060, 5, y, y + 45, [0.85, 0.85, 0.86], STYLE.OFFICE, 0.7, 14); B.cyl(200, 1060, 9, y + 45, y + 52, [0.3, 0.45, 0.55], STYLE.GLASS, 0.7, 16);
    col.add(195, 1055, 205, 1065, 52);
    for (let k = 0; k < 4; k++) { const hx = -600 + k * 75; B.box(hx, 1080, 60, 50, y, y + 16, [0.6, 0.62, 0.64], STYLE.METAL, r(), 5); col.add(hx - 30, 1055, hx + 30, 1105, y + 16); }
    world.airport = { terminal: { x: tx, z: tz } };
  }
  // island lighthouse + beach club
  {
    const B = getB(N + 3, 0);
    const lx = 1720, lz = -170, ly = WORLD.CURB + 8;
    B.cyl(lx, lz, 4, ly - 6, ly + 24, [0.95, 0.95, 0.95], STYLE.PLAIN, 0, 16);
    B.cyl(lx, lz, 4.05, ly + 6, ly + 10, [0.8, 0.1, 0.1], STYLE.PLAIN, 0, 16);
    B.cyl(lx, lz, 3, ly + 24, ly + 28, [1, 0.95, 0.8], STYLE.LIT, 0, 12);
    col.add(lx - 4, lz - 4, lx + 4, lz + 4, ly + 28);
    world.islandSpots = { lighthouse: { x: lx, z: lz } };
  }
  const mat = makeBuildingMaterial();
  const group = new THREE.Group(); group.name = 'buildings';
  for (const b of chunks.values()) {
    if (!b.v) continue;
    const m = new THREE.Mesh(b.geometry(), mat); m.castShadow = true; m.receiveShadow = true; group.add(m);
  }
  return { group, mat, Builder };
}

export { Builder, PAL };
