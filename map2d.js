// BIOVERSE — 2D 지도 (WebGL 없이도 동작하는 평면 보기)
// 순서: 땅(낙엽층·하층·맨흙, 부드럽게 보간) → 드러난 바닥·물(같은 물 격자에서, 셀 중심 기준 이중선형 경계) → 수관 원·수관 윤곽 → 비교 표시 → 동물 실루엣
import { N, SPECIES } from './data.js';
import { getTerrain, canopyFrac, thetaOf, wetCell, ECO2 } from './sim.js';

const NN = N * N;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
function vnoise(x, y, k) { // scene.js와 같은 값 잡음 → 같은 나무 배치
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hashf(((a + 4096) & 8191) * 8209 + ((b + 4096) & 8191), k);
  return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy;
}
// 3D 장면(scene.js buildPlants·placePlants)과 같은 자리 규칙: 원형 이름 길이·자리 번호로 만든 해시
function treeSlots(arch, k, i) {
  const out = [];
  for (let s = 0; s < k; s++) {
    const salt = arch.length * 131 + s * 17, x = i % N + hashf(i, salt + 1), y = ((i / N) | 0) + hashf(i, salt + 2);
    out.push({ x, y, r: hashf(i, salt + 3), cl: vnoise(x / 3.2, y / 3.2, 500 + arch.length) * 0.9 + vnoise(x / 1.3, y / 1.3, 600) * 0.3, sz: 0.78 + 0.44 * hashf(i, salt + 6) });
  }
  return out;
}
function hashf(i, k) { let h = (i * 374761393 + k * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h >>> 0) / 4294967296; } // scene.js와 같은 해시 → 같은 나무 배치
export const MAP_COLORS = { water: '#5a97a0', canopy: '#3f6b3a', open: '#a9a37a', bare: '#c2a77a', fire: '#e0632e', burnt: '#2a2420' };
const SIL = { hydropotes: 0.78, capreolus: 0.86, sus: 0.9, sciurus: 0.5 }; // 지도 표시 크기(셀). 청설모는 보이도록 과장
const silSize = sp => SIL[sp] || (SPECIES[sp] && SPECIES[sp].mapSize) || 0.5;
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function bilinear(A, x, y) { // x, y: 셀 좌표(셀 중심 = i + 0.5)
  const u = clamp(x - 0.5, 0, N - 1.0001), v = clamp(y - 0.5, 0, N - 1.0001), i = u | 0, j = v | 0, fu = u - i, fv = v - j, o = j * N + i;
  const i1 = Math.min(N - 1, i + 1) - i, j1 = (Math.min(N - 1, j + 1) - j) * N;
  return (A[o] * (1 - fu) + A[o + i1] * fu) * (1 - fv) + (A[o + j1] * (1 - fu) + A[o + j1 + i1] * fu) * fv;
}

// 화면 변환: view = { x0, y0, size } (셀 단위 영역). 반환값으로 클릭 좌표를 되돌릴 수 있다.
export function mapTransform(W, H, view) {
  const v = view || { x0: 0, y0: 0, size: N }, s = Math.min(W, H) / v.size;
  return { s, ox: (W - s * v.size) / 2 - v.x0 * s, oy: (H - s * v.size) / 2 - v.y0 * s, view: v };
}

const cache = new WeakMap();
function layers(st) { // 같은 상태에 대해 한 번만 계산
  const E = ECO2[st.pid], key = `${st.day}|${st.pondL}|${st.L}|${st.agents.length}|${st.stage}|${st.dhw}`; let L = cache.get(st); if (L && L.key === key) return L;
  const T = getTerrain(st.pid), R = 8, M = N * R;
  const ground = document.createElement('canvas'); ground.width = ground.height = N;
  const gctx = ground.getContext('2d'), gim = gctx.createImageData(N, N);
  const cf = new Float32Array(NN), wetS = new Float32Array(NN), elev = T.elev;
  for (let i = 0; i < NN; i++) {
    let c;
    if (E) c = E.ground(st, i, T);
    else if (st.pid === 'forest') {
      const u = clamp(st.und[i] / 230), dr = clamp((20 - thetaOf(st, i)) / 10); cf[i] = canopyFrac(st, i);
      c = lerp3(hex('#8a7a58'), hex('#86915c'), clamp(u * 1.1)); c = lerp3(c, hex('#c1a77a'), clamp(dr * (1 - u) * 0.7));
      if (st.fire[i] === 2) c = hex(MAP_COLORS.burnt); else if (st.fire[i] === 1) c = hex(MAP_COLORS.fire);
      wetS[i] = T.stream[i] && st.q[i] > 0.9 ? 1 : 0;
    } else if (st.pid === 'wetland') {
      const dd = st.L - elev[i], v = st.cov.phragmites[i] + st.cov.typha[i] + st.cov.zizania[i];
      c = dd > -0.25 && v < 0.2 ? hex(MAP_COLORS.bare) : lerp3(hex('#8e9a62'), hex('#6f8a4c'), clamp(v));
    } else { const dd = st.L - elev[i]; c = dd > -0.6 ? hex(MAP_COLORS.bare) : hex('#7f9a5a'); }
    gim.data.set([c[0] | 0, c[1] | 0, c[2] | 0, 255], i * 4);
  }
  gctx.putImageData(gim, 0, 0);
  // 물·드러난 바닥: 셀 값을 이중선형으로 펴서 R배 해상도로 칠한다(경계선이 셀 중심 기준 같은 수위를 지난다)
  const water = document.createElement('canvas'); water.width = water.height = M;
  const wctx = water.getContext('2d'), wim = wctx.createImageData(M, M);
  const wc = hex(MAP_COLORS.water), wd = hex('#3f7480'), bc = hex(MAP_COLORS.bare), mud = hex('#8a7a5c');
  const pondF = new Float32Array(NN); if (T.pond) for (let i = 0; i < NN; i++) pondF[i] = T.pond[i] ? 1 : 0;
  const lvl = st.pid === 'forest' ? st.pondL : st.L;
  const ED = E && E.depth ? Float32Array.from({ length: NN }, (_, i) => E.depth(st, i, T)) : null, ewc = E && E.waterCol ? [hex(E.waterCol[0]), hex(E.waterCol[1])] : null;
  for (let py = 0; py < M; py++) for (let px = 0; px < M; px++) {
    const x = (px + 0.5) / R, y = (py + 0.5) / R, k = (py * M + px) * 4; let c = null, a = 0;
    if (E) { if (ED) { const dd = bilinear(ED, x, y); if (dd > 0.03) { c = lerp3(ewc[0], ewc[1], clamp(dd / 4)); a = 240; } } }
    else if (st.pid === 'forest') {
      const p = bilinear(pondF, x, y), e = bilinear(elev, x, y);
      if (p > 0.3 && e < T.pondSpill + 0.02) {
        if (lvl - e > 0.02) { c = lerp3(wc, wd, clamp((lvl - e) / 1.2)); a = 255; }
        else { c = lerp3(mud, bc, clamp((e - lvl) / 0.35)); a = 235; } // 물이 빠지면 같은 자리에 바닥이 드러난다
      } else {
        const sw = bilinear(wetS, x, y), sb = T.stream[Math.min(N - 1, y | 0) * N + Math.min(N - 1, x | 0)];
        if (sw > 0.5) { c = wc; a = 255; } else if (sb && sw < 0.5) { c = lerp3(bc, hex('#b3a78f'), 0.4); a = 170; }
      }
    } else {
      const e = bilinear(elev, x, y), dd = lvl - e;
      if (dd > 0.03) { c = lerp3(wc, wd, clamp(dd / 4)); a = 255; }
      if (c && st.pid === 'lake' && dd > 0 && st.Mc > 8) c = lerp3(c, hex('#4fae6e'), clamp(st.Mc / 60));
    }
    if (c) wim.data.set([c[0] | 0, c[1] | 0, c[2] | 0, a], k);
  }
  wctx.putImageData(wim, 0, 0);
  // 수관 윤곽은 3×3 평균으로 다듬은 피복에서 (격자 계단 대신 숲 가장자리 선)
  const cs = new Float32Array(NN);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let t = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= N || y >= N) continue; const w = a || b ? 1 : 2; t += cf[y * N + x] * w; n += w; } cs[j * N + i] = t / n; }
  L = { ground, water, cf: cs, key }; cache.set(st, L); return L;
}

// 수관 윤곽: canopyFrac 0.35 등치선(마칭 스퀘어, 셀 중심 격자)
function contour(ctx, F, th, tf) {
  ctx.beginPath();
  const P = (i, j) => [tf.ox + (i + 0.5) * tf.s, tf.oy + (j + 0.5) * tf.s];
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = F[j * N + i], b = F[j * N + i + 1], c = F[(j + 1) * N + i + 1], d = F[(j + 1) * N + i];
    const idx = (a > th) | ((b > th) << 1) | ((c > th) << 2) | ((d > th) << 3); if (idx === 0 || idx === 15) continue;
    const e = (v0, v1, p0, p1) => { const t = (th - v0) / (v1 - v0 || 1e-6); const A = P(...p0), B = P(...p1); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]; };
    const top = () => e(a, b, [i, j], [i + 1, j]), rt = () => e(b, c, [i + 1, j], [i + 1, j + 1]), bot = () => e(d, c, [i, j + 1], [i + 1, j + 1]), lf = () => e(a, d, [i, j], [i, j + 1]);
    const seg = (p, q) => { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); };
    switch (idx) {
      case 1: case 14: seg(lf(), top()); break; case 2: case 13: seg(top(), rt()); break; case 3: case 12: seg(lf(), rt()); break;
      case 4: case 11: seg(rt(), bot()); break; case 6: case 9: seg(top(), bot()); break; case 7: case 8: seg(lf(), bot()); break;
      case 5: seg(lf(), top()); seg(rt(), bot()); break; case 10: seg(top(), rt()); seg(lf(), bot()); break;
    }
  }
  ctx.stroke();
}

// 종별 위에서 본 실루엣 (앞 = +x). L = 몸길이(px). simple = 작게 볼 때 단순형
function silhouette(ctx, sp, L, simple, col) {
  const dark = 'rgba(20,18,14,.75)';
  ctx.fillStyle = col; ctx.strokeStyle = dark; ctx.lineWidth = Math.max(0.8, L * 0.05);
  const ell = (x, y, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(x * L, y * L, Math.max(0.5, rx * L), Math.max(0.5, ry * L), rot, 0, 6.283); ctx.fill(); ctx.stroke(); };
  if (simple) { // 작은 축척: 몸 비율만 (멧돼지는 짧고 넓게, 청설모는 작은 몸 + 꼬리 점)
    if (sp === 'sus') ell(0, 0, 0.42, 0.24); else if (sp === 'sciurus') { ell(0.08, 0, 0.3, 0.17); ell(-0.32, 0, 0.17, 0.17); } else ell(0, 0, 0.46, sp === 'capreolus' ? 0.15 : 0.17);
    return;
  }
  if (sp === 'hydropotes') { // 고라니: 둥근 몸, 짧은 목, 큰 둥근 귀 두 개
    ell(-0.04, 0, 0.36, 0.17); ell(0.3, 0, 0.1, 0.075); ell(0.42, 0, 0.1, 0.065);
    ctx.fillStyle = col; ell(0.3, 0.1, 0.06, 0.06); ell(0.3, -0.1, 0.06, 0.06);
  } else if (sp === 'capreolus') { // 노루: 가는 몸, 긴 목과 머리, 흰 엉덩이, 뾰족한 귀
    ell(-0.04, 0, 0.36, 0.14); ell(0.32, 0, 0.12, 0.05); ell(0.47, 0, 0.09, 0.055);
    ctx.fillStyle = '#efe7d6'; ell(-0.38, 0, 0.07, 0.1);
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0.42 * L, 0.03 * L); ctx.lineTo(0.36 * L, 0.13 * L); ctx.lineTo(0.45 * L, 0.05 * L); ctx.moveTo(0.42 * L, -0.03 * L); ctx.lineTo(0.36 * L, -0.13 * L); ctx.lineTo(0.45 * L, -0.05 * L); ctx.fill(); ctx.stroke();
  } else if (sp === 'sus') { // 멧돼지: 넓은 어깨, 짧은 몸, 앞으로 좁아지는 주둥이
    ctx.beginPath(); ctx.moveTo(-0.42 * L, -0.17 * L); ctx.quadraticCurveTo(-0.5 * L, 0, -0.42 * L, 0.17 * L); ctx.lineTo(0.12 * L, 0.26 * L); ctx.lineTo(0.3 * L, 0.14 * L); ctx.lineTo(0.5 * L, 0.05 * L); ctx.lineTo(0.5 * L, -0.05 * L); ctx.lineTo(0.3 * L, -0.14 * L); ctx.lineTo(0.12 * L, -0.26 * L); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.moveTo(-0.35 * L, 0); ctx.lineTo(0.2 * L, 0); ctx.stroke(); // 등갈기
  } else if (sp === 'sciurus') { // 청설모: 작은 몸 + 말린 꼬리
    ell(0.1, 0, 0.26, 0.14); ell(0.36, 0, 0.11, 0.09);
    ctx.lineWidth = L * 0.16; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(-0.3 * L, -0.02 * L, 0.17 * L, -1.2, 3.6); ctx.stroke();
    ctx.lineWidth = Math.max(0.8, L * 0.04); ctx.strokeStyle = dark; ctx.beginPath(); ctx.arc(-0.3 * L, -0.02 * L, 0.25 * L, -1.2, 3.6); ctx.stroke();
  } else genericSil(ctx, sp, L, simple, col, ell, dark);
}
// 2차 생태계 동물: 분류군별 위에서 본 형태 + 종별 특징(뿔·갈기·혹·지느러미)
function genericSil(ctx, sp, L, simple, col, ell, dark) {
  const S = SPECIES[sp] || {}, g = S.group;
  const tail = (x0, x1, w) => { ctx.lineWidth = Math.max(1, L * w); ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(x0 * L, 0); ctx.lineTo(x1 * L, 0); ctx.stroke(); ctx.strokeStyle = dark; ctx.lineWidth = Math.max(0.8, L * 0.05); };
  if (g === '어류') { ctx.beginPath(); ctx.moveTo(-0.28 * L, 0); ctx.lineTo(-0.5 * L, -0.18 * L); ctx.lineTo(-0.5 * L, 0.18 * L); ctx.closePath(); ctx.fill(); ctx.stroke(); ell(0.02, 0, 0.32, sp === 'paracanthurus' ? 0.2 : 0.15); if (sp === 'amphiprion' && !simple) { ctx.fillStyle = '#fff'; ell(0.12, 0, 0.04, 0.14); ell(-0.12, 0, 0.04, 0.13); } return; }
  if (g === '조류') { ell(0, 0, 0.26, 0.12); ell(0.3, 0, 0.09, 0.08); if (!simple || sp === 'aquila') { ctx.beginPath(); ctx.moveTo(0.05 * L, 0); ctx.lineTo(-0.15 * L, (sp === 'aquila' ? 0.62 : 0.34) * L); ctx.lineTo(-0.2 * L, 0); ctx.lineTo(-0.15 * L, -(sp === 'aquila' ? 0.62 : 0.34) * L); ctx.closePath(); ctx.fill(); ctx.stroke(); } if (sp === 'geococcyx') tail(-0.2, -0.62, 0.08); return; }
  if (g === '파충류') { tail(-0.15, -0.62, 0.09); ell(0.02, 0, 0.3, 0.12); ell(0.36, 0, 0.1, 0.08); if (!simple) { ctx.beginPath(); for (const [x, y] of [[0.18, 0.2], [0.18, -0.2], [-0.12, 0.2], [-0.12, -0.2]]) { ctx.moveTo(x * L, 0); ctx.lineTo((x + 0.06) * L, y * L); } ctx.stroke(); } return; }
  // 포유류
  const big = ['bison', 'alces', 'connochaetes', 'rangifer', 'capra_ibex', 'equus_quagga', 'panthera_leo', 'panthera_onca'].includes(sp);
  if (['panthera_leo', 'panthera_onca', 'lynx', 'canis_latrans', 'vulpes_lagopus'].includes(sp)) tail(-0.35, sp === 'lynx' ? -0.45 : -0.66, 0.07);
  if (['eudorcas', 'equus_quagga', 'connochaetes'].includes(sp)) tail(-0.35, -0.5, 0.05);
  if (sp === 'marmota' || sp === 'cynomys' || sp === 'dipodomys' || sp === 'lemmus') { ell(0, 0, 0.32, 0.2); ell(0.3, 0, 0.13, 0.12); if (sp === 'dipodomys') tail(-0.3, -0.75, 0.05); return; }
  if (sp === 'lepus') { ell(-0.02, 0, 0.3, 0.18); ell(0.28, 0, 0.12, 0.1); if (!simple) { ell(0.2, 0.1, 0.12, 0.04, 0.4); ell(0.2, -0.1, 0.12, 0.04, -0.4); } return; }
  if (sp === 'bradypus') { ell(0, 0, 0.3, 0.22); ell(0.28, 0, 0.12, 0.12); if (!simple) { ctx.beginPath(); for (const s of [1, -1]) { ctx.moveTo(0.15 * L, 0); ctx.lineTo(0.38 * L, s * 0.32 * L); ctx.moveTo(-0.15 * L, 0); ctx.lineTo(-0.36 * L, s * 0.3 * L); } ctx.stroke(); } return; }
  if (sp === 'hydrochoerus') { ell(0, 0, 0.38, 0.22); ell(0.38, 0, 0.14, 0.12); return; }
  if (sp === 'bison') { ell(-0.08, 0, 0.36, 0.2); ell(0.2, 0, 0.2, 0.26); ell(0.44, 0, 0.1, 0.12); return; }
  if (sp === 'alces') { ell(-0.04, 0, 0.38, 0.16); ell(0.4, 0, 0.13, 0.07); if (!simple) { ctx.fillStyle = '#b9a27a'; ell(0.32, 0.16, 0.08, 0.13); ell(0.32, -0.16, 0.08, 0.13); } return; }
  if (sp === 'rangifer' || sp === 'capra_ibex') { ell(-0.04, 0, 0.36, 0.15); ell(0.38, 0, 0.11, 0.07); if (!simple) { ctx.strokeStyle = '#d9cfb4'; ctx.lineWidth = Math.max(1, L * 0.05); ctx.beginPath(); for (const s2 of [1, -1]) { ctx.moveTo(0.36 * L, s2 * 0.04 * L); ctx.quadraticCurveTo(0.1 * L, s2 * 0.2 * L, sp === 'rangifer' ? 0.25 * L : 0.0, s2 * 0.12 * L); } ctx.stroke(); } return; }
  if (sp === 'panthera_leo') { ell(-0.04, 0, 0.36, 0.15); if (!simple) { ctx.fillStyle = '#8a5a2a'; ell(0.3, 0, 0.15, 0.15); ctx.fillStyle = col; } ell(0.36, 0, 0.1, 0.09); return; }
  if (sp === 'equus_quagga' && !simple) { ell(-0.04, 0, 0.36, 0.15); ell(0.38, 0, 0.13, 0.07); ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = Math.max(0.8, L * 0.04); ctx.beginPath(); for (let k = -3; k <= 3; k++) { ctx.moveTo(k * 0.09 * L, -0.14 * L); ctx.lineTo(k * 0.09 * L, 0.14 * L); } ctx.stroke(); return; }
  ell(-0.04, 0, big ? 0.36 : 0.32, big ? 0.16 : 0.14); ell(0.36, 0, 0.11, 0.08);
}

// opts: { diff, side, emph, agents, view, sel, labels }
export function drawMap(cv, st, opts = {}) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, T = getTerrain(st.pid);
  const tf = mapTransform(W, H, opts.view), s = tf.s, kind = opts.diff, side = opts.side || 'B';
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
  const Ly = layers(st);
  ctx.save(); ctx.beginPath(); ctx.rect(tf.ox, tf.oy, N * s, N * s); ctx.clip();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(Ly.ground, tf.ox, tf.oy, N * s, N * s);
  // 전체 보기에서 물이 먼저 읽히도록 밝은 테두리(외곽 발광)를 한 겹 깐 뒤 물을 그린다
  if ('filter' in ctx) { ctx.filter = `drop-shadow(0 0 ${Math.max(1.2, s * 0.08).toFixed(1)}px rgba(214,240,244,.95))`; ctx.drawImage(Ly.water, tf.ox, tf.oy, N * s, N * s); ctx.filter = 'none'; }
  ctx.drawImage(Ly.water, tf.ox, tf.oy, N * s, N * s);
  // 수관: 3D와 같은 자리·같은 존재 규칙의 나무를 원으로
  if (st.pid === 'forest' && st.cov && st.cov.quercus) {
    const kinds = [['quercus', '#5b7a3a', 0.42, 'oak'], ['carpinus', '#6d8757', 0.33, 'hornbeam'], ['pinus', '#2f4c38', 0.3, 'pine']];
    ctx.globalAlpha = s < 24 ? 0.5 : 0.78; // 전체 보기에서는 수관을 옅게: 물·숲 경계·열린 땅이 먼저 읽힌다
    kinds.forEach(([k, col, r, arch]) => {
      ctx.fillStyle = col; ctx.beginPath();
      for (let i = 0; i < NN; i++) {
        const cov = st.cov[k][i]; if (!(cov > 0.02)) continue;
        for (const sl of treeSlots(arch, 2, i)) {
          const thr = cov * (0.55 + sl.cl * 0.9); if (!(sl.r < thr)) continue;
          if (st.fire[i] === 2 && sl.r > thr * 0.6) continue; // 탄 자리: 3D와 같은 규칙으로 남은 나무만
          const rr = r * sl.sz * 1.1 * s, X = tf.ox + sl.x * s, Y = tf.oy + sl.y * s;
          ctx.moveTo(X + rr, Y); ctx.arc(X, Y, rr, 0, 6.283);
        }
      }
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(226,240,214,.85)'; ctx.lineWidth = Math.max(1.4, s * 0.07); ctx.setLineDash([Math.max(3, s * 0.3), Math.max(2, s * 0.18)]);
    contour(ctx, Ly.cf, 0.35, tf); ctx.setLineDash([]);
  }
  const E = ECO2[st.pid]; if (E && E.overlay) { ctx.save(); E.overlay(ctx, st, T, tf); ctx.restore(); }
  if (st.fire && st.fire.some(v => v)) drawFire(ctx, st, tf);
  if (opts.events && opts.events.length) drawEvents(ctx, st, opts.events, tf, W);
  if (kind) {
    for (let i = 0; i < NN; i++) {
      const k = kind[i]; if (!k) continue; const x = i % N, y = (i / N) | 0;
      if (k === 1) ctx.fillStyle = side === 'A' ? 'rgba(213,173,114,.22)' : 'rgba(213,173,114,.8)';
      else if (k === 3) { if (side === 'A') continue; ctx.fillStyle = 'rgba(138,182,207,.75)'; }
      else ctx.fillStyle = 'rgba(201,120,114,.4)';
      ctx.fillRect(tf.ox + x * s, tf.oy + y * s, s + 0.5, s + 0.5);
    }
    ctx.strokeStyle = opts.emph ? '#ffffff' : '#F3D7A6'; ctx.lineWidth = Math.max(1.5, s * (opts.emph ? 0.2 : 0.12)); ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i < NN; i++) {
      if (kind[i] !== 1) continue; const x = i % N, y = (i / N) | 0, X0 = tf.ox + x * s, Y0 = tf.oy + y * s;
      const no = (dx, dy) => { const nx = x + dx, ny = y + dy; return !(nx >= 0 && ny >= 0 && nx < N && ny < N && kind[ny * N + nx] === 1); };
      if (no(0, -1)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0 + s, Y0); }
      if (no(0, 1)) { ctx.moveTo(X0, Y0 + s); ctx.lineTo(X0 + s, Y0 + s); }
      if (no(-1, 0)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0, Y0 + s); }
      if (no(1, 0)) { ctx.moveTo(X0 + s, Y0); ctx.lineTo(X0 + s, Y0 + s); }
    }
    ctx.stroke();
  }
  // 동물: 이동 방향으로 회전한 실루엣. 작게 보면 단순형, 확대·선택하면 세부형과 이름
  if (opts.agents !== false) {
    const selId = opts.sel && opts.sel.type === 'agent' ? opts.sel.id : null; let selA = null;
    const fs = Math.max(11, Math.min(14, s * 0.3)) * (W > 900 ? 1.4 : 1), full = tf.view.size >= N;
    for (const a of st.agents) {
      const dx = a.x - a.px, dy = a.y - a.py, ang = dx || dy ? Math.atan2(dy, dx) : hashf(a.id, 77) * 6.283;
      const size = silSize(a.sp) * (a.age < 25 && a.age < st.day ? 0.65 : 1), L = Math.max(5, size * s);
      const X = tf.ox + a.x * s, Y = tf.oy + a.y * s; if (X < -20 || Y < -20 || X > W + 20 || Y > H + 20) continue;
      ctx.save(); ctx.translate(X, Y); ctx.rotate(ang); if (full && a.id !== selId) ctx.globalAlpha = 0.72;
      silhouette(ctx, a.sp, L, L < 16 && a.id !== selId, SPECIES[a.sp].color);
      ctx.restore();
      if (a.id === selId) selA = a;
      else if (opts.labels !== false && s > 46) { ctx.font = `${fs | 0}px 'Pretendard Variable', system-ui, sans-serif`; ctx.fillStyle = 'rgba(245,240,228,.92)'; ctx.textAlign = 'center'; ctx.fillText(SPECIES[a.sp].name, X, Y - L * 0.45 - 4); }
    }
    if (selA) {
      const X = tf.ox + selA.x * s, Y = tf.oy + selA.y * s, L = Math.max(14, silSize(selA.sp) * s);
      ctx.strokeStyle = '#F3D7A6'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(X, Y, L * 0.75 + 4, 0, 6.283); ctx.stroke();
      const txt = `${SPECIES[selA.sp].name} · ${selA.beh}`; ctx.font = `600 ${fs | 0}px 'Pretendard Variable', system-ui, sans-serif`;
      const w = ctx.measureText(txt).width + 14, by = Y - L * 0.75 - 12 - fs;
      ctx.fillStyle = 'rgba(243,215,166,.95)'; ctx.fillRect(X - w / 2, by, w, fs + 8); ctx.fillStyle = '#1b1a14'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(txt, X, by + 4); ctx.textBaseline = 'alphabetic';
    }
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1; ctx.strokeRect(tf.ox + 0.5, tf.oy + 0.5, N * s - 1, N * s - 1);
  return tf;
}

// 산불: 탄 자리(fire = 2)는 검은 바탕 + 재색 빗금(하층 식생이 회복된 만큼 옅게), 타는 곳(fire = 1)은 주황 + 밝은 경계선
function cellEdges(ctx, set, tf) {
  const s = tf.s; ctx.beginPath();
  for (const i of set) {
    const x = i % N, y = (i / N) | 0, X0 = tf.ox + x * s, Y0 = tf.oy + y * s, has = (dx, dy) => { const nx = x + dx, ny = y + dy; return nx >= 0 && ny >= 0 && nx < N && ny < N && set.has(ny * N + nx); };
    if (!has(0, -1)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0 + s, Y0); } if (!has(0, 1)) { ctx.moveTo(X0, Y0 + s); ctx.lineTo(X0 + s, Y0 + s); }
    if (!has(-1, 0)) { ctx.moveTo(X0, Y0); ctx.lineTo(X0, Y0 + s); } if (!has(1, 0)) { ctx.moveTo(X0 + s, Y0); ctx.lineTo(X0 + s, Y0 + s); }
  }
  ctx.stroke();
}
function drawFire(ctx, st, tf) {
  const s = tf.s, burnt = new Set(), burning = new Set();
  for (let i = 0; i < NN; i++) { if (st.fire[i] === 2) burnt.add(i); else if (st.fire[i] === 1) burning.add(i); }
  ctx.save();
  for (const i of burnt) {
    const x = i % N, y = (i / N) | 0, X = tf.ox + x * s, Y = tf.oy + y * s, rec = st.und ? clamp(st.und[i] / 140) : 0;
    ctx.fillStyle = `rgba(28,23,20,${(0.82 - 0.55 * rec).toFixed(2)})`; ctx.fillRect(X, Y, s + 0.5, s + 0.5);
    ctx.strokeStyle = `rgba(170,160,150,${(0.55 - 0.35 * rec).toFixed(2)})`; ctx.lineWidth = Math.max(0.8, s * 0.05); ctx.beginPath(); // 빗금 = 재
    for (let k = -1; k <= 1; k++) { ctx.moveTo(X + Math.max(0, k) * s * 0.5, Y + s - Math.max(0, -k) * s * 0.5); ctx.lineTo(X + s - Math.max(0, -k) * s * 0.5 + (k < 0 ? 0 : 0), Y + Math.max(0, k) * s * 0.5); }
    ctx.stroke();
  }
  if (burnt.size) { ctx.strokeStyle = 'rgba(210,200,190,.7)'; ctx.lineWidth = Math.max(1, s * 0.06); ctx.setLineDash([Math.max(2, s * 0.25), Math.max(2, s * 0.15)]); cellEdges(ctx, burnt, tf); ctx.setLineDash([]); }
  if (burning.size) {
    for (const i of burning) { const x = i % N, y = (i / N) | 0, X = tf.ox + x * s, Y = tf.oy + y * s; const g = ctx.createRadialGradient(X + s / 2, Y + s / 2, 0, X + s / 2, Y + s / 2, s * 0.75); g.addColorStop(0, 'rgba(255,214,120,.95)'); g.addColorStop(1, 'rgba(240,96,30,.85)'); ctx.fillStyle = g; ctx.fillRect(X, Y, s + 0.5, s + 0.5);
      if (s > 10) { ctx.fillStyle = 'rgba(120,30,0,.75)'; ctx.beginPath(); ctx.moveTo(X + s * 0.5, Y + s * 0.18); ctx.quadraticCurveTo(X + s * 0.8, Y + s * 0.6, X + s * 0.5, Y + s * 0.82); ctx.quadraticCurveTo(X + s * 0.2, Y + s * 0.6, X + s * 0.5, Y + s * 0.18); ctx.fill(); } }
    ctx.strokeStyle = '#2a0f00'; ctx.lineWidth = Math.max(3, s * 0.22); cellEdges(ctx, burning, tf); // 어두운 바깥선 + 밝은 안쪽선 = 어떤 바탕에서도 읽히는 연소 전선
    ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = Math.max(1.6, s * 0.1); cellEdges(ctx, burning, tf);
  }
  ctx.restore();
}
// 예약·진행 사건 위치: 시작 전 = 점선 원 + 표식, 진행·직후 = 실선 원. 발화 지점은 산불 뒤에도 작은 원으로 남는다
function drawEvents(ctx, st, evs, tf, W) {
  const s = tf.s, fs = Math.max(11, Math.min(14, s * 0.32)) * (W > 900 ? 1.3 : 1);
  ctx.save(); ctx.font = `600 ${fs | 0}px 'Pretendard Variable', system-ui, sans-serif`; ctx.textAlign = 'center';
  for (const e of evs) {
    if (e.kind !== 'event' || e.cx == null) continue;
    const planned = st.day < e.start, on = st.day >= e.start && st.day < e.start + Math.max(1, e.dur || 1) + 2;
    if (!planned && !on && e.type !== 'fire') continue;
    const X = tf.ox + (e.cx + 0.5) * s, Y = tf.oy + (e.cy + 0.5) * s, R = (e.type === 'fire' ? (planned || on ? 1.2 : 0.6) : (e.radius || 2)) * s;
    const col = e.type === 'fire' ? '#ff9a50' : e.type === 'logging' ? '#e8c890' : '#a8e098';
    ctx.lineWidth = Math.max(2, s * 0.1); ctx.strokeStyle = 'rgba(20,16,12,.7)'; ctx.setLineDash(planned ? [6, 5] : []); ctx.beginPath(); ctx.arc(X, Y, R, 0, 6.283); ctx.stroke();
    ctx.lineWidth = Math.max(1.2, s * 0.06); ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(X, Y, R, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    if (e.type === 'fire') { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(X, Y - s * 0.45); ctx.lineTo(X + s * 0.22, Y); ctx.lineTo(X, Y + s * 0.12); ctx.lineTo(X - s * 0.22, Y); ctx.closePath(); ctx.fill(); }
    const name = e.type === 'fire' ? (planned ? `발화 예정 · ${e.start}일 차` : '발화 지점') : e.type === 'logging' ? (planned ? `벌목 예정 · ${e.start}일 차` : '벌목 구역') : e.type === 'planting' ? (planned ? `식재 예정 · ${e.start}일 차` : '식재 구역') : '';
    if (name) { const tw = ctx.measureText(name).width + 12, ty = Y - R - 8; ctx.fillStyle = 'rgba(20,18,14,.82)'; ctx.fillRect(X - tw / 2, ty - fs, tw, fs + 6); ctx.fillStyle = col; ctx.fillText(name, X, ty - 1); }
  }
  ctx.restore();
}

// 화면 좌표 → 셀·동물
export function mapPick(tf, st, px, py) {
  const x = (px - tf.ox) / tf.s, y = (py - tf.oy) / tf.s;
  let best = null, bd = 1e9;
  for (const a of st.agents) { const d = Math.hypot(a.x - x, a.y - y) * tf.s, lim = Math.max(10, silSize(a.sp) * tf.s * 0.6); if (d < lim && d / lim < bd) { bd = d / lim; best = a; } }
  if (best) return { type: 'agent', id: best.id };
  const cx = Math.floor(x), cy = Math.floor(y);
  if (cx >= 0 && cy >= 0 && cx < N && cy < N) return { type: 'cell', i: cy * N + cx, x: cx, y: cy };
  return null;
}
// 물가에 맞춘 비교용 영역(웅덩이 중심, 셀 단위)
export function focusView(pid, size = 14, center = null) {
  const T = getTerrain(pid); let cx = N / 2, cy = N / 2, n = 0, sx = 0, sy = 0;
  if (center) [cx, cy] = center; else if (T.pond) for (let i = 0; i < NN; i++) if (T.pond[i]) { sx += i % N + 0.5; sy += ((i / N) | 0) + 0.5; n++; }
  if (n) { cx = sx / n; cy = sy / n; }
  return { x0: clamp(cx - size / 2, 0, N - size), y0: clamp(cy - size / 2, 0, N - size), size };
}
