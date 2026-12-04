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
export const DISPLAY_SCALE = { hydropotes: 1.25, capreolus: 1.25, sus: 1.2, sciurus: 2.4 };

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
