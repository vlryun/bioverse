// BIOVERSE — Living Diorama renderer (Three.js, orthographic 2.5D)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N, SPECIES, PRESETS } from './data.js';
import { getTerrain, canopyFrac, thetaOf, cellDO, wetCell } from './sim.js';

const NN = N * N;
const C = (h) => new THREE.Color(h);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const BASE = -3.2; // diorama base depth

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
function treeGeo(kind) {
  if (kind === 'pinus') {
    const a = new THREE.ConeGeometry(0.42, 0.7, 6); a.translate(0, 0.95, 0);
    const b = new THREE.ConeGeometry(0.32, 0.6, 6); b.translate(0, 1.35, 0);
    const c = new THREE.ConeGeometry(0.2, 0.45, 6); c.translate(0, 1.68, 0);
    return mergeGeometries([a, b, c].map(g => g.toNonIndexed()));
  }
  const g = new THREE.IcosahedronGeometry(kind === 'carpinus' ? 0.46 : 0.52, 0);
  g.scale(1, kind === 'carpinus' ? 1.25 : 1.0, 1); g.translate(0, kind === 'carpinus' ? 1.15 : 1.05, 0); return g.toNonIndexed();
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
      ct.enableDamping = true; ct.dampingFactor = 0.08; ct.minZoom = 0.55; ct.maxZoom = 5; ct.maxPolarAngle = 1.35; ct.target.set(0, 0, 0);
      ct.addEventListener('change', () => this.onCam && this.onCam());
    }
    sc.add(new THREE.HemisphereLight(0xdbe9df, 0x3b3122, 1.25));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d8, 2.1); sun.position.set(-18, 30, 14); sun.castShadow = !opts.lite;
    sun.shadow.mapSize.set(1536, 1536); const s = sun.shadow.camera; s.left = -24; s.right = 24; s.top = 24; s.bottom = -24; s.near = 1; s.far = 90; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.03;
    sc.add(sun);
    this.buildTerrain(); this.buildLife(); this.buildFx();
    this.resize(); this.alpha = 1; this.sel = null;
  }
  wx(x) { return x - N / 2; } wz(y) { return y - N / 2; }
  hAt(x, y) { const i = clamp(y | 0, 0, N - 1) * N + clamp(x | 0, 0, N - 1); return this.T.elev[i] * this.vs; }
  setCamDiorama() { const c = this.camera; c.position.set(-26, 30, 34); c.up.set(0, 1, 0); c.lookAt(0, 0, 0); c.zoom = this.opts.zoom || 1; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.set(0, 0, 0); this.controls.update(); } }
  setCamMode(m) {
    this.camMode = m; const c = this.camera;
    if (m === 'diorama') this.setCamDiorama();
    else if (m === 'top') { c.position.set(0.001, 60, 0.01); c.lookAt(0, 0, 0); c.zoom = 1.05; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.set(0, 0, 0); this.controls.update(); } }
    else if (m === 'close') { const t = this.selPos || new THREE.Vector3(0, 0, 0); c.position.set(t.x - 10, t.y + 11, t.z + 13); c.zoom = 3; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.copy(t); this.controls.update(); } }
    else if (m === 'follow') { c.zoom = 3.2; c.updateProjectionMatrix(); }
    this.onCam && this.onCam();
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
    const g = new THREE.PlaneGeometry(N - 1, N - 1, N - 1, N - 1); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let k = 0; k < pos.count; k++) { const x = Math.round(pos.getX(k) + (N - 1) / 2), y = Math.round(pos.getZ(k) + (N - 1) / 2); pos.setY(k, T.elev[y * N + x] * vs); }
    g.computeVertexNormals();
    this.tCol = new Float32Array(pos.count * 3); g.setAttribute('color', new THREE.BufferAttribute(this.tCol, 3));
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
    const mesh = this.terrain = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.castShadow = true; this.scene.add(mesh);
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
      for (let k = 0; k < wg.attributes.position.count; k++) { const y = wg.attributes.position.getY(k); const c = C('#ffffff').lerp(C('#4a6f8a'), 1 - y); wc[k * 3] = c.r; wc[k * 3 + 1] = c.g; wc[k * 3 + 2] = c.b; }
      this.waterMat = new THREE.MeshStandardMaterial({ color: 0x4c90a8, transparent: true, opacity: 0.62, roughness: 0.15, metalness: 0.05, vertexColors: true, depthWrite: false });
      this.water = new THREE.Mesh(wg, this.waterMat); this.water.renderOrder = 2; this.scene.add(this.water);
    }
    if (this.pid === 'forest') {
      const idx = []; for (let i = 0; i < NN; i++) if (T.stream[i]) idx.push(i);
      this.streamIdx = idx;
      const sm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 1), new THREE.MeshStandardMaterial({ color: 0x5f9fbf, roughness: 0.2, transparent: true, opacity: 0.85 }), idx.length);
      this.stream = sm; this.scene.add(sm);
    }
  }
  buildLife() {
    const sc = this.scene, T = this.T; this.inst = {};
    const dummy = this.dummy = new THREE.Object3D();
    // trees
    if (this.pid === 'forest') {
      this.trees = [];
      const trunkG = new THREE.CylinderGeometry(0.06, 0.09, 0.8, 5); trunkG.translate(0, 0.4, 0);
      for (const k of ['quercus', 'carpinus', 'pinus']) {
        const slots = [];
        for (let i = 0; i < NN; i++) for (let s = 0; s < 2; s++) slots.push([i, s]);
        const can = new THREE.InstancedMesh(treeGeo(k), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), slots.length);
        const tr = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), slots.length);
        can.castShadow = true; can.receiveShadow = true; tr.castShadow = true;
        can.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(slots.length * 3), 3);
        sc.add(can); sc.add(tr); this.trees.push({ k, can, tr, slots });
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
    // animals
    for (const sid of this.pre.species) {
      if (SPECIES[sid].unit !== 'agent') continue;
      const m = new THREE.InstancedMesh(animalGeo(sid), new THREE.MeshStandardMaterial({ color: C(SPECIES[sid].color), roughness: 0.8, flatShading: true }), 450);
      m.castShadow = true; m.count = 0; m.userData.sp = sid; m.frustumCulled = false; this.inst[sid] = m; sc.add(m);
    }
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
    this.st = st; const T = this.T, vs = this.vs, d = this.dummy;
    const col = this.tCol, tmp = new THREE.Color();
    const pid = this.pid;
    const dry = C('#8a6a43'), lush = C('#5f8f3f'), forestFloor = C('#3f6a34'), burnt = C('#26211d'), mud = C('#6b5a3e'), sand = C('#a99572'), grass = C('#6f9350'), deep = C('#2f4a3c');
    for (let i = 0; i < NN; i++) {
      if (pid === 'forest') {
        // 숲 바닥은 식생량으로만 약하게 변하고, 물 상태는 물가 격자에서 직접 보인다
        const u = clamp(st.und[i] / 230);
        tmp.copy(C('#6f7a45')).lerp(lush, clamp(0.35 + u * 0.65)).lerp(forestFloor, canopyFrac(st, i) * 0.35);
        if (T.pond && T.pond[i]) {
          const above = T.elev[i] - st.pondL;
          if (above > 0.02 && T.elev[i] > T.pondSpill + 0.05) tmp.lerp(lush, 0.15);
          else if (above > 0.02) { tmp.set('#b59c72').lerp(C('#8a7350'), clamp(1 - above / 0.5) * 0.7); if (above > 0.9) tmp.lerp(lush, 0.5); } // 드러난 바닥, 물가 쪽은 젖은 진흙
          else tmp.set('#3f4a3c');
        } else if (T.stream[i]) {
          tmp.copy(st.q[i] > 0.9 ? C('#43523f') : C('#b6aa8c'));
        }
        if (st.fire[i] === 2) tmp.lerp(burnt, 0.85); if (st.fire[i] === 1) tmp.set('#e0632e');
      } else if (pid === 'wetland') {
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
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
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
      } else if (pid === 'forest') tmp.set('#4f93ad');
      else tmp.set('#4b8aa3').lerp(C('#6a7a4a'), 0.25);
      this.waterMat.color.copy(tmp);
    }
    if (this.stream) {
      this.streamIdx.forEach((i, k) => { const x = i % N, y = (i / N) | 0, q = st.q[i]; d.position.set(this.wx(x + 0.5), T.elev[i] * vs + 0.05, this.wz(y + 0.5)); d.scale.set(q > 0.9 ? clamp(0.28 + Math.sqrt(q) / 5, 0.3, 1.05) : 0.0001, 1, 1.02); d.rotation.set(0, 0, 0); d.updateMatrix(); this.stream.setMatrixAt(k, d.matrix); });
      this.stream.instanceMatrix.needsUpdate = true;
    }
    // trees
    if (this.trees) {
      const healthy = { quercus: C('#4f7f3a'), carpinus: C('#3f7a4e'), pinus: C('#2b5a44') }, stress = C('#a7924a'), dead = C('#4a4038');
      for (const t of this.trees) {
        const healthC = healthy[t.k];
        t.slots.forEach(([i, s], k) => {
          const cov = st.cov[t.k][i]; const order = { quercus: 0, carpinus: 1, pinus: 2 }[t.k];
          const present = hashf(i, s * 7 + order * 31) < cov * 0.95 && cov > 0.04;
          const x = i % N + 0.15 + hashf(i, s + 11 + order * 5) * 0.7 - 0.5, y = ((i / N) | 0) + 0.15 + hashf(i, s + 23 + order * 3) * 0.7 - 0.5;
          if (!present) { d.scale.set(0, 0, 0); d.updateMatrix(); t.can.setMatrixAt(k, d.matrix); t.tr.setMatrixAt(k, d.matrix); return; }
          const lmax = t.k === 'pinus' ? 6 : 5, vit = clamp(st.lai[t.k][i] / lmax);
          const sz = (t.k === 'pinus' ? 0.95 : t.k === 'quercus' ? 0.85 : 0.72) + 0.45 * hashf(i, s + 41);
          d.position.set(this.wx(x + 0.5), this.hAt(x + 0.5, y + 0.5) - 0.05, this.wz(y + 0.5)); d.rotation.set(0, hashf(i, s) * 6.28, 0);
          d.scale.set(sz, sz * (0.9 + 0.3 * hashf(i, s + 3)), sz); d.updateMatrix(); t.tr.setMatrixAt(k, d.matrix);
          const cs = st.fire[i] === 2 ? 0.25 : 0.45 + 0.55 * vit; d.scale.set(sz * cs, sz * (0.9 + 0.3 * hashf(i, s + 3)) * Math.max(cs, 0.8), sz * cs); d.updateMatrix(); t.can.setMatrixAt(k, d.matrix);
          tmp.copy(stress).lerp(healthC, clamp(vit * 1.3 - 0.2)); if (st.fire[i] === 2) tmp.copy(dead); if (st.fire[i] === 1) tmp.set('#e2702f');
          t.can.instanceColor.setXYZ(k, tmp.r, tmp.g, tmp.b);
        });
        t.can.instanceMatrix.needsUpdate = true; t.tr.instanceMatrix.needsUpdate = true; t.can.instanceColor.needsUpdate = true;
      }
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
    const counts = {};
    for (const sid in this.inst) counts[sid] = 0;
    const a2 = alpha * alpha * (3 - 2 * alpha);
    for (const a of st.agents) {
      const m = this.inst[a.sp]; if (!m) continue; const k = counts[a.sp]++; if (k >= 450) continue;
      const x = a.px + (a.x - a.px) * a2, y = a.py + (a.y - a.py) * a2;
      let h = this.hAt(x, y);
      if (this.pid === 'lake') { const dep = st.L - T.elev[ci2(x, y)]; h = (st.L - Math.min(dep * (a.sp === 'carassius' ? 0.75 : 0.25), dep - 0.2) - 0.15) * vs; }
      if (this.pid === 'wetland' && (a.sp === 'lutra') && st.L * vs > h) h = st.L * vs - 0.08;
      if (this.pid === 'wetland' && a.sp === 'pelophylax' && st.L * vs > h) h = st.L * vs - 0.02;
      const ang = Math.atan2(a.y - a.py, a.x - a.px);
      const bob = (a.x !== a.px ? Math.abs(Math.sin(time * 9 + a.id)) * 0.05 : 0);
      const juv = a.age < 25 ? 0.6 : 1;
      d.position.set(this.wx(x), h + bob, this.wz(y)); d.rotation.set(0, -ang, 0); d.scale.setScalar(juv * (this.opts.animalScale || 1.25)); d.updateMatrix(); m.setMatrixAt(k, d.matrix);
      if (this.sel && this.sel.id === a.id) { this.selPos = new THREE.Vector3(this.wx(x), h, this.wz(y)); }
    }
    for (const sid in this.inst) { this.inst[sid].count = Math.min(450, counts[sid]); this.inst[sid].instanceMatrix.needsUpdate = true; }
    // selection
    if (this.sel && this.selPos) { this.ring.visible = true; this.ring.position.copy(this.selPos).y += 0.05; this.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 4)); }
    else this.ring.visible = false;
    if (this.camMode === 'follow' && this.selPos && this.controls) { this.controls.target.lerp(this.selPos, 0.12); const off = new THREE.Vector3(-10, 11, 13); this.camera.position.lerp(this.selPos.clone().add(off), 0.12); }
    // rain & smoke
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position; for (let k = 0; k < p.count; k++) { let y = p.getY(k) - 0.35; if (y < 0) y += 14; p.setY(k, y); } p.needsUpdate = true; }
    if (this.smoke.visible) {
      const p = this.smoke.geometry.attributes.position, fc = this.fireCells;
      for (let k = 0; k < p.count; k++) { const i = fc[k % fc.length]; const ph = ((time * 0.35 + hashf(k, 9)) % 1); p.setXYZ(k, this.wx(i % N + 0.5) + (hashf(k, 4) - 0.5) + ph * 1.5, T.elev[i] * vs + 0.5 + ph * 6, this.wz(((i / N) | 0) + 0.5) + (hashf(k, 5) - 0.5)); }
      p.needsUpdate = true; this.smoke.material.color.set(Math.sin(time * 8) > 0 ? 0x6b6762 : 0x77706a);
    }
    if (this.controls && this.camMode !== 'follow') this.controls.update(); else if (this.controls) this.controls.update();
    if (this.diffM) { const on = this.diffEmph && performance.now() < this.diffEmph; const p = on ? 0.5 + 0.5 * Math.sin(performance.now() / 110) : 0; this.diffM.material.opacity = Math.min(1, this.diffBaseOp + p * 0.5); this.diffO.material.color.set(on && p > 0.5 ? 0xffffff : 0xF3D7A6); }
    this.renderer.render(this.scene, this.camera);
  }
  updateSelectionStatic() {
    const a = this.sel && this.st ? this.st.agents.find(z => z.id === this.sel.id) : null;
    if (this.sel && !a && this.sel.type === 'agent') { this.selGone = true; }
    if (a && a.trail.length > 1) {
      const pts = a.trail.map(([x, y]) => new THREE.Vector3(this.wx(x), (this.pid === 'lake' ? this.st.L * this.vs - 0.1 : this.hAt(x, y)) + 0.12, this.wz(y)));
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
    const meshes = Object.values(this.inst);
    const hits = rc.intersectObjects(meshes, false);
    if (hits.length) {
      const h = hits[0], sp = h.object.userData.sp; let k = -1;
      for (const a of this.st.agents) { if (a.sp !== sp) continue; k++; if (k === h.instanceId) return { type: 'agent', id: a.id }; }
    }
    const th = rc.intersectObject(this.terrain, false);
    if (th.length) { const p = th[0].point; const x = Math.floor(p.x + N / 2), y = Math.floor(p.z + N / 2); if (x >= 0 && y >= 0 && x < N && y < N) return { type: 'cell', i: y * N + x, x, y }; }
    return null;
  }
  select(s) { this.sel = s; this.selPos = null; this.updateSelectionStatic(); }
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
export const MAP_COLORS = { water: '#5f97b8', veg: '#4f7a45', bare: '#b59c72', fire: '#e0632e', burnt: '#2a2420' };
// opts: { diff: Uint8Array, side: 'A'|'B', emph: bool, agents: bool }
export function drawMap(cv, st, opts = {}) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, s = Math.min(W, H) / N, T = getTerrain(st.pid);
  ctx.clearRect(0, 0, W, H);
  const ox = (W - s * N) / 2, oy = (H - s * N) / 2, kind = opts.diff, side = opts.side || 'B';
  for (let i = 0; i < NN; i++) {
    const x = i % N, y = (i / N) | 0; let c;
    if (st.pid === 'forest') {
      const u = clamp(st.und[i] / 230), cf = canopyFrac(st, i);
      if (st.fire[i] === 2) c = MAP_COLORS.burnt; else if (st.fire[i] === 1) c = MAP_COLORS.fire;
      else if (wetCell(st, i)) { const dd = T.pond && T.pond[i] ? clamp((st.pondL - T.elev[i]) / 1.2) : 0.2; c = `rgb(${80 - 30 * dd | 0},${140 - 30 * dd | 0},${185 - 10 * dd | 0})`; }
      else if ((T.pond && T.pond[i]) || T.stream[i]) c = MAP_COLORS.bare;
      else c = `rgb(${96 - 40 * u - 20 * cf | 0},${104 + 50 * u + 20 * cf | 0},${58 + 10 * u | 0})`;
    }
    else if (st.pid === 'wetland') { const dd = st.L - T.elev[i], cv2 = st.cov.phragmites[i] + st.cov.typha[i] + st.cov.zizania[i]; c = dd > 0.03 ? (cv2 > 0.35 ? `rgb(${70 + 40 * cv2 | 0},${120 + 30 * cv2 | 0},${120 - 40 * cv2 | 0})` : MAP_COLORS.water) : dd > -0.25 && cv2 < 0.2 ? MAP_COLORS.bare : `rgb(${110 - 30 * cv2 | 0},${130 + 10 * cv2 | 0},76)`; }
    else { const dd = st.L - T.elev[i]; c = dd > 0 ? (st.duck[i] > 0.3 ? '#7cbf4e' : `rgb(${40 + st.Mc | 0},${100 + Math.min(80, st.Mc * 2) | 0},${160 - Math.min(80, dd * 10) | 0})`) : dd > -0.6 ? MAP_COLORS.bare : '#6f9350'; }
    ctx.fillStyle = c; ctx.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5);
  }
  if (kind) {
    for (let i = 0; i < NN; i++) {
      const k = kind[i]; if (!k) continue; const x = i % N, y = (i / N) | 0;
      if (k === 1) ctx.fillStyle = side === 'A' ? 'rgba(213,173,114,.25)' : 'rgba(213,173,114,.92)';
      else if (k === 3) { if (side === 'A') continue; ctx.fillStyle = 'rgba(138,182,207,.85)'; }
      else ctx.fillStyle = 'rgba(201,120,114,.45)';
      ctx.fillRect(ox + x * s, oy + y * s, s + 0.5, s + 0.5);
    }
    ctx.strokeStyle = opts.emph ? '#ffffff' : '#F3D7A6'; ctx.lineWidth = Math.max(1.5, s * (opts.emph ? 0.28 : 0.16)); ctx.lineCap = 'square'; ctx.beginPath();
    for (let i = 0; i < NN; i++) {
      if (kind[i] !== 1) continue; const x = i % N, y = (i / N) | 0, X0 = ox + x * s, Y0 = oy + y * s;
      const no = (dx, dy) => { const nx = x + dx, ny = y + dy; return !(nx >= 0 && ny >= 0 && nx < N && ny < N && kind[ny * N + nx] === 1); };
      if (no(0, -1)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0 + s, Y0); }
      if (no(0, 1)) { ctx.moveTo(X0, Y0 + s); ctx.lineTo(X0 + s, Y0 + s); }
      if (no(-1, 0)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0, Y0 + s); }
      if (no(1, 0)) { ctx.moveTo(X0 + s, Y0); ctx.lineTo(X0 + s, Y0 + s); }
    }
    ctx.stroke();
  }
  if (opts.agents !== false) for (const a of st.agents) { ctx.fillStyle = SPECIES[a.sp].color; ctx.beginPath(); ctx.arc(ox + a.x * s, oy + a.y * s, Math.max(1.2, s * 0.32), 0, 6.283); ctx.fill(); }
}
