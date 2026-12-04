// BIOVERSE — Living Diorama renderer (Three.js, orthographic 2.5D)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N, SPECIES, PRESETS } from './data.js';
import { getTerrain, canopyFrac, thetaOf, cellDO, wetCell } from './sim.js';
import { RIG_BUILDERS, DISPLAY_SCALE, poseFor } from './animals.js';

const NN = N * N;
const C = (h) => new THREE.Color(h);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const BASE = -3.2; // diorama base depth

function valueNoise(x, y, k) { // 결정적 값 잡음(격자 해시 보간)
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hashf((a & 1023) * 1031 + (b & 1023), k);
  return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy;
}
function hashf(i, k) { let h = (i * 374761393 + k * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h >>> 0) / 4294967296; }

// ---------- low-poly geometry builders ----------
function box(w, h, d, x, y, z, rz = 0, rx = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; }
function animalGeo(sp) {
  let parts;
  switch (sp) {
    case 'hydropotes': case 'capreolus': {
      const s = sp === 'capreolus' ? 1.05 : 0.95;
      parts = [box(0.5, 0.22, 0.2, 0, 0.42, 0), box(0.1, 0.24, 0.1, 0.24, 0.6, 0, -0.5), box(0.2, 0.11, 0.11, 0.33, 0.72, 0),
        box(0.05, 0.3, 0.05, 0.18, 0.15, 0.07), box(0.05, 0.3, 0.05, 0.18, 0.15, -0.07), box(0.05, 0.3, 0.05, -0.18, 0.15, 0.07), box(0.05, 0.3, 0.05, -0.18, 0.15, -0.07),
        box(0.04, 0.09, 0.07, 0.3, 0.82, 0.05), box(0.04, 0.09, 0.07, 0.3, 0.82, -0.05)];
      parts.forEach(g => g.scale(s, s, s)); break;
    }
    case 'sus': parts = [box(0.56, 0.3, 0.3, 0, 0.36, 0), box(0.2, 0.2, 0.2, 0.34, 0.36, 0), box(0.1, 0.1, 0.12, 0.47, 0.32, 0), box(0.12, 0.08, 0.32, 0.1, 0.53, 0),
      box(0.07, 0.2, 0.07, 0.18, 0.1, 0.1), box(0.07, 0.2, 0.07, 0.18, 0.1, -0.1), box(0.07, 0.2, 0.07, -0.18, 0.1, 0.1), box(0.07, 0.2, 0.07, -0.18, 0.1, -0.1)]; break;
    case 'sciurus': parts = [box(0.2, 0.13, 0.1, 0, 0.12, 0), box(0.1, 0.1, 0.09, 0.13, 0.19, 0), box(0.08, 0.26, 0.08, -0.13, 0.25, 0, 0.35), box(0.03, 0.06, 0.03, 0.14, 0.27, 0.03)]; break;
    case 'pelophylax': parts = [box(0.2, 0.08, 0.15, 0, 0.05, 0), box(0.09, 0.06, 0.12, 0.11, 0.07, 0), box(0.14, 0.04, 0.05, -0.06, 0.03, 0.1), box(0.14, 0.04, 0.05, -0.06, 0.03, -0.1)]; break;
    case 'ardea': parts = [box(0.34, 0.16, 0.16, 0, 0.62, 0, 0.25), box(0.05, 0.36, 0.05, 0.17, 0.84, 0, -0.25), box(0.22, 0.05, 0.05, 0.3, 1.02, 0), box(0.03, 0.5, 0.03, 0.02, 0.27, 0.04), box(0.03, 0.5, 0.03, 0.02, 0.27, -0.04), box(0.12, 0.04, 0.12, -0.2, 0.6, 0, 0.5)]; break;
    case 'lutra': parts = [box(0.55, 0.13, 0.14, 0, 0.1, 0), box(0.14, 0.11, 0.12, 0.33, 0.12, 0), box(0.3, 0.06, 0.07, -0.38, 0.07, 0, 0.15)]; break;
    case 'carassius': parts = [box(0.32, 0.17, 0.08, 0, 0, 0), box(0.1, 0.14, 0.03, -0.2, 0, 0, 0.6), box(0.1, 0.12, 0.03, -0.2, 0, 0, -0.6), box(0.1, 0.06, 0.02, 0, 0.11, 0)]; break;
    case 'zacco': parts = [box(0.3, 0.08, 0.05, 0, 0, 0), box(0.08, 0.1, 0.02, -0.18, 0, 0, 0.6), box(0.08, 0.1, 0.02, -0.18, 0, 0, -0.6)]; break;
    default: parts = [box(0.3, 0.2, 0.2, 0, 0.1, 0)];
  }
  const g = mergeGeometries(parts.map(p => p.toNonIndexed())); g.computeVertexNormals(); return g;
}
// 수형: 신갈나무 = 넓게 퍼진 여러 덩어리 수관, 서어나무 = 좁고 높은 타원 수관, 잣나무 = 층층이 쌓인 원뿔(키가 크다)
function treeGeo(kind) {
  const ico = (r, x, y, z, sx = 1, sy = 1, sz = 1) => { const g = new THREE.IcosahedronGeometry(r, 1); g.scale(sx, sy, sz); g.translate(x, y, z); return g.toNonIndexed(); };
  if (kind === 'pinus') {
    const parts = []; const L = [[0.5, 0.62, 0.95], [0.42, 0.56, 1.3], [0.34, 0.5, 1.62], [0.25, 0.44, 1.92], [0.14, 0.36, 2.18]];
    for (const [r, h, y] of L) { const c = new THREE.ConeGeometry(r, h, 7); c.translate(0, y, 0); parts.push(c.toNonIndexed()); }
    return mergeGeometries(parts);
  }
  if (kind === 'carpinus') return mergeGeometries([ico(0.4, 0, 1.3, 0, 0.95, 1.45, 0.95), ico(0.26, 0.15, 1.72, 0.05), ico(0.24, -0.16, 1.05, -0.08)]);
  return mergeGeometries([ico(0.5, 0, 1.12, 0, 1.25, 0.62, 1.2), ico(0.34, 0.42, 1.0, 0.18, 1, 0.7, 1), ico(0.32, -0.38, 1.04, -0.2, 1, 0.7, 1), ico(0.3, 0.05, 1.38, -0.32, 1, 0.65, 1), ico(0.28, -0.1, 1.36, 0.35, 1, 0.65, 1)]);
}
function trunkGeo(kind) {
  const h = kind === 'pinus' ? 1.05 : kind === 'carpinus' ? 1.0 : 0.85;
  const g = new THREE.CylinderGeometry(kind === 'pinus' ? 0.05 : 0.055, kind === 'quercus' ? 0.1 : 0.085, h, 6); g.translate(0, h / 2, 0);
  if (kind === 'quercus') { const b1 = new THREE.CylinderGeometry(0.03, 0.045, 0.45, 5); b1.rotateZ(-0.7); b1.translate(0.16, 0.85, 0); const b2 = new THREE.CylinderGeometry(0.03, 0.045, 0.42, 5); b2.rotateZ(0.75); b2.translate(-0.15, 0.82, 0.04); return mergeGeometries([g.toNonIndexed(), b1.toNonIndexed(), b2.toNonIndexed()]); }
  return g;
}

export class Diorama {
  constructor(canvas, pid, opts = {}) {
    this.canvas = canvas; this.pid = pid; this.opts = opts; this.T = getTerrain(pid); this.pre = PRESETS[pid];
    this.vs = this.T.vscale;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserve });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = !opts.lite; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene();
    const cam = this.camera = new THREE.OrthographicCamera(-20, 20, 12, -12, -200, 400);
    this.camMode = 'diorama'; this.setCamDiorama();
    if (!opts.noControls) {
      const ct = this.controls = new OrbitControls(cam, canvas);
      ct.enableDamping = true; ct.dampingFactor = 0.08; ct.minZoom = 0.55; ct.maxZoom = 40; ct.maxPolarAngle = 1.35; ct.target.set(0, 0, 0);
      ct.addEventListener('change', () => this.onCam && this.onCam());
    }
    sc.add(new THREE.HemisphereLight(0xd6e4d6, 0x5a4a34, 1.15));
    const fill = new THREE.DirectionalLight(0xa9c0cc, 0.45); fill.position.set(20, 14, -16); sc.add(fill); // 반대편 보조광: 숲 바닥이 너무 어두워지지 않게
    const sun = this.sun = new THREE.DirectionalLight(0xffe3b8, 2.35); sun.position.set(-30, 22, 12); // 따뜻한 측광 sun.castShadow = !opts.lite;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; const s = sun.shadow.camera; s.left = -24; s.right = 24; s.top = 24; s.bottom = -24; s.near = 1; s.far = 90; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
    sc.add(sun);
    this.buildTerrain(); this.buildLife(); this.buildFx();
    this.resize(); this.alpha = 1; this.sel = null;
  }
  wx(x) { return x - N / 2; } wz(y) { return y - N / 2; }
  hAt(x, y) { const i = clamp(y | 0, 0, N - 1) * N + clamp(x | 0, 0, N - 1); return this.T.elev[i] * this.vs; }
  // 지형 메시와 같은 면: 격자점 = 셀 중심, 이중선형 보간
  groundH(x, y) {
    const u = clamp(x - 0.5, 0, N - 1.0001), v = clamp(y - 0.5, 0, N - 1.0001), i = u | 0, j = v | 0, fu = u - i, fv = v - j, E = this.T.elev;
    const a = E[j * N + i], b = E[j * N + Math.min(N - 1, i + 1)], c = E[Math.min(N - 1, j + 1) * N + i], d = E[Math.min(N - 1, j + 1) * N + Math.min(N - 1, i + 1)];
    return ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv) * this.vs;
  }
  setCamDiorama() { this.camAnim = null; const c = this.camera; c.position.set(-26, 30, 34); c.up.set(0, 1, 0); c.lookAt(0, 0, 0); c.zoom = this.opts.zoom || 1; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.set(0, 0, 0); this.controls.update(); } }
  setCamMode(m) {
    this.camMode = m; const c = this.camera;
    if (m === 'diorama') this.setCamDiorama();
    else if (m === 'top') { this.camAnim = null; c.position.set(0.001, 60, 0.01); c.lookAt(0, 0, 0); c.zoom = 1.05; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.set(0, 0, 0); this.controls.update(); } }
    else if (m === 'close') { const has = this.sel && this.sel.type === 'agent' && this.selCenter; this.animateCam(has ? this.selCenter : (this.selPos || new THREE.Vector3(0, 0, 0)), has ? this.closeZoom() : 3); }
    else if (m === 'follow') { if (this.selCenter) this.animateCam(this.selCenter, Math.max(this.closeZoom() * 0.8, 3)); }
    this.onCam && this.onCam();
  }
  // 비교 화면: 웅덩이 물가를 같은 각도·같은 배율로. 물가가 없는 생태계는 기본 각도
  focusShore(on) {
    const T = this.T; this.camAnim = null;
    if (!on || !T.pond) { this.setCamDiorama(); return; }
    let sx = 0, sy = 0, n = 0; for (let i = 0; i < NN; i++) if (T.pond[i]) { sx += i % N + 0.5; sy += ((i / N) | 0) + 0.5; n++; }
    const t = new THREE.Vector3(this.wx(sx / n) * 0.7, T.pondSpill * this.vs, this.wz(sy / n) * 0.7), c = this.camera; // 물가 중심에서 디오라마 안쪽으로 약간 → 단면보다 땅이 더 보이게
    c.position.copy(t).add(new THREE.Vector3(-10, 11, 13).normalize().multiplyScalar(45)); c.up.set(0, 1, 0); c.lookAt(t); c.zoom = 2.5; c.updateProjectionMatrix();
    this.camMode = 'diorama'; if (this.controls) { this.controls.target.copy(t); this.controls.update(); }
  }
  copyCamera(o) { this.camera.position.copy(o.camera.position); this.camera.quaternion.copy(o.camera.quaternion); this.camera.zoom = o.camera.zoom; this.camera.updateProjectionMatrix(); if (this.controls && o.controls) { this.controls.target.copy(o.controls.target); } }
  resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 200;
    this.renderer.setSize(w, h, false);
    const asp = w / h, span = 23; const c = this.camera;
    if (asp > 1) { c.left = -span * asp; c.right = span * asp; c.top = span; c.bottom = -span; } else { c.left = -span; c.right = span; c.top = span / asp; c.bottom = -span / asp; }
    const sh = this.opts.shiftX && w > 860 ? this.opts.shiftX : 0; const sx = (c.right - c.left) * sh; c.left -= sx; c.right -= sx;
    c.updateProjectionMatrix();
  }

  // ---------- terrain with cut-away strata ----------
  buildTerrain() {
    const T = this.T, vs = this.vs;
    // 격자점 = 셀 중심. 한 셀을 SUB×SUB로 나누고 높이·색은 셀 값의 이중선형 보간 → 동물 발 높이(groundH)와 같은 면
    const SUB = this.SUB = 4, GV = (N - 1) * SUB + 1;
    const g = new THREE.PlaneGeometry(N - 1, N - 1, (N - 1) * SUB, (N - 1) * SUB); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, nv = pos.count;
    const vi = this.vI = new Uint16Array(nv * 2), vf = this.vF = new Float32Array(nv * 2), vh = this.vH = new Float32Array(nv), vn = this.vN = new Float32Array(nv * 2);
    for (let k = 0; k < nv; k++) {
      const u = pos.getX(k) + (N - 1) / 2, v = pos.getZ(k) + (N - 1) / 2; // 0..N-1 (셀 중심 단위)
      const i0 = Math.min(N - 2, Math.floor(u)), j0 = Math.min(N - 2, Math.floor(v));
      vi[k * 2] = i0; vi[k * 2 + 1] = j0; vf[k * 2] = u - i0; vf[k * 2 + 1] = v - j0;
      const h = this.groundH(u + 0.5, v + 0.5); pos.setY(k, h); vh[k] = h / vs;
      vn[k * 2] = hashf(k, 3); vn[k * 2 + 1] = valueNoise(u * 0.55, v * 0.55, 11); // 잔무늬 / 낙엽·이끼 얼룩
    }
    g.computeVertexNormals();
    this.tCol = new Float32Array(nv * 3); g.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 });
    const mesh = this.terrain = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = true; this.scene.add(mesh);
    this.cellF = { a: new Float32Array(NN), b: new Float32Array(NN), c: new Float32Array(NN), d: new Float32Array(NN), e: new Float32Array(NN), col: new Float32Array(NN * 3) };
    // skirt (지형 단면)
    const sk = []; const cols = [];
    const strata = this.pid === 'lake' ? [[0, '#5b4a36'], [0.25, '#7a6446'], [0.6, '#8f8676'], [1, '#575f63']] : [[0, '#3d2f21'], [0.18, '#6b4a2e'], [0.55, '#8a6b45'], [1, '#5e5a54']];
    const pushSide = (pts) => {
      for (let k = 0; k < pts.length - 1; k++) {
        const [x1, z1, h1] = pts[k], [x2, z2, h2] = pts[k + 1];
        const L = 6;
        for (let s = 0; s < L; s++) {
          const t1 = s / L, t2 = (s + 1) / L;
          const a1 = h1 + (BASE - h1) * t1, a2 = h1 + (BASE - h1) * t2, b1 = h2 + (BASE - h2) * t1, b2 = h2 + (BASE - h2) * t2;
          sk.push(x1, a1, z1, x2, b1, z2, x1, a2, z1, x2, b1, z2, x2, b2, z2, x1, a2, z1);
          const cA = stratCol(t1), cB = stratCol(t2);
          [cA, cA, cB, cA, cB, cB].forEach(c => cols.push(c.r, c.g, c.b));
        }
      }
    };
    const stratCol = (t) => { for (let k = 1; k < strata.length; k++) if (t <= strata[k][0]) { const c = C(strata[k - 1][1]).lerp(C(strata[k][1]), (t - strata[k - 1][0]) / (strata[k][0] - strata[k - 1][0])); return c; } return C(strata[strata.length - 1][1]); };
    const H = (x, y) => T.elev[y * N + x] * vs, o = (N - 1) / 2;
    const front = [], back = [], left = [], right = [];
    for (let x = 0; x < N; x++) { front.push([x - o, o, H(x, N - 1)]); back.push([N - 1 - x - o, -o, H(N - 1 - x, 0)]); }
    for (let y = 0; y < N; y++) { left.push([-o, y - o, H(0, y)]); right.push([o, N - 1 - y - o, H(N - 1, N - 1 - y)]); }
    [front, back, left.reverse(), right.reverse()].forEach(pushSide);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sk, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); sg.computeVertexNormals();
    const skirt = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide, flatShading: true }));
    skirt.receiveShadow = true; this.scene.add(skirt);
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(N - 1, 0.25, N - 1), new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 1 }));
    bottom.position.y = BASE - 0.12; this.scene.add(bottom);
    // plinth shadow
    const pl = new THREE.Mesh(new THREE.CircleGeometry(N * 0.95, 48), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
    pl.rotation.x = -Math.PI / 2; pl.position.y = BASE - 0.3; this.scene.add(pl);
    // water body (습지·호수)
    {
      const wg = new THREE.BoxGeometry(N - 1.04, 1, N - 1.04, 1, 6, 1); wg.translate(0, 0.5, 0);
      const wc = new Float32Array(wg.attributes.position.count * 3); wg.setAttribute('color', new THREE.BufferAttribute(wc, 3));
      for (let k = 0; k < wg.attributes.position.count; k++) { const y = wg.attributes.position.getY(k); const c = C('#ffffff').lerp(C('#3e5e58'), 1 - y); wc[k * 3] = c.r; wc[k * 3 + 1] = c.g; wc[k * 3 + 2] = c.b; }
      this.waterMat = new THREE.MeshStandardMaterial({ color: 0x4a7f78, transparent: true, opacity: 0.58, roughness: 0.15, metalness: 0.05, vertexColors: true, depthWrite: false });
      this.water = new THREE.Mesh(wg, this.waterMat); this.water.renderOrder = 2; this.scene.add(this.water);
    }
    if (this.pid === 'forest') {
      // 계류: 지형을 따라가는 얇은 물 표면. 셀의 '젖음'(wetCell 기준)을 이중선형으로 펴서 가장자리를 부드럽게
      const sg = g.clone(); const sp = sg.attributes.position; for (let k = 0; k < sp.count; k++) sp.setY(k, sp.getY(k) + 0.035);
      this.sCol = new Float32Array(sp.count * 4); sg.setAttribute('color', new THREE.BufferAttribute(this.sCol, 4));
      const sm = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.18, metalness: 0.05, depthWrite: false }));
      sm.renderOrder = 2; this.stream = sm; this.scene.add(sm);
    }
    // 하층 관목·돌 (결정적 배치: 셀 번호 해시)
    {
      const shrubG = new THREE.IcosahedronGeometry(0.2, 0); shrubG.scale(1, 0.62, 1); shrubG.translate(0, 0.08, 0);
      const SH = this.pid === 'lake' ? 0 : 3;
      if (SH) {
        const sm = new THREE.InstancedMesh(shrubG, new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), NN * SH);
        sm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NN * SH * 3), 3); sm.castShadow = true; sm.receiveShadow = true;
        this.shrubs = { m: sm, per: SH }; this.scene.add(sm);
      }
      const rockG = new THREE.DodecahedronGeometry(0.13, 0); rockG.scale(1, 0.55, 0.85);
      const rocks = [];
      for (let i = 0; i < NN; i++) {
        const nearW = T.stream[i] || (T.pond && T.pond[i]) ? 1 : 0, x = i % N, y = (i / N) | 0;
        for (let s = 0; s < 3; s++) if (hashf(i, 300 + s) < (nearW ? 0.55 : 0.07)) rocks.push([x + 0.12 + hashf(i, 310 + s) * 0.76, y + 0.12 + hashf(i, 320 + s) * 0.76, 0.6 + hashf(i, 330 + s) * 1.1, hashf(i, 340 + s)]);
      }
      const rm = new THREE.InstancedMesh(rockG, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), Math.max(1, rocks.length));
      rm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, rocks.length) * 3), 3);
      const d = new THREE.Object3D(), rc = new THREE.Color();
      rocks.forEach(([x, y, sz, h], k) => { d.position.set(this.wx(x), this.groundH(x, y) + 0.02, this.wz(y)); d.rotation.set(h * 0.6, h * 6.28, 0); d.scale.setScalar(sz); d.updateMatrix(); rm.setMatrixAt(k, d.matrix); rc.set('#8b877c').lerp(C('#6d6a60'), h); rm.instanceColor.setXYZ(k, rc.r, rc.g, rc.b); });
      rm.count = rocks.length; rm.castShadow = true; rm.receiveShadow = true; this.scene.add(rm);
    }
  }
  buildLife() {
    const sc = this.scene, T = this.T; this.inst = {};
    const dummy = this.dummy = new THREE.Object3D();
    // trees
    if (this.pid === 'forest') {
      this.trees = [];
      const barks = { quercus: 0x4f3e2e, carpinus: 0x8a857a, pinus: 0x6a4630 }; // 서어나무는 매끈한 회색 수피
      for (const k of ['quercus', 'carpinus', 'pinus']) {
        const trunkG = trunkGeo(k);
        const slots = [];
        for (let i = 0; i < NN; i++) for (let s = 0; s < 2; s++) slots.push([i, s]);
        const can = new THREE.InstancedMesh(treeGeo(k), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), slots.length);
        const tr = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: barks[k], roughness: 1 }), slots.length);
        can.castShadow = true; can.receiveShadow = true; tr.castShadow = true;
        can.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots.length * 3), 3);
        sc.add(can); sc.add(tr); this.trees.push({ k, can, tr, slots, px: new Float32Array(slots.length).fill(NaN), pz: new Float32Array(slots.length) });
      }
    }
    if (this.pid === 'wetland') {
      this.reeds = [];
      const defs = { phragmites: [0.07, 1.6, '#b9ad6f'], typha: [0.08, 1.15, '#5f7d3a'], zizania: [0.09, 1.0, '#86ad5e'] };
      for (const k in defs) {
        const [rad, h, col] = defs[k];
        const g = new THREE.ConeGeometry(rad, h, 4); g.translate(0, h / 2, 0);
        const slots = []; for (let i = 0; i < NN; i++) for (let s = 0; s < 5; s++) slots.push([i, s]);
        const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: C(col), roughness: 0.9, flatShading: true }), slots.length);
        m.castShadow = true; sc.add(m); this.reeds.push({ k, m, slots, h });
      }
    }
    if (this.pid === 'lake') {
      const dg = new THREE.CircleGeometry(0.16, 6); dg.rotateX(-Math.PI / 2);
      const tg = new THREE.CircleGeometry(0.3, 4); tg.rotateX(-Math.PI / 2);
      const mk = (g, col, per) => { const slots = []; for (let i = 0; i < NN; i++) for (let s = 0; s < per; s++) slots.push([i, s]); const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: C(col), roughness: 0.8, side: THREE.DoubleSide }), slots.length); m.renderOrder = 3; sc.add(m); return { m, slots }; };
      this.duckM = mk(dg, '#8fd05a', 6); this.trapaM = mk(tg, '#3f7d3c', 3);
      const scum = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3fcf8f, transparent: true, opacity: 0.5, depthWrite: false }), NN);
      scum.renderOrder = 4; this.scum = scum; sc.add(scum);
    }
    // animals: 온대 산림 네 종은 부위별 리그, 나머지는 단순 모델
    this.rigs = {}; this.mem = new Map(); this.agentPos = new Map(); this.prevDay = null;
    const rigMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    for (const sid of this.pre.species) {
      if (SPECIES[sid].unit !== 'agent') continue;
      if (RIG_BUILDERS[sid]) {
        const rig = RIG_BUILDERS[sid](); rig.scale = DISPLAY_SCALE[sid] * (this.opts.animalScale ? this.opts.animalScale / 1.25 : 1);
        rig.order = Object.keys(rig.parts); rig.meshes = {}; rig.ids = [];
        for (const pn of rig.order) {
          const p = rig.parts[pn];
          const m = new THREE.InstancedMesh(p.geo, rigMat, 450); m.count = 0; m.frustumCulled = false;
          m.castShadow = pn === 'body' || pn === 'head' || pn[0] === 'F' || pn[0] === 'H' || pn === 'neck' || pn === 'tail';
          m.userData.sp = sid; sc.add(m); rig.meshes[pn] = m;
          p.pv = new THREE.Vector3().fromArray(p.pivot);
        }
        this.rigs[sid] = rig; continue;
      }
      const m = new THREE.InstancedMesh(animalGeo(sid), new THREE.MeshStandardMaterial({ color: C(SPECIES[sid].color), roughness: 0.8, flatShading: true }), 450);
      m.castShadow = true; m.count = 0; m.userData.sp = sid; m.frustumCulled = false; this.inst[sid] = m; sc.add(m);
    }
    this._m = { root: new THREE.Matrix4(), loc: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YZX'), s: new THREE.Vector3(), v: new THREE.Vector3(), zero: new THREE.Matrix4().makeScale(0, 0, 0), world: {} };
    // selection ring and trail
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8fba9e, transparent: true, opacity: 0.95, depthTest: false }));
    this.ring.renderOrder = 10; this.ring.visible = false; sc.add(this.ring);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd5ad72, depthTest: false, transparent: true }));
    this.trail.renderOrder = 10; sc.add(this.trail);
    this.cellMark = new THREE.Mesh(new THREE.BoxGeometry(1, 0.08, 1), new THREE.MeshBasicMaterial({ color: 0xd5ad72, transparent: true, opacity: 0.55, depthTest: false }));
    this.cellMark.visible = false; this.cellMark.renderOrder = 9; sc.add(this.cellMark);
  }
  buildFx() {
    const n = 700, rp = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { rp[k * 3] = (hashf(k, 1) - 0.5) * N; rp[k * 3 + 1] = hashf(k, 2) * 14; rp[k * 3 + 2] = (hashf(k, 3) - 0.5) * N; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9fc6dc, size: 0.09, transparent: true, opacity: 0.7, depthWrite: false })); this.rain.visible = false; this.scene.add(this.rain);
    const sm = 360, sp = new Float32Array(sm * 3); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.smoke = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x6b6762, size: 0.55, transparent: true, opacity: 0.45, depthWrite: false })); this.smoke.visible = false; this.scene.add(this.smoke);
    this.fireCells = [];
  }

  // ---------- state → scene ----------
  setState(st) {
    // 하루씩 이어지는 재생이 아니면(날짜 이동·세계 전환) 개체 기억을 지워 그 자리에 바로 놓는다
    if (!(st === this.prevSt || (this.prevDay != null && st.day === this.prevDay + 1))) this.mem.clear();
    this.prevDay = st.day; this.prevSt = st;
    this.st = st; const T = this.T, vs = this.vs, d = this.dummy;
    const col = this.tCol, tmp = new THREE.Color();
    const pid = this.pid;
    const dry = C('#8a6a43'), lush = C('#5f8f3f'), burnt = C('#26211d'), mud = C('#6b5a3e'), sand = C('#a99572'), grass = C('#6f9350'), deep = C('#2f4a3c');
    const F = this.cellF;
    if (pid === 'forest') {
      // 셀 지표: a 하층 식생, b 수관 피복, c 토양 건조도, d 계류 물(젖음 × 유량), e 계류 바닥(마른 바닥 포함)
      for (let i = 0; i < NN; i++) {
        F.a[i] = clamp(st.und[i] / 230); F.b[i] = canopyFrac(st, i); F.c[i] = clamp((20 - thetaOf(st, i)) / 10);
        F.d[i] = T.stream[i] && st.q[i] > 0.9 ? clamp(0.55 + Math.sqrt(st.q[i]) / 6, 0, 1) : 0; F.e[i] = T.stream[i] ? 1 : 0;
      }
    } else {
      for (let i = 0; i < NN; i++) {
        if (pid === 'wetland') {
          const dd = st.L - T.elev[i];
          tmp.copy(dd > 0 ? mud : dd > -0.35 ? C('#9a875f') : grass);
          if (dd < 0 && dd > -0.35) tmp.lerp(C('#6f6a48'), clamp(1 + dd / 0.35) * 0.5); // 물이 빠진 바닥
          if (dd <= -0.35) tmp.lerp(C('#8f9a5a'), clamp((22 - thetaOfWet(st, i)) / 12) * 0.5);
        } else {
          const dd = st.L - T.elev[i];
          tmp.copy(dd > 0 ? (dd > 3 ? deep : C('#5c5a40')) : grass);
          if (dd > 0 && st.DOb < 2 && dd > 3) tmp.lerp(C('#1d1d1a'), 0.6);
          if (dd <= 0 && dd > -0.4) tmp.copy(sand);
        }
        F.col[i * 3] = tmp.r; F.col[i * 3 + 1] = tmp.g; F.col[i * 3 + 2] = tmp.b;
      }
    }
    const vi = this.vI, vf = this.vF, vh = this.vH, vn = this.vN, nv = vh.length;
    const bil = (A, k) => { const i0 = vi[k * 2], j0 = vi[k * 2 + 1], fu = vf[k * 2], fv = vf[k * 2 + 1], o = j0 * N + i0; return (A[o] * (1 - fu) + A[o + 1] * fu) * (1 - fv) + (A[o + N] * (1 - fu) + A[o + N + 1] * fu) * fv; };
    const nearC = k => { const i0 = vi[k * 2] + (vf[k * 2] > 0.5 ? 1 : 0), j0 = vi[k * 2 + 1] + (vf[k * 2 + 1] > 0.5 ? 1 : 0); return j0 * N + i0; };
    const litter = C('#7a6748'), litterDk = C('#5e4f37'), olive = C('#6c7a43'), sage = C('#879263'), moss = C('#5f7340'), drySoil = C('#a8906a'), wetSoil = C('#4f4636');
    const bedDeep = C('#334540'), bedShallow = C('#6e6a4c'), exposed = C('#b8a27a'), gravel = C('#a59a84'), streamBed = C('#4d4c3b');
    const pondFull = T.pondSpill != null ? T.pondSpill : -99;
    const pv = this.pondV || (this.pondV = (() => { const a = new Float32Array(NN); if (T.pond) for (let i = 0; i < NN; i++) a[i] = T.pond[i] ? 1 : 0; return a; })());
    const SC = this.sCol;
    for (let k = 0; k < nv; k++) {
      const nz = vn[k * 2], patch = vn[k * 2 + 1], h = vh[k];
      if (pid === 'forest') {
        const u = bil(F.a, k), cv = bil(F.b, k), dr = bil(F.c, k);
        // 낙엽층 → 하층 식생(올리브·세이지) → 건조하면 맨흙. 수관 아래는 낙엽이 더 많고 약간 어둡다(너무 어둡지 않게).
        tmp.copy(litter).lerp(litterDk, cv * 0.45);
        tmp.lerp(patch > 0.5 ? sage : olive, clamp(u * 1.1 - cv * 0.25) * 0.85);
        tmp.lerp(moss, clamp((1 - dr) * cv * 0.35 * patch));
        tmp.lerp(drySoil, clamp(dr * (1 - u) * 0.75 + (patch < 0.25 ? 0.12 : 0)));
        const pw = bil(pv, k);
        if (pw > 0.25 && h < pondFull + 0.05) {
          const above = h - st.pondL;
          if (above < -0.005) tmp.copy(bedShallow).lerp(bedDeep, clamp(-above / 1.1)); // 물속 바닥: 얕은 가장자리는 바닥색이 비친다
          else if (above < 0.14) tmp.copy(wetSoil); // 젖은 물가
          else tmp.copy(exposed).lerp(wetSoil, clamp(1 - (above - 0.14) / 0.4) * 0.6).lerp(litter, clamp((h - (pondFull - 0.15)) / 0.2)); // 드러난 바닥
        }
        const sd = bil(F.d, k), sb = bil(F.e, k);
        if (sb > 0.3) tmp.lerp(sd > 0.2 ? streamBed : gravel, clamp((sb - 0.3) / 0.35));
        if (sd > 0.05 && sb < 0.6) tmp.lerp(wetSoil, clamp(sd * 1.2) * 0.6); // 젖은 둑
        if (SC) { const a = clamp((sd - 0.32) / 0.25) * 0.82; SC[k * 4] = 0.29; SC[k * 4 + 1] = 0.5; SC[k * 4 + 2] = 0.47; SC[k * 4 + 3] = a; }
        const ci = nearC(k); if (st.fire[ci] === 2) tmp.lerp(burnt, 0.85); if (st.fire[ci] === 1) tmp.set('#e0632e');
      } else {
        const i0 = vi[k * 2], j0 = vi[k * 2 + 1], fu = vf[k * 2], fv = vf[k * 2 + 1], o = j0 * N + i0, A = F.col;
        for (let c = 0; c < 3; c++) { const val = (A[o * 3 + c] * (1 - fu) + A[(o + 1) * 3 + c] * fu) * (1 - fv) + (A[(o + N) * 3 + c] * (1 - fu) + A[(o + N + 1) * 3 + c] * fu) * fv; if (c === 0) tmp.r = val; else if (c === 1) tmp.g = val; else tmp.b = val; }
      }
      const jit = 0.94 + nz * 0.12; col[k * 3] = tmp.r * jit; col[k * 3 + 1] = tmp.g * jit; col[k * 3 + 2] = tmp.b * jit;
    }
    if (this.stream) this.stream.geometry.attributes.color.needsUpdate = true;
    // 하층 관목: 하층 식생량에 비례, 물·드러난 바닥·불탄 곳은 비움
    if (this.shrubs) {
      const { m: sm, per } = this.shrubs, c1 = C('#6b7d47'), c2 = C('#8c9861'), cd = C('#9a8a5a');
      for (let i = 0; i < NN; i++) {
        const und = pid === 'forest' ? clamp(st.und[i] / 230) : pid === 'wetland' ? clamp((T.elev[i] - st.L - 0.3) * 0.8) * 0.6 : 0;
        const blocked = (pid === 'forest' && (wetCell(st, i) || (T.pond && T.pond[i]) || T.stream[i] || st.fire[i])) || (pid === 'wetland' && st.L - T.elev[i] > -0.35);
        for (let s2 = 0; s2 < per; s2++) {
          const k = i * per + s2, on = !blocked && hashf(i, 200 + s2) < und * 0.95;
          if (!on) { sm.setMatrixAt(k, this._m.zero); continue; }
          const x = i % N + 0.1 + hashf(i, 210 + s2) * 0.8, y = ((i / N) | 0) + 0.1 + hashf(i, 220 + s2) * 0.8, sz = 0.7 + hashf(i, 230 + s2) * 0.8 * (0.5 + und);
          d.position.set(this.wx(x), this.groundH(x, y), this.wz(y)); d.rotation.set(0, hashf(i, 240 + s2) * 6.28, 0); d.scale.set(sz, sz * (0.8 + 0.4 * hashf(i, 250 + s2)), sz); d.updateMatrix(); sm.setMatrixAt(k, d.matrix);
          tmp.copy(c1).lerp(c2, hashf(i, 260 + s2)); if (pid === 'forest') tmp.lerp(cd, clamp((20 - thetaOf(st, i)) / 12) * 0.6); sm.instanceColor.setXYZ(k, tmp.r, tmp.g, tmp.b);
        }
      }
      sm.instanceMatrix.needsUpdate = true; sm.instanceColor.needsUpdate = true;
    }
    this.terrain.geometry.attributes.color.needsUpdate = true;
    // water
    if (this.water) {
      const lvl = (pid === 'forest' ? st.pondL : st.L) * vs, depthMin = BASE + 0.02; const h = Math.max(0.01, lvl - depthMin);
      this.water.scale.y = h; this.water.position.y = depthMin;
      if (pid === 'lake') {
        const chl = st.Ag + st.Mc, mc = st.Mc / Math.max(0.1, chl);
        tmp.set('#3f8fb0').lerp(C('#4f9a6a'), clamp(chl / 45)).lerp(C('#3cbf8a'), clamp(mc * chl / 60));
        this.waterMat.opacity = 0.5 + clamp(chl / 80) * 0.35;
      } else if (pid === 'forest') tmp.set('#4a7f78');
      else tmp.set('#4b8aa3').lerp(C('#6a7a4a'), 0.25);
      this.waterMat.color.copy(tmp);
    }
    // trees
    if (this.trees) {
      const healthy = { quercus: C('#5b7a36'), carpinus: C('#6e8a55'), pinus: C('#2c4a37') }, stress = C('#a7924a'), dead = C('#4a4038'), warm = C('#7c8a3c'), cool = C('#3f5f45');
      for (const t of this.trees) {
        const healthC = healthy[t.k];
        t.slots.forEach(([i, s], k) => {
          const cov = st.cov[t.k][i]; const order = { quercus: 0, carpinus: 1, pinus: 2 }[t.k];
          const present = hashf(i, s * 7 + order * 31) < cov * 0.95 && cov > 0.04;
          const x = i % N + 0.15 + hashf(i, s + 11 + order * 5) * 0.7 - 0.5, y = ((i / N) | 0) + 0.15 + hashf(i, s + 23 + order * 3) * 0.7 - 0.5;
          if (!present) { t.px[k] = NaN; d.scale.set(0, 0, 0); d.updateMatrix(); t.can.setMatrixAt(k, d.matrix); t.tr.setMatrixAt(k, d.matrix); return; }
          const lmax = t.k === 'pinus' ? 6 : 5, vit = clamp(st.lai[t.k][i] / lmax);
          const sz = (t.k === 'pinus' ? 0.95 : t.k === 'quercus' ? 0.85 : 0.72) + 0.45 * hashf(i, s + 41);
          d.position.set(this.wx(x + 0.5), this.groundH(x + 0.5, y + 0.5) - 0.05, this.wz(y + 0.5)); d.rotation.set(0, hashf(i, s) * 6.28, 0); t.px[k] = d.position.x; t.pz[k] = d.position.z;
          d.scale.set(sz, sz * (0.9 + 0.3 * hashf(i, s + 3)), sz); d.updateMatrix(); t.tr.setMatrixAt(k, d.matrix);
          const cs = st.fire[i] === 2 ? 0.25 : 0.45 + 0.55 * vit; d.scale.set(sz * cs, sz * (0.9 + 0.3 * hashf(i, s + 3)) * Math.max(cs, 0.8), sz * cs); d.updateMatrix(); t.can.setMatrixAt(k, d.matrix);
          const tv = hashf(i, s + 71 + order * 13); tmp.copy(healthC).lerp(tv > 0.5 ? warm : cool, Math.abs(tv - 0.5) * 0.5).multiplyScalar(0.9 + 0.2 * hashf(i, s + 83)); // 개체마다 다른 잎 색
          tmp.lerp(stress, clamp(1 - (vit * 1.3 - 0.2))); if (st.fire[i] === 2) tmp.copy(dead); if (st.fire[i] === 1) tmp.set('#e2702f');
          t.can.instanceColor.setXYZ(k, tmp.r, tmp.g, tmp.b);
        });
        t.can.instanceMatrix.needsUpdate = true; t.tr.instanceMatrix.needsUpdate = true; t.can.instanceColor.needsUpdate = true;
      }
      this.cutDirty = true;
    }
    if (this.reeds) {
      for (const r of this.reeds) {
        r.slots.forEach(([i, s], k) => {
          const c = st.cov[r.k][i]; const on = hashf(i, s * 3 + r.h * 10) < c;
          if (!on) { d.scale.set(0, 0, 0); d.updateMatrix(); r.m.setMatrixAt(k, d.matrix); return; }
          const x = i % N + hashf(i, s + 5 + r.h * 9), y = ((i / N) | 0) + hashf(i, s + 9 + r.h * 9);
          const g = Math.max(this.hAt(x, y), st.L * vs * 0 + this.hAt(x, y));
          d.position.set(this.wx(x), g, this.wz(y)); d.rotation.set((hashf(i, s) - 0.5) * 0.25, 0, (hashf(i, s + 1) - 0.5) * 0.25);
          const sc = 0.6 + 0.6 * hashf(i, s + 2); d.scale.set(1, sc * (0.6 + 0.4 * Math.min(1, c * 2)), 1); d.updateMatrix(); r.m.setMatrixAt(k, d.matrix);
        });
        r.m.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.duckM) {
      const lv = st.L * vs + 0.03;
      const place = (o, arr, rad) => {
        o.slots.forEach(([i, s], k) => {
          const on = hashf(i, s + 77 + rad * 10) < arr[i] && st.L - T.elev[i] > 0.05;
          if (!on) { d.scale.set(0, 0, 0); d.updateMatrix(); o.m.setMatrixAt(k, d.matrix); return; }
          d.position.set(this.wx(i % N + hashf(i, s + 1)), lv, this.wz(((i / N) | 0) + hashf(i, s + 2))); d.rotation.set(0, hashf(i, s) * 6, 0); d.scale.set(1, 1, 1); d.updateMatrix(); o.m.setMatrixAt(k, d.matrix);
        });
        o.m.instanceMatrix.needsUpdate = true;
      };
      place(this.duckM, st.duck, 1); place(this.trapaM, st.trapa, 2);
      const wx = Math.cos(st.windDir), wy = Math.sin(st.windDir), bloom = clamp((st.Mc - 4) / 30);
      for (let i = 0; i < NN; i++) {
        const x = i % N, y = (i / N) | 0, dd = st.L - T.elev[i];
        const acc = clamp(0.5 + 0.5 * ((x - N / 2) * wx + (y - N / 2) * wy) / (N / 2));
        const v = dd > 0.05 ? bloom * acc : 0;
        d.position.set(this.wx(x + 0.5), lv + 0.01, this.wz(y + 0.5)); d.rotation.set(0, 0, 0); d.scale.setScalar(v > 0.1 ? 0.4 + v * 0.65 : 0.0001); d.updateMatrix(); this.scum.setMatrixAt(i, d.matrix);
      }
      this.scum.instanceMatrix.needsUpdate = true;
    }
    // fx
    this.rain.visible = !this.opts.lite && st.w && st.w.P > 0.8; this.rain.material.opacity = clamp(0.25 + st.w.P / 30, 0, 0.85);
    this.fireCells = []; if (st.fire) for (let i = 0; i < NN; i++) if (st.fire[i] === 1) this.fireCells.push(i);
    this.smoke.visible = this.fireCells.length > 0;
    this.updateSelectionStatic();
  }
  // per-frame: interpolate animals between ticks
  frame(alpha, time) {
    const st = this.st; if (!st) return; const d = this.dummy, T = this.T, vs = this.vs;
    const dt = this.lastT == null ? 0.016 : clamp(time - this.lastT, 0, 0.1); this.lastT = time;
    const counts = {};
    for (const sid in this.inst) counts[sid] = 0;
    for (const sid in this.rigs) counts[sid] = 0;
    const a2 = alpha * alpha * (3 - 2 * alpha);
    const far = this.camera.zoom < 2.2; // 멀리 볼 때는 귀·꼬리·뿔 같은 세부를 생략(선택한 개체는 항상 상세)
    this.agentPos.clear(); let selA = null;
    for (const a of st.agents) {
      const x = a.px + (a.x - a.px) * a2, y = a.py + (a.y - a.py) * a2;
      const rig = this.rigs[a.sp];
      if (rig) {
        const k = counts[a.sp]++; if (k >= 450) continue;
        const r = this.placeRig(rig, a, k, x, y, dt, time, far && !(this.sel && this.sel.id === a.id));
        this.agentPos.set(a.id, r);
        if (this.sel && this.sel.id === a.id) { selA = a; this.selPos = r.g; this.selCenter = r.p; this.selR = r.r; }
        continue;
      }
      const m = this.inst[a.sp]; if (!m) continue; const k = counts[a.sp]++; if (k >= 450) continue;
      let h = this.groundH(x, y);
      if (this.pid === 'lake') { const dep = st.L - T.elev[ci2(x, y)]; h = (st.L - Math.min(dep * (a.sp === 'carassius' ? 0.75 : 0.25), dep - 0.2) - 0.15) * vs; }
      if (this.pid === 'wetland' && (a.sp === 'lutra') && st.L * vs > h) h = st.L * vs - 0.08;
      if (this.pid === 'wetland' && a.sp === 'pelophylax' && st.L * vs > h) h = st.L * vs - 0.02;
      const ang = Math.atan2(a.y - a.py, a.x - a.px);
      const bob = (a.x !== a.px ? Math.abs(Math.sin(time * 9 + a.id)) * 0.05 : 0);
      const juv = a.age < 25 ? 0.6 : 1, scl = juv * (this.opts.animalScale || 1.25);
      d.position.set(this.wx(x), h + bob, this.wz(y)); d.rotation.set(0, -ang, 0); d.scale.setScalar(scl); d.updateMatrix(); m.setMatrixAt(k, d.matrix);
      const g = new THREE.Vector3(this.wx(x), h, this.wz(y)), r = { g, p: g.clone().setY(h + 0.3 * scl), r: 0.35 * scl };
      this.agentPos.set(a.id, r);
      if (this.sel && this.sel.id === a.id) { selA = a; this.selPos = g; this.selCenter = r.p; this.selR = r.r; }
    }
    for (const sid in this.inst) { this.inst[sid].count = Math.min(450, counts[sid]); this.inst[sid].instanceMatrix.needsUpdate = true; }
    for (const sid in this.rigs) { const rg = this.rigs[sid]; for (const pn of rg.order) { const mm = rg.meshes[pn]; mm.count = Math.min(450, counts[sid]); mm.instanceMatrix.needsUpdate = true; } }
    // selection
    if (this.sel && this.selPos && selA) { this.ring.visible = true; this.ring.position.copy(this.selPos).y += 0.04; this.ring.scale.setScalar((this.selR / 0.75) * (1 + 0.06 * Math.sin(time * 4))); }
    else this.ring.visible = false;
    this.updateCam(dt);
    this.updateCutaway();
    // rain & smoke
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position; for (let k = 0; k < p.count; k++) { let y = p.getY(k) - 0.35; if (y < 0) y += 14; p.setY(k, y); } p.needsUpdate = true; }
    if (this.smoke.visible) {
      const p = this.smoke.geometry.attributes.position, fc = this.fireCells;
      for (let k = 0; k < p.count; k++) { const i = fc[k % fc.length]; const ph = ((time * 0.35 + hashf(k, 9)) % 1); p.setXYZ(k, this.wx(i % N + 0.5) + (hashf(k, 4) - 0.5) + ph * 1.5, T.elev[i] * vs + 0.5 + ph * 6, this.wz(((i / N) | 0) + 0.5) + (hashf(k, 5) - 0.5)); }
      p.needsUpdate = true; this.smoke.material.color.set(Math.sin(time * 8) > 0 ? 0x6b6762 : 0x77706a);
    }
    if (this.diffM) { const on = this.diffEmph && performance.now() < this.diffEmph; const p = on ? 0.5 + 0.5 * Math.sin(performance.now() / 110) : 0; this.diffM.material.opacity = Math.min(1, this.diffBaseOp + p * 0.5); this.diffO.material.color.set(on && p > 0.5 ? 0xffffff : 0xF3D7A6); }
    this.renderer.render(this.scene, this.camera);
  }
  // 리그 한 개체: 시뮬레이션 위치(전날→오늘 보간)를 받아 방향·보행 위상·자세를 계산하고 부위 행렬을 쓴다
  placeRig(rig, a, k, x, y, dt, t, far) {
    const M = this._m, sc = rig.scale * (a.age < 25 ? 0.62 : 1), h = hashf(a.id, 77);
    const wxp = this.wx(x), wzp = this.wz(y), g = this.groundH(x, y);
    let m = this.mem.get(a.id);
    if (!m) { // 날짜 이동·세계 전환 직후: 그 자리, 이동 방향(없으면 개체 고유 방향)으로 바로 놓는다
      const dx = a.x - a.px, dy = a.y - a.py;
      m = { x: wxp, z: wzp, yaw: (dx || dy) ? -Math.atan2(dy, dx) : h * 6.283, ph: hashf(a.id, 5), v: 0, P: null }; this.mem.set(a.id, m);
    }
    const ddx = wxp - m.x, ddz = wzp - m.z, dist = Math.hypot(ddx, ddz);
    const spd = dt > 0 ? dist / dt : 0; m.v += (spd - m.v) * (1 - Math.exp(-dt * 10));
    let turn = 0;
    if (dist > 1e-4) { let df = -Math.atan2(ddz, ddx) - m.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); turn = clamp(df, -0.6, 0.6); m.yaw += df * (1 - Math.exp(-dt * 7)); }
    m.x = wxp; m.z = wzp;
    const stride = rig.stride * sc; m.ph = (m.ph + dist / stride) % 1; // 걸음 위상 = 실제 이동 거리 / 보폭 → 발이 미끄러지지 않는다
    const mv = m.v / (stride * 1.5), moving = mv > 0.08;
    const fast = a.beh === '피난' || m.v > rig.size * sc * 2.5;
    const P = poseFor(a.sp, { mv, phase: m.ph, beh: a.beh, t, h, turn, fast });
    if (!m.P) m.P = JSON.parse(JSON.stringify(P));
    else { // 자세 전환(서기→엎드리기, 고개 들기→숙이기)은 부드럽게, 걷는 다리는 위상 그대로
      const kS = 1 - Math.exp(-dt * 5), kM = 1 - Math.exp(-dt * 12);
      for (const key in P) {
        const v = P[key], legLike = key === 'lift' || key === 'pitch' || key === 'roll' || ((key[0] === 'F' || key[0] === 'H') && key.length === 2);
        const kk = key === 'breathe' ? 1 : legLike ? (moving ? 1 : kS) : kM;
        if (Array.isArray(v)) { const o = m.P[key]; for (let i = 0; i < v.length; i++) o[i] += (v[i] - o[i]) * kk; } else m.P[key] += (v - m.P[key]) * kk;
      }
    }
    const Q = m.P;
    const fx = Math.cos(m.yaw), fz = -Math.sin(m.yaw), L = rig.size * sc * 0.4;
    const slope = Math.atan2(this.groundH(x + fx * L, y + fz * L) - this.groundH(x - fx * L, y - fz * L), 2 * L);
    M.e.set(Q.roll, m.yaw, slope * 0.85 + Q.pitch, 'YZX'); M.q.setFromEuler(M.e);
    M.root.compose(M.v.set(wxp, g, wzp), M.q, M.s.set(sc, sc, sc));
    M.loc.makeTranslation(0, Q.lift + Q.breathe * 0.3, 0); M.root.multiply(M.loc);
    for (const pn of rig.order) {
      const p = rig.parts[pn], W = M.world[pn] || (M.world[pn] = new THREE.Matrix4());
      const pose = Q[pn];
      if (pose && pn !== 'body') { M.e.set(pose[0], pose[1], pose[2], 'YZX'); M.q.setFromEuler(M.e); M.s.set(1, pose[3] || 1, 1); }
      else { M.q.identity(); M.s.set(1, 1, 1); }
      M.loc.compose(p.pv, M.q, M.s);
      W.multiplyMatrices(p.parent ? M.world[p.parent] : M.root, M.loc);
      const hide = (p.detail && far) || (p.show && !p.show(a, this.st.day, h));
      rig.meshes[pn].setMatrixAt(k, hide ? M.zero : W);
    }
    if (rig.cy == null) { const bg = rig.parts.body.geo; bg.computeBoundingBox(); rig.cy = (bg.boundingBox.min.y + bg.boundingBox.max.y) / 2; }
    const gp = new THREE.Vector3(wxp, g, wzp);
    return { g: gp, p: new THREE.Vector3(wxp, g + (rig.cy + Q.lift) * sc, wzp), r: rig.size * sc * 0.7, sz: rig.size * sc };
  }
  // 가까이 보기: 선택한 동물 몸 전체가 화면 높이의 약 1/4이 되게. 따라가기: 감쇠된 목표 추적, 시점 각도는 그대로.
  closeZoom() { const r = this.sel && this.agentPos.get(this.sel.id); const sz = r ? (r.sz || r.r * 2) : 0.8; return clamp(46 / (sz * 4.2), 3, 34); }
  animateCam(target, zoom, dur = 0.7) {
    const c = this.camera, ct = this.controls; if (!ct) { c.zoom = zoom; c.updateProjectionMatrix(); return; }
    let dir = c.position.clone().sub(ct.target); if (dir.lengthSq() < 1e-6 || dir.clone().normalize().y > 0.97) dir = new THREE.Vector3(-10, 11, 13);
    dir.normalize().multiplyScalar(45);
    this.camAnim = { t0: ct.target.clone(), t1: target.clone(), p0: c.position.clone(), p1: target.clone().add(dir), off: dir.clone(), z0: c.zoom, z1: zoom, u: 0, dur };
  }
  updateCam(dt) {
    const c = this.camera, ct = this.controls; if (!ct) return;
    if (this.camAnim) {
      const A = this.camAnim; A.u = Math.min(1, A.u + dt / A.dur); const e = A.u * A.u * (3 - 2 * A.u);
      if (this.camMode === 'follow' && this.selCenter) { A.t1.copy(this.selCenter); A.p1.copy(A.t1).add(A.off); }
      ct.target.lerpVectors(A.t0, A.t1, e); c.position.lerpVectors(A.p0, A.p1, e);
      c.zoom = A.z0 + (A.z1 - A.z0) * e; c.updateProjectionMatrix();
      if (A.u >= 1) this.camAnim = null;
    } else if (this.camMode === 'follow' && this.selCenter) {
      const k = 1 - Math.exp(-dt * 3), delta = this.selCenter.clone().sub(ct.target).multiplyScalar(k);
      ct.target.add(delta); c.position.add(delta);
    }
    ct.update();
  }
  // 가까이 보기·따라가기에서 대상과 카메라 사이의 수관만 잠시 걷어 낸다(줄기는 남김)
  updateCutaway() {
    if (!this.trees) return;
    const c = (this.camMode === 'close' || this.camMode === 'follow') && this.sel && this.sel.type === 'agent' && this.selCenter ? this.selCenter : null;
    if (!c && !this.cut) return;
    if (c && this.cut && !this.cutDirty && this.cutC.distanceTo(c) < 0.35 && Math.abs(this.cutZ - this.camera.zoom) < this.cutZ * 0.25) return;
    if (this.cut && !this.cutDirty) for (const [t, k, mc] of this.cut) { t.can.setMatrixAt(k, mc); t.can.instanceMatrix.needsUpdate = true; }
    this.cut = null; this.cutDirty = false; if (!c) return;
    const dir = this.camera.position.clone().sub(this.controls ? this.controls.target : new THREE.Vector3()); dir.y = 0; if (dir.lengthSq() > 1e-6) dir.normalize();
    const halfW = Math.max(1.8, (this.camera.right - this.camera.left) / 2 / this.camera.zoom * 0.85);
    this.cutC = c.clone(); this.cutZ = this.camera.zoom; this.cut = [];
    for (const t of this.trees) {
      for (let k = 0; k < t.slots.length; k++) {
        const px = t.px[k]; if (px !== px) continue;
        const qx = px - c.x, qz = t.pz[k] - c.z, along = qx * dir.x + qz * dir.z, lat = Math.abs(qx * dir.z - qz * dir.x); // 대상 앞쪽(카메라 쪽) 화면 폭 안의 수관
        if ((along > -1.2 && along < 7 && lat < halfW) || Math.hypot(qx, qz) < 1.6) { const mc = new THREE.Matrix4(); t.can.getMatrixAt(k, mc); this.cut.push([t, k, mc]); t.can.setMatrixAt(k, this._m.zero); }
      }
      t.can.instanceMatrix.needsUpdate = true;
    }
  }
  updateSelectionStatic() {
    const a = this.sel && this.st ? this.st.agents.find(z => z.id === this.sel.id) : null;
    if (this.sel && !a && this.sel.type === 'agent') {
      this.selGone = true; this.selCenter = null; this.selPos = null;
      if (this.camMode === 'close' || this.camMode === 'follow') { this.setCamMode('diorama'); this.onSelLost && this.onSelLost(); }
    }
    if (a && a.trail.length > 1) {
      const pts = a.trail.map(([x, y]) => new THREE.Vector3(this.wx(x), (this.pid === 'lake' ? this.st.L * this.vs - 0.1 : this.groundH(x, y)) + 0.06, this.wz(y)));
      this.trail.geometry.dispose(); this.trail.geometry = new THREE.BufferGeometry().setFromPoints(pts); this.trail.visible = true;
    } else this.trail.visible = false;
    if (this.sel && this.sel.type === 'cell') {
      const i = this.sel.i; this.cellMark.visible = true; this.cellMark.position.set(this.wx(i % N + 0.5), Math.max(this.T.elev[i], this.st && this.st.L != null ? this.st.L : -9) * this.vs + 0.1, this.wz(((i / N) | 0) + 0.5));
    } else this.cellMark.visible = false;
  }
  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(v, this.camera);
    // 동물: 화면에서 가장 가까운 개체(몸 크기에 비례한 반경, 최소 18px) — 작은 동물도 누르기 쉽게
    let best = null, bd = 1e9; const W = rect.width, H = rect.height, px = clientX - rect.left, py = clientY - rect.top;
    const worldPerPx = (this.camera.top - this.camera.bottom) / this.camera.zoom / H;
    for (const [id, r] of this.agentPos) {
      const v = r.p.clone().project(this.camera); if (v.z > 1) continue;
      const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H, dd = Math.hypot(sx - px, sy - py), lim = Math.max(18, r.r / worldPerPx * 1.1);
      if (dd < lim && dd / lim < bd) { bd = dd / lim; best = id; }
    }
    if (best != null) return { type: 'agent', id: best };
    const th = rc.intersectObject(this.terrain, false);
    if (th.length) { const p = th[0].point; const x = Math.floor(p.x + N / 2), y = Math.floor(p.z + N / 2); if (x >= 0 && y >= 0 && x < N && y < N) return { type: 'cell', i: y * N + x, x, y }; }
    return null;
  }
  select(s) { if (!s && this.sel && this.camMode === 'follow') { this.sel = null; this.setCamMode('diorama'); this.onSelLost && this.onSelLost(true); } this.sel = s; this.selPos = null; this.selCenter = null; if (s && s.type === 'agent' && this.agentPos.get(s.id)) { const r = this.agentPos.get(s.id); this.selPos = r.g; this.selCenter = r.p; this.selR = r.r; } this.updateSelectionStatic(); }
  // 비교: kind 1 = A에선 물, B에선 드러난 바닥 / 3 = B에서만 잠김 / 2 = 지표 차이 큰 격자
  // side 'A' → 원래 물가 경계(윤곽선 + 옅은 채움), side 'B' → 드러난 바닥(채움 + 윤곽선)
  setDiff(kind, opts = {}) {
    const side = opts.side || 'B';
    if (!this.diffM) {
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.06, 0.96), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }), NN);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NN * 3), 3); m.renderOrder = 12; m.frustumCulled = false; this.scene.add(m); this.diffM = m;
      const o = new THREE.InstancedMesh(new THREE.BoxGeometry(1.04, 0.1, 0.13), new THREE.MeshBasicMaterial({ color: 0xF3D7A6, transparent: true, opacity: 1, depthTest: false, depthWrite: false }), NN * 4);
      o.renderOrder = 13; o.frustumCulled = false; this.scene.add(o); this.diffO = o;
    }
    const d = this.dummy, m = this.diffM, st = this.st, c1 = C('#D5AD72'), c2 = C('#C97872'), c3 = C('#8AB6CF');
    const hOf = i => Math.max(this.T.elev[i] * this.vs, st && st.pondL != null && this.T.pond && this.T.pond[i] ? st.pondL * this.vs : -99, st && st.L != null && this.pid !== 'forest' ? st.L * this.vs : -99) + 0.08;
    let cx = 0, cy = 0, cn = 0, top = -99;
    for (let i = 0; i < NN; i++) {
      let k = kind ? kind[i] : 0; const x = i % N, y = (i / N) | 0;
      if (k === 1) { cx += x + 0.5; cy += y + 0.5; cn++; top = Math.max(top, hOf(i)); }
      if (side === 'A' && k === 3) k = 0;
      d.position.set(this.wx(x + 0.5), hOf(i), this.wz(y + 0.5)); d.rotation.set(0, 0, 0); d.scale.setScalar(k ? 1 : 0.0001); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
      const c = k === 1 ? c1 : k === 3 ? c3 : c2; m.instanceColor.setXYZ(i, c.r, c.g, c.b);
    }
    const o = this.diffO; let n = 0;
    if (kind) for (let i = 0; i < NN; i++) {
      if (kind[i] !== 1) continue; const x = i % N, y = (i / N) | 0, h = hOf(i) + 0.04;
      for (const [dx, dy, rot] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]]) {
        const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < N && ny < N && kind[ny * N + nx] === 1) continue;
        d.position.set(this.wx(x + 0.5 + dx * 0.5), h, this.wz(y + 0.5 + dy * 0.5)); d.rotation.set(0, rot ? Math.PI / 2 : 0, 0); d.scale.setScalar(1); d.updateMatrix(); o.setMatrixAt(n++, d.matrix);
      }
    }
    o.count = n; o.instanceMatrix.needsUpdate = true;
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    this.diffSide = side; this.diffLabel = opts.label || (side === 'A' ? '원래 물가 경계' : '드러난 물가'); this.diffBaseOp = side === 'A' ? 0.28 : 0.85; m.material.opacity = this.diffBaseOp;
    this.diffC = cn ? [cx / cn, cy / cn, top / this.vs] : null;
  }
  emphasizeDiff(ms = 2400) { this.diffEmph = performance.now() + ms; }

  // 장면 라벨: 공간을 읽게 하는 지점들의 화면 좌표
  anchors() {
    const T = this.T, st = this.st, out = [];
    const proj = (x, y, h) => { const v = new THREE.Vector3(this.wx(x), h, this.wz(y)).project(this.camera); const r = this.canvas.getBoundingClientRect(); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height, v.z < 1]; };
    const add = (id, txt, x, y, h) => { const [px, py, ok] = proj(x, y, h); if (ok) out.push({ id, txt, x: px, y: py }); };
    const selA = this.sel && this.sel.type === 'agent' && st ? st.agents.find(z => z.id === this.sel.id) : null;
    if (selA && this.selCenter) { const r = this.agentPos.get(selA.id); const v = this.selCenter.clone(); v.y += (r ? r.r : 0.4) * 1.3 + 0.15; const q = v.project(this.camera), rc = this.canvas.getBoundingClientRect(); if (q.z < 1) out.push({ id: 'sel', sel: true, txt: `${SPECIES[selA.sp].name} · ${selA.beh}${selA.age < 25 ? ' · 어린 개체' : ''}`, x: (q.x + 1) / 2 * rc.width, y: (1 - q.y) / 2 * rc.height }); }
    if (selA && (this.camMode === 'close' || this.camMode === 'follow')) return out;
    if (this.pid === 'forest' && st) {
      let hi = 0; for (let i = 0; i < NN; i++) if (T.elev[i] > T.elev[hi]) hi = i;
      add('ridge', '능선 · 신갈나무', hi % N + 0.5, ((hi / N) | 0) + 0.5, T.elev[hi] + 2.2);
      const vy = 14, vx = T.stream.findIndex((s, i) => s && ((i / N) | 0) === vy) % N; add('valley', '계곡 · 서어나무', vx - 2.5, vy, T.elev[vy * N + vx] + 2.0);
      let pc = -1; for (let i = 0; i < NN; i++) if (T.pond && T.pond[i] && (pc < 0 || T.elev[i] < T.elev[pc])) pc = i;
      const depth = (st.pondL - T.pondBottom);
      add('pond', `웅덩이 수심 ${depth.toFixed(2)} m`, pc % N + 0.5, ((pc / N) | 0) - 1.5, st.pondL + 0.4);
      add('cut', '지형 단면 · 표토 → 기반암', 3, N - 0.2, -1.2);
      if (this.diffC) add('diff', this.diffLabel, this.diffC[0], this.diffC[1] + 1.2, this.diffC[2] + 1.6);
    } else if (this.pid === 'wetland' && st) {
      add('chan', `수로 · 수위 ${st.L.toFixed(2)} m`, 0.46 * N, N * 0.62, st.L * this.vs + 0.6);
      add('ox', '우각호', 0.78 * N, 0.34 * N, st.L * this.vs + 0.6);
      add('cut', '지형 단면', 3, N - 0.2, -1.2);
      if (this.diffC) add('diff', this.diffLabel, this.diffC[0], this.diffC[1], this.diffC[2] + 1.2);
    } else if (st) {
      add('deep', `심수층 DO ${st.DOb.toFixed(1)} mg/L`, N / 2, 0.66 * N, 0.6);
      add('lit', '얕은 연안 · 마름', N / 2 - 10, 0.6 * N, 0.8);
      add('cut', '수심 단면 · 성층', N / 2, N - 0.2, -1.6);
    }
    return out;
  }
  dispose() { this.renderer.dispose(); this.controls && this.controls.dispose(); this.scene.traverse(o => { o.geometry && o.geometry.dispose(); }); }
}
const ci2 = (x, y) => clamp(y | 0, 0, N - 1) * N + clamp(x | 0, 0, N - 1);
const thetaOfWet = (st, i) => 10 + 30 * st.W[i] / 150;

// ---------- 2D 상단 지도 (저사양·모션 감소 대체, 썸네일) ----------
export { drawMap, MAP_COLORS } from './map2d.js';
