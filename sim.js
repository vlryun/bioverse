// BIOVERSE simulation engine — deterministic daily tick (1 tick = 1 day)
// 순서: 입력·사건 적용 → 자원 갱신 → 생물 행동·생존·번식 → 지표 기록
import { PRESETS, SPECIES, N, START_DOY, EVENTS } from './data.js';
import { ECO2, KEY_TEXT } from './eco2.js';
export { ECO2, KEY_TEXT };

export const MODEL_VERSION = 'bv-sim 1.2.0';
const NN = N * N;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- RNG: 종·격자·날짜별 독립 난수 흐름 ----------
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function rngFor(seed, stream, day) { return mulberry32(hashStr(seed + '|' + stream + '|' + day)); }
function gauss(r) { const u = Math.max(1e-9, r()), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185 * v); }

// ---------- terrain (프리셋 고정, 세계 시드와 무관) ----------
function valueNoise(seed) {
  const r = mulberry32(seed); const G = 9; const g = [];
  for (let i = 0; i < G * G; i++) g.push(r());
  const sm = t => t * t * (3 - 2 * t);
  return (x, y) => {
    x = clamp(x, 0, 0.9999) * (G - 1); y = clamp(y, 0, 0.9999) * (G - 1);
    const xi = x | 0, yi = y | 0, xf = sm(x - xi), yf = sm(y - yi);
    const a = g[yi * G + xi], b = g[yi * G + xi + 1], c = g[(yi + 1) * G + xi], d = g[(yi + 1) * G + xi + 1];
    return lerp(lerp(a, b, xf), lerp(c, d, xf), yf);
  };
}
const terrainCache = {};
export function getTerrain(pid) {
  if (terrainCache[pid]) return terrainCache[pid];
  const elev = new Float32Array(NN), n1 = valueNoise(hashStr(pid + 'n1')), n2 = valueNoise(hashStr(pid + 'n2'));
  const T = { pid, elev, vscale: 1, stream: new Uint8Array(NN), wmaxF: new Float32Array(NN).fill(1), shelter: new Float32Array(NN) };
  const E2 = ECO2[pid]; if (E2) E2.terrain(T);
  if (!E2) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = x / (N - 1), v = y / (N - 1);
    const nz = n1(u, v) * 0.7 + n2(u * 0.5 + 0.3, v * 0.5 + 0.2) * 0.3;
    if (pid === 'forest') {
      const sx = 0.52 * N + 3.2 * Math.sin(y / 4.6) + 1.5 * Math.sin(y / 2.1 + 1);
      const dx = x - sx;
      let e = 1.6 + 3.4 * (1 - v) * 0.8 + 2.6 * nz + 0.09 * Math.abs(dx) * 1.2;
      e -= 1.6 * Math.exp(-(dx * dx) / 6);
      const px = 0.52 * N + 3.2 * Math.sin(26 / 4.6) + 1.5 * Math.sin(26 / 2.1 + 1);
      const br = ((x - px) / 4.6) ** 2 + ((y - 26.5) / 6.2) ** 2; // 계곡 아래 웅덩이(소)
      if (br < 1) { e -= 1.9 * Math.pow(1 - br, 0.7); T.pond = T.pond || new Uint8Array(NN); T.pond[i] = 1; }
      T.elev[i] = e;
      if (Math.abs(dx) < 0.75 && br >= 1) T.stream[i] = 1;
    } else if (pid === 'wetland') {
      const cx = 0.46 * N + 4.2 * Math.sin(y / 5.2) + 1.2 * Math.sin(y / 1.9);
      const dx = x - cx;
      let e = 0.38 + 0.5 * (nz - 0.5) * 1.4;
      e -= 1.35 * Math.exp(-(dx * dx) / 3.2);
      const ox = x - 0.78 * N, oy = y - 0.34 * N; // 우각호(oxbow)
      e -= 0.95 * Math.exp(-((ox * ox) / 7 + (oy * oy) / 18));
      const edge = Math.min(x, N - 1 - x);
      if (edge < 4) e += (4 - edge) * 0.34;
      if (y < 3) e += (3 - y) * 0.22;
      T.elev[i] = e;
      if (Math.abs(dx) < 1.1) T.stream[i] = 1;
    } else {
      const cx = 0.5 * N, cy = 0.66 * N, rx = 12.5, ry = 14.5;
      const rr = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      let e;
      if (rr < 1) e = -8.0 * Math.pow(1 - rr, 0.75) + 0.35 + (nz - 0.5) * 0.6;
      else e = 0.35 + (rr - 1) * 2.2 + nz * 0.8;
      T.elev[i] = Math.min(e, 3.2);
      T.shelter[i] = 0;
    }
  }
  if (pid === 'lake') {
    T.vscale = 0.42;
    for (let i = 0; i < NN; i++) {
      if (T.elev[i] >= 0) continue; let near = 0;
      const x = i % N, y = (i / N) | 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        if (T.elev[yy * N + xx] >= 0) near++;
      }
      T.shelter[i] = clamp(near / 14);
    }
  }
  if (pid === 'wetland') T.vscale = 1.3;
  // 경사 하강 방향 (측방 흐름 경로)
  T.down = new Int32Array(NN).fill(-1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; let best = T.elev[i], bi = -1;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
      const j = yy * N + xx; if (T.elev[j] < best) { best = T.elev[j]; bi = j; }
    }
    T.down[i] = bi;
  }
  T.order = Array.from({ length: NN }, (_, i) => i).sort((a, b) => T.elev[b] - T.elev[a]);
  if (pid === 'forest') {
    let mn = 1e9, mx = -1e9; for (const e of T.elev) { mn = Math.min(mn, e); mx = Math.max(mx, e); }
    T.min = mn; T.max = mx;
    for (let i = 0; i < NN; i++) { const h = (T.elev[i] - mn) / (mx - mn); T.wmaxF[i] = 1.25 - 0.5 * h; }
    let pb = 1e9, rim = 1e9;
    for (let i = 0; i < NN; i++) if (T.pond[i]) { pb = Math.min(pb, T.elev[i]); const x = i % N, y = (i / N) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N) continue; if (yy >= N) { rim = Math.min(rim, T.elev[i] + 0.0); continue; } if (!T.pond[yy * N + xx]) rim = Math.min(rim, T.elev[yy * N + xx]); } }
    T.pondBottom = pb; T.pondSpill = Math.min(rim, pb + 1.7);
  }
  terrainCache[pid] = T; return T;
}

// ---------- climate (한반도 중부 기후값, 5월 1일 시작) ----------
const PREC_TABLE = [[1, 0.7, 0.18], [60, 1.2, 0.22], [91, 2.6, 0.28], [121, 3.4, 0.30], [152, 4.2, 0.33], [171, 5.2, 0.38], [178, 11.8, 0.62], [205, 12.6, 0.60], [213, 9.6, 0.48], [243, 9.2, 0.45], [273, 4.6, 0.30], [304, 1.8, 0.22], [366, 0.8, 0.2]];
function precClim(doy) {
  doy = ((doy - 1) % 365 + 365) % 365 + 1;
  for (let k = 1; k < PREC_TABLE.length; k++) {
    const [d1, m1, p1] = PREC_TABLE[k - 1], [d2, m2, p2] = PREC_TABLE[k];
    if (doy <= d2) { const t = (doy - d1) / (d2 - d1); return [lerp(m1, m2, t), lerp(p1, p2, t)]; }
  }
  return [1, 0.2];
}
export const doyOf = day => START_DOY + day;
export function dateLabel(day) {
  const d = new Date(Date.UTC(2026, 0, 1)); d.setUTCDate(d.getUTCDate() + doyOf(day) - 1);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}
const betaT = (T, tmin, topt, tmax) => T <= tmin || T >= tmax ? 0 : T <= topt ? Math.pow((T - tmin) / (topt - tmin), 1.2) : Math.pow((tmax - T) / (tmax - topt), 0.8);
const doSat = T => 14.62 - 0.3898 * T + 0.006969 * T * T - 0.00005897 * T * T * T;

function weather(st, fx, seed, day) {
  const r = rngFor(seed, 'weather', day), p = st.p, doy = doyOf(day);
  const [pm, pp] = precClim(doy - fx.shift);
  const c = p.conc; const prob = pp * clamp(1.5 - c * 1.2, 0.15, 1.6) / 0.9; // 집중도: 비 오는 날 수
  const isRain = r() < clamp(prob, 0.02, 0.95);
  const meanAmt = pm / clamp(prob, 0.02, 0.95);
  let P = isRain ? -Math.log(Math.max(1e-6, r())) * meanAmt : 0; r();
  P *= (p.precip / 100) * fx.pMult;
  const T = p.tAnn + p.amp * Math.sin(6.283185 * (doy - 108) / 365) + gauss(r) * 1.5 + fx.dT - (P > 2 ? 1.2 : 0);
  const sun = P > 2 ? p.sun * 0.3 : P > 0.2 ? p.sun * 0.65 : p.sun * (0.9 + r() * 0.2);
  const wind = Math.max(0.3, 2.6 * Math.exp(gauss(r) * 0.45) + (P > 10 ? 2 : 0));
  st.windDir = (st.windDir + gauss(r) * 0.6 + 6.283185) % 6.283185;
  const Ra = 10.5 + 6.3 * Math.sin(6.283185 * (doy - 80) / 365);
  const dtr = Math.max(2, 4 + 1.0 * sun);
  const pet = Math.max(0, 0.0023 * Ra * (T + 17.8) * Math.sqrt(dtr)) * (P > 2 ? 0.55 : 1);
  st.w = { P, T, sun, wind, pet, rain: P > 0.5 };
}

// ---------- state ----------
export function createState(pid, seed, params) {
  const pre = PRESETS[pid], T = getTerrain(pid);
  const p = { ...pre.defaults, ...(params || {}) };
  const st = { pid, day: 0, p, windDir: 1.2, agents: [], nextId: 1, w: { P: 0, T: 15, sun: 6, wind: 2, pet: 3, rain: false }, cohorts: [], notes: [], fire: new Uint8Array(NN) };
  const r = rngFor(seed, 'init', 0);
  if (ECO2[pid]) { st.g = {}; ECO2[pid].init(st, T, r); }
  else if (pid === 'forest') {
    st.W = new Float32Array(NN); st.und = new Float32Array(NN); st.seed = new Float32Array(NN);
    st.cov = { quercus: new Float32Array(NN), carpinus: new Float32Array(NN), pinus: new Float32Array(NN) };
    st.lai = { quercus: new Float32Array(NN), carpinus: new Float32Array(NN), pinus: new Float32Array(NN) };
    const gap = valueNoise(hashStr('forestgap'));
    for (let i = 0; i < NN; i++) {
      const h = (T.elev[i] - T.min) / (T.max - T.min), x = i % N, y = (i / N) | 0;
      const g = gap(x / N, y / N); let total = g > 0.72 ? 0.25 : 0.82 + 0.1 * (1 - g);
      if (T.pond[i]) total = 0; else if (T.stream[i]) total *= 0.15;
      const wq = clamp(h * 1.6 - 0.2), wc = clamp(1.1 - h * 1.7) + (T.stream[i] ? 0.3 : 0), wp = 0.35 * clamp(1 - Math.abs(h - 0.55) * 2.5) + 0.12;
      const s = wq + wc + wp;
      st.cov.quercus[i] = total * wq / s; st.cov.carpinus[i] = total * wc / s; st.cov.pinus[i] = total * wp / s;
      st.lai.quercus[i] = 4.2; st.lai.carpinus[i] = 4.4; st.lai.pinus[i] = 5.5;
      const wmax = 100 * T.wmaxF[i];
      st.W[i] = clamp((p.soil0 - 10) / 30, 0, 1.6) * wmax;
      const cf = canopyFrac(st, i);
      st.und[i] = (260 * (1 - 0.65 * cf) + 40) * 0.7;
      st.seed[i] = 25 * (st.cov.pinus[i] * 1.6 + st.cov.quercus[i]);
    }
    st.myc = 0.45; st.fruit = 0.05; st.rainMem = 0; st.q = new Float32Array(NN); st.pondL = T.pondBottom + 0.8 * (T.pondSpill - T.pondBottom);
    for (let i = 0; i < NN; i++) if (T.stream[i]) st.q[i] = 2.2 * (1 - ((i / N) | 0) / N * 0.3) * ((i / N | 0) / N + 0.3);
  } else if (pid === 'wetland') {
    st.L = 0.52; st.B = 28; st.W = new Float32Array(NN);
    st.cov = { phragmites: new Float32Array(NN), typha: new Float32Array(NN), zizania: new Float32Array(NN) };
    st.insect = new Float32Array(NN); st.fishB = new Float32Array(NN);
    for (let i = 0; i < NN; i++) {
      const d = st.L - T.elev[i];
      const sp = suitW(d); const tot = sp.phragmites + sp.typha + sp.zizania + 1e-6;
      const fill = 0.7 * Math.min(1, tot);
      for (const k of ['phragmites', 'typha', 'zizania']) st.cov[k][i] = fill * sp[k] / tot * (0.75 + 0.5 * r());
      st.W[i] = clamp((p.soil0 - 10) / 30, 0, 1.6) * 150;
      st.insect[i] = 25; st.fishB[i] = d > 0.2 ? 18 : 0;
    }
  } else {
    st.L = 0; st.B = 28; st.Tw = 16.5; st.Tb = 12; st.TP = 42; st.Ag = 6; st.Mc = 0.06; st.D = 14; st.DOs = 9.6; st.DOb = 8.2; st.turb = 6;
    st.duck = new Float32Array(NN); st.trapa = new Float32Array(NN); st.benth = new Float32Array(NN);
    for (let i = 0; i < NN; i++) {
      const d = -T.elev[i];
      if (d > 0) { st.benth[i] = 20; if (T.shelter[i] > 0.4) st.duck[i] = 0.03 * T.shelter[i]; if (d > 0.4 && d < 3) st.trapa[i] = 0.12 + 0.1 * r(); }
    }
  }
  // agents
  for (const sid of pre.species) {
    const S = SPECIES[sid]; if (S.unit !== 'agent') continue;
    const rs = rngFor(seed, 'init:' + sid, 0);
    for (let k = 0; k < S.init; k++) {
      let x, y, tries = 0;
      do { x = rs() * (N - 1) + 0.5; y = rs() * (N - 1) + 0.5; tries++; } while (!habitatOK(st, sid, ci(x, y)) && tries < 60);
      const a = mkAgent(st, sid, x, y, 0.55 + rs() * 0.25, 1 + (rs() * 4 | 0)); if (S.model.home) { a.hx = x; a.hy = y; } st.agents.push(a);
    }
  }
  return st;
}
const ci = (x, y) => clamp(y | 0, 0, N - 1) * N + clamp(x | 0, 0, N - 1);
function mkAgent(st, sp, x, y, e, age) { return { id: st.nextId++, sp, x, y, px: x, py: y, e, age, beh: '휴식', trail: [[x, y]] }; }
export function canopyFrac(st, i) {
  if (!st.cov || !st.cov.quercus) return 0;
  return clamp(st.cov.quercus[i] * Math.min(1, st.lai.quercus[i] / 4) + st.cov.carpinus[i] * Math.min(1, st.lai.carpinus[i] / 4) + st.cov.pinus[i] * Math.min(1, st.lai.pinus[i] / 4.5));
}
export const thetaOf = (st, i) => 10 + 30 * st.W[i] / (100 * getTerrain(st.pid).wmaxF[i]);
function suitW(d) { // 수심별 정수식물 적합도 (사다리꼴)
  const trap = (d, a, b, c, e) => d <= a || d >= e ? 0 : d < b ? (d - a) / (b - a) : d <= c ? 1 : (e - d) / (e - c);
  return { phragmites: trap(d, -0.55, -0.15, 0.5, 1.05), typha: trap(d, -0.25, 0.0, 0.45, 0.75), zizania: trap(d, 0.1, 0.35, 1.1, 1.6) };
}
function habitatOK(st, sid, i) {
  const T = getTerrain(st.pid), e = T.elev[i];
  if (ECO2[st.pid]) { const S = SPECIES[sid].model, x = i % N + 0.5, y = ((i / N) | 0) + 0.5; return passOK(ECO2[st.pid], st, { sp: sid }, i, T, S, x, y) && (S.food !== 'host' || st.cov.stichodactyla[i] > 0) && (S.food !== 'shore' || st.stage - e < 0.3) && (!S.home || S.food !== 'grassP' || T.colony[i]) && (!S.home || S.food !== 'meadow' || (T.elev[i] < 2300 && T.side[i])); }
  if (st.pid === 'lake') return (st.L - e) > 0.35;
  if (st.pid === 'wetland') {
    const d = st.L - e;
    if (sid === 'lutra') return d > 0.35; if (sid === 'ardea') return d > -0.1 && d < 0.4; return d > -0.45 && d < 0.5;
  }
  if (sid === 'sciurus') return canopyFrac(st, i) > 0.3;
  return true;
}

// ---------- 사건 효과 (지속 변수와 분리 저장) ----------
function eventFx(inputs, newDay) {
  const fx = { pMult: 1, dT: 0, shift: 0, qAdd: 0, pAdd: 0, active: [] };
  for (const ev of inputs) {
    if (ev.kind !== 'event') continue;
    const on = newDay >= ev.start && newDay < ev.start + ev.dur;
    if (!on) continue;
    fx.active.push(ev);
    if (ev.type === 'drought') fx.pMult *= 1 - ev.rate / 100;
    if (ev.type === 'heat') fx.dT += ev.delta;
    if (ev.type === 'monsoon') fx.shift += ev.shift;
    if (ev.type === 'flood') fx.qAdd += ev.intensity;
    if (ev.type === 'nutrient') fx.pAdd += ev.intensity;
  }
  return fx;
}

// ================= TICK =================
export function tick(st, inputs, seed) {
  const day = st.day, nd = day + 1, T = getTerrain(st.pid);
  st.notes = [];
  // 1) 입력 적용 (해당 날짜에 기록된 지속 조건 → 다음 틱부터 반영)
  for (const inp of inputs) {
    if (inp.kind === 'env' && inp.day === day) {
      st.p[inp.key] = inp.value;
      if (inp.key === 'soil0' && st.W) { for (let i = 0; i < NN; i++) st.W[i] = clamp((inp.value - 10) / 30, 0, 1.6) * 100 * T.wmaxF[i]; }
    }
    if (inp.kind === 'add' && inp.day === day) {
      const ra = rngFor(seed, 'add:' + inp.id, day);
      for (let k = 0; k < inp.n; k++) st.agents.push(mkAgent(st, inp.sp, clamp(inp.cx + (ra() - 0.5) * 3, 0.3, N - 0.3), clamp(inp.cy + (ra() - 0.5) * 3, 0.3, N - 0.3), 0.6, 2));
      st.notes.push(`${SPECIES[inp.sp].name} ${inp.n}개체 투입`);
    }
  }
  const fx = eventFx(inputs, nd);
  for (const ev of fx.active) if (ev.start === nd) { applyOneShot(st, ev, seed, nd); st.notes.push(`사건 시작: ${EVENTS[ev.type].name}`); }
  for (const ev of inputs) if (ev.kind === 'event' && ev.dur > 1 && ev.start + ev.dur === nd) st.notes.push(`사건 종료: ${EVENTS[ev.type].name}`);
  const E2 = ECO2[st.pid];
  if (E2) { st.fx = { pMult: fx.pMult, dT: fx.dT, shift: fx.shift, qAdd: fx.qAdd, pAdd: fx.pAdd, n: fx.active.length }; E2.climate(st, fx, rngFor(seed, 'weather', nd), doyOf(nd), nd); }
  else weather(st, fx, seed, nd);
  st.fx = { pMult: fx.pMult, dT: fx.dT, shift: fx.shift, qAdd: fx.qAdd, pAdd: fx.pAdd, n: fx.active.length };
  // 2) 자원 갱신
  if (E2) E2.res(st, nd, T);
  else if (st.pid === 'forest') resForest(st, seed, nd, T);
  else if (st.pid === 'wetland') resWetland(st, seed, nd, T);
  else resLake(st, seed, nd, T);
  // 3) 생물 행동·생존·번식
  if (E2) agentsStep2(st, seed, nd, T, E2); else agentsStep(st, seed, nd, T);
  st.day = nd;
  return st;
}

function applyOneShot(st, ev, seed, nd) {
  const T = getTerrain(st.pid);
  const inR = (i, r) => { const x = i % N, y = (i / N) | 0; return (x - ev.cx) ** 2 + (y - ev.cy) ** 2 <= r * r; };
  if (ev.type === 'fire' && st.pid === 'forest') { for (let i = 0; i < NN; i++) if (inR(i, 1.2)) st.fire[i] = 3; st.fireI = ev.intensity; st.fireEnd = ev.start + ev.dur; }
  if (ev.type === 'logging' && st.cov) {
    for (let i = 0; i < NN; i++) if (inR(i, ev.radius)) for (const k in st.cov) st.cov[k][i] *= 1 - ev.rate / 100;
  }
  if (ev.type === 'planting') {
    for (let i = 0; i < NN; i++) if (inR(i, ev.radius)) {
      if (st.pid === 'forest') { const add = ev.rate / 100 * 0.6; st.cov.quercus[i] = Math.min(1 - st.cov.carpinus[i] - st.cov.pinus[i], st.cov.quercus[i] + add); st.lai.quercus[i] = Math.max(st.lai.quercus[i], 1.5); st.fire[i] = st.fire[i] === 2 ? 0 : st.fire[i]; }
      else if (st.pid === 'wetland') { const d = st.L - T.elev[i]; if (d > -0.5 && d < 1) st.cov.phragmites[i] = Math.min(0.95, st.cov.phragmites[i] + ev.rate / 100 * 0.5); }
    }
  }
  if (ev.type === 'predator') {
    const r = rngFor(seed, 'ev:' + ev.id, nd);
    st.agents = st.agents.filter(a => !((ECO2[st.pid] ? SPECIES[a.sp].pred : (a.sp === 'ardea' || a.sp === 'lutra')) && r() < ev.rate / 100));
  }
  if (ev.type === 'fishing') {
    const r = rngFor(seed, 'ev:' + ev.id, nd);
    st.agents = st.agents.filter(a => !(a.sp === ev.target && r() < ev.rate / 100));
    if (st.fishB) for (let i = 0; i < NN; i++) st.fishB[i] *= 1 - ev.rate / 100;
  }
}

// ---------- 온대 산림: 버킷 물수지 + 로지스틱 식생 ----------
function resForest(st, seed, nd, T) {
  const w = st.w, p = st.p, regen = p.regen / 100;
  const inflow = new Float32Array(NN);
  const fT_und = betaT(w.T, 4, 24, 38), fL = clamp(w.sun / 7, 0.15, 1.3);
  const doy = doyOf(nd);
  const phen = clamp((doy - 105) / 30); // 4월 중순 개엽 → 5월 중순 완료
  for (const i of T.order) {
    const wmax = 100 * T.wmaxF[i], cf = canopyFrac(st, i);
    const icpt = Math.min(w.P, 1.6 * cf);
    const Pn = w.P - icpt + inflow[i];
    const infCap = 20 * 6 * (st.fire[i] === 2 ? 0.5 : 1); // 침투율 20 mm/h × 강우 6 h
    const run = Math.max(0, Pn - infCap);
    st.W[i] += Pn - run;
    const beta = clamp(st.W[i] / (0.6 * wmax));
    const vegF = 0.4 + 0.6 * cf + 0.2 * clamp(st.und[i] / 250);
    st.W[i] = Math.max(0, st.W[i] - w.pet * beta * vegF);
    let surplus = run;
    if (st.W[i] > wmax) { surplus += st.W[i] - wmax; st.W[i] = wmax; }
    const inter = 0.018 * Math.max(0, st.W[i] - 0.45 * wmax); st.W[i] -= inter; surplus += inter;
    const dn = T.down[i]; if (dn >= 0) inflow[dn] += surplus * 0.75;
    // 식생
    const th = 10 + 30 * st.W[i] / wmax;
    const fW = clamp((th - 14) / (28 - 14));
    if (st.fire[i] === 1) continue;
    const K = (260 * (1 - 0.65 * cf) + 40) * (0.6 + 0.4 * regen) * (0.35 + 0.65 * fW);
    const r = 0.1 * fT_und * fW * fL * (0.5 + 0.5 * regen);
    let u = st.und[i];
    u += r * u * (1 - u / K);
    if (fW < 0.4) u *= 1 - 0.03 * (1 - fW / 0.4); // 가뭄 고사
    if (u > K) u -= (u - K) * 0.04;
    st.und[i] = Math.max(2, u);
    const tr = [['quercus', 5.0, 13, 24], ['carpinus', 5.5, 16, 30], ['pinus', 6.0, 14, 26]];
    for (const [k, lmax, a, b] of tr) {
      if (st.cov[k][i] < 0.01) continue;
      let f = clamp((th - a) / (b - a)); if (k === 'pinus' && w.T > 30) f *= clamp(1 - (w.T - 30) / 8);
      const target = lmax * (k === 'pinus' ? 1 : phen) * (0.25 + 0.75 * f);
      const L = st.lai[k][i];
      st.lai[k][i] = L + (target > L ? 0.12 : 0.035) * (target - L);
    }
    st.seed[i] = Math.max(0, st.seed[i] + 0.04 * regen * (st.cov.pinus[i] * 1.5 + st.cov.quercus[i]) * (doy > 190 ? 2 : 1));
  }
  // 계류 유량과 웅덩이 수위 (도착 유량의 이동 평균)
  let Qp = 0, pc = 0;
  for (let i = 0; i < NN; i++) {
    if (T.stream[i]) st.q[i] = 0.8 * st.q[i] + 0.2 * inflow[i];
    if (T.pond[i]) { Qp += inflow[i]; pc++; }
  }
  const span = T.pondSpill - T.pondBottom;
  st.pondL = clamp(st.pondL + Qp / pc * 0.003 + w.P * 0.0012 - w.pet * 0.0016 - 0.0055, T.pondBottom, T.pondSpill);
  // 표고 (균사 생장 → 강우 자극 → 자실체)
  let thm = 0; for (let i = 0; i < NN; i++) thm += 10 + 30 * st.W[i] / (100 * T.wmaxF[i]); thm /= NN;
  const fWm = clamp((thm - 14) / 14), fTm = betaT(w.T, 5, 24, 33);
  st.myc = clamp(st.myc + 0.05 * fTm * fWm * (1 - st.myc) - 0.025 * (1 - fWm) * st.myc);
  st.rainMem = st.rainMem * 0.75 + (w.P > 15 ? 1 : 0);
  // 낙엽층 건조 일수: 표층 연료는 토양보다 빨리 마른다 (5 mm 넘는 비에 다시 젖음)
  st.dryD = w.P > 5 ? 0 : (st.dryD || 0) + (w.P < 1 ? 1 : 0.5);
  const trig = clamp(st.rainMem) * betaT(w.T, 8, 17, 27);
  st.fruit = clamp(st.fruit * 0.8 + 0.4 * st.myc * trig);
  // 산불 확산 (연료·건조도·바람)
  if (st.fire.some(v => v === 1 || v === 3)) {
    const r = rngFor(seed, 'fire', nd), next = [];
    const wx = Math.cos(st.windDir), wy = Math.sin(st.windDir);
    const done = (st.fireEnd && nd >= st.fireEnd) || w.P > 10;
    for (let i = 0; i < NN; i++) if (st.fire[i] === 1) {
      next.push(i);
      if (done) continue;
      const x = i % N, y = (i / N) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const j = yy * N + xx; if (st.fire[j]) continue;
        const th = thetaOf(st, j), dry = clamp(0.65 * clamp((st.dryD || 0) / 6) + 0.35 * clamp((38 - th) / 18)), fuel = clamp(st.und[j] / 220 + canopyFrac(st, j) * 0.5);
        const al = (dx * wx + dy * wy) / Math.hypot(dx, dy); const windF = 1 + 0.25 * w.wind * Math.max(0, al) / 3;
        const up = T.elev[j] > T.elev[i] ? 1.25 : 0.85; // 오르막으로 빠르게
        if (r() < 0.42 * (st.fireI || 0.7) * dry * fuel * windF * up) st.fire[j] = 3; // 3 = 새로 발화
      }
    }
    const burn = i => { st.fire[i] = 2; st.und[i] = 4; for (const k in st.lai) st.lai[k][i] *= 0.2; for (const k in st.cov) st.cov[k][i] *= 0.55; st.seed[i] *= 0.1; st.W[i] *= 0.7; };
    for (const i of next) burn(i);
    let nb = 0; for (let i = 0; i < NN; i++) if (st.fire[i] === 3) { if (done) burn(i); else st.fire[i] = 1; nb++; }
    if (done && next.length) st.notes.push(w.P > 10 ? '비로 산불 진화' : '산불 종료');
  }
}

// ---------- 습지: 수위 물수지 + 수심별 식생대 ----------
function resWetland(st, seed, nd, T) {
  const w = st.w, p = st.p, regen = p.regen / 100;
  st.B = st.B + 0.25 * w.P - 0.03 * st.B;
  const inflow = (p.flow / 100) * (2.0 + 0.045 * st.B) + st.fx.qAdd * 40;
  const outflow = st.L > 0.3 ? 30 * (st.L - 0.3) * 1000 / 1000 * 1 : 0; // m → mm 환산 내부
  const dL = (inflow + 2.6 * w.P - 1.05 * w.pet - 2.0) / 1000 - (st.L > 0.3 ? 0.032 * (st.L - 0.3) : 0);
  st.L = clamp(st.L + dL, -1.2, 1.8); st.inflow = inflow;
  const fT = betaT(w.T, 5, 27, 40), nutr = 1 + 0.25 * (p.pload / 100 - 1) + 0.04 * st.fx.pAdd;
  for (let i = 0; i < NN; i++) {
    const d = st.L - T.elev[i];
    if (d < 0) { // 노출된 땅: 토양 수분
      const wmax = 150; st.W[i] = clamp(st.W[i] + w.P * 0.9 - w.pet * clamp(st.W[i] / (0.6 * wmax)) + (d > -0.3 ? 4 : 0), 0, wmax);
    } else st.W[i] = 150;
    const s = suitW(d); let tot = st.cov.phragmites[i] + st.cov.typha[i] + st.cov.zizania[i];
    for (const k of ['phragmites', 'typha', 'zizania']) {
      let c = st.cov[k][i];
      const wetF = d < -0.2 ? clamp(thetaOfW(st, i) / 30) : 1;
      const g = 0.045 * fT * nutr * clamp(w.sun / 7, 0.2, 1.2) * wetF;
      c += g * Math.max(c, 0.004) * (s[k] - tot);
      if (s[k] < 0.05) c *= 0.985;
      st.cov[k][i] = clamp(c, 0, 1);
    }
    tot = st.cov.phragmites[i] + st.cov.typha[i] + st.cov.zizania[i];
    const KI = (14 + 40 * tot + (d > -0.3 ? 12 : 0)) * (0.5 + 0.5 * regen);
    st.insect[i] = Math.max(0, st.insect[i] + 0.12 * fT * (KI - st.insect[i]));
    if (d > 0.15) st.fishB[i] = st.fishB[i] + 0.035 * fT * regen * Math.max(st.fishB[i], 1) * (1 - st.fishB[i] / (30 * clamp(d, 0.2, 1.2))) - p.harvest / 100 * 0.01 * st.fishB[i];
    else st.fishB[i] *= 0.6;
  }
  // 올챙이 코호트: 변태 약 50일, 물이 마르면 폐사
  const keep = [];
  for (const c of st.cohorts) {
    const d = st.L - T.elev[c.c];
    let m = 0.022 + 0.0025 * st.fishB[c.c] / 10; if (d < 0.03) m = 0.5;
    c.n *= 1 - m; c.age++;
    if (c.age >= 50) {
      const k = Math.round(c.n * 0.4);
      for (let j = 0; j < k && st.agents.length < 420; j++) st.agents.push(mkAgent(st, 'pelophylax', (c.c % N) + 0.5 + (j % 3) * 0.2, ((c.c / N) | 0) + 0.5, 0.5, 0));
      if (k) st.notes.push(`참개구리 ${k}개체 변태`);
    } else if (c.n > 0.05) keep.push(c);
  }
  st.cohorts = keep;
}
const thetaOfW = (st, i) => 10 + 30 * st.W[i] / 150;

// ---------- 담수 호수: 인–식물플랑크톤–동물플랑크톤–산소 ----------
function resLake(st, seed, nd, T) {
  const w = st.w, p = st.p, regen = p.regen / 100;
  // 수위
  st.B = st.B + 0.25 * w.P - 0.03 * st.B;
  const inflow = (p.flow / 100) * (1.6 + 0.04 * st.B);
  st.L = clamp(st.L + (inflow + 2.2 * w.P - w.pet - 1.0) / 1000 - (st.L > 0 ? 0.05 * st.L : 0), -2.5, 0.6); st.inflow = inflow;
  const flush = 0.0028 * inflow;
  // 수온과 성층
  if (p.tw == null) st.Tw += 0.13 * (w.T + 1.2 - st.Tw); else st.Tw = p.tw + st.fx.dT;
  const mixing = w.wind > 6 ? 0.35 : 0.012;
  st.Tb += mixing * (st.Tw - st.Tb) + 0.004 * (st.Tw - st.Tb);
  const strat = st.Tw - st.Tb > 3;
  // 빛
  let duckMean = 0, wc = 0; for (let i = 0; i < NN; i++) if (st.L - T.elev[i] > 0.05) { duckMean += st.duck[i]; wc++; } duckMean /= Math.max(1, wc);
  const I0 = clamp(w.sun / 10, 0.05, 1.4) * (1 - 0.85 * duckMean);
  const kd = 0.35 + 0.022 * (st.Ag + st.Mc) + 0.04 * st.turb;
  const fL = (z) => clamp(I0 * (1 - Math.exp(-kd * z)) / (kd * z) / 0.35, 0, 1.2);
  const SRP = Math.max(1, st.TP - 0.9 * (st.Ag + st.Mc));
  const fTg = betaT(st.Tw, 4, 21, 34), fTm = betaT(st.Tw, 12, 28, 37), fTd = betaT(st.Tw, 4, 20, 30);
  const graze = 0.05 * st.D * st.Ag / (1 + st.Ag / 40) * fTd * clamp(1 - st.Mc / 60);
  const dAg = st.Ag * (0.9 * fTg * SRP / (SRP + 10) * fL(3.0) - 0.09 - flush) - graze;
  const dMc = st.Mc * (0.33 * fTm * SRP / (SRP + 14) * fL(strat ? 0.8 : 3.0) - 0.022 - flush * 0.7) + (st.Tw > 15 ? 0.002 : 0);
  st.Ag = Math.max(0.2, st.Ag + dAg); st.Mc = Math.max(0.01, st.Mc + dMc);
  let nZ = 0, nC = 0; for (const a of st.agents) { if (a.sp === 'zacco') nZ++; else if (a.sp === 'carassius') nC++; }
  const predZ = 0.0006 * nZ;
  const heat = st.Tw > 26 ? 0.045 * (st.Tw - 26) : 0;
  st.D = Math.max(0.05, st.D + st.D * (0.02 * st.Ag / (1 + st.Ag / 40) * fTd - 0.055 - predZ - heat - 0.0035 * st.Mc - 0.0015 * st.D) + 0.01);
  const internal = st.DOb < 2 ? 3.2 * fTg + 1 : 0;
  st.TP = Math.max(5, st.TP + 0.62 * (p.pload / 100) + 6 * st.fx.pAdd + internal * 0.35 + 0.004 * nC - 0.014 * st.TP - flush * (st.TP - 50));
  st.turb = clamp(st.turb + 0.02 * nC * 0.1 - 0.08 * (st.turb - 4) + (w.P > 20 ? 2 : 0), 1, 80);
  // 용존산소
  const sat = doSat(st.Tw), photo = 0.06 * (st.Ag + st.Mc) * fL(1.5), resp = 0.035 * (st.Ag + st.Mc);
  const reaer = 0.35 * (1 + w.wind / 5) * (1 - 0.8 * duckMean);
  st.DOs = clamp(st.DOs + reaer * (sat - st.DOs) + photo - resp - (st.Mc > 25 && w.sun < 3 ? 0.04 * st.Mc : 0), 0, 2 * sat);
  if (strat) st.DOb = Math.max(0, st.DOb - (0.18 * betaT(st.Tb, 0, 25, 40) + 0.006 * (st.Ag + st.Mc)));
  else st.DOb += 0.35 * (st.DOs - st.DOb);
  st.strat = strat;
  // 부유·부엽 식물
  const fTd2 = betaT(st.Tw, 8, 27, 36), fTt = betaT(st.Tw, 10, 26, 36);
  for (let i = 0; i < NN; i++) {
    const d = st.L - T.elev[i];
    if (d <= 0.05) { st.duck[i] *= 0.7; st.trapa[i] *= 0.9; continue; }
    const sh = T.shelter[i];
    st.duck[i] = clamp(st.duck[i] + 0.2 * fTd2 * SRP / (SRP + 25) * (0.25 + sh) * Math.max(st.duck[i], 0.002 * sh) * (1 - st.duck[i] - st.trapa[i] * 0.5) - (w.wind > 6 ? 0.04 * st.duck[i] * (1 - sh) : 0));
    const okT = d > 0.4 && d < 3.4;
    st.trapa[i] = clamp(st.trapa[i] + (okT ? 0.055 * fTt * Math.max(st.trapa[i], 0.003) * (1 - st.trapa[i] - st.duck[i] * 0.3) : -0.03 * st.trapa[i]));
    st.benth[i] = Math.max(0, st.benth[i] + 0.06 * regen * (22 - st.benth[i]) * (st.DOb > 1 || d < 3 ? 1 : 0.2));
  }
  if (st.Mc * 20000 >= 1e6 && !st.alert3) { st.alert3 = true; st.notes.push('남조류 대발생 기준(1,000,000 cells/mL) 도달'); }
  else if (st.Mc * 20000 >= 1e4 && !st.alert2) { st.alert2 = true; st.notes.push('조류경보 "경계" 기준(10,000 cells/mL) 도달'); }
}
export function cellDO(st, i) {
  const T = getTerrain(st.pid), d = st.L - T.elev[i];
  const local = st.DOs - 5.5 * st.duck[i];
  return d > 3.5 && st.strat ? Math.min(local, (st.DOs + st.DOb) / 2) : local;
}

// ---------- 동물 행동 ----------
function food(st, a, i, T) {
  const regen = st.p.regen / 100;
  const S = SPECIES[a.sp].model;
  if (st.fire[i] === 1) return -5;
  switch (S.food) {
    case 'und': return st.und[i] / (st.und[i] + 120) + (a.sp === 'capreolus' ? 0.2 * st.fruit : 0) + (a.sp === 'hydropotes' ? 0.12 * (1 - canopyFrac(st, i)) : 0);
    case 'seed': return canopyFrac(st, i) < 0.3 ? -0.6 : st.seed[i] / (st.seed[i] + 15) + 0.25 * st.fruit;
    case 'omni': { const th = thetaOf(st, i); return 0.45 * st.und[i] / (st.und[i] + 80) + 0.4 * clamp((th - 13) / 14) + 0.25 * st.seed[i] / (st.seed[i] + 15); }
    case 'insect': { const d = st.L - T.elev[i]; return st.insect[i] / (st.insect[i] + 15) - (d < -0.4 ? 0.6 : 0) - (d > 0.8 ? 0.3 : 0) + (d > -0.15 && d < 0.35 ? 0.15 : 0); }
    case 'wade': { const d = st.L - T.elev[i]; return d < -0.05 || d > 0.45 ? -0.5 : st.fishB[i] / (st.fishB[i] + 8) * 0.7 + 0.25; }
    case 'swim': { const d = st.L - T.elev[i]; return d < 0.35 ? -0.8 : st.fishB[i] / (st.fishB[i] + 8); }
    case 'zoo': case 'benthic': {
      const d = st.L - T.elev[i]; if (d < 0.35) return -2;
      const DO = cellDO(st, i); if (DO < S.hyp) return -1.5;
      return S.food === 'zoo' ? st.D / (st.D + 8) * 0.4 + 0.55 * regen * (1 - 0.5 * st.duck[i]) : st.benth[i] / (st.benth[i] + 10) * (d > 3 && st.DOb < 2 ? 0.3 : 1) + 0.15 * st.trapa[i];
    }
  }
  return 0;
}
function agentsStep(st, seed, nd, T) {
  const doy = doyOf(nd), w = st.w, p = st.p, regen = p.regen / 100;
  const crowd = new Uint16Array(NN); for (const a of st.agents) crowd[ci(a.x, a.y)]++;
  const bySp = {}; for (const a of st.agents) (bySp[a.sp] = bySp[a.sp] || []).push(a);
  const born = [], dead = new Set();
  const frogCell = new Map(); if (bySp.pelophylax) for (const f of bySp.pelophylax) { const c = ci(f.x, f.y); if (!frogCell.has(c)) frogCell.set(c, []); frogCell.get(c).push(f); }
  let births = {}, starve = {};
  for (const sp of Object.keys(bySp).sort()) {
    const S = SPECIES[sp].model, r = rngFor(seed, 'sp:' + sp, nd);
    for (const a of bySp[sp]) {
      if (dead.has(a.id)) { r(); r(); r(); continue; }
      a.px = a.x; a.py = a.y; a.age++;
      const here = ci(a.x, a.y);
      // 이동: 반경 안 후보 격자 평가
      const fireNear = st.pid === 'forest' && nearFire(st, a.x, a.y, 3);
      let best = here, bs = food(st, a, here, T) - crowd[here] * 0.04 + 0.05, sr = S.speed * (a.e < 0.3 ? 1.6 : 1) * (fireNear ? 2 : 1);
      for (let k = 0; k < 7; k++) {
        const ang = r() * 6.283, dist = r() * sr;
        const x = clamp(a.x + Math.cos(ang) * dist, 0.3, N - 0.3), y = clamp(a.y + Math.sin(ang) * dist, 0.3, N - 0.3), j = ci(x, y);
        let sc = food(st, a, j, T) - crowd[j] * 0.04 + r() * 0.08;
        if (st.pid === 'forest') sc -= Math.abs(T.elev[j] - T.elev[here]) * 0.05;
        if (fireNear) sc += 0.5 * (Math.hypot(x - fireNear[0], y - fireNear[1]) / 4);
        if (sc > bs) { bs = sc; best = j; a._tx = x; a._ty = y; }
      }
      if (best !== here) { crowd[here]--; crowd[best]++; a.x = a._tx; a.y = a._ty; }
      const i = ci(a.x, a.y);
      const moved = Math.hypot(a.x - a.px, a.y - a.py);
      // 섭식과 에너지
      const f = Math.max(0, food(st, a, i, T));
      let gain = S.gain * Math.min(1.15, f) * (0.7 + 0.3 * regen);
      if (S.food === 'und') st.und[i] = Math.max(2, st.und[i] - 0.6);
      if (S.food === 'seed') st.seed[i] = Math.max(0, st.seed[i] - 0.35);
      if (S.food === 'omni') { st.und[i] = Math.max(2, st.und[i] - 0.5); st.seed[i] = Math.max(0, st.seed[i] - 0.2); }
      if (S.food === 'insect') st.insect[i] = Math.max(0, st.insect[i] - 0.25);
      if (S.food === 'benthic') st.benth[i] = Math.max(0, st.benth[i] - 0.3);
      if (S.food === 'wade' || S.food === 'swim') {
        st.fishB[i] = Math.max(0, st.fishB[i] - (S.food === 'swim' ? 1.6 : 1.0));
        const fr = frogCell.get(i);
        if (fr && fr.length && r() < (S.food === 'wade' ? 0.22 : 0.1)) { const v = fr.find(z => !dead.has(z.id)); if (v) { dead.add(v.id); gain += 0.03; } }
        else r();
      } else r();
      let cost = S.cost + 0.004 * moved / S.speed;
      if (w.T > 29 && st.pid !== 'lake') cost += 0.0045 * (w.T - 29);
      if (sp === 'pelophylax' && st.L - T.elev[i] < -0.35) cost += 0.02;
      if (st.pid === 'lake') { const DO = cellDO(st, i); if (DO < S.hyp + 1) cost += 0.03; }
      a.e = clamp(a.e + gain - cost);
      // 행동 라벨
      a.beh = fireNear ? '피난' : a.e < 0.3 ? '먹이 탐색' : moved > S.speed * 0.6 ? '이동' : f > 0.5 ? '섭식' : '휴식';
      // 생존
      let pd = S.mort + (a.e < 0.08 ? 0.22 : 0) + p.harvest / 100 * 0.004;
      if (st.fire[i] === 1) pd += 0.45;
      if (st.pid === 'lake') { const DO = cellDO(st, i); if (DO < S.hyp) pd += 0.3; }
      if (r() < pd) { dead.add(a.id); if (a.e < 0.08) starve[sp] = (starve[sp] || 0) + 1; continue; }
      // 번식
      const inSeason = doy >= S.birth[0] && doy <= S.birth[1];
      if (inSeason && a.e > 0.55 && a.age > 20) {
        if (sp === 'pelophylax') {
          const d = st.L - T.elev[i];
          if (d > 0.03 && d < 0.45 && r() < S.pBirth && !a.laid) { a.laid = 1; a.e -= 0.15; st.cohorts.push({ c: i, n: 20, age: 0 }); births[sp] = (births[sp] || 0) + 1; }
          else r();
        } else if (r() < S.pBirth && !a.bred) {
          a.bred = 1; a.e -= 0.18;
          const n = S.litter[0] + Math.floor(r() * (S.litter[1] - S.litter[0] + 1));
          for (let k = 0; k < n; k++) born.push(mkAgent(st, sp, a.x + (k - n / 2) * 0.15, a.y + 0.2, 0.45, 0));
          births[sp] = (births[sp] || 0) + n;
        } else r();
      } else r();
      a.trail.push([+a.x.toFixed(2), +a.y.toFixed(2)]); if (a.trail.length > 14) a.trail.shift();
    }
  }
  st.agents = st.agents.filter(a => !dead.has(a.id)).concat(born);
  for (const sp in births) st.notes.push(sp === 'pelophylax' ? `참개구리 알덩이 ${births[sp]}개 산란` : `${SPECIES[sp].name} ${births[sp]}마리 출생`);
  for (const sp in starve) st.notes.push(`${SPECIES[sp].name} ${starve[sp]}마리 아사`);
}
// ---------- 2차 생태계 공통 동물 단계: 이동 가능 여부(걷기·헤엄·비행·수관·해안), 먹이, 포식, 생존, 번식 ----------
export function passOK(E, st, a, j, T, S, x, y) {
  if (S.home && a.hx != null && Math.hypot(x - a.hx, y - a.hy) > (S.homeR || 2.5)) return false;
  const d = E.depth ? E.depth(st, j, T) : -1;
  switch (S.move) {
    case 'fly': return true;
    case 'arboreal': return st.g.can ? st.g.can[j] > 0.35 : true;
    case 'swim': return E.swimOK ? E.swimOK(st, j, T) : true;
    case 'coast': return E.coastOK ? E.coastOK(st, j, T) : true;
    default: if (d > (S.maxDepth ?? 0.3)) return false; return E.walkOK ? E.walkOK(st, a, j, S, T) : true;
  }
}
function agentsStep2(st, seed, nd, T, E) {
  const doy = doyOf(nd), regen = st.p.regen / 100, hv = st.p.harvest / 100;
  const crowd = new Uint16Array(NN); for (const a of st.agents) crowd[ci(a.x, a.y)]++;
  const bySp = {}; for (const a of st.agents) (bySp[a.sp] = bySp[a.sp] || []).push(a);
  const born = [], dead = new Set(), births = {}, starve = {}, kills = {};
  const preySet = new Set(); for (const sp in bySp) for (const q of (SPECIES[sp].model.prey || [])) preySet.add(q);
  const pm = new Map(); for (const a of st.agents) if (preySet.has(a.sp)) { const c = ci(a.x, a.y); if (!pm.has(c)) pm.set(c, []); pm.get(c).push(a); }
  const around = (j, prey) => { const out = [], x = j % N, y = (j / N) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue; const L = pm.get(yy * N + xx); if (L) for (const q of L) if (prey.includes(q.sp) && !dead.has(q.id)) out.push(q); } return out; };
  const foodAt = (a, S, j) => { if (S.food === 'prey') { const n = around(j, S.prey).length; return 0.5 + 0.5 * n / (n + 1.5); } return E.food(st, a, j, T, S); };
  for (const sp of Object.keys(bySp).sort()) {
    const S = SPECIES[sp].model, r = rngFor(seed, 'sp:' + sp, nd), cp = 0.04 * (1 - 4 * (S.herd || 0));
    for (const a of bySp[sp]) {
      if (dead.has(a.id)) continue;
      a.px = a.x; a.py = a.y; a.age++;
      const here = ci(a.x, a.y);
      let best = here, bx = a.x, by = a.y;
      let bs = foodAt(a, S, here) - crowd[here] * cp + 0.05 + (E.score ? E.score(st, a, here, T, S, a.x, a.y) : 0);
      const sr = S.speed * (a.e < 0.3 ? 1.6 : 1);
      for (let k = 0; k < 8; k++) {
        const ang = r() * 6.283, dist = r() * sr, jit = r();
        const x = clamp(a.x + Math.cos(ang) * dist, 0.3, N - 0.3), y = clamp(a.y + Math.sin(ang) * dist, 0.3, N - 0.3), j = ci(x, y);
        if (!passOK(E, st, a, j, T, S, x, y)) continue;
        const sc = foodAt(a, S, j) - crowd[j] * cp + jit * 0.08 + (E.score ? E.score(st, a, j, T, S, x, y) : 0);
        if (sc > bs) { bs = sc; best = j; bx = x; by = y; }
      }
      if (best !== here) { crowd[here]--; crowd[best]++; }
      a.x = bx; a.y = by;
      const i = ci(a.x, a.y), moved = Math.hypot(a.x - a.px, a.y - a.py);
      if (E.after) E.after(st, a, i, T, S, r);
      const f = Math.max(0, foodAt(a, S, i));
      let gain = S.gain * Math.min(1.15, f) * (0.7 + 0.3 * regen) * (E.gainMul ? E.gainMul(st, a) : 1), hunted = false;
      if (S.food === 'prey') {
        const vs = around(i, S.prey), pick = r(), roll = r();
        if (vs.length) { const v = vs[Math.floor(pick * vs.length)]; if (roll < S.kill * (E.killMul ? E.killMul(st, v, ci(v.x, v.y)) : 1)) { dead.add(v.id); gain += 0.05; hunted = true; kills[v.sp] = (kills[v.sp] || 0) + 1; } }
      } else if (E.eat) E.eat(st, a, i, T, S);
      const cost = S.cost + 0.004 * moved / S.speed + (E.cost ? E.cost(st, a, i, T, S) : 0);
      a.e = clamp(a.e + gain - cost);
      a.beh = hunted ? '사냥' : (E.beh && E.beh(st, a, i, T, S)) || (a.e < 0.3 ? '먹이 탐색' : moved > S.speed * 0.6 ? '이동' : f > 0.5 ? '섭식' : '휴식');
      const pd = S.mort + (a.e < 0.08 ? 0.22 : 0) + hv * 0.004;
      if (r() < pd) { dead.add(a.id); if (a.e < 0.08) starve[sp] = (starve[sp] || 0) + 1; continue; }
      const inSeason = doy >= S.birth[0] && doy <= S.birth[1];
      if (inSeason && a.e > 0.55 && a.age > 20 && !a.bred && r() < S.pBirth) {
        a.bred = 1; a.e -= 0.18;
        const n = S.litter[0] + Math.floor(r() * (S.litter[1] - S.litter[0] + 1));
        for (let k = 0; k < n; k++) { const b = mkAgent(st, sp, a.x + (k - n / 2) * 0.15, a.y + 0.2, 0.45, 0); if (a.hx != null) { b.hx = a.hx; b.hy = a.hy; } born.push(b); }
        births[sp] = (births[sp] || 0) + n;
      }
      a.trail.push([+a.x.toFixed(2), +a.y.toFixed(2)]); if (a.trail.length > 14) a.trail.shift();
    }
  }
  st.agents = st.agents.filter(a => !dead.has(a.id)).concat(born);
  for (const sp in births) st.notes.push(`${SPECIES[sp].name} ${births[sp]}마리 출생`);
  for (const sp in starve) st.notes.push(`${SPECIES[sp].name} ${starve[sp]}마리 아사`);
}
function nearFire(st, x, y, r) {
  const x0 = x | 0, y0 = y | 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const xx = x0 + dx, yy = y0 + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
    if (st.fire[yy * N + xx] === 1) return [xx + 0.5, yy + 0.5];
  }
  return null;
}

// ---------- 지표 ----------
export function metricsOf(st) {
  const T = getTerrain(st.pid), m = { day: st.day, precip: st.w.P, temp: st.w.T };
  const cnt = {}; let eSum = 0, eN = 0;
  for (const a of st.agents) { cnt[a.sp] = (cnt[a.sp] || 0) + 1; if (['hydropotes', 'capreolus', 'sus', 'sciurus'].includes(a.sp)) { eSum += a.e; eN++; } }
  const pre = PRESETS[st.pid];
  for (const sid of pre.species) if (SPECIES[sid].unit === 'agent') m[sid] = cnt[sid] || 0;
  let alive = 0;
  if (ECO2[st.pid]) alive = ECO2[st.pid].metrics(st, m, cnt, T);
  else if (st.pid === 'forest') {
    let s = 0, u = 0, l = 0, b = 0;
    for (let i = 0; i < NN; i++) { s += thetaOf(st, i); u += st.und[i]; l += st.cov.quercus[i] * st.lai.quercus[i] + st.cov.carpinus[i] * st.lai.carpinus[i] + st.cov.pinus[i] * st.lai.pinus[i]; if (st.fire[i]) b++; }
    m.soil = s / NN; m.water = waterCells(st); m.und = u / NN; m.lai = l / NN; m.burn = 100 * b / NN; m.fungi = st.fruit; m.energy = eN ? eSum / eN : 0;
    m.herb = (cnt.hydropotes || 0) + (cnt.capreolus || 0) + (cnt.sus || 0) + (cnt.sciurus || 0);
    alive = 3 + (st.myc > 0.05 ? 1 : 0);
  } else if (st.pid === 'wetland') {
    let wet = 0, c = { phragmites: 0, typha: 0, zizania: 0 }, f = 0;
    for (let i = 0; i < NN; i++) { if (st.L - T.elev[i] > 0) wet++; for (const k in c) c[k] += st.cov[k][i]; f += st.fishB[i]; }
    m.level = st.L; m.inflow = st.inflow || 0; m.wetArea = 100 * wet / NN; m.reed = 100 * c.phragmites / NN; m.typha = 100 * c.typha / NN; m.zizania = 100 * c.zizania / NN; m.fishB = f / NN;
    m.tadpole = st.cohorts.reduce((s, c) => s + c.n, 0);
    alive = (m.reed > 0.5) + (m.typha > 0.5) + (m.zizania > 0.5);
  } else {
    let du = 0, tr = 0, wc = 0;
    for (let i = 0; i < NN; i++) if (st.L - T.elev[i] > 0.05) { du += st.duck[i]; tr += st.trapa[i]; wc++; }
    m.tw = st.Tw; m.tp = st.TP; m.chl = st.Ag + st.Mc; m.mcCells = st.Mc * 20000; m.daphnia = st.D; m.doS = st.DOs; m.doB = st.DOb;
    m.duck = 100 * du / wc; m.trapa = 100 * tr / wc; m.tsi = 9.81 * Math.log(Math.max(0.1, m.chl)) + 30.6;
    m.fish = (cnt.carassius || 0) + (cnt.zacco || 0); m.level = st.L;
    { const kd = 0.35 + 0.022 * (st.Ag + st.Mc) + 0.04 * st.turb; m.turb = st.turb; m.light = 100 * Math.exp(-kd * 1); }
    alive = (m.duck > 0.2) + (m.trapa > 0.2) + (st.D > 0.2) + (st.Mc > 0.02);
  }
  for (const sid of pre.species) if (SPECIES[sid].unit === 'agent' && cnt[sid]) alive++;
  m.richness = alive;
  return m;
}

export function hashState(st) {
  let h = 2166136261 >>> 0;
  const mix = v => { const f = Math.round(v * 1000); h ^= f; h = Math.imul(h, 16777619) >>> 0; };
  mix(st.day); for (const a of st.agents) { mix(a.id); mix(a.x); mix(a.y); mix(a.e); }
  const arrs = [st.W, st.und, st.seed, st.insect, st.fishB, st.duck, st.trapa].filter(Boolean);
  for (const A of arrs) for (let i = 0; i < A.length; i += 7) mix(A[i]);
  ['L', 'TP', 'Ag', 'Mc', 'D', 'DOs', 'DOb', 'myc'].forEach(k => st[k] != null && mix(st[k]));
  const E = ECO2[st.pid];
  if (E) {
    for (const k of Object.keys(st.g).sort()) { const A = st.g[k]; for (let i = 0; i < A.length; i += 5) mix(A[i]); }
    for (const k of E.scal) if (st[k] != null) mix(st[k]);
    for (const k of (E.arr || [])) if (st[k]) for (const v of st[k]) mix(v);
    for (const a of st.agents) if (a.h != null) mix(a.h);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
export const cloneState = st => structuredClone(st);

// 물이 있는 격자: 웅덩이 수면 + 흐르는 계류
export function wetCell(st, i) {
  const T = getTerrain(st.pid);
  if (T.pond && T.pond[i]) return st.pondL - T.elev[i] > 0.02;
  if (T.stream[i]) return st.q[i] > 0.9;
  return false;
}
export function waterCells(st) { let n = 0; for (let i = 0; i < NN; i++) if (wetCell(st, i)) n++; return n; }

// 비교 지도의 핵심 칸: 산림 = 물이 있는 격자, 습지·호수 = 침수 격자, 2차 생태계 = 프리셋별 핵심 상태
export function keyCell(st, i) {
  const E = ECO2[st.pid], T = getTerrain(st.pid);
  if (E) return E.key(st, i, T);
  if (st.pid === 'forest') return wetCell(st, i);
  if (st.pid === 'lake') { const d = st.L - T.elev[i]; if (d <= 0.03) return false; const kd = 0.35 + 0.022 * (st.Ag + st.Mc) + 0.04 * st.turb; return d < 4.6 / kd * (1 - 0.8 * st.duck[i]); }
  return st.L - T.elev[i] > 0.03;
}
export function keyText(pid) { return KEY_TEXT[(PRESETS[pid] && PRESETS[pid].key) || 'water']; }
