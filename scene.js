// BIOVERSE — 관찰 장면 렌더러 (Three.js, 원근 카메라)
// 모든 위치·피복·수위·눈·산호 상태·산불 상태는 시뮬레이션 상태(st)에서 읽는다. 그래픽용으로 값을 만들지 않는다.
// 지형: 셀 중심 격자의 Catmull-Rom 보간 + 미세 기복, 시뮬레이션 영역 밖은 가장자리 지형이 이어지다 안개로 사라진다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { N, SPECIES, PRESETS } from './data.js';
import { getTerrain, canopyFrac, thetaOf, wetCell, ECO2 } from './sim.js';
import { RIG_BUILDERS, DISPLAY_SCALE, poseFor, poseGeneric, isHidden } from './animals.js';

const NN = N * N, MG = 12, SUB = 3; // MG: 영역 밖으로 이어지는 지형 폭(셀), SUB: 셀당 정점 분할
const C = h => new THREE.Color(h);
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function hashf(i, k) { let h = (i * 374761393 + k * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h >>> 0) / 4294967296; }
function vnoise(x, y, k) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hashf(((a + 4096) & 8191) * 8209 + ((b + 4096) & 8191), k);
  return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy;
}
const LEGACY_RIG = new Set(['hydropotes', 'capreolus', 'sus', 'sciurus']);

// ---------- 생태계별 관찰 조건(빛·대기·카메라). A/B 비교의 두 장면은 같은 생태계이므로 같은 노출을 쓴다 ----------
const SETUP = {
  forest: { sky: '#b8c4bb', sun: ['#ffe2b5', 2.3, [-30, 26, 14]], hemi: ['#d6e2d4', '#4f4330', 1.05], exp: 1.0, az: -0.66, pol: 0.98, dist: 50, rock: '#7f7a70', bed: '#4a4a3a', water: ['#5f8f86', '#2a4a48'], wa: [0.45, 0.9], relief: 1.2 },
  wetland: { sky: '#c4cbc0', sun: ['#ffe6c2', 2.1, [-28, 22, 18]], hemi: ['#dfe6da', '#5a5038', 1.1], exp: 1.0, az: -0.5, pol: 0.95, dist: 50, rock: '#8a8270', bed: '#5a5238', water: ['#6f9290', '#36564e'], wa: [0.4, 0.85], relief: 0.6 },
  lake: { sky: '#c2cfd2', sun: ['#fff0d8', 2.2, [-26, 30, 16]], hemi: ['#dde6e8', '#5a5038', 1.05], exp: 1.0, az: -0.55, pol: 0.92, dist: 52, rock: '#8a8478', bed: '#6a6248', water: ['#4f95a8', '#1f4a60'], wa: [0.38, 0.92], relief: 1.0 },
  rainforest: { sky: '#c3ccc0', sun: ['#fff1d6', 1.9, [-18, 34, 12]], hemi: ['#e2ead8', '#3f3a26', 1.3], exp: 1.02, az: -0.7, pol: 0.97, dist: 52, rock: '#6a6656', bed: '#5a4c34', water: ['#8a7a52', '#5a4a30'], wa: [0.55, 0.95], relief: 0.8 },
  savanna: { sky: '#e2d6bc', sun: ['#ffd9a0', 2.6, [-34, 22, 10]], hemi: ['#f0e4c8', '#6a5434', 1.0], exp: 0.98, az: -0.6, pol: 0.98, dist: 50, rock: '#9a8466', bed: '#7a6040', water: ['#8aa69a', '#4f6f6a'], wa: [0.5, 0.9], relief: 0.8 },
  desert: { sky: '#e6dccb', sun: ['#fff0d0', 2.8, [-22, 36, 8]], hemi: ['#f4ead6', '#7a5e3e', 0.95], exp: 0.94, az: -0.62, pol: 0.97, dist: 50, rock: '#9a7a5e', bed: '#a08060', water: ['#8aa6a0', '#5a7a70'], wa: [0.5, 0.9], relief: 1.2 },
  tundra: { sky: '#cdd6dc', sun: ['#f4f0ea', 1.9, [-34, 16, 20]], hemi: ['#e4eaee', '#5a5444', 1.2], exp: 1.0, az: -0.58, pol: 0.98, dist: 50, rock: '#8a8a84', bed: '#5a5a4a', water: ['#7a9aa0', '#3a5a64'], wa: [0.5, 0.9], relief: 1.4 },
  taiga: { sky: '#c4ccd0', sun: ['#f6eedc', 1.9, [-32, 18, 18]], hemi: ['#e0e6ea', '#4a4434', 1.15], exp: 1.0, az: -0.6, pol: 0.98, dist: 50, rock: '#7a7a74', bed: '#4a4a3a', water: ['#6a8a90', '#2a4a54'], wa: [0.5, 0.9], relief: 1.2 },
  grassland: { sky: '#cdd7dc', sun: ['#ffe8c0', 2.5, [-34, 24, 10]], hemi: ['#e8ecdc', '#5e5034', 1.0], exp: 0.98, az: -0.62, pol: 1.0, dist: 50, rock: '#8a8270', bed: '#6a5a3a', water: ['#7a9a9a', '#3a5a5a'], wa: [0.5, 0.9], relief: 1.0 },
  alpine: { sky: '#bccfdf', sun: ['#fff6e6', 2.5, [-30, 30, 14]], hemi: ['#e4eef6', '#5a5244', 1.1], exp: 0.98, az: -0.5, pol: 0.95, dist: 54, rock: '#8f8d86', bed: '#5a5a4a', water: ['#6a9ab0', '#2a5a70'], wa: [0.5, 0.9], relief: 2.5 },
  coral: { sky: '#a8d2de', sun: ['#fff6e0', 2.4, [-20, 36, 12]], hemi: ['#e0f2f6', '#4a7a80', 1.2], exp: 1.0, az: -0.55, pol: 0.9, dist: 46, rock: '#a09a88', bed: '#d2c6a0', water: ['#1f98b0', '#0c3f70'], wa: [0.3, 0.72], relief: 0 },
  island: { sky: '#bad6de', sun: ['#fff2d8', 2.5, [-28, 30, 12]], hemi: ['#e6f0f2', '#5a5040', 1.05], exp: 0.98, az: -0.6, pol: 0.95, dist: 54, rock: '#3e3a36', bed: '#b8aa88', water: ['#4fb0c0', '#1a5078'], wa: [0.35, 0.88], relief: 1.5 },
};

// ---------- 식물 원형(절차 모델, 외부 에셋 없음) ----------
function vcol(g, top, bottom) { // 위→아래 색 그라데이션(위가 밝고 아래가 어두운 자연 차폐)
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = p.count, a = new Float32Array(n * 3), ct = C(top), cb = C(bottom || top), t = new THREE.Color();
  g.computeBoundingBox(); const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y;
  for (let i = 0; i < n; i++) { t.copy(cb).lerp(ct, y1 > y0 ? (p.getY(i) - y0) / (y1 - y0) : 1); a[i * 3] = t.r; a[i * 3 + 1] = t.g; a[i * 3 + 2] = t.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const ico = (r, x, y, z, sx = 1, sy = 1, sz = 1, d = 1) => { const g = new THREE.IcosahedronGeometry(r, d); g.scale(sx, sy, sz); g.translate(x, y, z); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (hashf(Math.round(p.getX(i) * 997 + p.getY(i) * 131), Math.round(p.getZ(i) * 619) + 3) - 0.5) * 0.18; p.setXYZ(i, x + (p.getX(i) - x) * k, y + (p.getY(i) - y) * k, z + (p.getZ(i) - z) * k); } const nr = g.attributes.normal, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.set((p.getX(i) - x) / (sx * sx), (p.getY(i) - y) / (sy * sy), (p.getZ(i) - z) / (sz * sz)).normalize(); nr.setXYZ(i, v.x, v.y, v.z); } return g.index ? g.toNonIndexed() : g; }; // 잎덩이: 약간 울퉁불퉁한 구
const cone = (r, h, x, y, z, s = 7) => { const g = new THREE.ConeGeometry(r, h, s); g.translate(x, y, z); return g.toNonIndexed(); };
const cyl = (r1, r2, h, x, y, z, s = 6, rz = 0, rx = 0) => { const g = new THREE.CylinderGeometry(r1, r2, h, s); g.translate(0, h / 2, 0); if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); g.translate(x, y, z); return g.toNonIndexed(); };
const merge = gs => { const g = mergeGeometries(gs.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of ['uv', 'uv1', 'color']) if (y.attributes[a]) y.deleteAttribute(a); if (!y.attributes.normal) y.computeVertexNormals(); return y; })); return g; }; // 각 부품의 부드러운 법선을 유지
const AO = (g, lo = 0.62) => { g = vcol(g, '#ffffff', new THREE.Color(lo, lo, lo).getStyle()); const c = g.attributes.color; for (let i = 0; i < c.count; i++) { const j = 0.88 + 0.24 * hashf(i, 41); c.setXYZ(i, c.getX(i) * j, c.getY(i) * j, c.getZ(i) * j); } return g; }; // 색은 인스턴스 색이 정한다(잎 얼룩 변이 포함)
function blades(n, h, w, lean, seed, r0 = 0.12) { // 풀잎 묶음: 가는 삼각형 n장
  const P = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.283 + hashf(k, seed) * 0.8, r = r0 * (0.3 + hashf(k, seed + 1) * 0.7), hh = h * (0.6 + 0.5 * hashf(k, seed + 2)), l = lean * (0.5 + hashf(k, seed + 3));
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r, tx = bx + Math.cos(a) * l, tz = bz + Math.sin(a) * l, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    P.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, hh, tz);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals();
  const nrm = g.attributes.normal; for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * 0.4, 0.9, nrm.getZ(i) * 0.4); // 풀잎은 위를 향한 법선 → 평평한 빛
  return g;
}
// parts: [geo, 색 고정(문자열) 또는 null(인스턴스 색), 그림자]
const ARCH = {
  oak: () => [[AO(merge([ico(0.5, 0, 1.12, 0, 1.25, 0.62, 1.2), ico(0.34, 0.42, 1.0, 0.18, 1, 0.7, 1), ico(0.32, -0.38, 1.04, -0.2, 1, 0.7, 1), ico(0.3, 0.05, 1.38, -0.32, 1, 0.65, 1), ico(0.28, -0.1, 1.36, 0.35, 1, 0.65, 1)])), null, 1], [vcol(merge([cyl(0.055, 0.1, 0.9, 0, 0, 0), cyl(0.03, 0.045, 0.45, 0.02, 0.62, 0, 5, -0.7), cyl(0.03, 0.045, 0.42, -0.02, 0.6, 0.04, 5, 0.75)]), '#5a4a3a', '#3a3028'), '#ffffff', 1]],
  hornbeam: () => [[AO(merge([ico(0.4, 0, 1.3, 0, 0.95, 1.45, 0.95), ico(0.26, 0.15, 1.72, 0.05), ico(0.24, -0.16, 1.05, -0.08)])), null, 1], [vcol(cyl(0.055, 0.085, 1.0, 0, 0, 0), '#7a7a70', '#4a4a44'), '#ffffff', 1]],
  pine: () => [[AO(merge([[0.5, 0.62, 0.95], [0.42, 0.56, 1.3], [0.34, 0.5, 1.62], [0.25, 0.44, 1.92], [0.14, 0.36, 2.18]].map(([r, h, y]) => cone(r, h, 0, y, 0)))), null, 1], [vcol(cyl(0.05, 0.085, 1.05, 0, 0, 0), '#5a4434', '#3a2c22'), '#ffffff', 1]],
  spruce: () => [[AO(merge([0, 1, 2, 3, 4, 5, 6].map(k => cone(0.36 - k * 0.045, 0.5, 0, 0.7 + k * 0.33, 0)))), null, 1], [vcol(cyl(0.04, 0.06, 0.8, 0, 0, 0), '#4a3a2e', '#2e241c'), '#ffffff', 1]],
  larch: () => [[AO(merge([0, 1, 2, 3, 4].map(k => cone(0.46 - k * 0.08, 0.55, 0, 0.85 + k * 0.36, 0, 9)))), null, 1], [vcol(cyl(0.045, 0.075, 1.0, 0, 0, 0), '#6a5444', '#4a3a2e'), '#ffffff', 1]],
  birch: () => {
    const tr = vcol(merge([cyl(0.04, 0.06, 1.5, 0, 0, 0), cyl(0.02, 0.03, 0.5, 0.02, 0.9, 0, 5, -0.5)]), '#efebe2', '#d8d2c6');
    const p = tr.attributes.position, c = tr.attributes.color; for (let i = 0; i < p.count; i++) if (Math.sin(p.getY(i) * 31 + p.getX(i) * 40) > 0.82) c.setXYZ(i, 0.15, 0.13, 0.12);
    return [[AO(merge([ico(0.3, 0, 1.55, 0, 0.9, 1.2, 0.9), ico(0.22, 0.2, 1.3, 0.1), ico(0.2, -0.18, 1.8, -0.06), ico(0.18, 0.05, 1.2, -0.22)])), null, 1], [tr, '#ffffff', 1]];
  },
  emergent: () => [[AO(merge([ico(0.95, 0, 3.45, 0, 1.25, 0.5, 1.2), ico(0.65, 0.7, 3.3, 0.3, 1, 0.55, 1), ico(0.62, -0.65, 3.35, -0.3, 1, 0.55, 1), ico(0.5, 0.1, 3.75, 0.1, 1, 0.6, 1)])), null, 1], [vcol(merge([cyl(0.09, 0.14, 3.3, 0, 0, 0), ...[0, 1, 2, 3].map(k => { const g = new THREE.ConeGeometry(0.16, 0.5, 3); g.scale(0.25, 1, 1); g.rotateY(k * 1.57); g.translate(Math.cos(k * 1.57) * 0.1, 0.25, -Math.sin(k * 1.57) * 0.1); return g.toNonIndexed(); }), cyl(0.04, 0.06, 0.9, 0, 2.8, 0, 5, -0.9), cyl(0.04, 0.06, 0.9, 0, 2.8, 0, 5, 0.9)]), '#a49a84', '#6a6250'), '#ffffff', 1]],
  broad: () => [[AO(merge([ico(0.75, 0, 2.5, 0, 1.1, 0.7, 1.1), ico(0.5, 0.5, 2.3, 0.2), ico(0.5, -0.45, 2.35, -0.25), ico(0.45, 0.1, 2.85, 0.1)])), null, 1], [vcol(cyl(0.07, 0.11, 2.2, 0, 0, 0), '#6a5a44', '#3a3024'), '#ffffff', 1]],
  acacia: () => [[AO(merge([ico(0.85, 0, 1.45, 0, 1.25, 0.2, 1.15, 2), ico(0.5, 0.55, 1.38, 0.2, 1, 0.22, 1), ico(0.45, -0.5, 1.4, -0.25, 1, 0.22, 1)])), null, 1], [vcol(merge([cyl(0.05, 0.08, 0.8, 0, 0, 0), cyl(0.03, 0.045, 0.75, 0, 0.7, 0, 5, -0.6), cyl(0.03, 0.045, 0.75, 0, 0.7, 0, 5, 0.55), cyl(0.025, 0.04, 0.6, 0, 0.7, 0, 5, 0, 0.6)]), '#5a4a3a', '#3a2e24'), '#ffffff', 1]],
  saguaro: () => [[AO(merge([cyl(0.11, 0.12, 1.9, 0, 0, 0, 10), ico(0.11, 0, 1.9, 0, 1, 0.6, 1), cyl(0.07, 0.07, 0.35, 0.1, 0.75, 0, 8, -1.45), cyl(0.07, 0.07, 0.6, 0.42, 0.78, 0, 8), ico(0.07, 0.42, 1.38, 0, 1, 0.6, 1), cyl(0.065, 0.065, 0.3, -0.1, 1.05, 0, 8, 1.45), cyl(0.065, 0.065, 0.45, -0.38, 1.07, 0, 8), ico(0.065, -0.38, 1.52, 0, 1, 0.6, 1)]), 0.7), null, 1]],
  creosote: () => [[AO(merge([ico(0.24, 0, 0.22, 0, 1, 0.85, 1), ico(0.18, 0.18, 0.18, 0.08), ico(0.17, -0.15, 0.2, -0.1)])), null, 0]],
  shrub: () => [[AO(merge([ico(0.26, 0, 0.2, 0, 1, 0.75, 1), ico(0.18, 0.18, 0.16, 0.06), ico(0.17, -0.14, 0.17, -0.1)])), null, 0]],
  fern: () => { const g = blades(7, 0.38, 0.06, 0.32, 21, 0.03); return [[AO(g, 0.5), null, 0]]; },
  mat: () => [[AO(merge([ico(0.3, 0, 0.03, 0, 1, 0.18, 1), ico(0.2, 0.2, 0.03, 0.1, 1, 0.2, 1)])), null, 0]],
  cotton: () => [[AO(blades(7, 0.22, 0.012, 0.05, 31, 0.05), 0.5), null, 0], [vcol(merge([0, 1, 2, 3].map(k => ico(0.035, Math.cos(k * 1.6) * 0.05, 0.25 + hashf(k, 3) * 0.05, Math.sin(k * 1.6) * 0.05, 1, 1.2, 1, 0))), '#ffffff', '#e8e8e0'), '#ffffff', 0]],
  tallgrass: () => [[AO(blades(11, 0.5, 0.018, 0.14, 41, 0.1), 0.45), null, 0]],
  shortgrass: () => [[AO(blades(9, 0.22, 0.016, 0.08, 51, 0.09), 0.5), null, 0]],
  reed: () => [[AO(merge([blades(6, 1.0, 0.014, 0.08, 61, 0.05), ...[0, 1, 2].map(k => cyl(0.006, 0.008, 1.15, Math.cos(k * 2.1) * 0.05, 0, Math.sin(k * 2.1) * 0.05, 4))]), 0.55), null, 0], [vcol(merge([0, 1, 2].map(k => ico(0.05, Math.cos(k * 2.1) * 0.05 + 0.03, 1.2, Math.sin(k * 2.1) * 0.05, 0.8, 1.8, 0.8, 0))), '#c8b088', '#9a8060'), '#ffffff', 0]],
  cattail: () => [[AO(blades(7, 0.85, 0.02, 0.06, 71, 0.05), 0.55), null, 0], [vcol(merge([0, 1].map(k => merge([cyl(0.005, 0.006, 0.9, k * 0.06 - 0.03, 0, 0, 4), cyl(0.028, 0.028, 0.16, k * 0.06 - 0.03, 0.78, 0, 7)]))), '#6a4a2e', '#5a4a30'), '#ffffff', 0]],
  wildrice: () => [[AO(blades(8, 0.95, 0.016, 0.3, 81, 0.06), 0.5), null, 0]],
  duckweed: () => { const g = merge([0, 1, 2, 3, 4].map(k => { const c = new THREE.CircleGeometry(0.06 + hashf(k, 5) * 0.04, 6); c.rotateX(-Math.PI / 2); c.translate((hashf(k, 1) - 0.5) * 0.5, 0, (hashf(k, 2) - 0.5) * 0.5); return c.toNonIndexed(); })); return [[AO(g, 0.9), null, 0]]; },
  trapa: () => { const g = merge([0, 1, 2, 3, 4, 5, 6, 7].map(k => { const c = new THREE.CircleGeometry(0.09, 4); c.scale(1, 0.75, 1); c.rotateX(-Math.PI / 2); c.translate(0.12, 0, 0); c.rotateY(k * 0.785); return c.toNonIndexed(); })); return [[AO(g, 0.85), null, 0]]; },
  edel: () => [[AO(blades(8, 0.08, 0.02, 0.1, 91, 0.02), 0.7), null, 0], [vcol(merge([0, 1, 2, 3, 4, 5].map(k => { const c = new THREE.ConeGeometry(0.018, 0.08, 3); c.rotateZ(-Math.PI / 2); c.translate(0.04, 0.11, 0); c.rotateY(k * 1.047); return c.toNonIndexed(); }).concat([ico(0.02, 0, 0.115, 0, 1, 0.6, 1, 0)])), '#f6f4ec', '#d8d6c8'), '#ffffff', 0]],
  rhodo: () => [[AO(merge([ico(0.3, 0, 0.18, 0, 1.2, 0.6, 1.1), ico(0.2, 0.25, 0.14, 0.1, 1, 0.6, 1)])), null, 0], [vcol(merge([0, 1, 2, 3, 4, 5, 6, 7].map(k => ico(0.04, Math.cos(k * 0.8) * 0.22 * (0.5 + hashf(k, 2) * 0.5), 0.3 + hashf(k, 3) * 0.05, Math.sin(k * 0.8) * 0.22 * (0.5 + hashf(k, 2) * 0.5), 1, 1, 1, 0))), '#d86a8a', '#b04a6a'), '#ffffff', 0]],
  opuntia: () => [[AO(merge([ico(0.14, 0, 0.18, 0, 0.9, 1.1, 0.25), ico(0.12, 0.12, 0.4, 0.02, 0.85, 1.05, 0.25), ico(0.12, -0.1, 0.38, -0.02, 0.85, 1.05, 0.25), ico(0.1, 0.02, 0.58, 0, 0.85, 1.0, 0.25)])), null, 1]],
  acropora: () => { const P = [cyl(0.04, 0.06, 0.2, 0, 0, 0, 6)]; for (let k = 0; k < 9; k++) { const a = k * 0.7, t = 0.4 + 0.45 * hashf(k, 7); P.push(cyl(0.018, 0.03, 0.42 + 0.2 * hashf(k, 8), Math.cos(a) * 0.05, 0.12, Math.sin(a) * 0.05, 5, Math.cos(a) * t, -Math.sin(a) * t)); } return [[AO(merge(P), 0.55), null, 0]]; },
  porites: () => [[AO(merge([ico(0.3, 0, 0.12, 0, 1.1, 0.6, 1.0), ico(0.2, 0.2, 0.2, 0.1, 1, 0.8, 1), ico(0.18, -0.15, 0.22, -0.08, 1, 0.8, 1), ico(0.15, 0.02, 0.32, 0.05, 1, 0.8, 1)]), 0.6), null, 0]],
  anemone: () => { const P = [ico(0.22, 0, 0.04, 0, 1, 0.25, 1)]; for (let k = 0; k < 26; k++) { const a = k * 2.4, r = 0.18 * Math.sqrt((k + 0.5) / 26); const c = new THREE.ConeGeometry(0.018, 0.09, 4); c.translate(Math.cos(a) * r, 0.1, Math.sin(a) * r); P.push(c.toNonIndexed()); } return [[AO(merge(P), 0.7), null, 0]]; },
  rock: () => { const g = new THREE.DodecahedronGeometry(0.22, 0); g.scale(1.2, 0.6, 1); g.translate(0, 0.06, 0); return [[AO(g, 0.7), null, 1]]; },
  mushroom: () => [[vcol(merge([cyl(0.05, 0.05, 0.5, -0.25, 0.04, 0, 7, -Math.PI / 2), ...[0, 1, 2, 3].map(k => merge([cyl(0.008, 0.01, 0.05, -0.1 + k * 0.07, 0.06, 0.05, 5), ico(0.03, -0.1 + k * 0.07, 0.115, 0.05, 1, 0.45, 1, 0)]))]), '#8a6a48', '#4a3a2a'), '#ffffff', 0]],
};
// 격자 종 → 원형. k: 셀당 자리 수, env: land | emergent | float | reef, s: 크기
const PLANT = {
  quercus: { a: 'oak', k: 2, c: '#5b7a36', s: 0.85 }, carpinus: { a: 'hornbeam', k: 2, c: '#6e8a55', s: 0.72 }, pinus: { a: 'pine', k: 2, c: '#2c4a37', s: 0.95 },
  phragmites: { a: 'reed', k: 5, env: 'emergent', c: '#8a9a52', s: 1 }, typha: { a: 'cattail', k: 4, env: 'emergent', c: '#5d7a3c', s: 1 }, zizania: { a: 'wildrice', k: 4, env: 'emergent', c: '#7fa55a', s: 1 },
  spirodela: { a: 'duckweed', k: 6, env: 'float', c: '#8fd05a', s: 1 }, trapa: { a: 'trapa', k: 3, env: 'float', c: '#3f7d3c', s: 1 },
  ceiba: { a: 'emergent', k: 1, c: '#2f6a3a', s: 1 }, bertholletia: { a: 'broad', k: 2, c: '#4a7436', s: 0.9 },
  vachellia: { a: 'acacia', k: 1, c: '#6d7a3a', s: 1 }, carnegiea: { a: 'saguaro', k: 2, c: '#5f8a4a', s: 1 }, larrea: { a: 'creosote', k: 3, c: '#7d8a4a', s: 1 },
  salix_arctica: { a: 'mat', k: 3, c: '#7a8a5a', s: 1 }, eriophorum: { a: 'cotton', k: 4, c: '#8a9a6a', s: 1 },
  picea: { a: 'spruce', k: 2, c: '#24453a', s: 1 }, betula: { a: 'birch', k: 2, c: '#8a9a4a', s: 0.9 },
  andropogon: { a: 'tallgrass', k: 4, c: '#6f8a4a', s: 1 }, schizachyrium: { a: 'shortgrass', k: 4, c: '#a08a5a', s: 1.2 },
  leontopodium: { a: 'edel', k: 3, c: '#a8b0a0', s: 1.2 }, rhododendron: { a: 'rhodo', k: 2, c: '#3f5a3a', s: 1 }, larix: { a: 'larch', k: 2, c: '#7a9a4a', s: 0.9 },
  acropora: { a: 'acropora', k: 3, env: 'reef', c: '#e8805a', s: 1.7 }, porites: { a: 'porites', k: 2, env: 'reef', c: '#d8b060', s: 1.9 }, stichodactyla: { a: 'anemone', k: 1, env: 'reef', c: '#9ac07a', s: 1.3 },
  opuntia: { a: 'opuntia', k: 2, c: '#6a8a4a', s: 1.2 },
};
const SNOWY = { tundra: 1, taiga: 1, alpine: 1 };
// 시뮬레이션 필드로 정해지는 바닥 식생·바위(종 피복과 별개). v: 양(0~1), h: 높이 배율
function fillers(pid, T) {
  const sw = st => i => (st.g && st.g.swe ? st.g.swe[i] : 0);
  switch (pid) {
    case 'forest': return [{ a: 'shrub', k: 3, c: '#6b7d47', v: (st, i) => (wetCell(st, i) || (T.pond && T.pond[i]) || T.stream[i] || st.fire[i] === 1) ? 0 : clamp(st.und[i] / 230) * 0.95, col: (st, i, t) => t.lerp(C('#9a8a5a'), clamp((20 - thetaOf(st, i)) / 12) * 0.6) }, { a: 'mushroom', k: 1, c: '#ffffff', v: (st, i) => st.fire[i] ? 0 : (st.fruit || 0) * st.cov.quercus[i] * 0.5 }];
    case 'rainforest': return [{ a: 'fern', k: 3, c: '#3f6a34', v: (st, i) => clamp(st.g.und[i] / 190) }];
    case 'savanna': return [{ a: 'tallgrass', k: 5, c: '#b8a466', v: (st, i) => T.pool[i] ? 0 : 0.95, h: (st, i) => clamp(st.g.gr[i] / 300, 0.08, 1.3), col: (st, i, t) => t.lerp(C('#8a9a4a'), clamp(st.g.sm[i] * 1.2)) }, { a: 'rock', k: 1, c: '#9a8466', v: () => 0.04 }];
    case 'desert': return [{ a: 'rock', k: 2, c: '#9a7a5e', v: (st, i) => clamp(T.rock[i] * 0.9) }, { a: 'shortgrass', k: 1, c: '#a89a68', v: (st, i) => T.arroyo[i] ? 0.5 : 0.08 }];
    case 'tundra': { const s = sw; return [{ a: 'shortgrass', k: 4, c: '#7a8a50', v: (st, i) => st.g.swe[i] > 15 ? 0 : 0.9, h: (st, i) => clamp(st.g.fo[i] / 70, 0.2, 1.2) }, { a: 'rock', k: 1, c: '#8a8a84', v: () => 0.07 }]; }
    case 'taiga': return [{ a: 'shrub', k: 2, c: '#5a6a3a', v: (st, i) => st.g.swe[i] > 35 ? 0 : clamp(st.g.hb[i] / 120), h: () => 0.8 }];
    case 'grassland': return [{ a: 'tallgrass', k: 4, c: '#8f9a48', v: () => 0.9, h: (st, i) => clamp(st.g.gb[i] / 420, 0.08, 1.4), col: (st, i, t) => t.lerp(C('#b8a272'), clamp(1 - st.g.gb[i] / 250) * 0.7) }];
    case 'alpine': return [{ a: 'shortgrass', k: 4, c: '#7a9a50', v: (st, i) => st.g.swe[i] > 10 ? 0 : clamp(st.g.md[i] / 160), h: (st, i) => clamp(st.g.md[i] / 150, 0.3, 1.1) }, { a: 'rock', k: 2, c: '#8f8d86', v: (st, i) => T.elev[i] > 2550 ? 0.55 : 0.06 }];
    case 'coral': return [{ a: 'rock', k: 1, c: '#a09a88', v: (st, i) => T.zone[i] ? 0.12 : 0 }];
    case 'island': return [{ a: 'rock', k: 2, c: '#3a3634', v: (st, i) => T.elev[i] > 0 && !T.corr[i] ? 0.3 : 0 }, { a: 'shortgrass', k: 2, c: '#9a9a5a', v: (st, i) => T.elev[i] > 0.4 ? 0.35 : 0 }];
    default: return [];
  }
}

// ---------- 불꽃·연기용 텍스처 ----------
function radialTex(stops) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [o, col] of stops) g.addColorStop(o, col); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

export function sharedRenderer(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.style.cssText = `position:fixed;left:-9999px;width:${w}px;height:${h}px`; document.body.appendChild(cv);
  const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, preserveDrawingBuffer: true }); r.release = () => { r.dispose(); r.forceContextLoss(); cv.remove(); }; return r;
}
export class Diorama {
  constructor(canvas, pid, opts = {}) {
    this.canvas = canvas; this.pid = pid; this.opts = opts; this.T = getTerrain(pid); this.pre = PRESETS[pid]; this.E = ECO2[pid];
    this.vs = this.T.vscale; this.S = SETUP[pid] || SETUP.forest; this.time = { value: 0 }; this.events = [];
    // 썸네일처럼 여러 장면을 잇달아 그릴 때는 렌더러(WebGL 컨텍스트) 하나를 함께 쓴다 — 브라우저의 컨텍스트 수 제한을 넘지 않게
    if (opts.renderer) this.canvas = canvas = opts.renderer.domElement;
    const r = this.renderer = opts.renderer || new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: !!opts.preserve, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = this.S.exp;
    r.shadowMap.enabled = !opts.lite; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = this.scene = new THREE.Scene(); const sky = C(this.S.sky);
    sc.background = sky; sc.fog = new THREE.Fog(sky, 60, 140);
    this.camera = new THREE.PerspectiveCamera(30, 1.6, 0.1, 600);
    sc.add(new THREE.HemisphereLight(C(this.S.hemi[0]), C(this.S.hemi[1]), this.S.hemi[2]));
    const fill = new THREE.DirectionalLight(0xb4c6d0, 0.35); fill.position.set(24, 14, -18); sc.add(fill);
    const sun = this.sun = new THREE.DirectionalLight(C(this.S.sun[0]), this.S.sun[1]); sun.position.set(...this.S.sun[2]); sun.castShadow = !opts.lite;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; const s = sun.shadow.camera; s.left = -24; s.right = 24; s.top = 24; s.bottom = -24; s.near = 1; s.far = 120; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
    sc.add(sun); sc.add(sun.target);
    this.buildTerrain(); this.buildWater(); this.buildPlants(); this.buildLife(); this.buildFx();
    this.resize();
    this.camMode = 'diorama'; this.setCamDiorama();
    if (!opts.noControls) {
      const ct = this.controls = new OrbitControls(this.camera, canvas);
      ct.enableDamping = true; ct.dampingFactor = 0.08; ct.minDistance = 1.2; ct.maxDistance = 160; ct.maxPolarAngle = opts.maxPolar || 1.45; ct.zoomToCursor = true; ct.target.copy(this.camTarget);
      ct.addEventListener('change', () => this.onCam && this.onCam()); ct.update();
    }
    this.alpha = 1; this.sel = null;
  }
  wx(x) { return x - N / 2; } wz(y) { return y - N / 2; }
  // ---------- 높이: 셀 중심 격자의 Catmull-Rom 보간(영역 밖은 가장자리 값 + 완만한 기복) ----------
  elevAt(x, y) {
    const E = this.T.elev, u = x - 0.5, v = y - 0.5, i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const at = (a, b) => E[clamp(b, 0, N - 1) * N + clamp(a, 0, N - 1)];
    const row = jj => cr(at(i - 1, jj), at(i, jj), at(i + 1, jj), at(i + 2, jj), fu);
    let h = cr(row(j - 1), row(j), row(j + 1), row(j + 2), fv);
    const out = Math.max(0, -x, x - N, -y, y - N);
    if (out > 0 && this.S.relief) h += (vnoise(x / 7, y / 7, 33) - 0.35) * this.S.relief * Math.min(1, out / 6) / this.vs * 0.9;
    return h;
  }
  micro(x, y) { return (vnoise(x * 1.7, y * 1.7, 7) - 0.5) * 0.08 + (vnoise(x * 4.3, y * 4.3, 8) - 0.5) * 0.03; }
  groundH(x, y) { return this.elevAt(x, y) * this.vs + this.micro(x, y); }
  hAt(x, y) { return this.groundH(x, y); }
  cellOf(x, y) { return clamp(Math.floor(y), 0, N - 1) * N + clamp(Math.floor(x), 0, N - 1); }
  bil(A, x, y) { // 셀 배열 이중선형(영역 밖은 가장자리 값)
    const u = clamp(x - 0.5, 0, N - 1.0001), v = clamp(y - 0.5, 0, N - 1.0001), i = u | 0, j = v | 0, fu = u - i, fv = v - j, o = j * N + i;
    return (A[o] * (1 - fu) + A[o + 1] * fu) * (1 - fv) + (A[o + N] * (1 - fu) + A[o + N + 1] * fu) * fv;
  }
  // ---------- 카메라 ----------
  setCamDiorama() {
    this.camAnim = null; const c = this.camera, S = this.S, k = this.fitK || 1, d = S.dist * k / (this.opts.zoom || 1);
    const t = this.camTarget = new THREE.Vector3(0, this.midH || 0, 0);
    c.position.set(t.x + d * Math.sin(S.pol) * Math.sin(S.az), t.y + d * Math.cos(S.pol), t.z + d * Math.sin(S.pol) * Math.cos(S.az)); c.up.set(0, 1, 0); c.lookAt(t); c.zoom = 1; c.updateProjectionMatrix();
    if (this.controls) { this.controls.target.copy(t); this.controls.update(); }
  }
  setCamMode(m) {
    this.camMode = m; const c = this.camera;
    if (m === 'diorama') this.setCamDiorama();
    else if (m === 'top') { this.camAnim = null; const t = new THREE.Vector3(0, this.midH || 0, 0), d = (N * 0.62 * (this.fitK || 1)) / Math.tan(THREE.MathUtils.degToRad(c.fov / 2)); c.position.set(0.001, t.y + d, 0.01); c.lookAt(t); c.zoom = 1; c.updateProjectionMatrix(); if (this.controls) { this.controls.target.copy(t); this.controls.update(); } }
    else if (m === 'close') { const has = this.sel && this.sel.type === 'agent' && this.selCenter; this.animateCam(has ? this.selCenter : (this.selPos || new THREE.Vector3(0, this.midH || 0, 0)), has ? this.closeZoom() : 14); }
    else if (m === 'follow') { if (this.selCenter) this.animateCam(this.selCenter, this.closeZoom() * 1.3); }
    this.onCam && this.onCam();
  }
  // 비교 화면: 대표 변화가 일어나는 곳(물가·숲 가장자리 등)을 같은 각도·같은 거리로
  focusShore(on, center) {
    this.camAnim = null; const T = this.T;
    let p = center;
    if (!p && on && T.pond) { let sx = 0, sy = 0, n = 0; for (let i = 0; i < NN; i++) if (T.pond[i]) { sx += i % N + 0.5; sy += ((i / N) | 0) + 0.5; n++; } p = [sx / n, sy / n]; }
    if (!on || !p) { this.setCamDiorama(); return; }
    const t = new THREE.Vector3(this.wx(p[0]) * 0.8, this.groundH(p[0], p[1]), this.wz(p[1]) * 0.8), c = this.camera, S = this.S, d = S.dist * 0.5 * (this.fitK || 1);
    c.position.set(t.x + d * Math.sin(S.pol * 0.92) * Math.sin(S.az), t.y + d * Math.cos(S.pol * 0.92), t.z + d * Math.sin(S.pol * 0.92) * Math.cos(S.az)); c.up.set(0, 1, 0); c.lookAt(t); c.updateProjectionMatrix();
    this.camMode = 'diorama'; this.camTarget = t; if (this.controls) { this.controls.target.copy(t); this.controls.update(); }
  }
  copyCamera(o) { const c = this.camera; c.position.copy(o.camera.position); c.quaternion.copy(o.camera.quaternion); c.zoom = o.camera.zoom; c.fov = o.camera.fov; c.updateProjectionMatrix(); if (this.controls && o.controls) this.controls.target.copy(o.controls.target); }
  resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 200, c = this.camera;
    this.renderer.setSize(w, h, false); c.aspect = w / h;
    this.fitK = c.aspect < 1.25 ? Math.min(2.2, 1.25 / c.aspect) : 1;
    const sh = this.opts.shiftX && w > 860 ? this.opts.shiftX : 0;
    if (sh) c.setViewOffset(w, h, -sh * w, 0, w, h); else c.clearViewOffset();
    c.updateProjectionMatrix();
  }

  // ---------- 지형 ----------
  buildTerrain() {
    const T = this.T, span = N + 2 * MG, seg = span * SUB;
    const g = new THREE.PlaneGeometry(span, span, seg, seg); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, nv = pos.count;
    const vX = this.vX = new Float32Array(nv), vY = this.vY = new Float32Array(nv), vE = this.vE = new Float32Array(nv), vN = this.vN = new Float32Array(nv * 2);
    let lo = 1e9, hi = -1e9;
    for (let k = 0; k < nv; k++) {
      const x = pos.getX(k) + N / 2, y = pos.getZ(k) + N / 2; vX[k] = x; vY[k] = y;
      const e = this.elevAt(x, y); vE[k] = e; const h = e * this.vs + this.micro(x, y); pos.setY(k, h);
      if (x >= 0 && x <= N && y >= 0 && y <= N) { lo = Math.min(lo, h); hi = Math.max(hi, h); }
      vN[k * 2] = vnoise(x * 2.3, y * 2.3, 11); vN[k * 2 + 1] = vnoise(x / 2.2, y / 2.2, 12);
    }
    this.midH = (lo + hi) / 2 * 0.6; this.loH = lo; this.hiH = hi;
    g.computeVertexNormals();
    const nrm = g.attributes.normal, vS = this.vS = new Float32Array(nv); for (let k = 0; k < nv; k++) vS[k] = 1 - nrm.getY(k);
    g.setAttribute('color', new THREE.BufferAttribute(this.tCol = new Float32Array(nv * 3), 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    mat.onBeforeCompile = sh => { // 세계 좌표 잡음으로 지면 결(낙엽·자갈·풀 얼룩)을 더한다 — 텍스처 없이
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float gn = vn(vWP.xz * 3.1) * 0.5 + vn(vWP.xz * 9.7) * 0.32 + vn(vWP.xz * 23.0) * 0.18;
diffuseColor.rgb *= 0.8 + 0.36 * gn;`);
    };
    const m = this.terrain = new THREE.Mesh(g, mat); m.receiveShadow = true; this.scene.add(m);
    this.CC = new Float32Array(NN * 3);
  }
  // 물 높이(셀, 고도 단위). 물 없는 셀은 -1e3. 경계 보간을 위해 이웃 수위로 한 칸 넓힌다.
  levels(st) {
    const T = this.T, pid = this.pid, L = this.Lv || (this.Lv = new Float32Array(NN)), E = this.E;
    let glob = null;
    if (pid === 'wetland' || pid === 'lake') glob = st.L; else if (pid === 'rainforest') glob = st.stage; else if (pid === 'coral' || pid === 'island') glob = 0;
    if (glob != null) { L.fill(glob); this.globL = glob; return L; }
    this.globL = null; L.fill(-1e3);
    if (pid === 'forest') { for (let i = 0; i < NN; i++) { if (T.pond && T.pond[i] && st.pondL > T.elev[i]) L[i] = st.pondL; else if (T.stream[i] && st.q[i] > 0.9) L[i] = T.elev[i] + 0.1 / this.vs; } }
    else if (E && E.depth) for (let i = 0; i < NN; i++) { const d = E.depth(st, i, T); if (d > 0.01) L[i] = T.elev[i] + d; }
    const src = Float32Array.from(L);
    for (let i = 0; i < NN; i++) if (src[i] < -500) { const x = i % N, y = (i / N) | 0; let m = -1e3; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const xx = x + a, yy = y + b; if (xx >= 0 && yy >= 0 && xx < N && yy < N) m = Math.max(m, src[yy * N + xx]); } L[i] = m; }
    return L;
  }
  waterTop(x, y) { if (!this.Lv) return -1e9; const l = this.globL != null ? this.globL : this.bil(this.Lv, x, y); return l < -500 ? -1e9 : l * this.vs; }
  buildWater() {
    const pid = this.pid;
    if (!['forest', 'wetland', 'lake', 'rainforest', 'savanna', 'coral', 'island'].includes(pid)) return;
    const tg = this.terrain.geometry, g = new THREE.BufferGeometry();
    g.setAttribute('position', tg.attributes.position.clone()); g.setIndex(tg.index); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(tg.attributes.position.count * 3).map((v, i) => i % 3 === 1 ? 1 : 0), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.wCol = new Float32Array(tg.attributes.position.count * 4), 4));
    const mat = this.waterMat = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: ['coral', 'island'].includes(this.pid) ? 0.38 : 0.16, metalness: 0.0, depthWrite: false });
    const tU = this.time;
    mat.onBeforeCompile = sh => { // 잔물결: 시간에 따라 흔들리는 법선
      sh.uniforms.uT = tU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform float uT;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 q = vWP.xz; float w1 = sin(q.x * 2.1 + uT * 1.3) + sin(q.y * 1.7 - uT * 1.1) + 0.5 * sin((q.x + q.y) * 4.3 + uT * 2.2);
float w2 = cos(q.x * 1.9 - uT * 1.2) + cos(q.y * 2.3 + uT * 0.9) + 0.5 * cos((q.x - q.y) * 3.7 - uT * 1.8);
normal = normalize(normal + (viewMatrix * vec4(w1 * 0.035, 0.0, w2 * 0.035, 0.0)).xyz);`);
    };
    const m = this.water = new THREE.Mesh(g, mat); m.renderOrder = 2; m.receiveShadow = true; this.scene.add(m);
  }

  // ---------- 식물(인스턴스) ----------
  buildPlants() {
    const T = this.T, sc = this.scene; this.groups = [];
    const mkGroup = (arch, k, def) => {
      const parts = ARCH[arch](), slots = [];
      for (let i = 0; i < NN; i++) for (let s = 0; s < k; s++) {
        const salt = arch.length * 131 + s * 17 + (def.salt || 0);
        const x = i % N + hashf(i, salt + 1), y = ((i / N) | 0) + hashf(i, salt + 2);
        const cl = vnoise(x / 3.2, y / 3.2, 500 + arch.length) * 0.9 + vnoise(x / 1.3, y / 1.3, 600) * 0.3; // 군락(자연스러운 무리)
        slots.push({ i, x, y, r: hashf(i, salt + 3), r2: hashf(i, salt + 4), cl, rot: hashf(i, salt + 5) * 6.283, sz: 0.78 + 0.44 * hashf(i, salt + 6), tilt: (hashf(i, salt + 7) - 0.5) * 0.12 });
      }
      const meshes = parts.map(([geo, fixed, shadow]) => {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
        const m = new THREE.InstancedMesh(geo, mat, slots.length); m.castShadow = !!shadow && !this.opts.lite; m.receiveShadow = true; m.frustumCulled = false;
        const ic = new THREE.InstancedBufferAttribute(new Float32Array(slots.length * 3).fill(1), 3); m.instanceColor = ic; m.userData.fixed = !!fixed; sc.add(m); return m;
      });
      const grp = { arch, slots, meshes, ...def, base: C(def.c) }; this.groups.push(grp); return grp;
    };
    for (const sid of this.pre.species) { const P = PLANT[sid]; if (!P || SPECIES[sid].unit !== 'grid') continue; mkGroup(P.a, P.k, { sp: sid, c: P.c, env: P.env || 'land', s: P.s, tree: ['oak', 'hornbeam', 'pine', 'spruce', 'larch', 'birch', 'emergent', 'broad', 'acacia'].includes(P.a) }); }
    fillers(this.pid, T).forEach((f, n) => mkGroup(f.a, f.k, { fill: f, c: f.c, env: 'land', s: 1, salt: 900 + n * 37 }));
  }
  covArr(st, sp) { return (st.cov && st.cov[sp]) || (sp === 'spirodela' ? st.duck : sp === 'trapa' ? st.trapa : null); }

  // ---------- 동물 ----------
  buildLife() {
    const sc = this.scene; this.rigs = {}; this.mem = new Map(); this.agentPos = new Map(); this.prevDay = null;
    const rigMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    for (const sid of this.pre.species) {
      if (SPECIES[sid].unit !== 'agent' || !RIG_BUILDERS[sid]) continue;
      const rig = RIG_BUILDERS[sid](); rig.legacy = LEGACY_RIG.has(sid); rig.scale = DISPLAY_SCALE[sid] * (this.opts.animalScale ? this.opts.animalScale / 1.25 : 1);
      rig.order = Object.keys(rig.parts); rig.meshes = {};
      for (const pn of rig.order) {
        const p = rig.parts[pn];
        const m = new THREE.InstancedMesh(p.geo, rigMat, 400); m.count = 0; m.frustumCulled = false; m.castShadow = !this.opts.lite && !p.detail; m.receiveShadow = true;
        m.userData.sp = sid; sc.add(m); rig.meshes[pn] = m; p.pv = new THREE.Vector3().fromArray(p.pivot);
      }
      this.rigs[sid] = rig;
    }
    this._m = { root: new THREE.Matrix4(), loc: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YZX'), s: new THREE.Vector3(), v: new THREE.Vector3(), zero: new THREE.Matrix4().makeScale(0, 0, 0), world: {} };
    // 접지 그림자(동물 발밑의 부드러운 그늘)
    const bt = this.blobTex = radialTex([[0, 'rgba(0,0,0,0.55)'], [0.5, 'rgba(0,0,0,0.25)'], [1, 'rgba(0,0,0,0)']]);
    const bg = new THREE.PlaneGeometry(1, 1); bg.rotateX(-Math.PI / 2);
    this.blob = new THREE.InstancedMesh(bg, new THREE.MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 600); this.blob.count = 0; this.blob.frustumCulled = false; this.blob.renderOrder = 1; sc.add(this.blob);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf3d7a6, transparent: true, opacity: 0.95, depthTest: false }));
    this.ring.renderOrder = 10; this.ring.visible = false; sc.add(this.ring);
    this.trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xd5ad72, depthTest: false, transparent: true }));
    this.trail.renderOrder = 10; sc.add(this.trail);
    this.cellMark = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 4, 1).rotateY(Math.PI / 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf3d7a6, transparent: true, opacity: 0.9, depthTest: false }));
    this.cellMark.visible = false; this.cellMark.renderOrder = 9; sc.add(this.cellMark);
  }
  buildFx() {
    const sc = this.scene;
    const n = 900, rp = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { rp[k * 3] = (hashf(k, 1) - 0.5) * N * 1.3; rp[k * 3 + 1] = hashf(k, 2) * 16; rp[k * 3 + 2] = (hashf(k, 3) - 0.5) * N * 1.3; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xb8d0e0, size: 0.08, transparent: true, opacity: 0.7, depthWrite: false })); this.rain.visible = false; sc.add(this.rain);
    // 불꽃: 교차한 두 장의 판(가산 혼합) — 실제 연소 격자(fire = 1)에만, 최대 개수 제한
    const fg = merge([new THREE.PlaneGeometry(0.7, 1.3).translate(0, 0.62, 0), new THREE.PlaneGeometry(0.7, 1.3).translate(0, 0.62, 0).rotateY(Math.PI / 2)]);
    const ft = radialTex([[0, 'rgba(255,240,190,1)'], [0.25, 'rgba(255,170,60,0.95)'], [0.6, 'rgba(230,80,20,0.55)'], [1, 'rgba(120,20,0,0)']]);
    this.flames = new THREE.InstancedMesh(fg, new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), 180); this.flames.count = 0; this.flames.frustumCulled = false; this.flames.renderOrder = 6; sc.add(this.flames);
    this.fireLight = new THREE.PointLight(0xff7a30, 0, 14, 1.6); sc.add(this.fireLight);
    const sm = 420, sp = new Float32Array(sm * 3); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.smoke = new THREE.Points(sg, new THREE.PointsMaterial({ map: radialTex([[0, 'rgba(120,114,108,0.7)'], [1, 'rgba(120,114,108,0)']]), color: 0x9a948c, size: 1.6, transparent: true, opacity: 0.5, depthWrite: false })); this.smoke.visible = false; sc.add(this.smoke);
    // 경계선(연소 전선·비교 표시) — 지면을 따라 놓는 얇은 띠
    const bm = new THREE.BoxGeometry(1.0, 0.05, 0.09);
    this.front = new THREE.InstancedMesh(bm, new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0.95, depthTest: false, toneMapped: false }), NN * 2); this.front.count = 0; this.front.renderOrder = 11; this.front.frustumCulled = false; sc.add(this.front);
    this.evGroup = new THREE.Group(); sc.add(this.evGroup);
    this.fireCells = [];
  }

  // ---------- 상태 → 장면 ----------
  setState(st, inputs) {
    if (inputs) this.events = inputs.filter(e => e && e.kind === 'event' && e.cx != null);
    if (!(st === this.prevSt || (this.prevDay != null && st.day === this.prevDay + 1))) this.mem.clear();
    this.prevDay = st.day; this.prevSt = st; this.st = st;
    this.levels(st); this.paintGround(st); this.paintWater(st); this.placePlants(st); this.updateFire(st); this.updateEvents();
    this.rain.visible = !this.opts.lite && st.w && st.w.P > 0.8;
    if (this.rain.visible) { const snow = st.w.T < 0; this.rain.material.size = snow ? 0.16 : 0.08; this.rain.material.color.set(snow ? 0xffffff : 0xb8d0e0); this.rain.material.opacity = clamp(0.3 + st.w.P / 25, 0, 0.85); this.snowing = snow; }
    this.updateSelectionStatic();
  }
  cellColors(st) { // 셀 지표색(0~1 rgb)
    const T = this.T, pid = this.pid, CC = this.CC, E = this.E, tmp = new THREE.Color();
    for (let i = 0; i < NN; i++) {
      if (pid === 'wetland') { const dd = st.L - T.elev[i]; tmp.set(dd > 0 ? '#5f5440' : dd > -0.35 ? '#8a7a56' : '#6f8a4e'); if (dd < 0 && dd > -0.35) tmp.lerp(C('#6f6a48'), clamp(1 + dd / 0.35) * 0.5); if (dd <= -0.35) tmp.lerp(C('#8f9a5a'), clamp((22 - (10 + 30 * st.W[i] / 150)) / 12) * 0.5); }
      else if (pid === 'lake') { const dd = st.L - T.elev[i]; tmp.set(dd > 0 ? (dd > 3 ? '#3a4436' : '#6a6448') : dd > -0.4 ? '#a8987a' : '#6f8a4e'); }
      else if (pid === 'coral') { if (!T.zone[i]) tmp.set('#e6d6b0'); else { tmp.set('#d0c4a0').lerp(C('#a89a78'), clamp(-T.elev[i] / 16)); tmp.lerp(C('#6a7a3e'), clamp(st.g.alg[i] * 1.4)); } }
      else if (pid === 'island' && T.elev[i] <= 0) tmp.set('#a89c80').lerp(C('#5a5a50'), clamp(-T.elev[i] / 5));
      else if (E) { const c = E.ground(st, i, T); tmp.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace); }
      else tmp.set('#7a6a4a');
      CC[i * 3] = tmp.r; CC[i * 3 + 1] = tmp.g; CC[i * 3 + 2] = tmp.b;
    }
  }
  paintGround(st) {
    const T = this.T, pid = this.pid, vs = this.vs, col = this.tCol, nv = this.vX.length, S = this.S;
    const tmp = new THREE.Color(), rock = C(S.rock), bed = C(S.bed), wet = C('#3f3a2e');
    if (pid !== 'forest') this.cellColors(st);
    const F = this.cellF || (this.cellF = { a: new Float32Array(NN), b: new Float32Array(NN), c: new Float32Array(NN), d: new Float32Array(NN), e: new Float32Array(NN), char: new Float32Array(NN) });
    if (pid === 'forest') for (let i = 0; i < NN; i++) {
      F.a[i] = clamp(st.und[i] / 230); F.b[i] = canopyFrac(st, i); F.c[i] = clamp((20 - thetaOf(st, i)) / 10);
      F.d[i] = T.stream[i] && st.q[i] > 0.9 ? clamp(0.55 + Math.sqrt(st.q[i]) / 6) : 0; F.e[i] = T.stream[i] ? 1 : 0;
      F.char[i] = st.fire[i] === 2 ? clamp(1 - st.und[i] / 140) * 0.9 + 0.1 : 0; // 탄 자리: 하층이 회복될수록 옅어진다(계산값 그대로)
    }
    const litter = C('#7a6748'), litterDk = C('#5e4f37'), olive = C('#6c7a43'), sage = C('#879263'), moss = C('#5f7340'), drySoil = C('#a8906a'), wetSoil = C('#4f4636');
    const gravel = C('#a59a84'), streamBed = C('#4d4c3b'), char = C('#221d19'), ash = C('#6a645c'), ember = C('#ff6a1e');
    const CC = this.CC, snowy = SNOWY[pid], E = this.E;
    for (let k = 0; k < nv; k++) {
      const x = this.vX[k], y = this.vY[k], h = this.vE[k], nz = this.vN[k * 2], patch = this.vN[k * 2 + 1], slope = this.vS[k];
      if (pid === 'forest') {
        const u = this.bil(F.a, x, y), cv = this.bil(F.b, x, y), dr = this.bil(F.c, x, y);
        tmp.copy(litter).lerp(litterDk, cv * 0.45); tmp.lerp(patch > 0.5 ? sage : olive, clamp(u * 1.1 - cv * 0.25) * 0.85);
        tmp.lerp(moss, clamp((1 - dr) * cv * 0.35 * patch)); tmp.lerp(drySoil, clamp(dr * (1 - u) * 0.75 + (patch < 0.25 ? 0.12 : 0)));
        const sd = this.bil(F.d, x, y), sb = this.bil(F.e, x, y);
        if (sb > 0.3) tmp.lerp(sd > 0.2 ? streamBed : gravel, clamp((sb - 0.3) / 0.35));
        if (sd > 0.05 && sb < 0.6) tmp.lerp(wetSoil, clamp(sd * 1.2) * 0.6);
        const ch = this.bil(F.char, x, y); if (ch > 0.02) { tmp.lerp(nz > 0.62 ? ash : char, clamp(ch * 1.15)); }
        const ci = this.cellOf(x, y); if (st.fire[ci] === 1) tmp.lerp(ember, 0.55 + 0.25 * nz);
        if (T.pond) { const lv = this.Lv && this.globL == null ? this.bil(this.Lv, x, y) : -1e3, pw = T.pond[ci]; if (pw && lv < -500 && h < T.pondSpill + 0.05) tmp.copy(C('#b8a27a')).lerp(wetSoil, 0.25); } // 물이 빠진 웅덩이 바닥
        col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
      }
    }
    if (pid !== 'forest') { // 채널별 이중선형(위의 자리표시 대신 한 번에)
      const R = this._R || (this._R = [new Float32Array(NN), new Float32Array(NN), new Float32Array(NN)]);
      for (let i = 0; i < NN; i++) { R[0][i] = CC[i * 3]; R[1][i] = CC[i * 3 + 1]; R[2][i] = CC[i * 3 + 2]; }
      for (let k = 0; k < nv; k++) { const x = this.vX[k], y = this.vY[k]; tmp.setRGB(this.bil(R[0], x, y), this.bil(R[1], x, y), this.bil(R[2], x, y)); if (snowy) { const sn = clamp((tmp.r + tmp.g + tmp.b) / 3 - 0.72) * 3.5; if (sn > 0.3) tmp.lerp(C('#f4f7f9'), clamp(sn - 0.3) * 0.6); } col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b; }
    }
    // 공통: 경사 → 바위, 물가 젖은 띠, 물속 바닥, 영역 밖은 살짝 가라앉힘
    for (let k = 0; k < nv; k++) {
      const x = this.vX[k], y = this.vY[k], h = this.vE[k], nz = this.vN[k * 2], slope = this.vS[k];
      tmp.setRGB(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]);
      const rk = sstep(0.32, 0.62, slope) * (pid === 'coral' ? 0 : 0.85); if (rk > 0) tmp.lerp(rock, rk * (0.7 + 0.3 * nz));
      const wt = this.waterTop(x, y), gy = h * vs;
      if (wt > -1e8) { const d = wt - gy; if (d > 0) tmp.lerp(bed, clamp(d / 1.2) * (pid === 'coral' ? 0.25 : 0.55)); else if (d > -0.18) tmp.lerp(wet, (1 + d / 0.18) * 0.45); }
      const jit = 0.93 + nz * 0.14; tmp.multiplyScalar(jit);
      const out = Math.max(0, -x, x - N, -y, y - N); if (out > 0) { const l = (tmp.r + tmp.g + tmp.b) / 3; tmp.lerp(new THREE.Color(l, l, l), Math.min(0.35, out * 0.05)); tmp.multiplyScalar(1 - Math.min(0.15, out * 0.02)); }
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
    }
    this.terrain.geometry.attributes.color.needsUpdate = true;
  }
  paintWater(st) {
    if (!this.water) return;
    const pos = this.water.geometry.attributes.position, wc = this.wCol, nv = pos.count, vs = this.vs, S = this.S, pid = this.pid;
    const sh = C(S.water[0]), dp = C(S.water[1]), tmp = new THREE.Color();
    let turb = 0, algae = null;
    if (pid === 'lake') { const chl = st.Ag + st.Mc; turb = clamp(chl / 50); algae = C('#4f9a5a').lerp(C('#3cbf8a'), clamp(st.Mc / Math.max(0.1, chl))); }
    if (pid === 'rainforest' || pid === 'savanna') turb = 0.5;
    for (let k = 0; k < nv; k++) {
      const x = this.vX[k], y = this.vY[k], wt = this.waterTop(x, y), gy = this.vE[k] * vs + this.micro(x, y);
      if (wt < -1e8) { pos.setY(k, gy - 2); wc[k * 4 + 3] = 0; continue; }
      const d = wt - gy; pos.setY(k, wt);
      tmp.copy(sh).lerp(dp, clamp(d / (pid === 'coral' ? 6 : 2.2))); if (algae) tmp.lerp(algae, turb * 0.75);
      wc[k * 4] = tmp.r; wc[k * 4 + 1] = tmp.g; wc[k * 4 + 2] = tmp.b;
      wc[k * 4 + 3] = d <= 0 ? 0 : clamp(S.wa[0] + (S.wa[1] - S.wa[0]) * clamp(d / 2.5) + turb * 0.3, 0, 0.97) * clamp(d / 0.05);
    }
    pos.needsUpdate = true; this.water.geometry.attributes.color.needsUpdate = true;
    // 녹조 막(호수): 기존 계산값 Mc·풍향
    if (pid === 'lake') {
      if (!this.scum) { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); this.scum = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x4fcf8a, transparent: true, opacity: 0.45, depthWrite: false }), NN); this.scum.renderOrder = 3; this.scene.add(this.scum); }
      const d = this.dummy || (this.dummy = new THREE.Object3D()), T = this.T, wx = Math.cos(st.windDir), wy = Math.sin(st.windDir), bloom = clamp((st.Mc - 4) / 30);
      for (let i = 0; i < NN; i++) { const x = i % N, y = (i / N) | 0, dd = st.L - T.elev[i], acc = clamp(0.5 + 0.5 * ((x - N / 2) * wx + (y - N / 2) * wy) / (N / 2)), v = dd > 0.05 ? bloom * acc : 0; d.position.set(this.wx(x + 0.5), st.L * vs + 0.02, this.wz(y + 0.5)); d.rotation.set(0, 0, 0); d.scale.setScalar(v > 0.1 ? 0.4 + v * 0.65 : 0.0001); d.updateMatrix(); this.scum.setMatrixAt(i, d.matrix); }
      this.scum.instanceMatrix.needsUpdate = true;
    }
  }
  placePlants(st) {
    const T = this.T, pid = this.pid, d = this.dummy || (this.dummy = new THREE.Object3D()), tmp = new THREE.Color(), zero = this._m.zero, vs = this.vs;
    const stress = C('#a7924a'), dead = C('#3a3430'), emberC = C('#ff7a30'), white = C('#f6f4ee'), deadCoral = C('#857d70'), snowC = C('#f2f5f7');
    const lmax = { quercus: 5, carpinus: 5, pinus: 6 };
    for (const G of this.groups) {
      const cov = G.sp ? this.covArr(st, G.sp) : null, f = G.fill, ms = G.meshes, cor = G.env === 'reef' ? [st.g[G.sp + '_h'], st.g[G.sp + '_b'], st.g[G.sp + '_d']] : null;
      G.px = G.px || new Float32Array(G.slots.length); G.pz = G.pz || new Float32Array(G.slots.length);
      let n = 0;
      for (let q = 0; q < G.slots.length; q++) {
        const s = G.slots[q], i = s.i;
        let v = cov ? cov[i] : f.v(st, i); if (!(v > 0)) v = 0;
        const thr = v * (0.55 + s.cl * 0.9);
        let on = v > 0.02 && s.r < thr;
        const gy = this.groundH(s.x, s.y), wt = this.waterTop(s.x, s.y), depth = wt - gy;
        let y = gy, hs = 1;
        if (G.env === 'float') { on = on && depth > 0.03; y = wt + 0.01; }
        else if (G.env === 'land' && !G.tree && depth > 0.08) on = false;
        else if (G.env === 'land' && G.tree && depth > 1.6) on = false;
        if (on && pid === 'forest' && G.tree && st.fire[i] === 2 && s.r > thr * 0.6) on = false; // 탄 자리: 남은 피복만큼
        if (!on) continue;
        const k = n++;
        if (f && f.h) hs = f.h(st, i);
        let sc = s.sz * (G.s || 1);
        if (G.tree && pid === 'forest') { const vit = clamp(st.lai[G.sp][i] / lmax[G.sp]); sc *= 0.75 + 0.35 * vit; }
        if (!G.tree && G.sp && G.env !== 'reef') sc *= 0.55 + 0.6 * Math.min(1, v * 1.4);
        d.position.set(this.wx(s.x), y - (G.tree ? 0.05 : 0), this.wz(s.y)); d.rotation.set(G.tree ? 0 : s.tilt, s.rot, G.tree ? 0 : s.tilt * 0.7); d.scale.set(sc, sc * hs, sc); d.updateMatrix();
        G.px[k] = d.position.x; G.pz[k] = d.position.z;
        for (const m of ms) m.setMatrixAt(k, d.matrix);
        // 색: 종 기본색 + 개체 변이 + 상태(스트레스·연소·백화·사망·눈)
        tmp.copy(G.base).multiplyScalar(0.86 + 0.28 * s.r2);
        if (pid === 'forest' && G.tree) {
          const vit = clamp(st.lai[G.sp][i] / lmax[G.sp]); tmp.lerp(stress, clamp(1 - (vit * 1.3 - 0.2)));
          if (st.fire[i] === 2) tmp.copy(dead); if (st.fire[i] === 1) tmp.copy(emberC);
        }
        if (f && f.col) f.col(st, i, tmp);
        if (pid === 'forest' && !G.tree && st.fire[i] === 2) tmp.lerp(C('#6a7a3a'), 0.2);
        if (cor) { const H = cor[0][i], B = cor[1][i]; tmp.copy(s.r2 < H ? G.base : s.r2 < H + B ? white : deadCoral); if (s.r2 >= H + B) tmp.lerp(C('#5f7a40'), clamp(st.g.alg[i] * 1.5) * 0.7); }
        if (SNOWY[pid] && st.g && st.g.swe && G.tree) tmp.lerp(snowC, clamp(st.g.swe[i] / 90) * 0.55);
        if (pid === 'alpine' && G.sp === 'larix' && st.g.swe) tmp.lerp(snowC, clamp(st.g.swe[i] / 90) * 0.5);
        for (const m of ms) if (!m.userData.fixed) m.instanceColor.setXYZ(k, tmp.r, tmp.g, tmp.b);
      }
      G.n = n; for (const m of ms) { m.count = n; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    }
    this.cutDirty = true; this.cut = null;
  }
  // 산불: fire = 1(오늘 타는 격자) → 불꽃·연기·연소 전선, fire = 2(탄 자리) → 검은 지면·줄어든 수관(위에서 처리)
  updateFire(st) {
    const d = this.dummy, fc = this.fireCells = [];
    if (st.fire) for (let i = 0; i < NN; i++) if (st.fire[i] === 1) fc.push(i);
    this.smoke.visible = fc.length > 0; this.flames.count = 0; this.front.count = 0; this.fireLight.intensity = 0; this.flameSeeds = [];
    if (!fc.length) return;
    const cap = this.flames.instanceMatrix.count, per = Math.max(1, Math.min(3, Math.floor(cap / fc.length)));
    const pick = fc.length * per > cap ? fc.filter((i, n) => hashf(i, 99) < cap / (fc.length * per) || n === 0) : fc;
    let n = 0, cx = 0, cz = 0;
    this.flameSeeds = [];
    for (const i of pick) for (let s = 0; s < per && n < cap; s++) {
      const x = i % N + 0.2 + hashf(i, 300 + s) * 0.6, y = ((i / N) | 0) + 0.2 + hashf(i, 310 + s) * 0.6;
      this.flameSeeds.push([x, y, this.groundH(x, y), hashf(i, 320 + s), 0.7 + 0.6 * hashf(i, 330 + s)]); n++;
    }
    for (const i of fc) { cx += i % N + 0.5; cz += ((i / N) | 0) + 0.5; }
    this.fireC = [cx / fc.length, cz / fc.length];
    this.fireLight.position.set(this.wx(this.fireC[0]), this.groundH(this.fireC[0], this.fireC[1]) + 2, this.wz(this.fireC[1])); this.fireLight.intensity = 6;
    // 연소 전선: 타는 격자의 바깥 경계(오늘 새로 번진 범위의 테두리)
    const o = this.front; let m = 0; const set = new Set(fc);
    for (const i of fc) {
      const x = i % N, y = (i / N) | 0;
      for (const [dx, dy, rot] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]]) {
        const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < N && ny < N && set.has(ny * N + nx)) continue;
        const px = x + 0.5 + dx * 0.5, py = y + 0.5 + dy * 0.5; d.position.set(this.wx(px), this.groundH(px, py) + 0.08, this.wz(py)); d.rotation.set(0, rot ? Math.PI / 2 : 0, 0); d.scale.setScalar(1); d.updateMatrix(); o.setMatrixAt(m++, d.matrix);
      }
    }
    o.count = m; o.instanceMatrix.needsUpdate = true; o.material.color.set(0xffb060);
  }
  // 예약·진행 중인 사건 표시(앱이 setEvents로 넘긴 입력). 날짜는 현재 상태의 day 기준.
  setEvents(evs) { this.events = (evs || []).filter(e => e && e.kind === 'event' && e.cx != null); this.updateEvents(); }
  updateEvents() {
    const G = this.evGroup; if (!G || !this.st) return;
    while (G.children.length) { const c = G.children.pop(); c.geometry.dispose(); c.material.dispose(); }
    const day = this.st.day;
    for (const e of this.events) {
      const r = e.type === 'fire' ? 1.2 : (e.radius || 2), cx = e.cx + 0.5, cy = e.cy + 0.5;
      const planned = day < e.start, recent = day >= e.start && day < e.start + Math.max(e.dur || 1, 1) + 2;
      if (!planned && !recent && e.type !== 'fire') continue;
      const col = e.type === 'fire' ? 0xff9a50 : e.type === 'logging' ? 0xe0c080 : 0x9ad08a;
      const pts = []; for (let k = 0; k <= 64; k++) { const a = k / 64 * 6.283, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; pts.push(new THREE.Vector3(this.wx(x), this.groundH(x, y) + 0.12, this.wz(y))); }
      const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), planned ? new THREE.LineDashedMaterial({ color: col, dashSize: 0.35, gapSize: 0.25, depthTest: false, transparent: true }) : new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: e.type === 'fire' && !recent ? 0.45 : 0.9 }));
      if (planned) ring.computeLineDistances(); ring.renderOrder = 12; G.add(ring);
      if (e.type === 'fire') { const h = this.groundH(cx, cy); const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6).translate(0, 0.8, 0), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: planned ? 0.9 : 0.5 })); pin.position.set(this.wx(cx), h, this.wz(cy)); pin.renderOrder = 12; G.add(pin); }
    }
  }

  // ---------- 매 프레임 ----------
  frame(alpha, time) {
    const st = this.st; if (!st) return;
    const dt = this.lastT == null ? 0.016 : clamp(time - this.lastT, 0, 0.1); this.lastT = time; this.time.value = time;
    const counts = {}; for (const sid in this.rigs) counts[sid] = 0;
    const a2 = alpha * alpha * (3 - 2 * alpha), camP = this.camera.position;
    this.agentPos.clear(); let selA = null, nb = 0; const d = this.dummy || (this.dummy = new THREE.Object3D()), blob = this.blob;
    for (const a of st.agents) {
      const rig = this.rigs[a.sp]; if (!rig) continue;
      const x = a.px + (a.x - a.px) * a2, y = a.py + (a.y - a.py) * a2;
      const k = counts[a.sp]++; if (k >= 400) continue;
      const far = camP.distanceTo(new THREE.Vector3(this.wx(x), 0, this.wz(y))) > 26 && !(this.sel && this.sel.id === a.id);
      const r = this.placeRig(rig, a, k, x, y, dt, time, far, a2);
      this.agentPos.set(a.id, r);
      if (r.blob && nb < 600) { d.position.set(r.g.x, r.gy + 0.02, r.g.z); d.rotation.set(0, 0, 0); d.scale.set(r.blob, 1, r.blob * 0.8); d.updateMatrix(); blob.setMatrixAt(nb++, d.matrix); }
      if (this.sel && this.sel.id === a.id) { selA = a; this.selPos = r.g; this.selCenter = r.p; this.selR = r.r; }
    }
    blob.count = nb; blob.instanceMatrix.needsUpdate = true;
    for (const sid in this.rigs) { const rg = this.rigs[sid]; for (const pn of rg.order) { const mm = rg.meshes[pn]; mm.count = Math.min(400, counts[sid]); mm.instanceMatrix.needsUpdate = true; } }
    if (this.sel && this.selPos && selA) { this.ring.visible = true; this.ring.position.copy(this.selPos).y += 0.05; this.ring.scale.setScalar(Math.max(0.3, this.selR * 1.1) * (1 + 0.05 * Math.sin(time * 4))); }
    else this.ring.visible = false;
    this.updateCam(dt); this.updateCutaway();
    // 안개: 카메라 거리 기준으로 먼 곳에만
    const td = this.controls ? camP.distanceTo(this.controls.target) : camP.length(); this.scene.fog.near = td * 1.05 + 8; this.scene.fog.far = td * 2.6 + 40;
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position, sp = this.snowing ? 0.05 : 0.38; for (let k = 0; k < p.count; k++) { let y = p.getY(k) - sp; if (y < this.loH - 1) y += 16; p.setY(k, y); if (this.snowing) p.setX(k, p.getX(k) + Math.sin(time + k) * 0.01); } p.needsUpdate = true; }
    if (this.flameSeeds && this.fireCells.length) {
      const fl = this.flames, cq = this.camera.quaternion, e = new THREE.Euler().setFromQuaternion(cq, 'YXZ'); let n = 0;
      for (const [x, y, h, s, sz] of this.flameSeeds) { const f = 0.75 + 0.25 * Math.sin(time * (9 + s * 7) + s * 40) + 0.12 * Math.sin(time * 23 + s * 13); d.position.set(this.wx(x), h, this.wz(y)); d.rotation.set(0, e.y + s, 0); d.scale.set(sz * (0.8 + 0.2 * f), sz * f * 1.1, sz * (0.8 + 0.2 * f)); d.updateMatrix(); fl.setMatrixAt(n++, d.matrix); }
      fl.count = n; fl.instanceMatrix.needsUpdate = true; this.fireLight.intensity = 5 + Math.sin(time * 13) * 1.2;
      const p = this.smoke.geometry.attributes.position, fc = this.fireCells;
      for (let k = 0; k < p.count; k++) { const i = fc[k % fc.length], ph = (time * 0.22 + hashf(k, 9)) % 1; const x = i % N + 0.5, y = ((i / N) | 0) + 0.5; p.setXYZ(k, this.wx(x) + (hashf(k, 4) - 0.5) + ph * 2.2 * Math.cos(st.windDir), this.groundH(x, y) + 0.8 + ph * 7, this.wz(y) + (hashf(k, 5) - 0.5) + ph * 2.2 * Math.sin(st.windDir)); }
      p.needsUpdate = true; this.front.material.opacity = 0.7 + 0.3 * Math.sin(time * 6);
    }
    if (this.diffM) { const on = this.diffEmph && performance.now() < this.diffEmph; const p = on ? 0.5 + 0.5 * Math.sin(performance.now() / 110) : 0; this.diffM.material.opacity = Math.min(1, this.diffBaseOp + p * 0.5); this.diffO.material.color.set(on && p > 0.5 ? 0xffffff : 0xF3D7A6); }
    this.renderer.render(this.scene, this.camera);
  }
  // 동물 한 개체: 이동 방식(걷기·헤엄·날기·수관)에 따라 높이를 정하고 부위 행렬을 쓴다
  placeRig(rig, a, k, x, y, dt, t, far, a2) {
    const M = this._m, juv = a.age < 25 && a.age < this.st.day ? 0.62 : 1, sc = rig.scale * juv, h = hashf(a.id, 77), S = SPECIES[a.sp], mv = S.model ? S.model.move || S.move : S.move;
    const move = S.move || mv;
    const wxp = this.wx(x), wzp = this.wz(y), gy = this.groundH(x, y), wt = this.waterTop(x, y);
    let base = gy, swim = false, fly = false, hang = false, slopeOK = true, blob = rig.kind === 'fish' ? 0 : sc * 0.7;
    const hidden = isHidden(a.beh);
    if (rig.kind === 'fish') { const top = wt > -1e8 ? wt : gy + 0.6; base = this.pid === 'coral' ? Math.min(top - 0.25, gy + 0.45 + h * 1.4) : gy + (top - gy) * (0.25 + 0.5 * hashf(a.id, 3)); slopeOK = false; }
    else if (move === 'fly') {
      const air = a.sp === 'aquila' ? a.beh !== '휴식' : Math.hypot(a.x - a.px, a.y - a.py) > 1.2;
      if (air) { fly = true; slopeOK = false; base = a.sp === 'aquila' ? gy + 4.2 + Math.sin(t * 0.4 + h * 9) * 0.6 : gy + Math.sin(Math.PI * clamp(a2)) * 1.6 + 0.05; blob = a.sp === 'aquila' ? sc * 0.4 : sc * 0.5; }
    } else if (move === 'arboreal' && rig.kind === 'sloth') {
      const tree = this.groups.find(g => g.tree && g.sp && this.covArr(this.st, g.sp) && this.covArr(this.st, g.sp)[this.cellOf(x, y)] > 0.15);
      if (tree) { hang = true; base = gy + (tree.arch === 'emergent' ? 3.0 : 2.15); slopeOK = false; blob = 0; }
    }
    if ((move === 'swim' || move === 'coast' || a.sp === 'lutra' || a.sp === 'pelophylax') && rig.kind !== 'fish' && wt - gy > (rig.H || 0.2) * sc * 0.9) { swim = true; base = wt - (rig.H + 0.08) * sc * 1.05; slopeOK = false; blob = 0; }
    let m = this.mem.get(a.id);
    if (!m) { const dx = a.x - a.px, dy = a.y - a.py; m = { x: wxp, z: wzp, yaw: (dx || dy) ? -Math.atan2(dy, dx) : h * 6.283, ph: hashf(a.id, 5), v: 0, P: null }; this.mem.set(a.id, m); }
    const ddx = wxp - m.x, ddz = wzp - m.z, dist = Math.hypot(ddx, ddz);
    const spd = dt > 0 ? dist / dt : 0; m.v += (spd - m.v) * (1 - Math.exp(-dt * 10));
    let turn = 0;
    if (dist > 1e-4) { let df = -Math.atan2(ddz, ddx) - m.yaw; df = Math.atan2(Math.sin(df), Math.cos(df)); turn = clamp(df, -0.6, 0.6); m.yaw += df * (1 - Math.exp(-dt * 7)); }
    m.x = wxp; m.z = wzp;
    const stride = rig.stride * sc; m.ph = (m.ph + dist / Math.max(1e-3, stride)) % 1;
    const mvN = m.v / (stride * 1.5), moving = mvN > 0.08, fast = a.beh === '피난' || a.beh === '사냥' && moving || m.v > rig.size * sc * 2.5;
    const ctx = { mv: mvN, phase: m.ph, beh: a.beh, t, h, turn, fast, fly, swim, hang };
    const P = rig.legacy ? poseFor(a.sp, ctx) : poseGeneric(rig, ctx);
    if (!m.P || m.P._k !== rig.kind) { m.P = JSON.parse(JSON.stringify(P)); m.P._k = rig.kind; }
    else { const kS = 1 - Math.exp(-dt * 5), kM = 1 - Math.exp(-dt * 12); for (const key in P) { const v = P[key], legLike = key === 'lift' || key === 'pitch' || key === 'roll' || ((key[0] === 'F' || key[0] === 'H') && key.length === 2); const kk = key === 'breathe' ? 1 : legLike ? (moving ? 1 : kS) : kM; if (Array.isArray(v)) { const o = m.P[key]; for (let i = 0; i < v.length; i++) o[i] += (v[i] - o[i]) * kk; } else m.P[key] += (v - m.P[key]) * kk; } }
    const Q = m.P;
    const fx = Math.cos(m.yaw), fz = -Math.sin(m.yaw), L = rig.size * sc * 0.4;
    const slope = slopeOK ? Math.atan2(this.groundH(x + fx * L, y + fz * L) - this.groundH(x - fx * L, y - fz * L), 2 * L) : 0;
    M.e.set(Q.roll + (hang ? Math.PI : 0), m.yaw, slope * 0.85 + Q.pitch, 'YZX'); M.q.setFromEuler(M.e);
    M.root.compose(M.v.set(wxp, base, wzp), M.q, M.s.set(sc, sc, sc));
    M.loc.makeTranslation(0, Q.lift + Q.breathe * 0.3, 0); M.root.multiply(M.loc);
    for (const pn of rig.order) {
      const p = rig.parts[pn], W = M.world[pn] || (M.world[pn] = new THREE.Matrix4()), pose = Q[pn];
      if (pose && pn !== 'body') { M.e.set(pose[0], pose[1], pose[2], 'YZX'); M.q.setFromEuler(M.e); M.s.set(1, pose[3] || 1, 1); } else { M.q.identity(); M.s.set(1, 1, 1); }
      M.loc.compose(p.pv, M.q, M.s); W.multiplyMatrices(p.parent ? M.world[p.parent] : M.root, M.loc);
      const hide = hidden || (p.detail && far) || (p.show && !p.show(a, this.st.day, h));
      rig.meshes[pn].setMatrixAt(k, hide ? M.zero : W);
    }
    if (rig.cy == null) { const bg = rig.parts.body.geo; bg.computeBoundingBox(); rig.cy = (bg.boundingBox.min.y + bg.boundingBox.max.y) / 2; }
    const g = new THREE.Vector3(wxp, base, wzp);
    return { g, gy, p: new THREE.Vector3(wxp, base + (hang ? -rig.cy : rig.cy + Q.lift) * sc, wzp), r: Math.max(0.25, rig.size * sc * 0.6), sz: rig.size * sc, blob: hidden ? 0 : blob };
  }
  closeZoom() { const r = this.sel && this.agentPos.get(this.sel.id); const sz = r ? (r.sz || r.r * 2) : 0.8; return clamp(sz * 7.5, 3.6, 16); }
  animateCam(target, dist, dur = 0.8) {
    const c = this.camera, ct = this.controls; if (!ct) return;
    let dir = c.position.clone().sub(ct.target); if (dir.lengthSq() < 1e-6 || dir.clone().normalize().y > 0.97) dir = new THREE.Vector3(-0.6, 0.55, 0.7);
    dir.y = 0; if (dir.lengthSq() < 1e-6) dir.set(-0.6, 0, 0.7); dir.normalize(); dir.y = 0.62; dir.normalize(); // 약 32° 내려다보는 관찰 각도
    this.camAnim = { t0: ct.target.clone(), t1: target.clone(), p0: c.position.clone(), p1: target.clone().addScaledVector(dir, dist), off: dir.clone().multiplyScalar(dist), u: 0, dur };
  }
  updateCam(dt) {
    const c = this.camera, ct = this.controls; if (!ct) return;
    if (this.camAnim) {
      const A = this.camAnim; A.u = Math.min(1, A.u + dt / A.dur); const e = A.u * A.u * (3 - 2 * A.u);
      if (this.camMode === 'follow' && this.selCenter) { A.t1.copy(this.selCenter); A.p1.copy(A.t1).add(A.off); }
      ct.target.lerpVectors(A.t0, A.t1, e); c.position.lerpVectors(A.p0, A.p1, e);
      if (A.u >= 1) this.camAnim = null;
    } else if (this.camMode === 'follow' && this.selCenter) { const k = 1 - Math.exp(-dt * 3), delta = this.selCenter.clone().sub(ct.target).multiplyScalar(k); ct.target.add(delta); c.position.add(delta); }
    ct.update();
  }
  // 가까이 보기·따라가기: 카메라와 대상 사이 나무 수관만 잠시 걷어 낸다
  updateCutaway() {
    const trees = this.groups.filter(g => g.tree || g.arch === 'shrub' || g.arch === 'fern' || g.arch === 'acacia' || g.arch === 'saguaro');
    const c = (this.camMode === 'close' || this.camMode === 'follow') && this.sel && this.sel.type === 'agent' && this.selCenter ? this.selCenter : null;
    if (!c && !this.cut) return;
    if (c && this.cut && !this.cutDirty && this.cutC.distanceTo(c) < 0.35) return;
    if (this.cut && !this.cutDirty) for (const [m, k, mc] of this.cut) { m.setMatrixAt(k, mc); m.instanceMatrix.needsUpdate = true; }
    this.cut = null; this.cutDirty = false; if (!c) return;
    const cam = this.camera.position, seg = cam.clone().sub(c), L = seg.length(); seg.normalize();
    this.cutC = c.clone(); this.cut = [];
    for (const G of trees) {
      const small = !G.tree;
      for (let k = 0; k < (G.n || 0); k++) {
        const px = G.px[k];
        const q = new THREE.Vector3(px - c.x, small ? 0.2 : 1.2, G.pz[k] - c.z), along = q.dot(seg), lat = q.clone().addScaledVector(seg, -along).length();
        if ((!small && along > -0.6 && along < L && lat < 1.6) || Math.hypot(q.x, q.z) < (small ? 0.7 : 1.1)) for (const m of G.meshes) { const mc = new THREE.Matrix4(); m.getMatrixAt(k, mc); this.cut.push([m, k, mc]); m.setMatrixAt(k, this._m.zero); }
      }
      for (const m of G.meshes) m.instanceMatrix.needsUpdate = true;
    }
  }
  updateSelectionStatic() {
    const a = this.sel && this.st ? this.st.agents.find(z => z.id === this.sel.id) : null;
    if (this.sel && !a && this.sel.type === 'agent') { this.selGone = true; this.selCenter = null; this.selPos = null; if (this.camMode === 'close' || this.camMode === 'follow') { this.setCamMode('diorama'); this.onSelLost && this.onSelLost(); } }
    if (a && a.trail.length > 1) {
      const pts = a.trail.map(([x, y]) => new THREE.Vector3(this.wx(x), Math.max(this.groundH(x, y), this.waterTop(x, y)) + 0.08, this.wz(y)));
      this.trail.geometry.dispose(); this.trail.geometry = new THREE.BufferGeometry().setFromPoints(pts); this.trail.visible = true;
    } else this.trail.visible = false;
    if (this.sel && this.sel.type === 'cell') { const i = this.sel.i, x = i % N + 0.5, y = ((i / N) | 0) + 0.5; this.cellMark.visible = true; this.cellMark.position.set(this.wx(x), Math.max(this.groundH(x, y), this.waterTop(x, y)) + 0.1, this.wz(y)); }
    else this.cellMark.visible = false;
  }
  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect(), W = rect.width, H = rect.height, px = clientX - rect.left, py = clientY - rect.top;
    const v = new THREE.Vector2((px / W) * 2 - 1, -(py / H) * 2 + 1), rc = new THREE.Raycaster(); rc.setFromCamera(v, this.camera);
    let best = null, bd = 1e9;
    for (const [id, r] of this.agentPos) {
      const c = r.p.clone().project(this.camera); if (c.z > 1) continue;
      const up = r.p.clone().add(new THREE.Vector3(0, r.r, 0)).project(this.camera), rp = Math.abs(up.y - c.y) / 2 * H;
      const sx = (c.x + 1) / 2 * W, sy = (1 - c.y) / 2 * H, dd = Math.hypot(sx - px, sy - py), lim = Math.max(16, rp * 1.3);
      if (dd < lim && dd / lim < bd) { bd = dd / lim; best = id; }
    }
    if (best != null) return { type: 'agent', id: best };
    const th = rc.intersectObject(this.terrain, false);
    if (th.length) { const p = th[0].point, x = Math.floor(p.x + N / 2), y = Math.floor(p.z + N / 2); if (x >= 0 && y >= 0 && x < N && y < N) return { type: 'cell', i: y * N + x, x, y }; }
    return null;
  }
  select(s) { if (!s && this.sel && this.camMode === 'follow') { this.sel = null; this.setCamMode('diorama'); this.onSelLost && this.onSelLost(true); } this.sel = s; this.selPos = null; this.selCenter = null; if (s && s.type === 'agent' && this.agentPos.get(s.id)) { const r = this.agentPos.get(s.id); this.selPos = r.g; this.selCenter = r.p; this.selR = r.r; } this.updateSelectionStatic(); }
  // 비교: kind 1 = A에만 있는 핵심 격자(잃음), 3 = B에만(새로 생김), 2 = 지표 차이
  setDiff(kind, opts = {}) {
    const side = opts.side || 'B';
    if (!this.diffM) {
      const g = new THREE.PlaneGeometry(0.96, 0.96); g.rotateX(-Math.PI / 2);
      const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }), NN);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NN * 3), 3); m.renderOrder = 12; m.frustumCulled = false; this.scene.add(m); this.diffM = m;
      const o = new THREE.InstancedMesh(new THREE.BoxGeometry(1.04, 0.04, 0.1), new THREE.MeshBasicMaterial({ color: 0xF3D7A6, transparent: true, opacity: 1, depthTest: false, depthWrite: false }), NN * 4);
      o.renderOrder = 13; o.frustumCulled = false; this.scene.add(o); this.diffO = o;
    }
    const d = this.dummy || (this.dummy = new THREE.Object3D()), m = this.diffM, c1 = C('#D5AD72'), c2 = C('#C97872'), c3 = C('#8AB6CF');
    const hOf = i => { const x = i % N + 0.5, y = ((i / N) | 0) + 0.5; return Math.max(this.groundH(x, y), this.waterTop(x, y)) + 0.1; };
    let cx = 0, cy = 0, cn = 0, top = -99;
    for (let i = 0; i < NN; i++) {
      let k = kind ? kind[i] : 0; const x = i % N, y = (i / N) | 0;
      if (k === 1 || k === 3) { cx += x + 0.5; cy += y + 0.5; cn++; top = Math.max(top, hOf(i)); }
      if (side === 'A' && k === 3) k = 0;
      if (side === 'B' && k === 2 && this.st && this.st.fire && this.st.fire[i]) k = 0; // 불탄 자리는 그 자체(검은 땅·그을린 줄기)가 차이 표시 — 덮지 않는다
      d.position.set(this.wx(x + 0.5), hOf(i), this.wz(y + 0.5)); d.rotation.set(0, 0, 0); d.scale.setScalar(k ? 1 : 0.0001); d.updateMatrix(); m.setMatrixAt(i, d.matrix);
      const c = k === 1 ? c1 : k === 3 ? c3 : c2; m.instanceColor.setXYZ(i, c.r, c.g, c.b);
    }
    const o = this.diffO; let n = 0;
    if (kind) for (let i = 0; i < NN; i++) {
      if (kind[i] !== 1 && !(side === 'B' && kind[i] === 3)) continue; const x = i % N, y = (i / N) | 0, me = kind[i];
      for (const [dx, dy, rot] of [[0, -1, 0], [0, 1, 0], [-1, 0, 1], [1, 0, 1]]) {
        const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < N && ny < N && kind[ny * N + nx] === me) continue;
        const px = x + 0.5 + dx * 0.5, py = y + 0.5 + dy * 0.5; d.position.set(this.wx(px), Math.max(this.groundH(px, py), this.waterTop(px, py)) + 0.14, this.wz(py)); d.rotation.set(0, rot ? Math.PI / 2 : 0, 0); d.scale.setScalar(1); d.updateMatrix(); o.setMatrixAt(n++, d.matrix);
      }
    }
    o.count = n; o.instanceMatrix.needsUpdate = true; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    this.diffSide = side; this.diffLabel = opts.label || (side === 'A' ? '원래 상태 경계' : '바뀐 곳'); this.diffBaseOp = side === 'A' ? 0.22 : 0.62; m.material.opacity = this.diffBaseOp;
    this.diffC = cn ? [cx / cn, cy / cn, top] : null;
  }
  emphasizeDiff(ms = 2400) { this.diffEmph = performance.now() + ms; }
  // 장면 라벨(화면 좌표)
  anchors() {
    const T = this.T, st = this.st, out = [], rc = this.canvas.getBoundingClientRect();
    const proj = (x, y, h) => { const v = new THREE.Vector3(this.wx(x), h, this.wz(y)).project(this.camera); return [(v.x + 1) / 2 * rc.width, (1 - v.y) / 2 * rc.height, v.z < 1 && v.x > -1.1 && v.x < 1.1 && v.y > -1.1 && v.y < 1.1]; };
    const add = (id, txt, x, y, h) => { const [px, py, ok] = proj(x, y, h); if (ok) out.push({ id, txt, x: px, y: py }); };
    const selA = this.sel && this.sel.type === 'agent' && st ? st.agents.find(z => z.id === this.sel.id) : null;
    if (selA && this.selCenter) { const r = this.agentPos.get(selA.id); const v = this.selCenter.clone(); v.y += (r ? r.r : 0.4) * 1.5 + 0.15; const q = v.project(this.camera); if (q.z < 1) out.push({ id: 'sel', sel: true, txt: `${SPECIES[selA.sp].name} · ${selA.beh}${selA.age < 25 && selA.age < st.day ? ' · 어린 개체' : ''}`, x: (q.x + 1) / 2 * rc.width, y: (1 - q.y) / 2 * rc.height }); }
    if (selA && (this.camMode === 'close' || this.camMode === 'follow')) return out;
    if (!st) return out;
    if (this.pid === 'forest') {
      let hi = 0; for (let i = 0; i < NN; i++) if (T.elev[i] > T.elev[hi]) hi = i;
      add('ridge', '능선 · 신갈나무', hi % N + 0.5, ((hi / N) | 0) + 0.5, this.groundH(hi % N + 0.5, ((hi / N) | 0) + 0.5) + 2.4);
      let pc = -1; for (let i = 0; i < NN; i++) if (T.pond && T.pond[i] && (pc < 0 || T.elev[i] < T.elev[pc])) pc = i;
      if (pc >= 0) add('pond', st.pondL > T.pondBottom + 0.02 ? `웅덩이 수심 ${(st.pondL - T.pondBottom).toFixed(2)} m` : '웅덩이 마름', pc % N + 0.5, ((pc / N) | 0) - 1.5, st.pondL * this.vs + 0.6);
    } else if (this.pid === 'wetland') add('chan', `수로 · 수위 ${st.L.toFixed(2)} m`, 0.46 * N, N * 0.62, st.L * this.vs + 0.6);
    else if (this.pid === 'lake') add('deep', `심수층 DO ${st.DOb.toFixed(1)} mg/L`, N / 2, 0.66 * N, st.L * this.vs + 0.6);
    // 사건: 실제 연소 격자·탄 자리·예약된 발화 지점
    if (this.fireCells.length && this.fireC) add('fire', `불타는 중 · ${this.fireCells.length}칸`, this.fireC[0], this.fireC[1], this.groundH(...this.fireC) + 3.2);
    else if (st.fire && st.fire.some(v => v === 2)) { let sx = 0, sy = 0, n = 0; for (let i = 0; i < NN; i++) if (st.fire[i] === 2) { sx += i % N + 0.5; sy += ((i / N) | 0) + 0.5; n++; } add('burnt', `불탄 자리 · ${n}칸`, sx / n, sy / n, this.groundH(sx / n, sy / n) + 1.4); }
    for (const e of this.events) if (e.type === 'fire' && st.day < e.start) add('ign' + e.id, `발화 예정 · ${e.start}일 차`, e.cx + 0.5, e.cy + 0.5, this.groundH(e.cx + 0.5, e.cy + 0.5) + 1.9);
    else if ((e.type === 'logging' || e.type === 'planting') && st.day < e.start + 3) add('ev' + e.id, `${e.type === 'logging' ? '벌목' : '식재'} ${st.day < e.start ? '예정 · ' + e.start + '일 차' : '구역'}`, e.cx + 0.5, e.cy + 0.5 - (e.radius || 2), this.groundH(e.cx + 0.5, e.cy + 0.5) + 1.2);
    if (this.diffC) add('diff', this.diffLabel, this.diffC[0], this.diffC[1] + 1.2, this.diffC[2] + 1.4);
    return out;
  }
  dispose() {
    this.controls && this.controls.dispose();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) { if (m.map) m.map.dispose(); m.dispose(); } if (o.dispose && o.isInstancedMesh) o.dispose(); });
    this.blobTex && this.blobTex.dispose(); if (!this.opts.renderer) this.renderer.dispose(); // 같은 캔버스를 다시 쓰므로 컨텍스트는 잃게 하지 않는다(잃게 하면 다음 장면이 죽은 컨텍스트를 받는다) this.mem.clear(); this.agentPos.clear(); this.st = null; this.prevSt = null;
  }
}

// ---------- 2D 상단 지도 (WebGL 없음·저사양 대체, 썸네일) ----------
export { drawMap, MAP_COLORS } from './map2d.js';
