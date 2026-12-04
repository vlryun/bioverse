// BIOVERSE — 2차 생태계 9종의 지형·기후·일별 자원 규칙·동물 규칙·지표·지도 표현
// sim.js가 pid별로 이 모듈의 함수를 부른다(같은 일 단위 틱, 같은 결정적 난수 흐름).
// 모든 값은 보정되지 않은 가상 모델 설정값이다. 단순화한 부분은 각 생태계 주석에 적었다.
import { N, SPECIES } from './data.js';

const NN = N * N, PI2 = 6.283185307;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => { t = clamp(t); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
const C = {}; const col = h => C[h] || (C[h] = hex(h));
const doyOf = d => 121 + d;

// ---------- 결정적 난수·노이즈 (sim.js와 같은 구현) ----------
function hashStr(s) { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return h >>> 0; }
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function valueNoise(seed) {
  const r = mulberry32(seed), G = 9, g = []; for (let i = 0; i < G * G; i++) g.push(r());
  const sm = t => t * t * (3 - 2 * t);
  return (x, y) => { x = clamp(x, 0, 0.9999) * (G - 1); y = clamp(y, 0, 0.9999) * (G - 1); const xi = x | 0, yi = y | 0, xf = sm(x - xi), yf = sm(y - yi); return lerp(lerp(g[yi * G + xi], g[yi * G + xi + 1], xf), lerp(g[(yi + 1) * G + xi], g[(yi + 1) * G + xi + 1], xf), yf); };
}
const noise2 = pid => { const a = valueNoise(hashStr(pid + 'n1')), b = valueNoise(hashStr(pid + 'n2')); return (u, v) => a(u, v) * 0.7 + b(u * 0.5 + 0.3, v * 0.5 + 0.2) * 0.3; };
const hcell = (i, k) => { let h = (i * 374761393 + k * 668265263) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return (h >>> 0) / 4294967296; };
function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(PI2 * v); }
const F = () => new Float32Array(NN);
const XY = i => [i % N, (i / N) | 0];

// 다중 출발 BFS 거리(8방향, 칸)
function bfs(src, ok) {
  const D = new Float32Array(NN).fill(99), q = new Int32Array(NN); let h = 0, t = 0;
  for (let i = 0; i < NN; i++) if (src[i]) { D[i] = 0; q[t++] = i; }
  while (h < t) {
    const i = q[h++], x = i % N, y = (i / N) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const j = yy * N + xx; if (D[j] <= D[i] + 1) continue; if (ok && !ok(j)) continue; D[j] = D[i] + 1; q[t++] = j;
    }
  }
  return D;
}

// 공통 날씨: 일 강수(지수 분포), 기온, 일조, 바람, 잠재증발(하그리브스)
function wx(st, fx, r, doy, pm, pp, Tm, sunB, south = false) {
  const p = st.p; pp = clamp(pp, 0.01, 0.95);
  const isRain = r() < pp;
  let P = isRain ? -Math.log(Math.max(1e-6, r())) * pm / pp : 0; r();
  P *= (p.precip / 100) * fx.pMult;
  const T = Tm + gauss(r) * 1.4 + fx.dT - (P > 2 ? 1 : 0);
  const sun = P > 2 ? sunB * 0.4 : P > 0.2 ? sunB * 0.7 : sunB * (0.9 + r() * 0.2);
  const wind = Math.max(0.3, 2.6 * Math.exp(gauss(r) * 0.45));
  st.windDir = (st.windDir + gauss(r) * 0.6 + PI2) % PI2;
  const Ra = 10.5 + 6.3 * Math.sin(PI2 * (doy - 80) / 365) * (south ? -0.3 : 1);
  const pet = Math.max(0, 0.0023 * Ra * (T + 17.8) * Math.sqrt(Math.max(2, 4 + sun))) * (P > 2 ? 0.55 : 1);
  st.w = { P, T, sun, wind, pet, rain: P > 0.5 };
}
const seasonT = (p, doy) => p.tAnn + p.amp * Math.sin(PI2 * (doy - 108) / 365);

// ---------- 공통 규칙 도우미 ----------
const M = a => SPECIES[a.sp].model;
function snowCost(S, swe) { return (S.snowK || 0) * 0.1 * Math.min(swe, 400); }
function meanOf(A, pick) { let s = 0, n = 0; for (let i = 0; i < NN; i++) if (!pick || pick(i)) { s += A[i]; n++; } return n ? s / n : 0; }
function agentMean(st, sps, f) { let s = 0, n = 0; for (const a of st.agents) if (sps.includes(a.sp)) { s += f(a); n++; } return n ? s / n : 0; }
function crownDots(ctx, tf, cov, colr, rad, alpha, k0 = 0, per = 1) {
  const s = tf.s; ctx.globalAlpha = alpha; ctx.fillStyle = colr; ctx.beginPath();
  for (let i = 0; i < NN; i++) for (let sl = 0; sl < per; sl++) {
    const c = cov[i]; if (!(c > 0.04 && hcell(i, k0 + sl * 7) < c)) continue;
    const x = i % N + 0.15 + hcell(i, k0 + sl + 11) * 0.7, y = ((i / N) | 0) + 0.15 + hcell(i, k0 + sl + 23) * 0.7;
    const rr = rad * (0.8 + 0.4 * hcell(i, k0 + sl + 41)) * s, X = tf.ox + x * s, Y = tf.oy + y * s;
    ctx.moveTo(X + rr, Y); ctx.arc(X, Y, rr, 0, PI2);
  }
  ctx.fill(); ctx.globalAlpha = 1;
}
function cellLabel(ctx, tf, x, y, txt) {
  if (tf.s < 9) return; const fs = Math.max(10, Math.min(13, tf.s * 0.55));
  ctx.font = `600 ${fs | 0}px 'Pretendard Variable', system-ui, sans-serif`; ctx.textAlign = 'center';
  const X = tf.ox + x * tf.s, Y = tf.oy + y * tf.s, w = ctx.measureText(txt).width + 10;
  ctx.fillStyle = 'rgba(20,22,20,.72)'; ctx.fillRect(X - w / 2, Y - fs - 2, w, fs + 6); ctx.fillStyle = '#f3ecdc'; ctx.fillText(txt, X, Y);
}

// =====================================================================
// 1. 열대우림 — 강 수위(계절 범람) → 범람원 침수 → 육상 이동·물가 이용
//    단순화: 강 수위는 계절 곡선 + 범람 강도 배율 + 지역 강우 기여. 침수 칸은 수심 = 수위 − 지면.
// =====================================================================
const RF = {
  scal: ['stage', 'rainA'], waterCol: ['#5b7f78', '#2d4a48'],
  terrain(T) {
    const nz = noise2('rainforest'); T.vscale = 0.35; T.river = new Uint8Array(NN);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, rx = 0.3 * N + 2.6 * Math.sin(y / 5.3) + 1.2 * Math.sin(y / 2.3 + 1), dx = Math.abs(x - rx);
      let e = dx < 1.3 ? 0.2 : 1.7 + 0.6 * dx + 2.6 * (nz(x / N, y / N) - 0.5);
      e = Math.min(e, 10.2 + 1.6 * nz(y / N, x / N));
      T.elev[i] = e; if (dx < 1.3) T.river[i] = 1;
    }
  },
  target(st, doy) { return 3 + (st.p.floodAmp / 100) * 3.2 * Math.cos(PI2 * (doy - 170) / 365) + (st.fx ? st.fx.qAdd * 0.8 : 0); },
  climate(st, fx, r, doy) { const c = Math.cos(PI2 * (doy - 110) / 365); wx(st, fx, r, doy, 4.2 + 2.6 * c, 0.38 + 0.18 * c, st.p.tAnn + st.p.amp * c, st.p.sun * 0.85, true); },
  init(st, T, r) {
    st.stage = this.target(st, 121); st.rainA = 0;
    const g = st.g; g.can = F(); g.und = F(); g.fd = F();
    st.cov = { ceiba: F(), bertholletia: F() };
    for (let i = 0; i < NN; i++) {
      const e = T.elev[i]; if (T.river[i]) continue;
      g.can[i] = clamp(0.92 - 0.45 * (hcell(i, 3) > 0.9 ? 1 : 0));
      if (e > 2 && e < 8.5 && hcell(i, 5) < 0.3) st.cov.ceiba[i] = 0.25 + 0.3 * hcell(i, 6);
      if (e >= 8.5) st.cov.bertholletia[i] = 0.3 + 0.25 * hcell(i, 7);
      g.und[i] = 110 + 40 * r();
    }
  },
  depth(st, i, T) { return st.stage - T.elev[i]; },
  res(st, nd, T) {
    const doy = doyOf(nd), g = st.g, regen = st.p.regen / 100;
    st.rainA = st.rainA * 0.9 + st.w.P;
    st.stage += 0.18 * (this.target(st, doy) + 0.004 * st.rainA - st.stage);
    for (let i = 0; i < NN; i++) {
      if (T.river[i]) continue; const d = st.stage - T.elev[i];
      if (d > 0.05) { g.fd[i] += 1; g.und[i] *= 0.95; if (g.fd[i] > 20) st.cov.bertholletia[i] *= 0.99; }
      else { g.fd[i] = Math.max(0, g.fd[i] - 1); const K = (190 * (1 - 0.5 * g.can[i]) + 40) * (0.6 + 0.4 * regen); g.und[i] = Math.max(5, g.und[i] + 0.05 * regen * g.und[i] * (1 - g.und[i] / K) + 0.4); }
    }
  },
  food(st, a, i, T, S) {
    const d = st.stage - T.elev[i], g = st.g;
    if (S.food === 'shore') { if (d > 1.6) return -0.8; if (d > 0.3) return 0.15; const up = -d; return (up < 1.5 ? 0.35 : 0) + g.und[i] / (g.und[i] + 80) * (up < 1.5 ? 1 : 0.6); }
    if (S.food === 'leaf') return g.can[i] * 0.9 + (st.cov.ceiba[i] > 0 ? 0.1 : 0);
    return 0;
  },
  eat(st, a, i, T, S) { if (S.food === 'shore') st.g.und[i] = Math.max(5, st.g.und[i] - 0.8); },
  cost(st, a, i, T, S) { const d = st.stage - T.elev[i]; return S.move === 'walk' && d > 0 ? 0.012 * d : 0; },
  beh(st, a, i, T, S) { const d = st.stage - T.elev[i]; if (S.move === 'arboreal') return '수관 이동'; if (d > 0.3 && S.move === 'swim') return '헤엄'; return null; },
  metrics(st, m, cnt, T) {
    let fl = 0, dry = 0, land = 0;
    for (let i = 0; i < NN; i++) { if (T.river[i]) continue; land++; if (st.stage - T.elev[i] > 0.05) fl++; else dry++; }
    m.stage = st.stage; m.floodArea = 100 * fl / land; m.dryArea = 100 * dry / land;
    let sh = 0, n = 0; for (const a of st.agents) if (a.sp === 'hydrochoerus') { n++; const d = st.stage - T.elev[(a.y | 0) * N + (a.x | 0)]; if (d > -1.5 && d < 0.6) sh++; }
    m.capyShore = n ? 100 * sh / n : 0; m.browse = meanOf(st.g.und, i => !T.river[i] && st.stage - T.elev[i] <= 0.05);
    m.energy = agentMean(st, ['hydrochoerus', 'bradypus'], a => a.e);
    return (meanOf(st.cov.ceiba) > 0.001) + (meanOf(st.cov.bertholletia) > 0.001);
  },
  key(st, i, T) { return st.stage - T.elev[i] > 0.05; },
  ground(st, i, T) { const e = T.elev[i]; let c = mix(col('#3b5230'), col('#5a7440'), st.g.und[i] / 190); if (e >= 8.5) c = mix(c, col('#4c5a32'), 0.35); if (st.g.fd[i] > 0 && st.stage - e <= 0.05) c = mix(c, col('#6d6248'), 0.5); return c; },
  overlay(ctx, st, T, tf) {
    crownDots(ctx, tf, st.g.can, '#2f5a32', 0.36, tf.s < 24 ? 0.42 : 0.62, 1, 1);
    crownDots(ctx, tf, st.cov.ceiba, '#5e8a44', 0.62, 0.75, 9, 1);
    crownDots(ctx, tf, st.cov.bertholletia, '#3e6a2c', 0.5, 0.7, 17, 1);
  },
  legend: [['#5b7f78', '물(강·침수림)'], ['#6d6248', '물이 빠진 진흙'], ['#5e8a44', '카폭나무 수관'], ['#3e6a2c', '브라질너트(고지대)']],
  cell(st, i, T) { const d = st.stage - T.elev[i]; return [['지면 높이', `${T.elev[i].toFixed(1)} m (강 수위 ${st.stage.toFixed(2)} m)`], ['상태', d > 0.05 ? `침수 · 수심 ${d.toFixed(1)} m` : `마른 땅 · 수면보다 ${(-d).toFixed(1)} m 위`], ['연속 침수', `${st.g.fd[i] | 0}일`], ['하층 먹이', `${st.g.und[i].toFixed(0)} g/m²`], ['수관 피복', `${(st.g.can[i] * 100).toFixed(0)}%`]]; },
};

// =====================================================================
// 2. 사바나 — 우기 길이 → 웅덩이 수위(유입 − 증발 − 침투) → 물까지 거리 → 초식동물 물가 집중
//    단순화: 웅덩이 5개는 그릇 모양, 수위는 하나의 값. 동물은 매일 수분(0–1)이 줄고 물가 1칸 안에서 다시 채운다.
// =====================================================================
const POOLS = [[7, 8, 2.8, 1.4], [23, 6, 2.3, 1.0], [15, 17, 3.4, 2.2], [6, 25, 2.4, 1.1], [25, 24, 2.9, 1.6]];
const SV = {
  scal: [], waterCol: ['#7da3a0', '#3f6f78'], arr: ['pl'],
  terrain(T) {
    const nz = noise2('savanna'); T.vscale = 0.6; T.pool = new Uint8Array(NN); T.poolBase = [];
    for (let i = 0; i < NN; i++) { const [x, y] = XY(i); T.elev[i] = 1.4 + 1.6 * nz(x / N, y / N); }
    POOLS.forEach(([cx, cy, r, dep], k) => {
      const base = T.elev[(cy | 0) * N + (cx | 0)]; T.poolBase.push(base);
      for (let i = 0; i < NN; i++) { const [x, y] = XY(i), d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d < r + 0.8) { T.pool[i] = k + 1; if (d < r) T.elev[i] = base - dep * (1 - (d / r) ** 2); else T.elev[i] = Math.max(T.elev[i], base + 0.05); } }
    });
  },
  wet(st, doy) { const L = st.p.dryLen || 0; return doy < 152 - L || doy >= 290 + L; },
  climate(st, fx, r, doy) { const wet = this.wet(st, doy); wx(st, fx, r, doy, wet ? 3.6 : 0.12, wet ? 0.36 : 0.03, seasonT(st.p, doy), st.p.sun * 1.3, true); },
  init(st, T, r) {
    const g = st.g; st.pl = new Float32Array(POOLS.length); POOLS.forEach((P, k) => { st.pl[k] = T.poolBase[k] - 0.3 * P[3]; });
    g.gr = F(); g.sm = F(); g.wd = F(); st.cov = { vachellia: F() };
    for (let i = 0; i < NN; i++) { g.gr[i] = 260 + 60 * r(); g.sm[i] = 0.6; if (!T.pool[i] && hcell(i, 4) < 0.16) st.cov.vachellia[i] = 0.4 + 0.4 * hcell(i, 5); }
    this.dist(st, T);
  },
  depth(st, i, T) { return T.pool[i] ? st.pl[T.pool[i] - 1] - T.elev[i] : -1; },
  dist(st, T) { const src = new Uint8Array(NN); for (let i = 0; i < NN; i++) if (this.depth(st, i, T) > 0.03) src[i] = 1; st.g.wd = bfs(src); },
  res(st, nd, T) {
    const w = st.w, g = st.g, regen = st.p.regen / 100;
    POOLS.forEach((P, k) => { const bottom = T.poolBase[k] - P[3]; st.pl[k] = clamp(st.pl[k] + (w.P * 4.5 - (w.pet * 1.25 + 3)) / 1000, bottom, T.poolBase[k]); });
    for (let i = 0; i < NN; i++) {
      g.sm[i] = clamp(g.sm[i] + w.P * 0.012 - 0.028 * g.sm[i] * (w.pet / 5) + (this.depth(st, i, T) > -0.4 && T.pool[i] ? 0.01 : 0));
      const fW = clamp((g.sm[i] - 0.15) / 0.5), K = (st.cov.vachellia[i] > 0 ? 320 : 420) * (0.6 + 0.4 * regen);
      g.gr[i] = Math.max(8, g.gr[i] + 0.04 * regen * fW * g.gr[i] * (1 - g.gr[i] / K) - 0.005 * g.gr[i] * (1 - fW));
      if (this.depth(st, i, T) > 0.03) g.gr[i] = Math.max(8, g.gr[i] * 0.9);
    }
    this.dist(st, T);
  },
  food(st, a, i, T, S) { if (this.depth(st, i, T) > 0.4) return -1; return S.food === 'grass' ? st.g.gr[i] / (st.g.gr[i] + 120) : 0; },
  score(st, a, j, T, S) { if (!S.thirst) return 0; const h = a.h == null ? 1 : a.h; return -Math.pow(1 - h, 1.4) * st.g.wd[j] * 0.16; },
  eat(st, a, i, T, S) { if (S.food === 'grass') st.g.gr[i] = Math.max(8, st.g.gr[i] - 1.4); },
  after(st, a, i, T, S) { if (!S.thirst) return; if (st.g.wd[i] <= 1) a.h = 1; else a.h = Math.max(0, (a.h == null ? 1 : a.h) - S.thirst); },
  cost(st, a, i, T, S) { if (!S.thirst) return 0; const h = a.h == null ? 1 : a.h; return h < 0.3 ? 0.06 * (0.3 - h) / 0.3 : 0; },
  beh(st, a, i, T, S) { if (S.thirst && st.g.wd[i] <= 1) return '물 마시기'; if (S.thirst && (a.h ?? 1) < 0.4) return '물 찾기'; return null; },
  metrics(st, m, cnt, T) {
    let pw = 0; for (let i = 0; i < NN; i++) if (this.depth(st, i, T) > 0.03) pw++;
    const herb = ['eudorcas', 'connochaetes', 'equus_quagga']; let ds = 0, n = 0, near = 0;
    for (const a of st.agents) if (herb.includes(a.sp)) { const d = st.g.wd[(a.y | 0) * N + (a.x | 0)]; ds += Math.min(d, 40); n++; if (d <= 3) near++; }
    m.poolCrowd = pw ? near / pw : 0; m.pools = pw; m.waterDist = n ? ds / n : 0; m.nearWater = n ? 100 * near / n : 0; m.grass = meanOf(st.g.gr);
    m.hydration = agentMean(st, herb, a => a.h == null ? 1 : a.h); m.energy = agentMean(st, herb, a => a.e);
    return meanOf(st.cov.vachellia) > 0.001 ? 1 : 0;
  },
  key(st, i, T) { return this.depth(st, i, T) > 0.03; },
  ground(st, i, T) { let c = mix(col('#c4ad6a'), col('#8a9a4a'), clamp(st.g.sm[i] * 1.3) * clamp(st.g.gr[i] / 300)); if (st.g.gr[i] < 60) c = mix(c, col('#b59a72'), 0.6); if (T.pool[i] && this.depth(st, i, T) <= 0.03) c = mix(c, col('#8a7356'), 0.75); return c; },
  overlay(ctx, st, T, tf) { crownDots(ctx, tf, st.cov.vachellia, '#56622e', 0.48, 0.85, 3, 1); },
  legend: [['#7da3a0', '웅덩이 물'], ['#8a7356', '말라 드러난 웅덩이 바닥'], ['#8a9a4a', '푸른 풀'], ['#c4ad6a', '마른 풀'], ['#56622e', '우산아카시아']],
  cell(st, i, T) { const d = this.depth(st, i, T); return [['상태', d > 0.03 ? `웅덩이 · 수심 ${d.toFixed(2)} m` : T.pool[i] ? '말라 드러난 웅덩이 바닥' : '초지'], ['가장 가까운 물', `${st.g.wd[i] >= 99 ? '없음' : st.g.wd[i] + '칸'}`], ['풀', `${st.g.gr[i].toFixed(0)} g/m²`], ['토양 수분', `${(st.g.sm[i] * 100).toFixed(0)}%`]]; },
};

// =====================================================================
// 3. 사막 — 폭염 → 한낮 지표 온도(그늘 비율로 차등) → 낮 활동 가능 지면 → 그늘·굴·야간 활동
//    단순화(하루 1틱): 각 동물은 하루에 "낮 활동 / 그늘·굴 은신 / 야간 활동" 중 하나로 기록된다.
//    한낮 최고기온 = 일평균 + 7 °C, 지표 온도 = 최고기온 + 20 °C × (1 − 그늘 비율).
// =====================================================================
const HW0 = 55;
const DS = {
  scal: ['Tmax'],
  terrain(T) {
    const nz = noise2('desert'); T.vscale = 0.5; T.rock = F(); T.arroyo = new Uint8Array(NN); T.shade = F(); T.burrow = new Uint8Array(NN);
    const hills = [[8, 9, 4.5], [24, 22, 5]];
    for (let i = 0; i < NN; i++) {
      const [x, y] = XY(i); let e = 1 + 1.4 * nz(x / N, y / N), rk = 0;
      for (const [cx, cy, r] of hills) { const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d < r) { e += 5 * (1 - d / r); rk = Math.max(rk, clamp((1 - d / r) * 1.6)); } }
      const ax = 4 + y * 0.8 + 2 * Math.sin(y / 3); if (Math.abs(x - ax) < 1) { T.arroyo[i] = 1; e -= 0.8; }
      T.elev[i] = e; T.rock[i] = rk;
      if (!rk && !T.arroyo[i] && hcell(i, 9) < 0.14) T.burrow[i] = 1;
    }
  },
  climate(st, fx, r, doy, nd) {
    const mons = doy >= 185, hw = nd >= HW0 && nd < HW0 + (st.p.hwLen || 0);
    wx(st, { ...fx, dT: fx.dT + (hw ? 5 : 0) }, r, doy, mons ? 1.9 : 0.08, mons ? 0.28 : 0.02, seasonT(st.p, doy) - (mons ? 1.5 : 0), st.p.sun * 1.5);
    st.hw = hw; st.Tmax = st.w.T + (st.w.P > 2 ? 4 : 7);
  },
  init(st, T, r) {
    const g = st.g; st.cov = { carnegiea: F(), larrea: F() }; g.sd = F(); g.ins = F(); st.Tmax = 30; st.hw = false;
    for (let i = 0; i < NN; i++) {
      if (!T.rock[i] && hcell(i, 2) < 0.07) st.cov.carnegiea[i] = 0.5;
      if (T.arroyo[i]) st.cov.larrea[i] = 0.7; else if (!T.rock[i] && hcell(i, 3) < 0.35) st.cov.larrea[i] = 0.25 + 0.3 * hcell(i, 4);
      T.shade[i] = clamp(T.rock[i] * 0.75 + st.cov.larrea[i] * 0.55 + st.cov.carnegiea[i] * 0.2, 0, 0.85);
      g.sd[i] = 30 + 30 * st.cov.larrea[i]; g.ins[i] = 18 + 20 * T.shade[i];
    }
  },
  ts(st, i, T) { return st.Tmax + 20 * (1 - T.shade[i]) - (st.w.P > 2 ? 6 : 0); },
  res(st, nd, T) {
    const g = st.g, w = st.w, regen = st.p.regen / 100;
    for (let i = 0; i < NN; i++) {
      g.sd[i] = Math.max(0, g.sd[i] + 0.25 * regen * st.cov.larrea[i] + (w.P > 3 ? 1.5 * st.cov.larrea[i] : 0) - 0.004 * g.sd[i]);
      const hot = clamp((this.ts(st, i, T) - 55) / 15);
      g.ins[i] = Math.max(1, g.ins[i] + 0.05 * regen * ((18 + 26 * T.shade[i] + (w.P > 2 ? 12 : 0)) - g.ins[i]) - 0.04 * hot * g.ins[i]);
    }
  },
  food(st, a, i, T, S) {
    if (S.food === 'seedD') return st.g.sd[i] / (st.g.sd[i] + 25) + (T.burrow[i] ? 0.1 : 0);
    if (S.food === 'insectD') return st.g.ins[i] / (st.g.ins[i] + 18);
    return 0;
  },
  score(st, a, j, T, S) { if (S.night) return 0; const over = this.ts(st, j, T) - S.tol; return over > 0 ? -0.05 * over : 0.02 * T.shade[j]; },
  after(st, a, i, T, S) {
    if (S.night) { a.mode = 'night'; return; }
    const hot = this.ts(st, i, T) > S.tol;
    a.mode = !hot ? 'day' : S.burrow ? 'night' : 'shelter';
  },
  gainMul(st, a) { return a.mode === 'shelter' ? 0.45 : a.mode === 'night' && !M(a).night ? 0.7 : 1; },
  eat(st, a, i, T, S) { if (S.food === 'seedD') st.g.sd[i] = Math.max(0, st.g.sd[i] - 0.5); else if (S.food === 'insectD') st.g.ins[i] = Math.max(1, st.g.ins[i] - 0.6); },
  cost(st, a, i, T, S) { let c = 0; if (S.night) c += 0.0015 * Math.max(0, st.Tmax - 38); if (a.mode === 'day') c += 0.0012 * Math.max(0, this.ts(st, i, T) - S.tol + 6); if (a.mode === 'shelter') c -= 0.008; return c; },
  beh(st, a, i, T, S) { return a.mode === 'night' ? (S.burrow ? '굴 속 · 밤 활동' : '야간 활동') : a.mode === 'shelter' ? '그늘 휴식' : null; },
  metrics(st, m, cnt, T) {
    let cool = 0, tsO = 0, nO = 0; for (let i = 0; i < NN; i++) { const t = this.ts(st, i, T); if (t < 55) cool++; if (T.shade[i] < 0.05) { tsO += t; nO++; } }
    m.tsurf = nO ? tsO / nO : this.ts(st, 0, T); m.coolArea = 100 * cool / NN;
    let day = 0, all = 0, sw = 0, sn = 0, shade = 0, dn = 0;
    for (const a of st.agents) { all++; if (a.mode === 'day') day++; if (a.sp !== 'dipodomys') { sn++; if (a.mode !== 'day') sw++; if (a.mode !== 'night') { dn++; if (T.shade[(a.y | 0) * N + (a.x | 0)] >= 0.3) shade++; } } }
    m.dayActive = all ? 100 * day / all : 0; m.nightActive = sn ? 100 * sw / sn : 0; m.shadeUse = dn ? 100 * shade / dn : 0;
    m.energy = agentMean(st, ['dipodomys', 'geococcyx', 'heloderma'], a => a.e);
    return (meanOf(st.cov.carnegiea) > 0.001) + (meanOf(st.cov.larrea) > 0.001);
  },
  key(st, i, T) { return this.ts(st, i, T) < 55; },
  ground(st, i, T) {
    let c = mix(col('#d8b886'), col('#b9906a'), T.rock[i]); if (T.rock[i] > 0.3) c = mix(c, col('#8a7a6a'), T.rock[i] * 0.7);
    if (T.arroyo[i]) c = mix(c, col('#c2a27a'), 0.6);
    const hot = clamp((this.ts(st, i, T) - 55) / 12); return mix(c, col('#e0683a'), hot * 0.45);
  },
  overlay(ctx, st, T, tf) {
    crownDots(ctx, tf, st.cov.larrea, '#6f7a3e', 0.3, 0.8, 5, 1);
    const s = tf.s; ctx.strokeStyle = '#3f6a34'; ctx.lineWidth = Math.max(1.5, s * 0.14); ctx.lineCap = 'round'; ctx.beginPath();
    for (let i = 0; i < NN; i++) if (st.cov.carnegiea[i] > 0) { const X = tf.ox + (i % N + 0.5) * s, Y = tf.oy + (((i / N) | 0) + 0.5) * s, r = s * 0.32; ctx.moveTo(X - r, Y); ctx.lineTo(X + r, Y); ctx.moveTo(X, Y - r); ctx.lineTo(X, Y + r); }
    ctx.stroke(); ctx.lineCap = 'butt';
    if (s > 14) { ctx.fillStyle = 'rgba(40,30,20,.7)'; ctx.beginPath(); for (let i = 0; i < NN; i++) if (T.burrow[i]) { const X = tf.ox + (i % N + 0.3) * s, Y = tf.oy + (((i / N) | 0) + 0.7) * s; ctx.moveTo(X + s * 0.08, Y); ctx.arc(X, Y, s * 0.08, 0, PI2); } ctx.fill(); }
  },
  legend: [['#e0683a', '한낮 지표 55 °C 넘는 땅'], ['#8a7a6a', '바위 그늘'], ['#6f7a3e', '크레오소트부시'], ['#3f6a34', '사와로선인장']],
  cell(st, i, T) { const t = this.ts(st, i, T); return [['한낮 지표 온도', `${t.toFixed(1)} °C (최고기온 ${st.Tmax.toFixed(1)} °C)`], ['그늘 비율', `${(T.shade[i] * 100).toFixed(0)}%`], ['낮 활동', t < 55 ? '가능' : '어려움(55 °C 이상)'], ['종자', `${st.g.sd[i].toFixed(0)} g/m²`], ['곤충', `${st.g.ins[i].toFixed(0)} 지수`]]; },
};

// =====================================================================
// 4·5·7. 눈 모델 공통 — 적설 수량(SWE, mm), 해빙 시작일 이후 기온에 비례해 녹고, 영하에 내린 비는 눈으로 쌓인다.
// =====================================================================
function snowView(st, i) { return clamp(st.g.swe[i] / 45); }
const SNOW_LEG = ['#f1f4f6', '눈 덮인 땅'];

// 4. 툰드라 — 해빙 시작 → 언덕부터 눈 소실 → 먹이 노출 → 순록 섭식·이동 비용
const TU = {
  scal: [],
  terrain(T) { const nz = noise2('tundra'); T.vscale = 0.4; for (let i = 0; i < NN; i++) { const [x, y] = XY(i); T.elev[i] = 0.5 + 2.4 * nz(x / N, y / N); } let s = 0; for (const e of T.elev) s += e; T.emean = s / NN; },
  onset(st) { return 155 - (st.p.thawShift || 0); },
  climate(st, fx, r, doy) { wx(st, fx, r, doy, 0.5 + 0.6 * clamp((doy - 160) / 60), 0.25, seasonT(st.p, doy), st.p.sun); },
  init(st, T, r) {
    const g = st.g; g.swe = F(); g.fo = F(); g.free = F(); st.cov = { salix_arctica: F(), eriophorum: F() };
    for (let i = 0; i < NN; i++) { const dz = T.elev[i] - T.emean; g.swe[i] = clamp(125 * (1 - 0.75 * dz) + 20 * (r() - 0.5), 25, 300); g.fo[i] = 14; if (dz > -0.2) st.cov.salix_arctica[i] = clamp(0.2 + 0.4 * dz + 0.2 * hcell(i, 2)); if (dz < 0.2) st.cov.eriophorum[i] = clamp(0.25 - 0.4 * dz + 0.15 * hcell(i, 3)); }
  },
  res(st, nd, T) {
    const doy = doyOf(nd), g = st.g, w = st.w, on = doy >= this.onset(st), regen = st.p.regen / 100;
    for (let i = 0; i < NN; i++) {
      const dz = T.elev[i] - T.emean;
      if (w.T < -0.5 && w.P > 0) g.swe[i] += w.P * (1 - 0.4 * dz);
      if (on && g.swe[i] > 0) g.swe[i] = Math.max(0, g.swe[i] - (6 + 5 * Math.max(0, w.T)) * (1 + 0.25 * dz));
      if (g.swe[i] < 5) { g.free[i] += 1; g.fo[i] = Math.min(160, g.fo[i] + 0.12 * regen * Math.max(0, w.T + 1) * (0.4 + st.cov.salix_arctica[i] + st.cov.eriophorum[i])); }
    }
  },
  food(st, a, i, T, S) {
    const g = st.g, s = g.swe[i];
    if (S.food === 'forage') return s < (S.dig || 30) ? 0.55 + 0.6 * g.fo[i] / (g.fo[i] + 40) : 0.74 - 0.0008 * Math.min(s, 300);
    if (S.food === 'forageL') return s > 20 ? 0.62 : 0.5 + g.fo[i] / (g.fo[i] + 30) + 0.1 * st.cov.eriophorum[i];
    return 0;
  },
  eat(st, a, i, T, S) { if (S.food === 'forage' && st.g.swe[i] < 30) st.g.fo[i] = Math.max(2, st.g.fo[i] - 0.9); if (S.food === 'forageL' && st.g.swe[i] <= 20) st.g.fo[i] = Math.max(2, st.g.fo[i] - 0.15); },
  cost(st, a, i, T, S) { return snowCost(S, st.g.swe[i]); },
  killMul(st, prey, i) { return st.g.swe[i] > 20 ? 0.45 : 1.5; },
  beh(st, a, i, T, S) { const s = st.g.swe[i]; if (a.sp === 'lemmus') return s > 20 ? '눈 밑 활동' : null; if (S.food === 'forage' && s >= 30) return '눈 파헤치기'; return null; },
  metrics(st, m, cnt, T) {
    let sc = 0, acc = 0, fo = 0, fn = 0; for (let i = 0; i < NN; i++) { const s = st.g.swe[i]; if (s > 5) sc++; if (s < 30 && st.g.fo[i] > 5) acc++; if (s < 30) { fo += st.g.fo[i]; fn++; } }
    m.snowCover = 100 * sc / NN; m.forageAccess = 100 * acc / NN; m.forage = fn ? fo / fn : 0; m.energy = agentMean(st, ['rangifer'], a => a.e);
    return (meanOf(st.cov.salix_arctica) > 0.001) + (meanOf(st.cov.eriophorum) > 0.001);
  },
  key(st, i) { return st.g.swe[i] > 5; },
  ground(st, i, T) { const dz = T.elev[i] - T.emean; let c = mix(col('#7c7458'), col('#6f8a52'), clamp(st.g.fo[i] / 90)); if (dz < -0.5 && st.g.swe[i] < 5) c = mix(c, col('#6a8a86'), 0.45); return mix(c, col('#f1f4f6'), snowView(st, i)); },
  legend: [SNOW_LEG, ['#6f8a52', '드러난 먹이 식생'], ['#7c7458', '막 드러난 땅'], ['#6a8a86', '물이 고인 저지대']],
  cell(st, i, T) { const s = st.g.swe[i]; return [['적설(물 환산)', `${s.toFixed(0)} mm`], ['상태', s > 5 ? (s < 30 ? '얕은 눈 · 순록이 파헤칠 수 있음' : '깊은 눈') : `눈 없음 · ${st.g.free[i] | 0}일째`], ['드러난 먹이', `${st.g.fo[i].toFixed(0)} g/m²`], ['해빙 시작', `${this.onset(st) - 121}일 차`]]; },
};

// 5. 타이가 — 적설 기간 → 땅 먹이 접근 → 눈신토끼가 공터의 관목 가지에 의존 → 에너지
const TA = {
  scal: [],
  terrain(T) { const nz = noise2('taiga'); T.vscale = 0.5; T.open = new Uint8Array(NN); const gap = valueNoise(hashStr('taigagap')); for (let i = 0; i < NN; i++) { const [x, y] = XY(i); T.elev[i] = 1 + 2.5 * nz(x / N, y / N); if (gap(x / N, y / N) > 0.6) T.open[i] = 1; } },
  onset(st) { return 123 + (st.p.snowLen || 0); },
  climate(st, fx, r, doy) { wx(st, fx, r, doy, 1.4, 0.35, seasonT(st.p, doy), st.p.sun); },
  init(st, T, r) {
    const g = st.g; g.swe = F(); g.hb = F(); g.tw = F(); st.cov = { picea: F(), betula: F() };
    for (let i = 0; i < NN; i++) { const o = T.open[i]; st.cov.picea[i] = o ? 0.08 : 0.7 + 0.2 * hcell(i, 2); st.cov.betula[i] = o ? 0.55 + 0.3 * hcell(i, 3) : 0.05; g.swe[i] = o ? 140 + 20 * r() : 70 + 15 * r(); g.hb[i] = 8; g.tw[i] = o ? 70 : 22; }
  },
  res(st, nd, T) {
    const doy = doyOf(nd), g = st.g, w = st.w, on = doy >= this.onset(st), regen = st.p.regen / 100;
    for (let i = 0; i < NN; i++) {
      const o = T.open[i];
      if (w.T < -0.5 && w.P > 0) g.swe[i] += w.P * (o ? 1 : 0.6);
      if (on && g.swe[i] > 0) g.swe[i] = Math.max(0, g.swe[i] - (3 + 4 * Math.max(0, w.T)) * (o ? 1 : 0.75));
      if (g.swe[i] < 10 && w.T > 1) g.hb[i] = Math.min(o ? 160 : 60, g.hb[i] + 0.08 * regen * w.T * (o ? 1 : 0.4));
      if (doy > 150) g.tw[i] = Math.min(o ? 90 : 15, g.tw[i] + 0.15 * regen * (o ? 1 : 0.2));
    }
  },
  food(st, a, i, T, S) {
    const g = st.g, free = g.swe[i] < 10;
    if (S.food === 'hare') return free ? 0.55 * g.tw[i] / (g.tw[i] + 30) + 0.55 * g.hb[i] / (g.hb[i] + 25) + 0.15 * (T.open[i] ? 0 : 1) : 0.88 * g.tw[i] / (g.tw[i] + 30);
    if (S.food === 'browseT') return g.tw[i] / (g.tw[i] + 30) + (free ? 0.2 * g.hb[i] / (g.hb[i] + 60) : 0);
    return 0;
  },
  eat(st, a, i, T, S) { const g = st.g; if (S.food === 'hare') { if (g.swe[i] < 10) g.hb[i] = Math.max(1, g.hb[i] - 0.35); else g.tw[i] = Math.max(1, g.tw[i] - 0.5); } if (S.food === 'browseT') g.tw[i] = Math.max(1, g.tw[i] - 1.2); },
  cost(st, a, i, T, S) { return snowCost(S, st.g.swe[i]); },
  beh(st, a, i, T, S) { if (a.sp === 'lepus') return st.g.swe[i] >= 10 ? '가지 갉기' : null; return null; },
  metrics(st, m, cnt, T) {
    let sc = 0, ga = 0; for (let i = 0; i < NN; i++) { if (st.g.swe[i] > 5) sc++; if (st.g.swe[i] < 10) ga++; }
    m.snowCover = 100 * sc / NN; m.groundAccess = 100 * ga / NN; m.hareEnergy = agentMean(st, ['lepus'], a => a.e);
    let ho = 0, hn = 0; for (const a of st.agents) if (a.sp === 'lepus') { hn++; if (T.open[(a.y | 0) * N + (a.x | 0)]) ho++; }
    m.hareOpen = hn ? 100 * ho / hn : 0; m.browseT = meanOf(st.g.tw, i => T.open[i]); m.energy = m.hareEnergy;
    return (meanOf(st.cov.picea) > 0.001) + (meanOf(st.cov.betula) > 0.001);
  },
  key(st, i) { return st.g.swe[i] > 5; },
  ground(st, i, T) { let c = T.open[i] ? mix(col('#7a7a52'), col('#7f9a4e'), st.g.hb[i] / 120) : mix(col('#3a4a36'), col('#4f6a3e'), st.g.hb[i] / 60); return mix(c, col('#eef2f3'), snowView(st, i) * (T.open[i] ? 1 : 0.85)); },
  overlay(ctx, st, T, tf) { crownDots(ctx, tf, st.cov.picea, '#1f3a2e', 0.3, tf.s < 24 ? 0.7 : 0.85, 2, 2); crownDots(ctx, tf, st.cov.betula, '#a3aa72', 0.24, 0.8, 13, 1); },
  legend: [SNOW_LEG, ['#1f3a2e', '검은가문비나무'], ['#a3aa72', '자작·버드나무 관목(공터)'], ['#7f9a4e', '드러난 풀']],
  cell(st, i, T) { const s = st.g.swe[i]; return [['위치', T.open[i] ? '숲 사이 공터' : '가문비나무 숲'], ['적설(물 환산)', `${s.toFixed(0)} mm`], ['땅 먹이', s < 10 ? `드러남 · ${st.g.hb[i].toFixed(0)} g/m²` : '눈에 덮임'], ['관목 가지', `${st.g.tw[i].toFixed(0)} g/m²`], ['눈 녹기 시작', `${this.onset(st) - 121}일 차`]]; },
};

// =====================================================================
// 6. 온대 초원 — 방목 압력 → 들소 무리가 머문 칸의 초본 고갈 → 재생 → 무리 이동
//    방목 압력 = 들소 한 마리가 하루에 뜯는 양의 배율(머문 칸 + 상하좌우 칸에서 뜯음).
// =====================================================================
const GL = {
  scal: ['regrow'],
  terrain(T) {
    const nz = noise2('grassland'); T.vscale = 0.5; T.colony = new Uint8Array(NN); T.low = new Uint8Array(NN);
    const es = []; for (let i = 0; i < NN; i++) { const [x, y] = XY(i); T.elev[i] = 1 + 3 * nz(x / N, y / N); es.push(T.elev[i]); }
    es.sort((a, b) => a - b); const med = es[NN >> 1];
    for (let i = 0; i < NN; i++) { const [x, y] = XY(i); if (T.elev[i] < med) T.low[i] = 1; if (Math.hypot(x + 0.5 - 23, y + 0.5 - 9) < 4.5) T.colony[i] = 1; }
  },
  climate(st, fx, r, doy) { wx(st, fx, r, doy, 2.5 + 1.3 * Math.cos(PI2 * (doy - 160) / 365), 0.3, seasonT(st.p, doy), st.p.sun); },
  init(st, T, r) {
    const g = st.g; g.gb = F(); g.sm = F(); g.dg = F(); st.regrow = 0; st.cov = { andropogon: F(), schizachyrium: F() };
    for (let i = 0; i < NN; i++) { g.gb[i] = T.colony[i] ? 70 : (T.low[i] ? 270 : 190) + 40 * r(); g.sm[i] = 0.55; st.cov.andropogon[i] = T.low[i] ? 0.6 : 0.15; st.cov.schizachyrium[i] = T.low[i] ? 0.15 : 0.5; }
  },
  res(st, nd, T) {
    const g = st.g, w = st.w, regen = st.p.regen / 100, fT = clamp((w.T - 5) / 18) * clamp((38 - w.T) / 8); let tot = 0;
    for (let i = 0; i < NN; i++) {
      g.sm[i] = clamp(g.sm[i] + w.P * 0.012 - 0.025 * g.sm[i] * (w.pet / 5) + (T.low[i] ? 0.002 : 0));
      const fW = clamp((g.sm[i] - 0.12) / 0.45), K = (T.colony[i] ? 160 : T.low[i] ? 650 : 430) * (0.6 + 0.4 * regen);
      const dg = (0.03 * g.gb[i] * (1 - g.gb[i] / K) + 1.2) * fT * fW * regen; g.gb[i] = Math.min(K, g.gb[i] + dg); g.dg[i] = dg; tot += dg;
    }
    st.regrow = tot / NN;
  },
  food(st, a, i, T, S) {
    const gb = st.g.gb[i];
    if (S.food === 'grassG') return gb / (gb + 180) * 1.2;
    if (S.food === 'grassP') return Math.min(gb, 120) / (Math.min(gb, 120) + 40) + (T.colony[i] ? 0.2 : -0.3);
    return 0;
  },
  eat(st, a, i, T, S) {
    const g = st.g;
    if (S.food === 'grassG') { const q = (S.intake || 3) * (st.p.graze / 100) * 8, [x, y] = XY(i); g.gb[i] = Math.max(3, g.gb[i] - q); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) g.gb[yy * N + xx] = Math.max(3, g.gb[yy * N + xx] - q * 0.5); } }
    if (S.food === 'grassP') g.gb[i] = Math.max(3, g.gb[i] - 0.8);
  },
  beh(st, a, i, T, S) { if (S.food === 'grassG' && st.g.gb[i] < 80) return '먹이 찾아 이동'; return null; },
  metrics(st, m, cnt, T) {
    let dep = 0; for (let i = 0; i < NN; i++) if (st.g.gb[i] < 80) dep++;
    m.grassBio = meanOf(st.g.gb); m.depleted = 100 * dep / NN; m.regrowth = st.regrow; m.energy = agentMean(st, ['bison'], a => a.e);
    return (meanOf(st.cov.andropogon) > 0.001) + (meanOf(st.cov.schizachyrium) > 0.001);
  },
  key(st, i) { return st.g.gb[i] >= 150; },
  ground(st, i, T) { const gb = st.g.gb[i]; let c = mix(col('#b8a272'), col('#8f9a48'), clamp(gb / 420)); if (gb > 420) c = mix(c, col('#6f8a3a'), clamp((gb - 420) / 200)); if (gb < 60) c = mix(c, col('#a88f6a'), 0.6); return c; },
  overlay(ctx, st, T, tf) {
    const s = tf.s; if (s < 10) return; ctx.fillStyle = 'rgba(120,92,60,.8)'; ctx.beginPath();
    for (let i = 0; i < NN; i++) if (T.colony[i] && hcell(i, 8) < 0.6) { const X = tf.ox + (i % N + 0.2 + hcell(i, 9) * 0.6) * s, Y = tf.oy + (((i / N) | 0) + 0.2 + hcell(i, 10) * 0.6) * s; ctx.moveTo(X + s * 0.1, Y); ctx.arc(X, Y, s * 0.1, 0, PI2); }
    ctx.fill();
  },
  legend: [['#6f8a3a', '키 큰 풀(많음)'], ['#b8a272', '짧게 뜯긴 풀'], ['#a88f6a', '고갈된 초지(80 g/m² 미만)'], ['#785c3c', '프레리도그 굴']],
  cell(st, i, T) { const gb = st.g.gb[i]; return [['초본', `${gb.toFixed(0)} g/m²${gb < 80 ? ' · 고갈' : ''}`], ['하루 재생', `${st.g.dg[i].toFixed(1)} g/m²`], ['우점 풀', T.low[i] ? '큰블루스템(저지대)' : '리틀블루스템(건조 사면)'], ['구역', T.colony[i] ? '프레리도그 굴 마을' : '열린 초지'], ['방목 압력', `${st.p.graze}%`]]; },
};

// =====================================================================
// 7. 고산지대 — 기온(해발 2,500 m 기준, 100 m당 −0.65 °C) → 높이별 눈 녹음 → 설선 → 고개 개방 → 두 골짜기 연결
// =====================================================================
const PASS = [[16, 8, '고개 1 · 2,500 m'], [16, 23, '고개 2 · 2,700 m']];
const AL = {
  scal: [],
  terrain(T) {
    const nz = noise2('alpine'); T.vscale = 0.004; T.pass = new Uint8Array(NN); T.side = new Uint8Array(NN);
    for (let i = 0; i < NN; i++) {
      const [x, y] = XY(i), dxr = Math.abs(x + 0.5 - 16);
      const H = 3200 - 700 * Math.exp(-(((y + 0.5 - 8.5) / 2.4) ** 2)) - 500 * Math.exp(-(((y + 0.5 - 23.5) / 2.4) ** 2));
      T.elev[i] = 1800 + (H - 1800) * Math.pow(Math.max(0, 1 - dxr / 13), 1.25) + 110 * nz(x / N, y / N);
      if (dxr <= 1.6 && (Math.abs(y + 0.5 - 8.5) <= 1.3 || Math.abs(y + 0.5 - 23.5) <= 1.3)) T.pass[i] = Math.abs(y + 0.5 - 8.5) <= 1.3 ? 1 : 2;
      T.side[i] = x < 6 ? 1 : x > 25 ? 2 : 0;
    }
  },
  tc(st, i, T) { return st.w.T - 0.0065 * (T.elev[i] - 2500); },
  climate(st, fx, r, doy) { wx(st, fx, r, doy, 3.4, 0.42, seasonT(st.p, doy), st.p.sun); },
  init(st, T, r) {
    const g = st.g; g.swe = F(); g.md = F(); st.cov = { leontopodium: F(), rhododendron: F(), larix: F() };
    for (let i = 0; i < NN; i++) { const e = T.elev[i]; g.swe[i] = clamp((e - 1850) * 0.9 + 30 * (r() - 0.5), 0, 1300); g.md[i] = 40; if (e < 2300) st.cov.larix[i] = hcell(i, 2) < 0.55 ? 0.5 : 0; if (e > 2200 && e < 2700) st.cov.rhododendron[i] = hcell(i, 3) < 0.4 ? 0.35 : 0; if (e > 2300 && e < 2900) st.cov.leontopodium[i] = hcell(i, 4) < 0.18 ? 0.15 : 0; }
  },
  res(st, nd, T) {
    const g = st.g, w = st.w, regen = st.p.regen / 100;
    for (let i = 0; i < NN; i++) {
      const tc = this.tc(st, i, T);
      if (tc < 0.5 && w.P > 0) g.swe[i] += w.P;
      if (g.swe[i] > 0 && tc > 0) g.swe[i] = Math.max(0, g.swe[i] - 4.5 * tc);
      if (g.swe[i] < 10 && tc > 1) g.md[i] = Math.min(T.elev[i] > 2800 ? 40 : 200, g.md[i] + 0.6 * regen * tc);
    }
  },
  linked(st, T) { const src = new Uint8Array(NN); for (let i = 0; i < NN; i++) if (T.side[i] === 1 && st.g.swe[i] < 10) src[i] = 1; const D = bfs(src, j => st.g.swe[j] < 10); for (let i = 0; i < NN; i++) if (T.side[i] === 2 && D[i] < 99) return 1; return 0; },
  food(st, a, i, T, S) { if (S.food !== 'meadow') return 0; const s = st.g.swe[i]; return s < 10 ? 0.3 + st.g.md[i] / (st.g.md[i] + 50) + (S.steep && T.elev[i] > 2200 ? 0.15 : 0) : S.steep ? 0.35 : -0.3; },
  walkOK(st, a, j, S) { return st.g.swe[j] < (S.steep ? 350 : 60); },
  eat(st, a, i, T, S) { if (S.food === 'meadow') st.g.md[i] = Math.max(2, st.g.md[i] - 0.5); },
  hib(st, a) { return M(a).home && a.hx != null && st.g.swe[(a.hy | 0) * N + (a.hx | 0)] >= 10; },
  cost(st, a, i, T, S) { if (this.hib(st, a)) return -S.cost - 0.004 * Math.hypot(a.x - a.px, a.y - a.py) / S.speed + 0.002; return snowCost(S, st.g.swe[i]); },
  gainMul(st, a) { return this.hib(st, a) ? 0 : 1; },
  beh(st, a, i, T, S) { if (this.hib(st, a)) return '굴 속(눈 덮임)'; if (T.pass[i]) return '고개 통과'; return null; },
  metrics(st, m, cnt, T) {
    const es = []; let sc = 0, po = 0, md = 0, mn = 0;
    for (let i = 0; i < NN; i++) { const s = st.g.swe[i]; if (s > 10) { sc++; es.push(T.elev[i]); } else { md += st.g.md[i]; mn++; } if (T.pass[i] && s < 10) po++; }
    es.sort((a, b) => a - b);
    m.snowline = es.length ? es[Math.floor(es.length * 0.05)] : 3300; m.snowCover = 100 * sc / NN; m.passOpen = po; m.linked = this.linked(st, T); m.meadow = mn ? md / mn : 0;
    m.energy = agentMean(st, ['capra_ibex', 'marmota'], a => a.e);
    return (meanOf(st.cov.leontopodium) > 0.0005) + (meanOf(st.cov.rhododendron) > 0.001) + (meanOf(st.cov.larix) > 0.001);
  },
  key(st, i) { return st.g.swe[i] > 10; },
  ground(st, i, T) { const e = T.elev[i]; let c = e > 2700 ? mix(col('#8a8a86'), col('#a7a7a2'), (e - 2700) / 500) : mix(col('#6f8a4e'), col('#8a9a62'), clamp(st.g.md[i] / 200)); if (e > 2500 && e <= 2700) c = mix(c, col('#8f8f7e'), 0.4); return mix(c, col('#f2f5f7'), clamp(st.g.swe[i] / 60)); },
  overlay(ctx, st, T, tf) {
    crownDots(ctx, tf, st.cov.larix, '#4f6f3a', 0.3, 0.8, 2, 2);
    const s = tf.s; ctx.setLineDash([Math.max(3, s * 0.3), Math.max(2, s * 0.2)]); ctx.lineWidth = Math.max(1.5, s * 0.1);
    for (const [k, [cx, cy, lab]] of PASS.entries()) {
      let open = 0, n = 0; for (let i = 0; i < NN; i++) if (T.pass[i] === k + 1) { n++; if (st.g.swe[i] < 10) open++; }
      ctx.strokeStyle = open === n ? '#8fe08a' : open ? '#e0c46a' : '#e07a6a'; ctx.beginPath(); ctx.ellipse(tf.ox + (cx + 0.5) * s, tf.oy + (cy + 0.5) * s, 2.2 * s, 1.7 * s, 0, 0, PI2); ctx.stroke();
      cellLabel(ctx, tf, cx + 0.5, cy - 1.6, `${lab} · ${open === n ? '열림' : open ? '일부 열림' : '눈에 막힘'}`);
    }
    ctx.setLineDash([]);
  },
  legend: [SNOW_LEG, ['#6f8a4e', '고산 초지'], ['#8a8a86', '바위 능선'], ['#4f6f3a', '잎갈나무 숲'], ['#8fe08a', '고개 테두리: 초록 열림·빨강 막힘']],
  cell(st, i, T) { const s = st.g.swe[i]; return [['해발', `${T.elev[i].toFixed(0)} m`], ['이 높이 기온', `${this.tc(st, i, T).toFixed(1)} °C`], ['적설(물 환산)', `${s.toFixed(0)} mm`], ['초지 먹이', s < 10 ? `${st.g.md[i].toFixed(0)} g/m²` : '눈에 덮임'], ...(T.pass[i] ? [['고개', PASS[T.pass[i] - 1][2]]] : [])]; },
};

// =====================================================================
// 8. 산호초 — 해양 열파 → 수온(MMM 29 °C 초과분) → 누적 열 스트레스(DHW) → 정상·백화·소실 상태 전이 → 회복
//    백화는 즉시 사망이 아니다: 백화 군락은 수온이 내려가면 하루 1.5%씩 정상으로 돌아오고, 스트레스가 크게 쌓였을 때만 소실된다.
// =====================================================================
const CORALS = [['acropora', 1.4], ['porites', 0.6], ['stichodactyla', 1.1]];
const CR = {
  scal: ['sst', 'dhw'],
  terrain(T) {
    const nz = noise2('coral'); T.vscale = 0.25; T.zone = new Uint8Array(NN);
    for (let i = 0; i < NN; i++) {
      const [x, y] = XY(i), n = nz(x / N, y / N), sh = 1.5 * Math.sin(x / 4.5);
      let e; const yy = y - sh;
      if (yy < 2) { e = 0.6; T.zone[i] = 0; } else if (yy < 11) { e = -(1 + 1.5 * n); T.zone[i] = 1; } else if (yy < 16) { e = -(3.2 + 1.4 * n); T.zone[i] = 2; } else { e = -(4.5 + (yy - 16) * 0.95 + 2 * n); T.zone[i] = 3; }
      T.elev[i] = e;
    }
  },
  climate(st, fx, r, doy, nd) {
    wx(st, fx, r, doy, 4, 0.35, seasonT(st.p, doy), st.p.sun);
    const mhw = nd >= 85 && nd < 85 + (st.p.mhwLen || 0), base = st.p.tw == null ? 28.2 : st.p.tw;
    st.mhw = mhw; st.sst = base + 1.0 * Math.sin(PI2 * (doy - 140) / 365) + (mhw ? 1.5 : 0) + fx.dT * 0.3 + gauss(r) * 0.08;
    const hs = st.sst - 29; st.dhw = st.dhw * (1 - 1 / 84) + (hs >= 1 ? hs / 7 : 0);
  },
  init(st, T, r) {
    st.sst = 28; st.dhw = 0; st.mhw = false; const g = st.g; st.cov = {}; g.alg = F();
    for (const [k] of CORALS) { st.cov[k] = F(); g[k + '_h'] = F(); g[k + '_b'] = F(); g[k + '_d'] = F(); }
    for (let i = 0; i < NN; i++) {
      const z = T.zone[i], d = -T.elev[i];
      if ((z === 1 || (z === 3 && d < 9)) && hcell(i, 2) < 0.75) st.cov.acropora[i] = 0.3 + 0.35 * hcell(i, 3);
      if ((z === 3 && d < 14) || (z === 2 && hcell(i, 4) < 0.18)) st.cov.porites[i] = 0.2 + 0.35 * hcell(i, 5);
      if ((z === 1 || z === 2) && hcell(i, 6) < 0.05) st.cov.stichodactyla[i] = 0.6;
      for (const [k] of CORALS) if (st.cov[k][i] > 0) g[k + '_h'][i] = 1;
      g.alg[i] = z ? 0.04 : 0;
    }
  },
  res(st, nd, T) {
    const g = st.g, regen = st.p.regen / 100;
    for (let i = 0; i < NN; i++) {
      if (!T.zone[i]) continue; const d = -T.elev[i], dF = d < 3 ? 1 : d < 8 ? 0.85 : 0.6;
      let deadC = 0;
      for (const [k, sens] of CORALS) {
        if (!(st.cov[k][i] > 0)) continue; const H = g[k + '_h'], B = g[k + '_b'], D = g[k + '_d'];
        const s = st.dhw * sens * dF;
        const toB = st.sst > 29 ? H[i] * 0.12 * clamp((s - 3) / 4) : 0, toD = B[i] * (0.04 * clamp((s - 7) / 5) + 0.002), back = st.sst < 29.5 ? B[i] * 0.015 * regen : 0;
        H[i] += back - toB; B[i] += toB - toD - back; D[i] += toD; deadC += D[i] * st.cov[k][i];
      }
      g.alg[i] = clamp(g.alg[i] + 0.03 * (deadC + 0.04 - g.alg[i]));
    }
  },
  hcov(st, i) { let s = 0; for (const [k] of CORALS) s += st.cov[k][i] * st.g[k + '_h'][i]; return s; },
  swimOK(st, j, T) { return T.elev[j] < -0.3; },
  food(st, a, i, T, S) {
    const g = st.g;
    if (S.food === 'host') return st.cov.stichodactyla[i] > 0 ? 0.3 + 0.7 * g.stichodactyla_h[i] : 0.1;
    if (S.food === 'reef') return 0.25 + st.cov.acropora[i] * g.acropora_h[i] * 1.3 + 0.3 * g.alg[i];
    return 0;
  },
  beh(st, a, i, T, S) { if (S.food === 'host' && st.cov.stichodactyla[i] > 0 && st.g.stichodactyla_b[i] > 0.4) return '백화된 말미잘에 머묾'; if (S.food === 'reef' && st.cov.acropora[i] * st.g.acropora_h[i] < 0.1) return '은신처 찾기'; return null; },
  metrics(st, m, cnt, T) {
    let tot = 0, h = 0, b = 0, d = 0;
    for (let i = 0; i < NN; i++) for (const [k] of CORALS) { const c = st.cov[k][i]; if (!(c > 0)) continue; tot += c; h += c * st.g[k + '_h'][i]; b += c * st.g[k + '_b'][i]; d += c * st.g[k + '_d'][i]; }
    m.healthy = 100 * h / tot; m.bleached = 100 * b / tot; m.deadCoral = 100 * d / tot; m.sst = st.sst; m.dhw = st.dhw; m.algae = 100 * meanOf(st.g.alg, i => T.zone[i] > 0);
    m.energy = agentMean(st, ['amphiprion', 'paracanthurus'], a => a.e);
    let alive = 0; for (const [k] of CORALS) { let s = 0; for (let i = 0; i < NN; i++) s += st.cov[k][i] * (1 - st.g[k + '_d'][i]); if (s > 0.01) alive++; } return alive;
  },
  key(st, i) { return this.hcov(st, i) > 0.2; },
  ground(st, i, T) { if (!T.zone[i]) return col('#e6d6b0'); const d = -T.elev[i]; let c = T.zone[i] === 2 ? mix(col('#8fd0c8'), col('#5aa8b8'), (d - 3) / 3) : mix(col('#6cc4c8'), col('#1f5f8a'), clamp(d / 18)); return mix(c, col('#5f7a4a'), st.g.alg[i] * 1.2); },
  overlay(ctx, st, T, tf) {
    const s = tf.s, g = st.g;
    const stateCol = (k, i) => { const h = g[k + '_h'][i], b = g[k + '_b'][i]; const base = k === 'acropora' ? col('#e0896a') : k === 'porites' ? col('#c9a868') : col('#9ac07a'); let c = mix(base, col('#f6f3ec'), b / Math.max(0.001, h + b)); c = mix(c, col('#6a6f5e'), g[k + '_d'][i]); return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; };
    for (const [k, , ] of CORALS) {
      const R = k === 'acropora' ? 0.3 : k === 'porites' ? 0.36 : 0.26;
      for (let i = 0; i < NN; i++) {
        const c = st.cov[k][i]; if (!(c > 0)) continue; const n = k === 'stichodactyla' ? 1 : c > 0.45 ? 3 : 2;
        ctx.fillStyle = stateCol(k, i); ctx.beginPath();
        for (let sl = 0; sl < n; sl++) { const x = i % N + 0.2 + hcell(i, sl * 3 + k.length) * 0.6, y = ((i / N) | 0) + 0.2 + hcell(i, sl * 5 + k.length + 1) * 0.6, rr = R * (0.7 + 0.5 * hcell(i, sl + 40)) * s; ctx.moveTo(tf.ox + x * s + rr, tf.oy + y * s); ctx.arc(tf.ox + x * s, tf.oy + y * s, rr, 0, PI2); }
        ctx.fill();
      }
    }
  },
  legend: [['#e0896a', '정상 사슴뿔산호'], ['#c9a868', '정상 혹등산호'], ['#f6f3ec', '백화(살아 있음)'], ['#6a6f5e', '소실·조류 덮임'], ['#9ac07a', '말미잘']],
  cell(st, i, T) {
    if (!T.zone[i]) return [['구역', '해변']];
    const rows = [['구역', ['', '리프 플랫(얕은 초원)', '모래 바닥', '바깥 경사면'][T.zone[i]]], ['수심', `${(-T.elev[i]).toFixed(1)} m`], ['수온 · 누적 열 스트레스', `${st.sst.toFixed(2)} °C · ${st.dhw.toFixed(1)} °C·주`]];
    for (const [k] of CORALS) if (st.cov[k][i] > 0) rows.push([SPECIES[k].name, `정상 ${(st.g[k + '_h'][i] * 100).toFixed(0)}% · 백화 ${(st.g[k + '_b'][i] * 100).toFixed(0)}% · 소실 ${(st.g[k + '_d'][i] * 100).toFixed(0)}%`]);
    rows.push(['해조류 피복', `${(st.g.alg[i] * 100).toFixed(0)}%`]); return rows;
  },
};

// =====================================================================
// 9. 고립된 섬 — 세 용암 대지(구역 1·2·3)를 잇는 땅 통로 4곳. 통로가 막히면 걷는 육지이구아나는 구역을 오갈 수 없다.
//    바다이구아나는 해협을 헤엄치고(수심 6 m 미만), 핀치는 날아서 지나간다. 왕래 = 최근 30일간 다른 구역으로 들어간 횟수.
// =====================================================================
const ZONES = [[8, 9, 5.8, 1], [24, 11, 5.6, 2], [14, 25, 6.0, 3]];
const CORRS = [[[13.4, 7.4], [18.8, 8.6], 1, 2], [[13.6, 11.2], [18.6, 13.0], 1, 2], [[21.2, 15.8], [17.6, 20.6], 2, 3], [[9.8, 14.6], [11.8, 19.4], 1, 3]];
const IS = {
  scal: [], arr: ['open'],
  terrain(T) {
    const nz = noise2('island'); T.vscale = 0.6; T.zone = new Uint8Array(NN); T.corr = new Uint8Array(NN);
    for (let i = 0; i < NN; i++) {
      const [x, y] = XY(i); let best = -9, z = 0;
      for (const [cx, cy, r, k] of ZONES) { const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r; const e = 3.5 * (1 - d * d) + 0.8 * (nz(x / N, y / N) - 0.5); if (e > best) { best = e; z = k; } }
      T.elev[i] = best > 0 ? best : Math.max(-5.5, best * 1.2); if (best > 0) T.zone[i] = z;
    }
    CORRS.forEach(([[x0, y0], [x1, y1]], k) => {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3);
      for (let t = 0; t <= n; t++) { const x = (x0 + (x1 - x0) * t / n) | 0, y = (y0 + (y1 - y0) * t / n) | 0, i = y * N + x; if (!T.zone[i]) { T.corr[i] = k + 1; T.elev[i] = 0.5; } }
    });
    // 통로 양 끝(각 구역 쪽 입구) 칸
    T.cend = CORRS.map(([, , za, zb], k) => { const o = {}; for (const z of [za, zb]) { const [cx, cy] = ZONES[z - 1]; let bd = 1e9; for (let i = 0; i < NN; i++) if (T.corr[i] === k + 1) { const [x, y] = XY(i), d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d < bd) { bd = d; o[z] = [x + 0.5, y + 0.5]; } } } for (const z of [za, zb]) { const [cx, cy] = ZONES[z - 1]; let [x, y] = o[z]; const L = Math.hypot(cx - x, cy - y), ux = (cx - x) / L, uy = (cy - y) / L; for (let t = 0; t < 40; t++) { x += ux * 0.3; y += uy * 0.3; const i = (y | 0) * N + (x | 0); if (T.zone[i]) break; if (!T.corr[i]) { T.corr[i] = k + 1; T.elev[i] = 0.5; } } } return o; });
  },
  openOf(st) { const n = Math.round(4 * (st.p.corridor ?? 100) / 100); const o = new Uint8Array(4); for (let k = 0; k < n; k++) o[k] = 1; return o; },
  climate(st, fx, r, doy) { wx(st, fx, r, doy, Math.max(0.3, 1.2 - (doy - 121) / 120), 0.2, seasonT(st.p, doy) - 1.5 * clamp((doy - 150) / 40), st.p.sun); st.open = this.openOf(st); },
  init(st, T, r) {
    const g = st.g; g.cf = F(); st.cov = { opuntia: F() }; st.open = this.openOf(st); st.crossLog = [];
    const zf = [0, 0.5, 0.22, 0.4];
    for (let i = 0; i < NN; i++) if (T.zone[i]) { st.cov.opuntia[i] = hcell(i, 2) < 0.6 ? zf[T.zone[i]] * (0.6 + 0.8 * hcell(i, 3)) : 0; g.cf[i] = 60 * st.cov.opuntia[i] / 0.5; }
  },
  coastal(T, i) { const [x, y] = XY(i); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N && T.elev[yy * N + xx] <= 0) return true; } return false; },
  walkOK(st, a, j, S, T) { if (T.elev[j] <= 0) return false; if (T.corr[j] && !st.open[T.corr[j] - 1]) return false; return true; },
  coastOK(st, j, T) { const e = T.elev[j]; return (e > 0 && this.coastal(T, j)) || (e <= 0 && e > -6) || (T.corr[j] > 0); },
  res(st, nd, T) {
    const g = st.g, regen = st.p.regen / 100, rain = st.w.P > 1 ? 1.5 : 1;
    for (let i = 0; i < NN; i++) if (st.cov.opuntia[i] > 0) g.cf[i] = Math.min(140 * st.cov.opuntia[i], g.cf[i] + 0.6 * regen * rain * st.cov.opuntia[i] * 2);
    st.crossLog.push({ d: nd, conolophus: 0, amblyrhynchus: 0, geospiza: 0 }); if (st.crossLog.length > 30) st.crossLog.shift();
  },
  food(st, a, i, T, S) {
    const g = st.g, e = T.elev[i];
    if (S.food === 'cactus' || S.food === 'cactusS') return e > 0 ? g.cf[i] / (g.cf[i] + 20) * (S.food === 'cactusS' ? 0.7 : 1) + (S.food === 'cactusS' ? 0.3 : 0) : -0.5;
    if (S.food === 'algaeI') return e <= 0 && e > -2 ? 0.8 : e > 0 && this.coastal(T, i) ? 0.35 : e <= -2 ? 0.2 : -0.4;
    return 0;
  },
  zoneOf(T, i) { return T.zone[i] || 0; },
  score(st, a, j, T, S, x, y) { if (!a.tg) return 0; return -1.0 * Math.hypot(x - a.tg[0], y - a.tg[1]); },
  after(st, a, i, T, S, r) {
    const z = this.zoneOf(T, i);
    if (z) { if (a.z && a.z !== z) { const L = st.crossLog[st.crossLog.length - 1]; if (L && L[a.sp] != null) L[a.sp]++; } a.z = z; }
    // a.tg = [목표 x, 목표 y, 단계(0 통로 입구·1 통로 출구·2 구역 중심), 목적 구역, 남은 일수, 통로 번호]
    if (a.tg) {
      a.tg[4]--;
      if (Math.hypot(a.x - a.tg[0], a.y - a.tg[1]) < 1.1) {
        if (a.tg[2] === 0) { const e = T.cend[a.tg[5]][a.tg[3]]; a.tg = [e[0], e[1], 1, a.tg[3], a.tg[4], a.tg[5]]; }
        else if (a.tg[2] === 1) { const zc = ZONES[a.tg[3] - 1]; a.tg = [zc[0], zc[1], 2, a.tg[3], a.tg[4], -1]; }
        else a.tg = null;
      }
      if (a.tg && a.tg[4] <= 0) a.tg = null;
      return;
    }
    const roll = r(), pick = r();
    if (!S.roam || !z || roll > S.roam * 0.05) return;
    const others = [1, 2, 3].filter(k => k !== z), dest = others[pick < 0.5 ? 0 : 1];
    if (S.move === 'walk') {
      const ks = CORRS.map((c, k) => k).filter(k => (CORRS[k][2] === z && CORRS[k][3] === dest) || (CORRS[k][3] === z && CORRS[k][2] === dest));
      if (!ks.length) return; const k = ks[(pick * 1000 | 0) % ks.length], st0 = T.cend[k][z];
      a.tg = [st0[0], st0[1], 0, dest, 30, k];
    } else { const zc = ZONES[dest - 1]; a.tg = [zc[0], zc[1], 2, dest, 30, -1]; }
  },
  eat(st, a, i, T, S) { if ((S.food === 'cactus' || S.food === 'cactusS') && T.elev[i] > 0) st.g.cf[i] = Math.max(0, st.g.cf[i] - (S.food === 'cactus' ? 0.9 : 0.2)); },
  beh(st, a, i, T, S) { if (a.tg && T.corr[i]) return '통로 건너기'; if (a.tg && a.tg[2] === 0 && S.move === 'walk' && Math.hypot(a.x - a.tg[0], a.y - a.tg[1]) < 2.5 && !st.open[a.tg[5]]) return '막힌 통로 앞'; if (a.tg) return '다른 구역으로 이동'; if (T.elev[i] <= 0) return '헤엄·잠수 섭식'; return null; },
  metrics(st, m, cnt, T) {
    let co = 0; for (let i = 0; i < NN; i++) if (T.corr[i] && st.open[T.corr[i] - 1]) co++;
    const sum = k => st.crossLog.reduce((s, L) => s + (L[k] || 0), 0);
    m.corrOpen = co; m.crossLand = sum('conolophus'); m.crossMarine = sum('amblyrhynchus'); m.crossFinch = sum('geospiza');
    const zc = [0, 0, 0, 0]; let n = 0; for (const a of st.agents) if (a.sp === 'conolophus') { zc[this.zoneOf(T, (a.y | 0) * N + (a.x | 0))]++; n++; }
    m.zoneShare = n ? 100 * Math.max(zc[1], zc[2], zc[3]) / n : 0; m.cactus = 100 * meanOf(st.cov.opuntia, i => T.zone[i] > 0) * clamp(meanOf(st.g.cf, i => st.cov.opuntia[i] > 0) / 70);
    m.energy = agentMean(st, ['conolophus'], a => a.e);
    return meanOf(st.cov.opuntia) > 0.001 ? 1 : 0;
  },
  key(st, i, T) { return T.corr[i] > 0 && st.open[T.corr[i] - 1] === 1; },
  ground(st, i, T) { const e = T.elev[i]; if (T.corr[i]) return st.open[T.corr[i] - 1] ? col('#c9b98a') : col('#7a5048'); if (e <= 0) return mix(col('#5fb0c0'), col('#1f5a80'), clamp(-e / 5.5)); return mix(col('#4a4642'), col('#6f7a4a'), clamp(st.g.cf[i] / 60)); },
  overlay(ctx, st, T, tf) {
    crownDots(ctx, tf, st.cov.opuntia, '#7f9a4a', 0.2, 0.85, 4, 2);
    const s = tf.s; ctx.strokeStyle = '#ff7a6a'; ctx.lineWidth = Math.max(1.5, s * 0.12); ctx.beginPath();
    for (let i = 0; i < NN; i++) if (T.corr[i] && !st.open[T.corr[i] - 1]) { const X = tf.ox + (i % N) * s, Y = tf.oy + ((i / N) | 0) * s, p = s * 0.22; ctx.moveTo(X + p, Y + p); ctx.lineTo(X + s - p, Y + s - p); ctx.moveTo(X + s - p, Y + p); ctx.lineTo(X + p, Y + s - p); }
    ctx.stroke();
    for (const [cx, cy, , k] of ZONES) cellLabel(ctx, tf, cx, cy - 2.2, `구역 ${k}`);
  },
  legend: [['#c9b98a', '열린 연결 통로'], ['#7a5048', '막힌 통로(✕)'], ['#4a4642', '용암 대지'], ['#7f9a4a', '선인장'], ['#5fb0c0', '얕은 바다']],
  cell(st, i, T) { const e = T.elev[i]; return [['구역', T.corr[i] ? `연결 통로 ${T.corr[i]} · ${st.open[T.corr[i] - 1] ? '열림' : '막힘'}` : e > 0 ? `구역 ${T.zone[i]}` : `바다 · 수심 ${(-e).toFixed(1)} m`], ['선인장 먹이', `${st.g.cf[i].toFixed(0)} g/m²`], ['통로 개방', `${st.p.corridor}%`]]; },
};

export const ECO2 = { rainforest: RF, savanna: SV, desert: DS, tundra: TU, taiga: TA, grassland: GL, alpine: AL, coral: CR, island: IS };

// 비교 지도의 핵심 칸(A에만 있으면 "잃은 곳", B에만 있으면 "새로 생긴 곳")
export const KEY_TEXT = {
  water: { has: '물', lost: '물이 빠져 드러난 곳', gained: 'B에서만 물에 잠긴 곳', unit: '칸' },
  cool: { has: '낮 활동 가능한 땅', lost: '한낮에 너무 뜨거워진 땅', gained: 'B에서만 견딜 만한 땅', unit: '칸' },
  snow: { has: '눈', lost: 'B에서 눈이 사라진 곳', gained: 'B에서만 눈이 남은 곳', unit: '칸' },
  grass: { has: '충분한 초본', lost: '초본이 고갈된 곳', gained: 'B에서만 풀이 많은 곳', unit: '칸' },
  coral: { has: '정상 산호 군락', lost: '백화·소실된 군락', gained: 'B에서만 정상인 군락', unit: '칸' },
  light: { has: '바닥까지 빛이 닿는 물', lost: '빛이 바닥까지 닿지 않게 된 곳', gained: 'B에서만 바닥까지 빛이 닿는 곳', unit: '칸' },
  corridor: { has: '열린 통로', lost: '차단된 통로', gained: 'B에서만 열린 통로', unit: '칸' },
};
