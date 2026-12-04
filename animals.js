// BIOVERSE — 온대 산림 동물 리그 (코드로 만든 반사실적 로우폴리 모델 + 절차적 애니메이션)
// 외부 GLB 대신 종별 실루엣을 직접 모델링한다. 각 부위(몸통·목·머리·귀·다리·꼬리)는 별도 인스턴스 메시로
// 그려지고, 렌더러가 시뮬레이션의 위치·행동 상태를 읽어 부위별 자세를 계산한다.
// 모델 좌표: 루트 = 몸 아래 지면, +x = 앞, +y = 위. 단위는 장면 격자 단위(표시 배율 적용 전).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
function colorize(g, top, bottom) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = p.count, a = new Float32Array(n * 3);
  const ct = new THREE.Color(top), cb = new THREE.Color(bottom || top);
  g.computeBoundingBox(); const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y, tmp = new THREE.Color();
  for (let i = 0; i < n; i++) { const t = y1 > y0 ? (p.getY(i) - y0) / (y1 - y0) : 1; tmp.copy(cb).lerp(ct, t); a[i * 3] = tmp.r; a[i * 3 + 1] = tmp.g; a[i * 3 + 2] = tmp.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function rot(g, o) { if (o.rx) g.rotateX(o.rx); if (o.ry) g.rotateY(o.ry); if (o.rz) g.rotateZ(o.rz); return g; }
// 타원체: 반지름, 중심, 색(위/아래 그라데이션 = 등 어둡고 배 밝은 역그늘)
const E = (rx, ry, rz, x, y, z, c, c2, o = {}) => { const g = new THREE.SphereGeometry(1, o.ws || 12, o.hs || 8); g.scale(rx, ry, rz); rot(g, o); g.translate(x, y, z); return colorize(g, c, c2); };
const B = (w, h, d, x, y, z, c, o = {}) => { const g = new THREE.BoxGeometry(w, h, d); rot(g, o); g.translate(x, y, z); return colorize(g, c); };
// 세로 원기둥(위 r1, 아래 r2), 중심 y
const Cy = (r1, r2, h, x, y, z, c, c2, o = {}) => { const g = new THREE.CylinderGeometry(r1, r2, h, o.seg || 6); rot(g, o); g.translate(x, y, z); return colorize(g, c, c2); };
const Co = (r, h, x, y, z, c, o = {}) => { const g = new THREE.ConeGeometry(r, h, o.seg || 5); rot(g, o); g.translate(x, y, z); return colorize(g, c); };
const M = (...gs) => { const g = mergeGeometries(gs.flat()); g.computeVertexNormals(); return g; };
const mirror = (fn) => [fn(1), fn(-1)];

// ---------- 다리 형태 ----------
function deerLeg(len, coat, low, hoof, hind) {
  const parts = [];
  if (hind) parts.push(E(0.07, 0.11, 0.05, -0.01, -0.04, 0, coat, coat)); // 넓적다리
  else parts.push(E(0.05, 0.08, 0.04, 0, -0.03, 0, coat, coat));
  const upper = len * 0.45, lower = len * 0.55;
  parts.push(Cy(0.03, 0.022, upper, hind ? -0.02 : 0.005, -upper / 2 - 0.02, 0, coat, low));
  parts.push(Cy(0.02, 0.016, lower, hind ? 0.005 : 0, -upper - lower / 2, 0, low, low)); // 정강이(가늘게)
  parts.push(B(0.034, 0.03, 0.032, 0.006, -len + 0.012, 0, hoof));
  return M(parts);
}

// ---------- 종별 리그 ----------
// part: { parent, pivot, geo, side?, detail?, show?(agent, day, hash) }
function buildHydropotes() { // 고라니: 뿔 없음, 크고 둥근 귀, 짧은 꼬리, 가는 다리, 엉덩이가 어깨보다 높다. 수컷 송곳니.
  const coat = '#a57f50', dark = '#7d5d39', belly = '#dcc8a4', low = '#8c6b45';
  return {
    size: 0.62, stride: 0.34, ref: 0.55, legLen: { f: 0.30, h: 0.33 },
    parts: {
      body: { pivot: [0, 0, 0], geo: M(E(0.25, 0.115, 0.1, 0, 0.42, 0, dark, belly), E(0.14, 0.125, 0.105, -0.12, 0.45, 0, dark, belly), E(0.1, 0.1, 0.09, 0.16, 0.41, 0, coat, belly)), shadow: true },
      neck: { parent: 'body', pivot: [0.2, 0.43, 0], geo: M(E(0.052, 0.13, 0.048, 0.045, 0.085, 0, coat, belly, { rz: -0.5 })) },
      head: { parent: 'neck', pivot: [0.1, 0.185, 0], geo: M(E(0.075, 0.058, 0.055, 0.025, 0, 0, coat, '#c9ad85'), E(0.05, 0.036, 0.038, 0.095, -0.024, 0, '#7a5a3a', '#6a4e33'), B(0.02, 0.026, 0.034, 0.14, -0.022, 0, '#16110d'), ...mirror(s => B(0.016, 0.016, 0.01, 0.055, 0.018, 0.05 * s, '#0d0b09'))) },
      earL: { parent: 'head', pivot: [-0.005, 0.04, 0.035], side: 1, geo: M(E(0.03, 0.055, 0.016, 0, 0.05, 0, coat, coat), E(0.018, 0.036, 0.008, 0.006, 0.05, 0.009, '#efe0c6', '#efe0c6')), detail: true },
      earR: { parent: 'head', pivot: [-0.005, 0.04, -0.035], side: -1, geo: M(E(0.03, 0.055, 0.016, 0, 0.05, 0, coat, coat), E(0.018, 0.036, 0.008, 0.006, 0.05, -0.009, '#efe0c6', '#efe0c6')), detail: true },
      tusk: { parent: 'head', pivot: [0.075, -0.035, 0], geo: M(...mirror(s => Co(0.009, 0.075, 0, -0.035, 0.024 * s, '#f1ead8', { rz: Math.PI - 0.25 }))), detail: true, show: (a, day, h) => h < 0.5 },
      FL: { parent: 'body', pivot: [0.17, 0.315, 0.055], geo: deerLeg(0.30, coat, low, '#2a2018', false) },
      FR: { parent: 'body', pivot: [0.17, 0.315, -0.055], geo: deerLeg(0.30, coat, low, '#2a2018', false) },
      HL: { parent: 'body', pivot: [-0.17, 0.345, 0.06], geo: deerLeg(0.33, coat, low, '#2a2018', true) },
      HR: { parent: 'body', pivot: [-0.17, 0.345, -0.06], geo: deerLeg(0.33, coat, low, '#2a2018', true) },
      tail: { parent: 'body', pivot: [-0.255, 0.48, 0], geo: M(E(0.03, 0.045, 0.024, -0.015, -0.025, 0, coat, belly)), detail: true },
    },
  };
}
function buildCapreolus() { // 노루: 가는 목·다리, 흰 엉덩이 무늬, 검은 코와 흰 턱, 뾰족한 귀. 수컷은 여름에 굳은 세 갈래 뿔.
  const coat = '#a2582f', dark = '#7f4324', belly = '#cf9a6c', low = '#7a4a2c';
  return {
    size: 0.72, stride: 0.5, ref: 0.6, legLen: { f: 0.40, h: 0.42 },
    parts: {
      body: { pivot: [0, 0, 0], geo: M(E(0.25, 0.11, 0.095, 0, 0.53, 0, dark, belly), E(0.12, 0.115, 0.1, -0.12, 0.54, 0, dark, belly), E(0.1, 0.1, 0.085, 0.16, 0.53, 0, coat, belly), E(0.055, 0.085, 0.095, -0.235, 0.535, 0, '#f3ecdc', '#e8dcc4')), shadow: true },
      neck: { parent: 'body', pivot: [0.2, 0.57, 0], geo: M(E(0.045, 0.15, 0.042, 0.035, 0.1, 0, coat, belly, { rz: -0.3 })) },
      head: { parent: 'neck', pivot: [0.08, 0.22, 0], geo: M(E(0.07, 0.055, 0.05, 0.025, 0, 0, coat, '#b97a4e'), E(0.048, 0.033, 0.035, 0.09, -0.024, 0, '#8a5233', '#8a5233'), B(0.024, 0.026, 0.036, 0.132, -0.02, 0, '#121010'), E(0.03, 0.018, 0.032, 0.095, -0.047, 0, '#f2ece0', '#f2ece0'), ...mirror(s => B(0.016, 0.016, 0.01, 0.05, 0.016, 0.046 * s, '#0d0b09'))) },
      earL: { parent: 'head', pivot: [-0.01, 0.04, 0.028], side: 1, geo: M(E(0.02, 0.06, 0.012, 0, 0.055, 0, coat, coat), E(0.011, 0.04, 0.006, 0.005, 0.055, 0.007, '#f0e6d6', '#f0e6d6')), detail: true },
      earR: { parent: 'head', pivot: [-0.01, 0.04, -0.028], side: -1, geo: M(E(0.02, 0.06, 0.012, 0, 0.055, 0, coat, coat), E(0.011, 0.04, 0.006, 0.005, 0.055, -0.007, '#f0e6d6', '#f0e6d6')), detail: true },
      antler: { parent: 'head', pivot: [0.01, 0.05, 0], geo: M(...mirror(s => [Cy(0.011, 0.016, 0.15, 0, 0.075, 0.022 * s, '#5a4632', '#6f5a40', { rx: -0.18 * s }), Cy(0.006, 0.009, 0.05, 0.03, 0.1, 0.034 * s, '#5a4632', '#5a4632', { rz: -0.9 }), Cy(0.006, 0.009, 0.045, -0.022, 0.14, 0.038 * s, '#5a4632', '#5a4632', { rz: 0.8 })])), detail: true, show: (a, day, h) => h < 0.5 && day < 165 },
      FL: { parent: 'body', pivot: [0.17, 0.415, 0.05], geo: deerLeg(0.40, coat, low, '#1e1712', false) },
      FR: { parent: 'body', pivot: [0.17, 0.415, -0.05], geo: deerLeg(0.40, coat, low, '#1e1712', false) },
      HL: { parent: 'body', pivot: [-0.17, 0.435, 0.055], geo: deerLeg(0.42, coat, low, '#1e1712', true) },
      HR: { parent: 'body', pivot: [-0.17, 0.435, -0.055], geo: deerLeg(0.42, coat, low, '#1e1712', true) },
      tail: { parent: 'body', pivot: [-0.27, 0.56, 0], geo: M(E(0.018, 0.022, 0.018, -0.008, -0.01, 0, '#efe6d4', '#efe6d4')), detail: true },
    },
  };
}
function buildSus() { // 멧돼지: 두꺼운 어깨, 짧은 다리, 앞으로 뻗은 주둥이, 거친 갈회색 털과 등갈기
  const coat = '#45382e', dark = '#2c231d', belly = '#5c4c3f';
  const leg = len => M(E(0.075, 0.11, 0.06, 0, 0.0, 0, coat, coat), Cy(0.04, 0.03, len - 0.06, 0, -len / 2 - 0.01, 0, '#33291f', '#2a221b'), B(0.05, 0.035, 0.05, 0.008, -len + 0.017, 0, '#18130f'));
  const crest = []; for (let k = 0; k < 7; k++) crest.push(B(0.05, 0.05 + 0.02 * Math.sin(k), 0.03, 0.2 - k * 0.07, 0.56 - k * 0.012, 0, '#1f1813', { rz: 0.2 }));
  return {
    size: 0.9, stride: 0.3, ref: 0.5, legLen: { f: 0.22, h: 0.22 },
    parts: {
      body: { pivot: [0, 0, 0], geo: M(E(0.32, 0.17, 0.15, -0.02, 0.37, 0, dark, belly), E(0.17, 0.2, 0.16, 0.13, 0.4, 0, dark, belly), E(0.15, 0.15, 0.14, -0.2, 0.37, 0, dark, belly), crest), shadow: true },
      head: { parent: 'body', pivot: [0.29, 0.42, 0], geo: M(E(0.14, 0.105, 0.095, 0.06, -0.03, 0, coat, belly, { rz: -0.3 }), Cy(0.042, 0.07, 0.17, 0.235, -0.095, 0, '#3e322a', '#3e322a', { rz: -Math.PI / 2 - 0.3, seg: 8 }), Cy(0.044, 0.044, 0.022, 0.32, -0.12, 0, '#6e5148', '#6e5148', { rz: -Math.PI / 2 - 0.3, seg: 8 }), ...mirror(s => B(0.015, 0.015, 0.01, 0.1, 0.0, 0.07 * s, '#0b0908'))) },
      earL: { parent: 'head', pivot: [0.02, 0.05, 0.06], side: 1, geo: M(Co(0.026, 0.07, 0, 0.035, 0, '#2a211b', { rx: 0.5 })), detail: true },
      earR: { parent: 'head', pivot: [0.02, 0.05, -0.06], side: -1, geo: M(Co(0.026, 0.07, 0, 0.035, 0, '#2a211b', { rx: -0.5 })), detail: true },
      tusk: { parent: 'head', pivot: [0.23, -0.1, 0], geo: M(...mirror(s => Co(0.01, 0.06, 0, 0.02, 0.05 * s, '#eee6d2', { rz: -0.3 }))), detail: true, show: (a, day, h) => h < 0.55 },
      FL: { parent: 'body', pivot: [0.16, 0.235, 0.085], geo: leg(0.22) },
      FR: { parent: 'body', pivot: [0.16, 0.235, -0.085], geo: leg(0.22) },
      HL: { parent: 'body', pivot: [-0.19, 0.235, 0.08], geo: leg(0.22) },
      HR: { parent: 'body', pivot: [-0.19, 0.235, -0.08], geo: leg(0.22) },
      tail: { parent: 'body', pivot: [-0.34, 0.43, 0], geo: M(Cy(0.012, 0.008, 0.14, 0, -0.07, 0, '#2a211b', '#2a211b'), E(0.02, 0.035, 0.02, 0, -0.15, 0, '#1a1410', '#1a1410')), detail: true },
    },
  };
}
function buildSciurus() { // 청설모: 작은 몸, 등 뒤로 솟는 풍성한 꼬리, 귀 끝 털, 큰 뒷발. 회갈색 등과 흰 배.
  const coat = '#4d4842', dark = '#3a3631', belly = '#ece6da';
  return {
    size: 0.32, stride: 0.26, ref: 0.5, legLen: { f: 0.07, h: 0.08 },
    parts: {
      body: { pivot: [0, 0, 0], geo: M(E(0.1, 0.058, 0.055, 0, 0.12, 0, dark, belly), E(0.06, 0.06, 0.055, -0.05, 0.125, 0, dark, belly)), shadow: true },
      head: { parent: 'body', pivot: [0.09, 0.15, 0], geo: M(E(0.05, 0.044, 0.04, 0.03, 0.01, 0, coat, '#d8d0c2'), E(0.022, 0.02, 0.022, 0.075, -0.003, 0, '#55504a', '#55504a'), B(0.012, 0.012, 0.014, 0.096, 0.0, 0, '#141210'), ...mirror(s => B(0.014, 0.016, 0.008, 0.05, 0.022, 0.035 * s, '#0a0908'))) },
      earL: { parent: 'head', pivot: [0.012, 0.045, 0.022], side: 1, geo: M(Co(0.013, 0.045, 0, 0.022, 0, coat), Co(0.007, 0.03, 0, 0.055, 0, '#2a2622')), detail: true },
      earR: { parent: 'head', pivot: [0.012, 0.045, -0.022], side: -1, geo: M(Co(0.013, 0.045, 0, 0.022, 0, coat), Co(0.007, 0.03, 0, 0.055, 0, '#2a2622')), detail: true },
      tail: { parent: 'body', pivot: [-0.09, 0.13, 0], geo: M(E(0.045, 0.075, 0.042, -0.035, 0.045, 0, '#57524b', '#4a453f', { rz: 0.5 }), E(0.055, 0.07, 0.05, -0.05, 0.12, 0, '#5c564f', '#57524b'), E(0.056, 0.07, 0.05, -0.035, 0.19, 0, '#5c564f', '#57524b', { rz: -0.3 }), E(0.05, 0.055, 0.046, 0.005, 0.25, 0, '#615b53', '#5c564f', { rz: -0.7 })) },
      FL: { parent: 'body', pivot: [0.065, 0.085, 0.03], geo: M(Cy(0.013, 0.01, 0.07, 0, -0.035, 0, coat, coat), B(0.02, 0.01, 0.016, 0.006, -0.072, 0, '#2a2622')) },
      FR: { parent: 'body', pivot: [0.065, 0.085, -0.03], geo: M(Cy(0.013, 0.01, 0.07, 0, -0.035, 0, coat, coat), B(0.02, 0.01, 0.016, 0.006, -0.072, 0, '#2a2622')) },
      HL: { parent: 'body', pivot: [-0.045, 0.095, 0.04], geo: M(E(0.04, 0.05, 0.026, 0, -0.025, 0, dark, dark), Cy(0.012, 0.01, 0.05, 0.01, -0.06, 0, coat, coat), B(0.075, 0.016, 0.024, 0.024, -0.08, 0, '#2a2622')) },
      HR: { parent: 'body', pivot: [-0.045, 0.095, -0.04], geo: M(E(0.04, 0.05, 0.026, 0, -0.025, 0, dark, dark), Cy(0.012, 0.01, 0.05, 0.01, -0.06, 0, coat, coat), B(0.075, 0.016, 0.024, 0.024, -0.08, 0, '#2a2622')) },
    },
  };
}
export const RIG_BUILDERS = { hydropotes: buildHydropotes, capreolus: buildCapreolus, sus: buildSus, sciurus: buildSciurus };
// 표시 배율: 1 ha 격자에서 동물이 보이도록 키웠다. 청설모는 관찰을 위해 추가로 과장(근사 표현).
export const DISPLAY_SCALE = { hydropotes: 1.25, capreolus: 1.25, sus: 1.2, sciurus: 1.35 };

// ---------- 자세 계산 ----------
const smooth = t => t * t * (3 - 2 * t);
const pulse = (t, period, width, seed) => { const f = ((t / period + seed) % 1 + 1) % 1; return f < width ? Math.sin(f / width * Math.PI) : 0; };
// 주기적으로 머리를 숙였다 드는 풀 뜯기: 0(들기)~1(숙임)
const grazeCycle = (t, seed) => { const f = ((t / 7 + seed) % 1 + 1) % 1; return f < 0.62 ? smooth(Math.min(1, f / 0.1)) : smooth(Math.max(0, 1 - (f - 0.62) / 0.1)); };

// ctx: { mv(정규화 속도), phase, beh, t, h(개체 해시), turn(목 선행 회전), fast }
export function poseFor(sp, c) {
  const P = { lift: 0, pitch: 0, roll: 0, breathe: 0, neck: [0, 0, 0], head: [0, 0, 0], earL: [0, 0, 0], earR: [0, 0, 0], tail: [0, 0, 0], FL: [0, 0, 0, 1], FR: [0, 0, 0, 1], HL: [0, 0, 0, 1], HR: [0, 0, 0, 1] };
  const { mv, phase: ph, beh, t, h } = c, moving = mv > 0.08, w = Math.min(1, mv);
  const flickL = pulse(t, 3.1 + h * 3, 0.05, h * 7), flickR = pulse(t, 3.7 + h * 2, 0.05, h * 3);
  P.breathe = Math.sin(t * 2.2 + h * 9) * 0.012;
  const legSet = (A, offs, base = 0) => { for (const [k, o] of offs) P[k][2] = base + A * Math.sin(TAU * (ph + o)); };
  if (sp === 'hydropotes' || sp === 'capreolus') {
    const roe = sp === 'capreolus';
    P.earL = [0.35 + flickL * 0.5, 0, roe ? -0.05 : -0.2]; P.earR = [-0.35 - flickR * 0.5, 0, roe ? -0.05 : -0.2];
    P.tail = [0, 0, 0.1 + pulse(t, 4 + h * 3, 0.06, h) * 0.6];
    if (moving) {
      const fast = c.fast || mv > 1.6;
      if (fast) { // 뛰기: 앞다리 한 쌍, 뒷다리 한 쌍이 번갈아 (노루는 긴 보폭, 고라니는 깡충)
        const A = roe ? 0.95 : 0.8;
        legSet(A, [['FL', 0], ['FR', 0.06], ['HL', 0.5], ['HR', 0.56]]);
        P.pitch = 0.12 * Math.sin(TAU * ph); P.lift = Math.max(0, Math.sin(TAU * ph)) * (roe ? 0.05 : 0.08);
        P.neck = [0, c.turn, 0.25]; P.head = [0, 0, -0.15]; P.earL[0] = 0.9; P.earR[0] = -0.9; P.earL[2] = P.earR[2] = -0.5;
      } else { // 걷기: 네 박자 (뒤-앞 순서)
        const A = (roe ? 0.42 : 0.36) * w;
        legSet(A, [['HL', 0], ['FL', 0.25], ['HR', 0.5], ['FR', 0.75]]);
        P.lift = Math.abs(Math.sin(TAU * 2 * ph)) * (roe ? 0.006 : 0.014) * w;
        P.neck = [0, c.turn, (roe ? 0.05 : -0.05) + Math.sin(TAU * 2 * ph) * 0.04];
        if (beh === '먹이 탐색') { P.neck[2] = -0.6; P.head[2] = -0.3; }
      }
    } else if (beh === '휴식') { // 엎드려 쉬기
      P.lift = -(roe ? 0.33 : 0.25);
      for (const k of ['FL', 'FR']) P[k] = [0, 0, -1.45, 0.55];
      for (const k of ['HL', 'HR']) P[k] = [k === 'HL' ? 0.25 : -0.25, 0, 1.35, 0.55];
      P.neck = [0, Math.sin(t * 0.35 + h * 20) * 0.5, 0.2]; P.head = [0, 0, -0.1];
    } else if (beh === '섭식' || beh === '먹이 탐색') { // 풀 뜯기: 머리를 내렸다가 들어 주위를 본다
      const g = grazeCycle(t, h);
      // 목을 앞아래로 내리고 몸 앞쪽을 낮춰 주둥이가 땅에 닿게 한다
      P.neck = [0, (1 - g) * Math.sin(t * 0.6 + h * 9) * 0.35, 0.1 - g * (roe ? 2.05 : 1.8)]; P.head = [0, 0, -0.75 * g + Math.sin(t * 9) * 0.05 * g];
      P.pitch = -0.16 * g;
      P.FL = [0, 0, 0.1 * g, 1 - 0.11 * g]; P.FR = [0, 0, -0.05 * g, 1 - 0.11 * g]; P.HL = [0, 0, -0.05 * g, 1 + 0.08 * g]; P.HR = [0, 0, 0.04 * g, 1 + 0.08 * g];
    } else { // 경계·휴지: 고개를 들고 주위를 살핀다 (노루가 더 뚜렷)
      const look = Math.sin(t * 0.45 + h * 13) + 0.5 * Math.sin(t * 1.1 + h * 3);
      P.neck = [0, look * (roe ? 0.45 : 0.3), roe ? 0.3 : 0.12]; P.head = [0, look * 0.15, roe ? -0.25 : -0.12];
    }
    if (beh === '피난') { P.earL[0] = 0.9; P.earR[0] = -0.9; }
  } else if (sp === 'sus') {
    P.earL = [0.15 + flickL * 0.3, 0, 0]; P.earR = [-0.15 - flickR * 0.3, 0, 0];
    P.tail = [0, Math.sin(t * 3 + h * 8) * 0.5, 0.25];
    const rooting = beh === '섭식' || beh === '먹이 탐색';
    if (moving) { // 대각 걸음, 낮고 묵직하게 좌우로 흔들림
      const A = (c.fast ? 0.7 : 0.45) * w;
      legSet(A, [['FL', 0], ['HR', 0], ['FR', 0.5], ['HL', 0.5]]);
      P.roll = Math.sin(TAU * ph) * 0.05; P.lift = Math.abs(Math.sin(TAU * ph)) * 0.008;
      P.head = [0, c.turn * 0.6, rooting ? -0.35 + Math.sin(TAU * 2 * ph) * 0.05 : Math.sin(TAU * 2 * ph) * 0.04];
    } else if (beh === '휴식') {
      P.lift = -0.17; P.roll = 0.18;
      for (const k of ['FL', 'FR']) P[k] = [0, 0, -1.3, 0.6];
      for (const k of ['HL', 'HR']) P[k] = [0, 0, 1.3, 0.6];
      P.head = [0, 0, -0.15];
    } else if (rooting) { // 주둥이를 땅에 대고 파헤친다
      P.head = [0, Math.sin(t * 0.8 + h * 9) * 0.25, -0.5 + Math.abs(Math.sin(t * 5 + h * 4)) * 0.12];
      P.pitch = -0.06;
    } else P.head = [0, Math.sin(t * 0.4 + h * 7) * 0.3, 0.05];
  } else if (sp === 'sciurus') {
    P.earL = [0.2 + flickL * 0.3, 0, 0]; P.earR = [-0.2 - flickR * 0.3, 0, 0];
    if (moving) { // 깡충: 뒷발로 밀고 앞발로 착지, 꼬리가 늦게 따라온다
      const s = Math.sin(TAU * ph);
      P.lift = Math.max(0, s) * 0.1; P.pitch = -0.35 * Math.cos(TAU * ph);
      P.FL[2] = P.FR[2] = 0.7 * Math.cos(TAU * ph); P.HL[2] = P.HR[2] = -0.8 * Math.cos(TAU * ph + 0.6);
      P.tail = [0, 0, 0.25 * Math.sin(TAU * ph - 1.2) - 0.15];
      P.head = [0, c.turn * 0.5, 0.2 * Math.cos(TAU * ph)];
    } else if (beh === '섭식' || beh === '먹이 탐색') { // 뒷발로 앉아 앞발을 가슴 쪽으로 모으고 갉는다
      P.pitch = 0.95; P.lift = 0.02;
      P.FL = [0, 0, 1.9, 0.8]; P.FR = [0, 0, 1.9, 0.8];
      P.HL = [0, 0, -0.95, 1]; P.HR = [0, 0, -0.95, 1];
      P.head = [0, 0, -0.75 + Math.sin(t * 14) * 0.05];
      P.tail = [0, 0, -0.5 + Math.sin(t * 1.3 + h) * 0.08];
    } else if (beh === '휴식') { // 웅크리고 꼬리를 등 위로 덮는다
      P.lift = -0.02; P.tail = [0, 0, 0.55]; P.head = [0, 0, -0.1];
    } else { // 멈춰서 꼬리를 튕긴다
      P.tail = [0, 0, -0.1 + pulse(t, 1.6 + h, 0.25, h * 5) * 0.55]; P.head = [0, Math.sin(t * 2 + h * 9) * 0.4, 0.1];
    }
  }
  return P;
}

// =====================================================================
// 나머지 생태계 동물: 몸 비율 매개변수로 만드는 절차적 리그(근사 모델, 외부 에셋 없음).
// 모델 좌표는 "몸길이 = 1" 단위. 표시 배율(DISPLAY_SCALE)이 장면에서의 몸길이가 된다.
// kind: quad(네발) · hop(뛰는 설치류·토끼) · bird · fish · lizard · frog · sloth · otter
// =====================================================================
function paint(g, fn) { // 꼭짓점 위치로 무늬(줄무늬·반점) 칠하기
  const p = g.attributes.position, c = g.attributes.color, tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) { tmp.setRGB(c.getX(i), c.getY(i), c.getZ(i)); const r = fn(p.getX(i), p.getY(i), p.getZ(i), tmp); if (r) c.setXYZ(i, r.r, r.g, r.b); }
  return g;
}
const hx = s => new THREE.Color(s);
function seg(r1, r2, x0, y0, x1, y1, c, c2) { // 두 점을 잇는 원뿔대
  const L = Math.hypot(x1 - x0, y1 - y0) || 1e-3, a = Math.atan2(y1 - y0, x1 - x0);
  const g = new THREE.CylinderGeometry(r2, r1, L, 7, 1); g.rotateZ(-Math.PI / 2); g.rotateZ(a); g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  return colorize(g, c, c2 || c);
}
function legGeo(H, r, col, low, foot, kind) {
  const parts = [E(r * 1.9, H * 0.22, r * 1.5, 0, -H * 0.08, 0, col, col)];
  parts.push(Cy(r, r * 0.8, H * 0.48, 0, -H * 0.3, 0, col, low));
  parts.push(Cy(r * 0.75, r * 0.6, H * 0.5, 0, -H * 0.72, 0, low, low));
  if (kind === 'paw') parts.push(E(r * 1.5, r * 0.6, r * 1.2, r * 0.6, -H + r * 0.5, 0, foot, foot));
  else if (kind === 'broad') parts.push(E(r * 1.7, r * 0.6, r * 1.7, r * 0.4, -H + r * 0.5, 0, foot, foot));
  else parts.push(B(r * 1.6, r * 1.2, r * 1.4, r * 0.3, -H + r * 0.6, 0, foot));
  return M(parts);
}
function hornGeo(type, c) {
  const P = [];
  if (type === 'ringed') for (const s of [1, -1]) for (let k = 0; k < 5; k++) P.push(Cy(0.012 - k * 0.0018, 0.014 - k * 0.0018, 0.05, -0.015 - k * 0.022, 0.03 + k * 0.045, 0.03 * s + s * k * 0.004, k % 2 ? c : '#2a241c', null, { rz: 0.45 + k * 0.05 }));
  if (type === 'curved') for (const s of [1, -1]) { P.push(Cy(0.016, 0.022, 0.09, 0, 0.01, 0.06 * s, c, c, { rx: -1.3 * s })); P.push(Cy(0.01, 0.016, 0.08, 0.01, 0.05, 0.12 * s, c, c, { rx: -0.3 * s, rz: 0.3 })); }
  if (type === 'bison') for (const s of [1, -1]) { P.push(Cy(0.014, 0.022, 0.08, 0, 0.0, 0.08 * s, c, c, { rx: -1.4 * s })); P.push(Cy(0.008, 0.014, 0.06, 0.0, 0.04, 0.12 * s, c, c, { rx: -0.2 * s })); }
  if (type === 'ibex') for (const s of [1, -1]) for (let k = 0; k < 7; k++) { const a = 0.35 + k * 0.32, R = 0.17; P.push(Cy(0.02 - k * 0.0022, 0.023 - k * 0.0022, 0.06, -R * (1 - Math.cos(a)) + 0.02, R * Math.sin(a) * 0.95, 0.03 * s + s * k * 0.004, k % 2 ? c : '#6e6252', c, { rz: a - 0.2 })); }
  if (type === 'moose') for (const s of [1, -1]) { P.push(Cy(0.012, 0.016, 0.1, 0, 0.02, 0.06 * s, c, c, { rx: -1.3 * s })); P.push(E(0.09, 0.012, 0.11, -0.02, 0.05, 0.19 * s, c, c, { rx: -0.25 * s })); for (let k = 0; k < 4; k++) P.push(Co(0.008, 0.05, 0.06 - k * 0.04, 0.07, 0.26 * s, c, { rx: -1.2 * s })); }
  if (type === 'reindeer') for (const s of [1, -1]) { for (let k = 0; k < 6; k++) { const a = k * 0.25; P.push(Cy(0.008, 0.011, 0.07, -0.03 - Math.sin(a) * 0.08, 0.03 + k * 0.06, 0.04 * s + s * k * 0.012, c, c, { rz: 0.6 - a * 0.5 })); } P.push(Cy(0.005, 0.008, 0.06, 0.04, 0.1, 0.07 * s, c, c, { rz: -0.9 })); P.push(Cy(0.005, 0.008, 0.06, -0.06, 0.26, 0.1 * s, c, c, { rz: 0.9 })); P.push(E(0.04, 0.006, 0.02, 0.07, 0.04, 0.03 * s, c, c)); }
  return P.length ? M(P) : null;
}
// 네발짐승. 머리·목·귀·꼬리·뿔·갈기·무늬를 매개변수로 바꿔 종 실루엣을 만든다.
function quad(o) {
  const SEG = o.hiSeg ? { ws: 30, hs: 16 } : { ws: 12, hs: 8 };
  const H = o.H, bh = o.bh, bw = o.bw, y = H + bh * 0.55, coat = o.coat, dark = o.dark || coat, belly = o.belly || coat, low = o.low || coat;
  const body = [E(0.22, bh * (o.chest || 1), bw, 0.24, y + (o.hump ? bh * 0.12 : 0), 0, dark, belly, SEG), E(0.26, bh, bw * 0.98, 0, y, 0, dark, belly, SEG), E(0.2, bh * (o.rump || 0.95), bw * 0.95, -0.25, y + (o.rumpUp || 0), 0, dark, belly, SEG)];
  if (o.hump) body.push(E(0.2, bh * 0.75 * o.hump, bw * 0.8, 0.2, y + bh * 0.75, 0, o.humpC || dark, dark, { ws: 10, hs: 7 }));
  const bg = M(body); if (o.paint) paint(bg, o.paint);
  const nT = o.neckT ?? 0.7, nL = o.neckL ?? 0.25, nx = Math.sin(nT) * nL, ny = Math.cos(nT) * nL, nr = o.neckR || bh * 0.55;
  const neckParts = [E(nr, nL * 0.62, nr * 0.85, nx / 2, ny / 2, 0, coat, belly, { rz: -nT, ws: 12, hs: 8 })];
  if (o.mane === 'zebra') neckParts.push(B(0.025, nL * 0.95, 0.018, nx / 2 - nr * 0.7, ny / 2 + nr * 0.4, 0, '#1c1a18', { rz: -nT }));
  if (o.mane === 'gnu') neckParts.push(B(0.03, nL * 0.9, 0.02, nx / 2 - nr * 0.6, ny / 2 + nr * 0.5, 0, '#1a1716', { rz: -nT }), E(nr * 0.6, nL * 0.4, nr * 0.4, nx / 2 + nr * 0.6, ny / 2 - nr * 0.6, 0, '#1a1716', '#1a1716', { rz: -nT }));
  if (o.dewlap) neckParts.push(E(0.025, 0.07, 0.02, nx / 2 + 0.04, ny / 2 - 0.08, 0, dark, dark));
  const ng = M(neckParts); if (o.paint) paint(ng, (x, yy, z, c) => o.paint(x + 0.36, yy + y, z, c));
  const hL = o.headL || 0.16, hr = o.headR || 0.07, hd = o.headDown ?? 0.35, sn = o.snout ?? 0.45;
  const headParts = [E(hL * 0.5, hr, hr * 0.85, hL * 0.35, 0, 0, coat, o.cheek || belly, { rz: -hd }), E(hL * sn, hr * 0.62, hr * 0.6, hL * 0.35 + Math.cos(hd) * hL * 0.55, -Math.sin(hd) * hL * 0.55, 0, o.snoutC || coat, o.snoutC || coat, { rz: -hd })];
  const tipX = hL * 0.35 + Math.cos(hd) * hL * (0.55 + sn * 0.9), tipY = -Math.sin(hd) * hL * (0.55 + sn * 0.9);
  headParts.push(E(hr * 0.32, hr * 0.28, hr * 0.42, tipX, tipY, 0, o.nose || '#151210', o.nose || '#151210'));
  headParts.push(...mirror(s => B(hr * 0.22, hr * 0.22, hr * 0.12, hL * 0.4, hr * 0.25, hr * 0.78 * s, '#0b0908')));
  if (o.mask) headParts.push(...mirror(s => E(hr * 0.45, hr * 0.18, hr * 0.12, hL * 0.42, hr * 0.15, hr * 0.8 * s, o.mask, o.mask)));
  if (o.beard) headParts.push(E(hr * 0.35, hr * 0.7, hr * 0.3, tipX - hL * 0.25, tipY - hr * 0.8, 0, o.beard, o.beard));
  const hg = M(headParts); if (o.headPaint) paint(hg, o.headPaint);
  const ear = o.ear || 0.05, eT = o.earT || 'point';
  const earGeo = s => {
    const P = [];
    if (eT === 'round') P.push(E(ear * 0.55, ear * 0.6, ear * 0.18, 0, ear * 0.55, 0, coat, coat), E(ear * 0.35, ear * 0.4, ear * 0.08, 0.004, ear * 0.55, ear * 0.12 * s, '#e9dcc4', '#e9dcc4'));
    else if (eT === 'small') P.push(E(ear * 0.4, ear * 0.35, ear * 0.2, 0, ear * 0.25, 0, coat, coat));
    else if (eT === 'long') P.push(E(ear * 0.25, ear * 1.0, ear * 0.12, 0, ear * 0.95, 0, coat, coat), E(ear * 0.12, ear * 0.2, ear * 0.13, 0, ear * 1.8, 0, o.earTip || coat, o.earTip || coat));
    else if (eT === 'tuft') P.push(Co(ear * 0.4, ear * 1.1, 0, ear * 0.5, 0, coat, { seg: 6 }), Cy(0.003, 0.006, ear * 0.7, 0, ear * 1.35, 0, '#111111', '#111111'));
    else P.push(E(ear * 0.32, ear * 0.75, ear * 0.14, 0, ear * 0.7, 0, coat, coat), E(ear * 0.18, ear * 0.45, ear * 0.06, 0.003, ear * 0.7, ear * 0.08 * s, o.earIn || '#d9ccb8', o.earIn || '#d9ccb8'));
    return M(P);
  };
  const tL = o.tailL ?? 0.15, tT = o.tailT ?? 2.6, tr = o.tailR || 0.025, tx = Math.cos(tT) * tL, ty = -Math.abs(Math.sin(tT) * tL);
  const tailParts = o.bushy ? [E(tL * 0.55, tr * 1.6, tr * 1.6, tx * 0.5, ty * 0.5, 0, o.tailC || coat, o.tailC || coat, { rz: Math.atan2(ty, tx) })] : [seg(tr, tr * 0.6, 0, 0, tx, ty, o.tailC || coat)];
  if (o.tip) tailParts.push(E(tr * 1.4, tr * 1.4, tr * 1.4, tx, ty, 0, o.tip, o.tip));
  const foot = o.foot || 'hoof', fc = o.footC || '#1c1714', lr = o.legR || 0.03, hH = H * (o.hindH || 1);
  const parts = {
    body: { pivot: [0, 0, 0], geo: bg },
    neck: { parent: 'body', pivot: [0.36, y + bh * 0.25, 0], geo: ng },
    head: { parent: 'neck', pivot: [nx, ny, 0], geo: hg },
    earL: { parent: 'head', pivot: [hL * 0.1, hr * 0.75, hr * 0.55], geo: earGeo(1), detail: true },
    earR: { parent: 'head', pivot: [hL * 0.1, hr * 0.75, -hr * 0.55], geo: earGeo(-1), detail: true },
    tail: { parent: 'body', pivot: [-0.45, y + bh * 0.45 + (o.rumpUp || 0), 0], geo: M(tailParts), detail: tL < 0.12 },
    FL: { parent: 'body', pivot: [0.27, H, bw * 0.55], geo: legGeo(H, lr, coat, low, fc, foot) },
    FR: { parent: 'body', pivot: [0.27, H, -bw * 0.55], geo: legGeo(H, lr, coat, low, fc, foot) },
    HL: { parent: 'body', pivot: [-0.3, hH, bw * 0.55], geo: legGeo(hH, lr * 1.05, coat, low, fc, foot) },
    HR: { parent: 'body', pivot: [-0.3, hH, -bw * 0.55], geo: legGeo(hH, lr * 1.05, coat, low, fc, foot) },
  };
  if (o.mane === 'lion') parts.mane = { parent: 'head', pivot: [0, 0, 0], geo: M(E(hL * 0.55, hr * 1.9, hr * 1.85, -hL * 0.1, -hr * 0.15, 0, o.maneC || '#6a4a2a', o.maneC || '#6a4a2a', { ws: 10, hs: 7 })), show: (a, d, h) => h < 0.45 };
  if (o.horn) { const g2 = hornGeo(o.horn, o.hornC || '#5a4a38'); if (g2) parts.horn = { parent: 'head', pivot: [hL * 0.15, hr * 0.8, 0], geo: g2, detail: true, show: o.hornShow }; }
  return { kind: o.kind || 'quad', size: 1, stride: H * 1.5, H, parts, upright: !!o.upright };
}
function bird(o) {
  const L = o.legH, c = o.coat, belly = o.belly || c, by = L + o.bh * 0.7;
  const bodyG = M(E(0.32, o.bh, o.bw, 0, by, 0, c, belly, { rz: o.tilt || 0.15, ws: 12, hs: 8 }));
  const nT = o.neckT ?? 0.4, nL = o.neckL ?? 0.12, nx = Math.sin(nT) * nL, ny = Math.cos(nT) * nL;
  const neck = M(E(o.neckR || 0.05, nL * 0.62, o.neckR || 0.05, nx / 2, ny / 2, 0, o.neckC || c, o.neckC || belly, { rz: -nT }));
  const hr = o.headR || 0.06, bk = o.beak || 0.1;
  const headP = [E(hr * 1.1, hr, hr * 0.9, 0, 0, 0, o.headC || c, o.headC || c), Co(o.beakR || hr * 0.35, bk, hr * 0.9 + bk / 2, -hr * 0.1, 0, o.beakC || '#d8b040', { rz: -Math.PI / 2 - (o.beakDown || 0.1), seg: 6 }), ...mirror(s => B(hr * 0.3, hr * 0.3, hr * 0.1, hr * 0.4, hr * 0.25, hr * 0.85 * s, '#0b0908'))];
  if (o.crest) headP.push(Co(hr * 0.35, hr * 1.4, -hr * 0.6, hr * 1.1, 0, o.crest, { rz: 0.9 }));
  if (o.plume) headP.push(Cy(0.004, 0.006, 0.12, -hr * 1.5, hr * 0.1, 0, '#1a1a1a', '#1a1a1a', { rz: 1.3 }));
  const span = o.span || 0.45, chord = o.chord || 0.2, wc = o.wingC || c;
  const wing = s => M(E(chord * 0.6, 0.012, span * 0.5, -0.05, 0, span * 0.5 * s, wc, wc, { ws: 10, hs: 5 }), E(chord * 0.45, 0.01, span * 0.22, -0.1, 0, span * 0.92 * s, o.tipC || wc, o.tipC || wc, { ws: 8, hs: 4 }));
  const leg = M(Cy(0.012, 0.01, L, 0, -L / 2, 0, o.legC || '#5a5040', o.legC || '#5a5040'), B(0.07, 0.008, 0.05, 0.02, -L, 0, o.legC || '#5a5040'));
  const tl = o.tailL || 0.15;
  return {
    kind: 'bird', size: 1, stride: Math.max(0.12, L * 1.2), H: L, fly: !!o.flyer, glide: span > 0.8, parts: {
      body: { pivot: [0, 0, 0], geo: bodyG },
      neck: { parent: 'body', pivot: [0.26, by + o.bh * 0.4, 0], geo: neck },
      head: { parent: 'neck', pivot: [nx, ny, 0], geo: M(headP) },
      wingL: { parent: 'body', pivot: [0.08, by + o.bh * 0.6, o.bw * 0.7], geo: wing(1) },
      wingR: { parent: 'body', pivot: [0.08, by + o.bh * 0.6, -o.bw * 0.7], geo: wing(-1) },
      tail: { parent: 'body', pivot: [-0.3, by + 0.02, 0], geo: M(E(tl * 0.55, 0.012, o.tailW || 0.06, -tl * 0.5, 0, 0, o.tailC || c, o.tailC || c)) },
      HL: { parent: 'body', pivot: [0.0, L, 0.05], geo: leg },
      HR: { parent: 'body', pivot: [0.0, L, -0.05], geo: leg },
    },
  };
}
function fish(o) {
  const c = o.coat, belly = o.belly || c, h = o.h || 0.22, w = o.w || 0.07;
  const bg = M(E(0.45, h, w, 0, 0, 0, c, belly, { ws: 14, hs: 9 }), Co(0.02, o.dorsal || 0.12, 0.02, h * 0.95, 0, o.finC || c, { seg: 4 }), ...mirror(s => E(0.06, 0.03, 0.01, 0.15, -h * 0.4, w * s, o.finC || c, o.finC || c)), ...mirror(s => B(0.03, 0.03, 0.01, 0.33, h * 0.2, w * 0.7 * s, '#0b0b0b')));
  if (o.paint) paint(bg, o.paint);
  const tail = M(E(0.1, h * 0.85, 0.008, -0.1, 0, 0, o.tailC || c, o.tailC || c));
  return { kind: 'fish', size: 1, stride: 0.6, H: 0, parts: { body: { pivot: [0, 0, 0], geo: bg }, tail: { parent: 'body', pivot: [-0.42, 0, 0], geo: tail } } };
}
function lizard(o) {
  const c = o.coat, belly = o.belly || c, y = o.H || 0.08;
  const bodyP = [E(0.28, 0.065, 0.09, 0, y, 0, c, belly, { ws: 12, hs: 8 })];
  if (o.spines) for (let k = 0; k < 9; k++) bodyP.push(Co(0.012, 0.05 + (k < 4 ? 0.02 : 0), 0.25 - k * 0.07, y + 0.07, 0, o.spines, { seg: 4 }));
  const bg = M(bodyP); if (o.paint) paint(bg, o.paint);
  const hg = M(E(0.09, 0.045, 0.055, 0.07, 0, 0, o.headC || c, o.headC || belly), ...mirror(s => B(0.015, 0.015, 0.01, 0.09, 0.022, 0.045 * s, '#0b0b0b')));
  const tailG = M(seg(0.05, 0.01, 0, 0, -(o.tailL || 0.55), -0.02, c, c)); if (o.paint) paint(tailG, (x, yy, z, col) => o.paint(x - 0.28, yy + y, z, col));
  const leg = s => M(Cy(0.018, 0.015, 0.09, 0, -0.035, 0.06 * s, c, c, { rx: 0.7 * s }), E(0.025, 0.008, 0.02, 0.01, -y + 0.008, 0.09 * s, c, c));
  return {
    kind: 'lizard', size: 1, stride: 0.25, H: y, parts: {
      body: { pivot: [0, 0, 0], geo: bg },
      head: { parent: 'body', pivot: [0.27, y + 0.01, 0], geo: hg },
      tail: { parent: 'body', pivot: [-0.26, y - 0.005, 0], geo: tailG },
      FL: { parent: 'body', pivot: [0.16, y - 0.02, 0.06], geo: leg(1) }, FR: { parent: 'body', pivot: [0.16, y - 0.02, -0.06], geo: leg(-1) },
      HL: { parent: 'body', pivot: [-0.16, y - 0.02, 0.06], geo: leg(1) }, HR: { parent: 'body', pivot: [-0.16, y - 0.02, -0.06], geo: leg(-1) },
    },
  };
}
function frog(o) {
  const c = o.coat, belly = o.belly || c;
  const bg = M(E(0.3, 0.16, 0.22, 0, 0.17, 0, c, belly, { rz: 0.35, ws: 12, hs: 8 }), E(0.16, 0.1, 0.18, 0.24, 0.24, 0, c, belly), ...mirror(s => E(0.05, 0.05, 0.05, 0.27, 0.33, 0.1 * s, '#c9b048', '#c9b048')), ...mirror(s => B(0.03, 0.03, 0.02, 0.3, 0.35, 0.13 * s, '#0b0b0b')));
  paint(bg, (x, y, z) => (Math.sin(x * 40) + Math.sin(z * 37) > 1.2 && y > 0.2) ? hx(o.spot || '#3e5a22') : null);
  const hind = s => M(E(0.16, 0.05, 0.06, -0.05, 0.0, 0.05 * s, c, c), E(0.14, 0.035, 0.045, 0.06, -0.06, 0.09 * s, c, c), E(0.12, 0.015, 0.05, -0.04, -0.1, 0.12 * s, c, c));
  const fore = s => M(Cy(0.02, 0.018, 0.12, 0, -0.06, 0.02 * s, c, c), E(0.04, 0.01, 0.03, 0.02, -0.12, 0.03 * s, c, c));
  return {
    kind: 'frog', size: 1, stride: 0.6, H: 0.12, parts: {
      body: { pivot: [0, 0, 0], geo: bg },
      FL: { parent: 'body', pivot: [0.18, 0.12, 0.12], geo: fore(1) }, FR: { parent: 'body', pivot: [0.18, 0.12, -0.12], geo: fore(-1) },
      HL: { parent: 'body', pivot: [-0.2, 0.1, 0.12], geo: hind(1) }, HR: { parent: 'body', pivot: [-0.2, 0.1, -0.12], geo: hind(-1) },
    },
  };
}
const stripe = (freq, a) => (x, y) => Math.sin(x * freq + y * 3) > 0.15 ? hx(a) : null;
const spots = (dark, f = 34) => (x, y, z) => { const v = Math.sin(x * f) * Math.sin(y * f * 1.3 + z * 9) * Math.sin(z * f * 1.1 + x * 5); return v > 0.28 ? hx(dark) : null; };
const GEN = {
  // 열대우림
  hydrochoerus: () => quad({ H: 0.2, bw: 0.17, bh: 0.2, coat: '#8c6440', dark: '#7a5534', belly: '#9a7650', neckL: 0.08, neckT: 1.2, neckR: 0.13, headL: 0.26, headR: 0.1, headDown: 0.25, snout: 0.6, snoutC: '#6e4f33', ear: 0.04, earT: 'small', tailL: 0.02, legR: 0.035, foot: 'paw', rump: 1.05 }),
  bradypus: () => ({ ...quad({ H: 0.3, bw: 0.13, bh: 0.15, coat: '#8f876a', dark: '#7d7458', belly: '#a39a7c', neckL: 0.08, neckT: 0.8, headL: 0.13, headR: 0.08, headDown: 0.1, snout: 0.3, snoutC: '#d8cfb0', mask: '#2a241c', ear: 0.02, earT: 'small', tailL: 0.03, legR: 0.025, foot: 'paw', footC: '#3a3020' }), kind: 'sloth' }),
  panthera_onca: () => quad({ hiSeg: true, H: 0.3, bw: 0.12, bh: 0.13, coat: '#c99a48', dark: '#b88a3a', belly: '#efe3c4', neckL: 0.14, neckT: 1.0, neckR: 0.09, headL: 0.17, headR: 0.09, headDown: 0.15, snout: 0.35, snoutC: '#d8b880', ear: 0.04, earT: 'round', tailL: 0.38, tailT: 3.6, tailR: 0.025, legR: 0.035, foot: 'paw', paint: spots('#2a1e14', 30), headPaint: spots('#2a1e14', 44) }),
  // 사바나
  eudorcas: () => quad({ H: 0.5, bw: 0.1, bh: 0.12, coat: '#c08a4a', dark: '#b07a3a', belly: '#f2ece0', neckL: 0.26, neckT: 0.45, neckR: 0.05, headL: 0.17, headR: 0.06, snout: 0.5, ear: 0.06, tailL: 0.1, tailC: '#1a1612', legR: 0.02, horn: 'ringed', hornC: '#3a3024', paint: (x, y, z) => (y < 0.585 && y > 0.55 && Math.abs(z) > 0.05) ? hx('#1e1a16') : null }),
  connochaetes: () => quad({ H: 0.55, bw: 0.14, bh: 0.18, coat: '#5c5652', dark: '#4e4844', belly: '#6c6660', neckL: 0.2, neckT: 0.95, neckR: 0.1, headL: 0.24, headR: 0.08, headDown: 0.9, snout: 0.6, snoutC: '#2a2624', ear: 0.05, earT: 'small', mane: 'gnu', beard: '#1a1716', tailL: 0.3, tailT: 1.9, tailC: '#1a1716', legR: 0.03, horn: 'curved', hornC: '#2a2420', rumpUp: -0.05, rump: 0.85, paint: stripe(46, '#47413d') }),
  equus_quagga: () => quad({ hiSeg: true, H: 0.55, bw: 0.14, bh: 0.17, coat: '#efece4', dark: '#e8e4da', belly: '#f4f2ec', neckL: 0.25, neckT: 0.7, neckR: 0.09, headL: 0.25, headR: 0.075, headDown: 0.75, snout: 0.55, snoutC: '#2a2826', ear: 0.06, mane: 'zebra', tailL: 0.3, tailT: 1.8, tip: '#1a1816', legR: 0.03, paint: stripe(58, '#1c1a18'), headPaint: stripe(70, '#1c1a18') }),
  panthera_leo: () => quad({ H: 0.42, bw: 0.13, bh: 0.15, coat: '#c8a058', dark: '#b88e48', belly: '#e0c890', neckL: 0.14, neckT: 1.0, neckR: 0.1, headL: 0.2, headR: 0.1, headDown: 0.2, snout: 0.4, ear: 0.035, earT: 'round', tailL: 0.42, tailT: 3.5, tip: '#2a1e14', legR: 0.04, foot: 'paw', mane: 'lion', maneC: '#7a5430' }),
  // 사막
  dipodomys: () => quad({ kind: 'hop', H: 0.12, hindH: 1.8, bw: 0.2, bh: 0.22, coat: '#c9a070', dark: '#b88f60', belly: '#f4ece0', neckL: 0.05, neckT: 1.0, neckR: 0.15, headL: 0.3, headR: 0.16, headDown: 0.2, snout: 0.35, ear: 0.08, earT: 'round', tailL: 0.9, tailT: 3.0, tailR: 0.025, tip: '#2a2420', legR: 0.03, foot: 'paw' }),
  geococcyx: () => bird({ legH: 0.24, bh: 0.1, bw: 0.08, coat: '#5e5040', belly: '#c8bca0', neckL: 0.1, neckT: 0.5, headR: 0.06, beak: 0.12, beakC: '#3a3430', crest: '#3a3024', tailL: 0.5, tailC: '#3a3228', tilt: -0.05, span: 0.4 }),
  heloderma: () => lizard({ coat: '#2a2220', belly: '#3a2e28', H: 0.06, tailL: 0.4, paint: (x, y, z) => (Math.sin(x * 32) + 0.5 * Math.sin(z * 50) > 0.4 ? hx('#d8784a') : null), headC: '#1e1816' }),
  // 툰드라
  rangifer: () => quad({ H: 0.5, bw: 0.15, bh: 0.17, coat: '#7a6a5a', dark: '#6a5a4a', belly: '#e0dad0', neckL: 0.22, neckT: 0.8, neckR: 0.09, headL: 0.22, headR: 0.075, snout: 0.5, ear: 0.045, tailL: 0.06, tailC: '#efeae0', legR: 0.03, foot: 'broad', horn: 'reindeer', hornC: '#6a5a46', paint: (x, y) => (x > 0.3 && y > 0.6 ? hx('#dcd6cc') : null) }),
  vulpes_lagopus: () => quad({ H: 0.22, bw: 0.1, bh: 0.12, coat: '#8a7a68', dark: '#6e604e', belly: '#d8d2c6', neckL: 0.1, neckT: 1.0, neckR: 0.08, headL: 0.17, headR: 0.075, snout: 0.5, ear: 0.035, earT: 'small', tailL: 0.42, tailT: 3.3, tailR: 0.05, bushy: true, tailC: '#7e7060', legR: 0.022, foot: 'paw' }),
  lemmus: () => quad({ kind: 'hop', H: 0.08, bw: 0.24, bh: 0.24, coat: '#a0704a', dark: '#5a4436', belly: '#c8a888', neckL: 0.04, neckT: 1.0, neckR: 0.2, headL: 0.28, headR: 0.17, headDown: 0.2, snout: 0.3, ear: 0.03, earT: 'small', tailL: 0.05, legR: 0.03, foot: 'paw', paint: (x, y, z) => (Math.abs(z) < 0.05 && y > 0.25 ? hx('#3a2c22') : null) }),
  // 타이가
  alces: () => quad({ H: 0.7, bw: 0.15, bh: 0.2, coat: '#4a3a2e', dark: '#3a2c22', belly: '#5a4a3c', low: '#8a7a6a', neckL: 0.2, neckT: 1.05, neckR: 0.1, headL: 0.3, headR: 0.08, headDown: 0.6, snout: 0.7, snoutC: '#3a2e24', ear: 0.07, tailL: 0.04, legR: 0.03, hump: 0.9, dewlap: true, horn: 'moose', hornC: '#8a7a5a', hornShow: (a, d, h) => h < 0.5, rumpUp: -0.06 }),
  lepus: () => quad({ kind: 'hop', H: 0.14, hindH: 1.4, bw: 0.15, bh: 0.18, coat: '#8a7a62', dark: '#76664e', belly: '#e8e2d6', neckL: 0.05, neckT: 1.0, neckR: 0.13, headL: 0.22, headR: 0.11, headDown: 0.2, snout: 0.35, ear: 0.13, earT: 'long', earTip: '#2a2420', tailL: 0.05, tailC: '#f4f0e8', legR: 0.025, foot: 'broad', footC: '#e8e2d6' }),
  lynx: () => quad({ H: 0.36, bw: 0.12, bh: 0.13, coat: '#a89478', dark: '#968266', belly: '#e0d6c4', neckL: 0.1, neckT: 1.0, neckR: 0.09, headL: 0.16, headR: 0.09, headDown: 0.15, snout: 0.3, ear: 0.05, earT: 'tuft', tailL: 0.08, tip: '#141210', legR: 0.035, foot: 'broad', footC: '#9a8870', beard: '#e8e0d0', paint: spots('#6e5e4a', 50) }),
  // 초원
  bison: () => quad({ H: 0.42, bw: 0.17, bh: 0.24, coat: '#4a3424', dark: '#3a2618', belly: '#4a3424', neckL: 0.1, neckT: 1.4, neckR: 0.16, headL: 0.18, headR: 0.12, headDown: 1.1, snout: 0.35, snoutC: '#241810', ear: 0.035, earT: 'small', tailL: 0.22, tailT: 1.8, tip: '#241810', legR: 0.04, hump: 1.3, humpC: '#5a4028', beard: '#2a1c12', horn: 'bison', hornC: '#1e1a16', rump: 0.75, rumpUp: -0.06, chest: 1.25 }),
  cynomys: () => quad({ kind: 'hop', upright: true, H: 0.1, bw: 0.2, bh: 0.2, coat: '#b08a5a', dark: '#9a7648', belly: '#d8c09a', neckL: 0.05, neckT: 1.0, neckR: 0.15, headL: 0.24, headR: 0.14, headDown: 0.15, snout: 0.3, ear: 0.025, earT: 'small', tailL: 0.15, tip: '#1e1812', legR: 0.03, foot: 'paw' }),
  canis_latrans: () => quad({ H: 0.38, bw: 0.1, bh: 0.12, coat: '#a0805a', dark: '#7a6248', belly: '#d8ccb4', neckL: 0.14, neckT: 0.95, neckR: 0.075, headL: 0.2, headR: 0.07, headDown: 0.15, snout: 0.7, ear: 0.06, tailL: 0.34, tailT: 2.2, tailR: 0.04, bushy: true, tailC: '#8a6e50', tip: '#1e1812', legR: 0.022, foot: 'paw' }),
  // 고산
  capra_ibex: () => quad({ H: 0.42, bw: 0.15, bh: 0.17, coat: '#8a7a62', dark: '#6e604c', belly: '#d0c4ae', neckL: 0.15, neckT: 0.9, neckR: 0.1, headL: 0.2, headR: 0.075, headDown: 0.6, snout: 0.45, ear: 0.04, earT: 'small', beard: '#3a3024', tailL: 0.06, legR: 0.032, horn: 'ibex', hornC: '#8a7a64', hornShow: (a, d, h) => h < 0.6 }),
  marmota: () => quad({ kind: 'hop', upright: true, H: 0.12, bw: 0.24, bh: 0.24, coat: '#9a7a52', dark: '#7a5e3e', belly: '#c8ac84', neckL: 0.05, neckT: 1.0, neckR: 0.18, headL: 0.22, headR: 0.14, headDown: 0.15, snout: 0.3, snoutC: '#d8c8a8', ear: 0.03, earT: 'small', tailL: 0.25, tailT: 3.0, tailR: 0.035, tailC: '#5a4630', legR: 0.04, foot: 'paw' }),
  aquila: () => bird({ flyer: true, legH: 0.14, bh: 0.12, bw: 0.12, coat: '#4a3826', belly: '#3e2e20', neckL: 0.06, neckT: 0.6, neckR: 0.07, neckC: '#a07a40', headC: '#8a6a3a', headR: 0.07, beak: 0.06, beakR: 0.03, beakC: '#e0c050', beakDown: 0.6, span: 1.05, chord: 0.36, wingC: '#4a3826', tipC: '#2a2018', tailL: 0.3, tailW: 0.1, legC: '#d8b850' }),
  // 산호초
  amphiprion: () => fish({ coat: '#f07a24', belly: '#f8a050', h: 0.26, w: 0.09, finC: '#e86a1a', tailC: '#e86a1a', paint: x => { for (const b of [0.27, 0.0, -0.3]) { const d = Math.abs(x - b); if (d < 0.05) return hx('#f8f6f0'); if (d < 0.07) return hx('#141210'); } return null; } }),
  paracanthurus: () => fish({ coat: '#2a5ad0', belly: '#3a6ae0', h: 0.28, w: 0.06, finC: '#1a2a6a', tailC: '#f0c020', paint: (x, y) => ((y > 0.02 && y < 0.14 && x > -0.3 && x < 0.25) || (y > 0.1 && x < -0.2 && x > -0.35) ? hx('#141626') : null) }),
  // 섬
  conolophus: () => lizard({ coat: '#d0a040', belly: '#e0b860', headC: '#e8c050', spines: '#c08a30', H: 0.09, tailL: 0.6 }),
  amblyrhynchus: () => lizard({ coat: '#2a2a2a', belly: '#3a3836', headC: '#4a4440', spines: '#5a5450', H: 0.08, tailL: 0.62, paint: (x, y, z) => (Math.sin(x * 20 + z * 30) > 0.8 ? hx('#5a3a30') : null) }),
  geospiza: () => bird({ flyer: true, legH: 0.12, bh: 0.16, bw: 0.14, coat: '#2a221e', belly: '#3a302a', neckL: 0.04, neckT: 0.5, neckR: 0.1, headR: 0.12, beak: 0.12, beakR: 0.07, beakC: '#3a3430', span: 0.6, chord: 0.28, tailL: 0.3, tailW: 0.08 }),
  // 습지·호수(기존 상자 모델을 대체)
  pelophylax: () => frog({ coat: '#6c8f3c', belly: '#d8d4a0', spot: '#2e4a1c' }),
  ardea: () => bird({ legH: 0.62, bh: 0.13, bw: 0.1, coat: '#9aa3a8', belly: '#d8dcdc', neckL: 0.42, neckT: 0.25, neckR: 0.035, neckC: '#c8cdd0', headC: '#e8ecec', headR: 0.05, beak: 0.2, beakR: 0.02, beakC: '#d8a830', plume: true, span: 0.9, chord: 0.32, wingC: '#8a939a', tipC: '#3a4044', tailL: 0.18, legC: '#6a6048', tilt: 0.4 }),
  lutra: () => ({ ...quad({ H: 0.13, bw: 0.1, bh: 0.1, coat: '#5e432e', dark: '#4e3624', belly: '#8a6e54', neckL: 0.1, neckT: 1.2, neckR: 0.08, headL: 0.15, headR: 0.07, headDown: 0.1, snout: 0.35, snoutC: '#c8b8a0', ear: 0.02, earT: 'small', tailL: 0.5, tailT: 3.05, tailR: 0.04, legR: 0.025, foot: 'paw' }), kind: 'otter' }),
  carassius: () => fish({ coat: '#9a8a40', belly: '#d8c070', h: 0.24, w: 0.08, finC: '#8a7a3a', tailC: '#8a7a3a' }),
  zacco: () => fish({ coat: '#9aa4b0', belly: '#e8ecf0', h: 0.16, w: 0.05, finC: '#c88a7a', tailC: '#a0a8b0', paint: (x, y) => (Math.sin(x * 40) > 0.6 && y > -0.05 ? hx('#a88a9a') : null) }),
};
// 표시 몸길이(장면 단위, 1 = 격자 한 칸). 작은 동물은 관찰을 위해 실제 비율보다 크게 과장했다.
const GEN_SCALE = { hydrochoerus: 0.7, bradypus: 0.55, panthera_onca: 1.0, eudorcas: 0.72, connochaetes: 1.05, equus_quagga: 1.1, panthera_leo: 1.1, dipodomys: 0.3, geococcyx: 0.55, heloderma: 0.5, rangifer: 1.05, vulpes_lagopus: 0.55, lemmus: 0.26, alces: 1.45, lepus: 0.42, lynx: 0.7, bison: 1.4, cynomys: 0.36, canis_latrans: 0.7, capra_ibex: 0.85, marmota: 0.45, aquila: 0.8, amphiprion: 0.28, paracanthurus: 0.36, conolophus: 0.7, amblyrhynchus: 0.65, geospiza: 0.2, pelophylax: 0.24, ardea: 0.75, lutra: 0.75, carassius: 0.42, zacco: 0.3 };
for (const k in GEN) RIG_BUILDERS[k] = GEN[k];
Object.assign(DISPLAY_SCALE, GEN_SCALE);
export const MODEL_KIND = Object.fromEntries([...Object.keys(GEN).map(k => [k, 'approx']), ...['hydropotes', 'capreolus', 'sus', 'sciurus'].map(k => [k, 'rig'])]);

const REST = new Set(['휴식', '그늘 휴식']), FEED = new Set(['섭식', '먹이 탐색', '물 마시기', '눈 파헤치기', '가지 갉기', '먹이 찾아 이동', '백화된 말미잘에 머묾']), HIDE = new Set(['굴 속(눈 덮임)', '눈 밑 활동']);
export const isHidden = beh => HIDE.has(beh);
// 일반 자세: c = { mv, phase, beh, t, h, turn, fast, fly, swim, hang }
export function poseGeneric(rig, c) {
  const P = { lift: 0, pitch: 0, roll: 0, breathe: 0 };
  for (const k in rig.parts) if (k !== 'body') P[k] = [0, 0, 0, 1];
  const { mv, phase: ph, beh, t, h } = c, moving = mv > 0.08, w = Math.min(1, mv), H = rig.H || 0.3, S = Math.sin, s2 = TAU * ph;
  P.breathe = S(t * 2.2 + h * 9) * 0.006;
  const look = S(t * 0.45 + h * 13) + 0.5 * S(t * 1.1 + h * 3);
  if (P.earL) { P.earL[0] = 0.15 + pulse(t, 3.1 + h * 3, 0.05, h * 7) * 0.4; P.earR[0] = -0.15 - pulse(t, 3.7 + h * 2, 0.05, h * 3) * 0.4; }
  if (rig.kind === 'quad' || rig.kind === 'otter') {
    if (P.tail) P.tail = [0, S(t * 1.3 + h * 7) * 0.2, 0];
    if (moving) {
      const fast = c.fast || mv > 1.6, A = fast ? 0.75 : 0.38 * w;
      const offs = fast ? [['FL', 0], ['FR', 0.08], ['HL', 0.5], ['HR', 0.58]] : [['HL', 0], ['FL', 0.25], ['HR', 0.5], ['FR', 0.75]];
      for (const [k, o] of offs) P[k][2] = A * S(TAU * (ph + o));
      P.lift = fast ? Math.max(0, S(s2)) * H * 0.12 : Math.abs(S(2 * s2)) * H * 0.02 * w;
      P.pitch = fast ? 0.1 * S(s2) : 0;
      if (P.neck) P.neck = [0, c.turn, (fast ? 0.2 : 0) + S(2 * s2) * 0.04];
      if (beh === '사냥' && !fast && P.neck) { P.lift = -H * 0.18; P.neck = [0, c.turn, -0.35]; P.head = [0, 0, 0.25]; }
      if (rig.kind === 'otter') { P.lift = Math.max(0, S(s2)) * H * 0.3; P.pitch = 0.25 * S(s2); }
      if (c.swim) { for (const k of ['FL', 'FR', 'HL', 'HR']) P[k][2] = 0.6 * S(TAU * (ph + (k[0] === 'F' ? 0 : 0.5))); if (P.neck) { P.neck = [0, c.turn, 0.25]; P.head = [0, 0, 0.2]; } }
    } else if (REST.has(beh)) {
      P.lift = -H * 0.72; for (const k of ['FL', 'FR']) P[k] = [0, 0, -1.4, 0.55]; for (const k of ['HL', 'HR']) P[k] = [k === 'HL' ? 0.25 : -0.25, 0, 1.3, 0.55];
      if (P.neck) { P.neck = [0, S(t * 0.35 + h * 20) * 0.5, -0.1]; }
    } else if (FEED.has(beh)) {
      const g = grazeCycle(t, h);
      if (P.neck) { P.neck = [0, (1 - g) * S(t * 0.6 + h * 9) * 0.3, -g * 1.3]; P.head = [0, 0, -0.5 * g + S(t * 9) * 0.04 * g]; } P.pitch = -0.08 * g;
      if (beh === '눈 파헤치기') P.FL[2] = 0.5 + 0.5 * S(t * 9);
    } else if (beh === '사냥') { P.lift = -H * 0.25; if (P.neck) { P.neck = [0, look * 0.2, -0.3]; P.head = [0, 0, 0.3]; } for (const k of ['FL', 'FR', 'HL', 'HR']) P[k][3] = 0.8; }
    else if (P.neck) { P.neck = [0, look * 0.35, 0.15]; P.head = [0, look * 0.12, -0.1]; }
    if (beh === '피난' && P.earL) { P.earL[0] = 0.7; P.earR[0] = -0.7; }
  } else if (rig.kind === 'hop') {
    if (moving) { const s = S(s2); P.lift = Math.max(0, s) * H * 1.4; P.pitch = -0.3 * Math.cos(s2); P.FL[2] = P.FR[2] = 0.7 * Math.cos(s2); P.HL[2] = P.HR[2] = -0.8 * Math.cos(s2 + 0.6); if (P.tail) P.tail = [0, 0, 0.25 * S(s2 - 1.2)]; }
    else if (FEED.has(beh)) { P.neck = [0, 0, -0.4]; P.head = [0, S(t * 2 + h) * 0.2, -0.3 + S(t * 14) * 0.04]; }
    else if (REST.has(beh)) { P.lift = -H * 0.5; for (const k of ['FL', 'FR', 'HL', 'HR']) P[k][3] = 0.5; }
    else if (rig.upright) { P.pitch = 1.25; P.lift = H * 0.2; P.FL = [0, 0, 1.6, 0.7]; P.FR = [0, 0, 1.6, 0.7]; P.HL = [0, 0, -1.2, 1]; P.HR = [0, 0, -1.2, 1]; P.head = [0, look * 0.4, -1.0]; if (P.tail) P.tail = [0, 0, -1.0]; }
    else P.head = [0, look * 0.4, 0.1];
  } else if (rig.kind === 'bird') {
    if (c.fly) {
      const fl = rig.glide ? -0.12 + 0.3 * S(t * 2.4 + h * 9) : -0.2 + 0.9 * S(t * 18 + h * 9);
      P.wingL = [fl, 0, 0]; P.wingR = [-fl, 0, 0]; P.HL = [0, 0, -1.2, 0.5]; P.HR = [0, 0, -1.2, 0.5]; P.roll = c.turn * 0.6; P.neck = [0, 0, -0.5];
    } else {
      P.wingL = [1.45, 0, 0]; P.wingR = [-1.45, 0, 0];
      if (moving) { P.HL[2] = 0.6 * S(s2) * Math.max(0.4, w); P.HR[2] = -0.6 * S(s2) * Math.max(0.4, w); P.neck = [0, c.turn, 0.25 * S(2 * s2)]; P.lift = Math.abs(S(s2)) * H * 0.04; if (c.fast) P.pitch = -0.4; }
      else if (beh === '사냥' || FEED.has(beh)) { const k = pulse(t, 2.6 + h * 2, 0.18, h * 4); P.neck = [0, look * 0.2, -0.9 - k * 0.6]; P.head = [0, 0, 0.5]; P.pitch = -0.15; }
      else if (REST.has(beh)) { P.lift = -H * 0.45; P.neck = [0, 0, 0.6]; P.HL[3] = P.HR[3] = 0.5; }
      else P.neck = [0, look * 0.4, 0.1];
      if (P.tail) P.tail = [0, 0, 0.1 + 0.08 * S(t * 2 + h)];
    }
  } else if (rig.kind === 'fish') {
    const f = moving ? 9 + mv * 4 : 3; P.tail = [0, S(t * f + h * 9) * (moving ? 0.55 : 0.25), 0]; P.pitch = S(t * 0.7 + h * 5) * 0.08;
  } else if (rig.kind === 'lizard') {
    const A = moving ? 0.6 : 0; P.FL[1] = A * S(s2); P.HR[1] = A * S(s2); P.FR[1] = -A * S(s2); P.HL[1] = -A * S(s2);
    P.tail = [0, (moving ? 0.35 : 0.1) * S(s2 + 1) + 0.1 * S(t * 0.4 + h * 5), 0]; P.head = [0, (moving ? -0.2 * S(s2) : look * 0.3), REST.has(beh) ? -0.1 : 0.12];
    if (REST.has(beh)) P.lift = -0.025;
    if (c.swim) { P.FL[1] = P.FR[1] = P.HL[1] = P.HR[1] = -1.2; P.tail = [0, 0.6 * S(t * 6 + h), 0]; }
  } else if (rig.kind === 'frog') {
    if (moving) { const s = Math.max(0, S(s2)); P.lift = s * 0.25; P.pitch = 0.4 * s; P.HL = [0, 0, -1.4 * s, 1 + s]; P.HR = [0, 0, -1.4 * s, 1 + s]; }
    P.breathe = S(t * 7 + h * 9) * 0.006;
  } else if (rig.kind === 'sloth') {
    const k = moving ? 0.5 : 0.1; for (const [n, o] of [['FL', 0], ['HR', 0.1], ['FR', 0.5], ['HL', 0.6]]) P[n][2] = k * S(t * (moving ? 1.2 : 0.3) + TAU * o);
    if (P.neck) { P.neck = [0, look * 0.3, c.hang ? 0.9 : 0.1]; P.head = [0, 0, c.hang ? 0.6 : 0]; }
  }
  return P;
}
