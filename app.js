// BIOVERSE app — HOME / LAB / ANALYSIS / LIBRARY
import { PRESETS, SPECIES, VARS, EVENTS, METRICS, N, MAX_DAY, CATALOG_ECO, CATALOG_VARS, CATALOG_EVENTS, LIVE_VAR_NOS, LIVE_EVENT_NOS } from './data.js';
import { createState, tick, metricsOf, cloneState, hashState, dateLabel, MODEL_VERSION, getTerrain, canopyFrac, thetaOf, cellDO, wetCell, keyCell, keyText, ECO2 } from './sim.js';

let mkShared = null, thumbR = null;
let Diorama = null, drawMap = null, mapPick = null, focusView = null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 1) => v == null || isNaN(v) ? '—' : Math.abs(v) >= 10000 ? Math.round(v).toLocaleString('ko-KR') : (+v).toFixed(d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STORE = 'bioverse.v1';

// =================== World model ===================
const App = { worlds: [], cur: null, viewDay: 0, playing: false, speed: 1, tool: 'species', panelOpen: false, sel: null, acc: 0, mode2d: false, noGL: false, picking: null, labCam: null, tour: null, labDiff: null, an: { a: null, b: null, day: 0, metrics: null, focus: null, align: 'abs', seedRuns: null, tab: 'B', map: null }, openSp: null, evType: null };
// 1분 실험 = 프리셋별 대표 실험(분기일·관찰일·바꿀 조건은 data의 rep)
let TOUR_PID = 'forest';
const REP = pid => PRESETS[pid].rep;
const DF = () => REP(TOUR_PID).fork, DO = () => REP(TOUR_PID).obs;
let uid = Date.now() % 100000;
const nid = p => p + (uid++).toString(36);

function makeWorld({ pid, name, seed, parent = null, forkDay = 0, inputs = [], seeds = null, changed = '', demo = null }) {
  const w = { id: nid('w'), name, pid, demo, seeds: seeds || [{ from: 0, seed: seed || 'bv-' + Math.random().toString(36).slice(2, 8) }], parentId: parent ? parent.id : null, forkDay, inputs, changed, created: Date.now(), edited: Date.now(), snaps: new Map(), metrics: [], log: [] };
  if (parent) {
    const base = stateAt(parent, forkDay);
    w.state = cloneState(base);
    for (const [d, s] of parent.snaps) if (d <= forkDay) w.snaps.set(d, s);
    w.metrics = parent.metrics.slice(0, forkDay + 1);
    w.log = parent.log.filter(l => l.day <= forkDay);
    w.snaps.set(forkDay, cloneState(base));
  } else {
    w.state = createState(pid, w.seeds[0].seed);
    w.metrics[0] = metricsOf(w.state); w.snaps.set(0, cloneState(w.state));
  }
  return w;
}
const seedAt = (w, day) => { let s = w.seeds[0].seed; for (const x of w.seeds) if (day >= x.from) s = x.seed; return s; };
function advance(w) {
  const st = w.state; if (st.day >= MAX_DAY) return false;
  tick(st, w.inputs, seedAt(w, st.day + 1));
  w.metrics[st.day] = metricsOf(st);
  for (const n of st.notes) w.log.push({ day: st.day, text: n, kind: n.startsWith('사건') ? 'ev' : /투입/.test(n) ? 'inp' : '' });
  if (st.day % 10 === 0) w.snaps.set(st.day, cloneState(st));
  return true;
}
function simulateTo(w, day) { while (w.state.day < day && advance(w)); }
function stateAt(w, day) {
  day = clamp(day, 0, w.state.day);
  if (day === w.state.day) return w.state;
  const v = w._view;
  if (v && v.day <= day && day - v.day <= 12 && v.ver === w.inputs.length) { while (v.st.day < day) tick(v.st, w.inputs, seedAt(w, v.st.day + 1)); v.day = day; return v.st; }
  let best = 0; for (const d of w.snaps.keys()) if (d <= day && d > best) best = d;
  const st = cloneState(w.snaps.get(best));
  while (st.day < day) tick(st, w.inputs, seedAt(w, st.day + 1));
  w._view = { day, st, ver: w.inputs.length };
  return st;
}
function freshRun(w, day, seedOverride) {
  const st = createState(w.pid, seedOverride || w.seeds[0].seed);
  const ms = [metricsOf(st)];
  while (st.day < day) { tick(st, w.inputs, seedOverride || seedAt(w, st.day + 1)); ms[st.day] = metricsOf(st); }
  return { st, ms };
}
function forkWorld(parent, day, { name, change, newSeed, demo = null }) {
  const inherited = parent.inputs.filter(i => (i.created ?? i.day) <= day).map(i => ({ ...i, inherited: true }));
  const seeds = parent.seeds.filter(s => s.from <= day).map(s => ({ ...s }));
  if (newSeed) seeds.push({ from: day + 1, seed: 'bv-' + Math.random().toString(36).slice(2, 8) });
  const w = makeWorld({ pid: parent.pid, name, parent, forkDay: day, inputs: inherited, seeds, changed: change ? change.label : (newSeed ? '시드 변경' : '변경 없음'), demo });
  if (change) { const inp = { ...change.input, id: nid('i'), day, created: day, own: true }; w.inputs.push(inp); const c = condOf(w, inp); w.log.push({ day, text: `분기 조건: ${c.ba} · ${c.apply}일 차부터 적용`, kind: 'inp' }); }
  App.worlds.push(w); return w;
}
const curW = () => App.worlds.find(w => w.id === App.cur);
const byId = id => App.worlds.find(w => w.id === id);
function rootOf(w) { while (w.parentId && byId(w.parentId)) w = byId(w.parentId); return w; }
function inputLabel(inp) {
  if (inp.kind === 'env') { const V = VARS[inp.key]; return `${V.name} ${inp.value == null ? '자동' : fmt(inp.value, V.step < 1 ? 2 : 0)}${inp.value == null ? '' : ' ' + V.unit.replace(' 기본값', '').replace(' 강도', '')}`; }
  if (inp.kind === 'add') return `${SPECIES[inp.sp].name} ${inp.n}개체 투입`;
  const E = EVENTS[inp.type]; let s = E.name;
  if (inp.type === 'drought') s += ` −${inp.rate}%`; if (inp.type === 'heat') s += ` +${inp.delta}°C`; if (inp.type === 'monsoon') s += ` ${inp.shift}일`;
  if (inp.type === 'logging' || inp.type === 'planting' || inp.type === 'predator') s += ` ${inp.rate}%`; if (inp.type === 'fishing') s += ` ${SPECIES[inp.target].name} ${inp.rate}%`;
  if (inp.type === 'fire' || inp.type === 'flood' || inp.type === 'nutrient') s += ` 강도 ${inp.intensity}`;
  return s + (inp.dur > 1 ? ` · ${inp.start}–${inp.start + inp.dur - 1}일` : ` · ${inp.start}일`);
}
// ---------- 이름·날짜·조건 표기 (모든 화면이 같은 함수를 쓴다) ----------
const NOUN = Object.fromEntries(Object.keys(PRESETS).map(k => [k, PRESETS[k].noun || '세계']));
// 같은 가족(뿌리가 같은 세계들) 안에서 다음 글자: 기준 A → B → C …
function nextLetter(parent) { const root = rootOf(parent); const n = App.worlds.filter(x => rootOf(x) === root && !!x.demo === !!parent.demo).length; return 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.min(n, 25)]; }
const fmtVal = (k, v) => { const V = VARS[k]; if (v == null) return '자동'; const u = unitOf(V); return fmt(v, V.step < 1 ? 2 : 0) + (u === '%' ? '%' : ' ' + u); };
const shortVar = V => V.name.replace(/^(평균|기준|외부) /, '');
// 바꾸기 전 값: 같은 세계의 입력 기록에서 이 입력 직전의 같은 변수 값, 없으면 프리셋 기본값
function envBefore(w, inp) { let v = PRESETS[w.pid].defaults[inp.key]; for (const i of w.inputs) { if (i === inp) break; if (i.kind === 'env' && i.key === inp.key) v = i.value; } return v; }
// 입력 하나 → { short: '강수량 40% 감소', ba: '강수량 100% → 60%', apply: 적용 시작일 }
function condOf(w, inp) {
  if (inp.kind === 'env') {
    const V = VARS[inp.key], b = envBefore(w, inp), a = inp.value, ba = `${shortVar(V)} ${fmtVal(inp.key, b)} → ${fmtVal(inp.key, a)}`;
    let short = ba;
    if (a != null && b != null && a !== b) {
      const u = unitOf(V), d = a - b;
      if (u === '%' && b) short = `${shortVar(V)} ${Math.round(Math.abs(d) / Math.abs(b) * 100)}% ${d > 0 ? '증가' : '감소'}`;
      else if (u === '°C') short = `${shortVar(V)} ${d > 0 ? '+' : '−'}${fmt(Math.abs(d), 1)} °C`;
    }
    return { short, ba, apply: inp.day + 1 };
  }
  if (inp.kind === 'event') return { short: inputLabel(inp), ba: inputLabel(inp), apply: inp.start };
  return { short: inputLabel(inp), ba: inputLabel(inp), apply: inp.day + 1 };
}
// 분기 때 준 조건(이어받은 입력 제외). 예전 저장본도 입력 기록의 own/inherited/day로 확인한다
const forkInputs = w => w.parentId ? w.inputs.filter(i => i.own && !i.inherited && (i.created ?? i.day) === w.forkDay) : [];
// "30일 차 분기 · 31일 차부터 강수량 40% 감소" — 확인할 수 있는 것만 적는다
function forkLine(w, { ba = false } = {}) {
  if (!w.parentId) return '';
  const fi = forkInputs(w);
  if (!fi.length) return `${w.forkDay}일 차 분기 · ${w.changed && w.changed !== '변경 없음' ? w.changed : '조건 그대로'}`;
  const c = condOf(w, fi[0]);
  return `${w.forkDay}일 차 분기 · ${c.apply}일 차부터 ${ba ? c.ba : c.short}${fi.length > 1 ? ` 외 ${fi.length - 1}개` : ''}`;
}

// ---------- persistence (recipe only; 상태는 결정론적으로 재계산) ----------
// 사용자 맥락: 예시 실험 중에는 실험 전 맥락을 저장 대상으로 삼는다
const userCtx = () => App.tour ? App.tour.prev : { cur: App.cur, viewDay: App.viewDay, tool: App.tool, panelOpen: App.panelOpen };
const userWorlds = () => App.worlds.filter(w => !w.demo);
function save(silent) {
  try {
    const data = userWorlds().map(recOf);
    const u = userCtx(); const cw = byId(u.cur); const cur = cw && !cw.demo ? u.cur : data[0] && data[0].id;
    localStorage.setItem(STORE, JSON.stringify({ v: MODEL_VERSION, worlds: data, cur, view: { day: cw && !cw.demo ? u.viewDay : null, tool: u.tool, panel: !!u.panelOpen } }));
    if (!silent) toast('저장했습니다. 이 브라우저에 세계 ' + data.length + '개가 남아 있습니다.');
  } catch (e) { if (!silent) toast('브라우저 저장소를 쓸 수 없어 저장하지 못했습니다. 탭을 닫으면 세계가 사라집니다.'); }
}
let saveT; const autosave = () => { clearTimeout(saveT); saveT = setTimeout(() => save(true), 800); };
function buildWorld(r) {
    const parent = r.parentId ? byId(r.parentId) : null;
    let w;
    if (parent) { w = makeWorld({ pid: r.pid, name: r.name, parent, forkDay: r.forkDay, inputs: r.inputs, seeds: r.seeds, changed: r.changed }); for (const inp of w.inputs) if (inp.own && !inp.inherited && inp.day === r.forkDay) { const c = condOf(w, inp); w.log.push({ day: r.forkDay, text: `분기 조건: ${c.ba} · ${c.apply}일 차부터 적용`, kind: 'inp' }); } }
    else w = makeWorld({ pid: r.pid, name: r.name, seeds: r.seeds, inputs: r.inputs, changed: r.changed });
    w.id = r.id; w.created = r.created; w.edited = r.edited;
    simulateTo(w, r.frontier); return w;
}
const recOf = w => ({ id: w.id, name: w.name, pid: w.pid, seeds: w.seeds, parentId: w.parentId, forkDay: w.forkDay, inputs: w.inputs, changed: w.changed, created: w.created, edited: w.edited, frontier: w.state.day });
// ---------- 공유 링크: 기존 주소(w·a·b·d)는 그대로, 조건 레시피(r)를 덧붙여 다른 기기에서도 같은 세계를 다시 계산한다 ----------
const b64e = o => { const u = new TextEncoder().encode(JSON.stringify(o)); let t = ''; for (const c of u) t += String.fromCharCode(c); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64d = t => { const b = atob(t.replace(/-/g, '+').replace(/_/g, '/')); return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, c => c.charCodeAt(0)))); };
function shareRecipe(ids) {
  const out = [], seen = new Set();
  const add = id => { const w = byId(id); if (!w || w.demo || seen.has(id)) return; if (w.parentId) add(w.parentId); seen.add(id); const r = recOf(w); delete r.created; delete r.edited; out.push(r); };
  ids.forEach(add); return out.length ? b64e(out) : '';
}
const recSig = r => JSON.stringify([r.pid, r.seeds, r.forkDay, (r.inputs || []).map(i => [i.kind, i.type || i.key, i.start ?? i.day, i.value, i.dur, i.cx, i.cy])]);
function importShared(str) {
  let list; try { list = b64d(str); } catch (e) { console.warn('share', e); return {}; }
  if (!Array.isArray(list)) return {};
  const map = {}; let made = 0;
  for (const r0 of list) {
    const r = { ...r0, parentId: r0.parentId ? (map[r0.parentId] || r0.parentId) : null };
    if (r.parentId && !byId(r.parentId)) continue;
    const ex = byId(r0.id);
    if (ex && !ex.demo && recSig(recOf(ex)) === recSig(r)) { map[r0.id] = ex.id; if (ex.state.day < r.frontier) simulateTo(ex, r.frontier); continue; }
    const w = buildWorld(r); if (ex) w.id = nid('w'); w.created = w.edited = Date.now(); App.worlds.push(w); map[r0.id] = w.id; made++;
  }
  if (made) { save(true); setTimeout(() => toast(`공유 링크의 세계 ${made}개를 이 브라우저에 불러왔어요.`), 300); }
  return map;
}
function load() {
  let raw = null; try { raw = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { }
  if (!raw || !raw.worlds || !raw.worlds.length) return false;
  const map = {};
  const ordered = []; const pending = [...raw.worlds];
  while (pending.length) { const k = pending.findIndex(r => !r.parentId || map[r.parentId]); if (k < 0) break; const r = pending.splice(k, 1)[0]; map[r.id] = r; ordered.push(r); }
  for (const r of ordered) {
    App.worlds.push(buildWorld(r));
  }
  if (!App.worlds.length) return false;
  App.cur = raw.cur && byId(raw.cur) ? raw.cur : App.worlds[0].id;
  // 복귀 사용자: 마지막으로 보던 날짜와 도구 (예전 저장본은 날짜가 없으므로 최신 상태로)
  const v = raw.view || {};
  App.viewDay = v.day != null ? clamp(v.day, 0, curW().state.day) : curW().state.day;
  if (v.tool) App.tool = v.tool === 'analysis' ? 'world' : v.tool;
  return true;
}
// 처음 온 사용자: 기준 세계 A 하나를 30일 차까지 진행해 둔다 (바로 재생·분기 가능)
function seedStarter() {
  const A = makeWorld({ pid: 'forest', name: '기준 숲 A', seed: 'bioverse-01' });
  App.worlds.push(A); simulateTo(A, DF());
  App.cur = A.id; App.viewDay = A.state.day;
  return A;
}
// ---------- 1분 실험 전용 예시 세계 (저장하지 않음 · 사용자 세계와 분리) ----------
const demoChange = () => { const r = REP(TOUR_PID); return { label: r.label, input: r.input }; };
function ensureDemoA(day = DO(), fresh = false) {
  if (fresh) App.worlds = App.worlds.filter(w => !w.demo);
  let A = App.worlds.find(w => w.demo === 'A');
  if (A && A.pid !== TOUR_PID) { App.worlds = App.worlds.filter(w => !w.demo); A = null; }
  if (!A) { A = makeWorld({ pid: TOUR_PID, name: `기준 ${NOUN[TOUR_PID]} A`, seed: 'bioverse-01', demo: 'A' }); App.worlds.push(A); }
  simulateTo(A, day); return A;
}
function makeDemoB(A) {
  App.worlds = App.worlds.filter(w => w.demo !== 'B');
  const B = forkWorld(A, DF(), { name: `${REP(TOUR_PID).name} B`, change: demoChange(), demo: 'B' });
  simulateTo(B, DO()); return B;
}
const demoPair = () => { const A = App.worlds.find(w => w.demo === 'A'), B = App.worlds.find(w => w.demo === 'B'); return A && B ? [A, B] : null; };

// =================== Routing ===================
// #home · #lab[?w=세계&d=날짜] · #analysis[?a=&b=&d=] · #guide · #library
const VIEWS = ['home', 'lab', 'analysis', 'guide', 'library'];
let route = 'home';
function parseHash() { const raw = (location.hash || '#home').slice(1); const k = raw.indexOf('?'); return { r: k < 0 ? raw : raw.slice(0, k), q: new URLSearchParams(k < 0 ? '' : raw.slice(k + 1)) }; }
function go() {
  const { r, q } = parseHash();
  const prev = route;
  route = VIEWS.includes(r) ? r : 'home';
  if (route !== 'home') thumbQ.length = 0; // 홈을 떠나면 남은 입체 썸네일 작업을 멈춘다(마지막 작업 뒤 공유 렌더러 해제)
  // 공유 링크에 적힌 세계·화면을 우선 적용 (이 브라우저에 없는 세계는 링크의 레시피로 다시 계산)
  if (q.get('r') && (route === 'lab' || route === 'analysis')) { const need = route === 'lab' ? [q.get('w')] : [q.get('a'), q.get('b')]; if (need.some(id => id && !byId(id))) { const m = importShared(q.get('r')); for (const k of ['w', 'a', 'b']) if (q.get(k) && m[q.get(k)]) q.set(k, m[q.get(k)]); } }
  if (route === 'lab' && q.get('w') && byId(q.get('w'))) {
    if (App.tour) endTour();
    App.cur = q.get('w'); App.viewDay = q.has('d') ? clamp(+q.get('d') || 0, 0, curW().state.day) : curW().state.day;
  }
  if (route === 'analysis' && q.get('a') && q.get('b') && byId(q.get('a')) && byId(q.get('b'))) { App.an.a = q.get('a'); App.an.b = q.get('b'); if (q.has('d')) App.an.day = +q.get('d') || 0; }
  // 비교 화면에서 '실험실로' 돌아오면 비교에 들어가기 전 실험실 상태(세계·날짜·도구·선택·지도 범위)로
  if (route === 'lab' && prev === 'analysis' && !q.get('w')) {
    if (App.tour) endTour();
    else if (App.labReturn && byId(App.labReturn.cur)) { const r = App.labReturn; Object.assign(App, { cur: r.cur, viewDay: r.viewDay, tool: r.tool, panelOpen: r.panelOpen, sel: r.sel, mapView: r.mapView }); }
    App.labReturn = null;
  }
  if (App.tour && !['lab', 'analysis'].includes(route)) endTour();
  $$('.view').forEach(v => v.classList.toggle('on', v.id === route));
  renderNav();
  App.playing = false; updPlay();
  teardownScenes();
  if (prev === 'lab' && route === 'analysis' && !App.tour) App.labReturn = { cur: App.cur, viewDay: App.viewDay, tool: App.tool, panelOpen: App.panelOpen, sel: App.sel, mapView: App.mapView };
  if (route === 'home') renderHome();
  if (route === 'lab') enterLab();
  if (route === 'analysis') enterAnalysis();
  if (route === 'guide') renderGuide();
  if (route === 'library') renderLibrary();
  if (prev !== route) window.scrollTo(0, 0);
}
addEventListener('hashchange', go);
const NAV = [['home', '홈'], ['lab', '실험실'], ['analysis', '세계 비교'], ['guide', '가이드']];
function renderNav() {
  $$('.mainnav').forEach(n => {
    n.innerHTML = NAV.map(([k, l]) => `<a href="#${k}" class="${route === k ? 'on' : ''}" ${route === k ? 'aria-current="page"' : ''}>${l}</a>`).join('');
  });
}
// 현재 화면을 주소에 남겨 새로고침·공유 시 같은 화면으로 (예시 세계는 남기지 않음)
let urlT;
function syncUrl() {
  clearTimeout(urlT); urlT = setTimeout(() => {
    let h = null;
    if (route === 'lab' && curW() && !curW().demo) h = `#lab?w=${App.cur}&d=${App.viewDay}&r=${shareRecipe([App.cur])}`;
    if (route === 'analysis' && App.an.a && App.an.b && byId(App.an.a) && !byId(App.an.a).demo) h = `#analysis?a=${App.an.a}&b=${App.an.b}&d=${App.an.day}&r=${shareRecipe([App.an.a, App.an.b])}`;
    if (h && location.hash !== h) history.replaceState(null, '', h);
  }, 250);
}

// =================== Scenes ===================
const scenes = {}; // key → Diorama
window.__bv = { scenes }; // 개발·검증용 참조(전역 상태 변경 없음)
function saveLabCam() {
  const s = scenes.lab; if (!s) return;
  App.labCam = { p: s.camera.position.toArray(), q: s.camera.quaternion.toArray(), z: s.camera.zoom, t: s.controls ? s.controls.target.toArray() : null, mode: s.camMode };
}
function restoreLabCam(s, c) {
  if (!s || !c) return;
  s.camMode = c.mode === 'follow' ? 'diorama' : c.mode;
  s.camera.position.fromArray(c.p); s.camera.quaternion.fromArray(c.q); s.camera.zoom = c.z; s.camera.updateProjectionMatrix();
  if (s.controls && c.t) { s.controls.target.fromArray(c.t); s.controls.update(); }
}
function teardownScenes() { saveLabCam(); for (const k in scenes) { try { scenes[k].dispose(); } catch (e) { } delete scenes[k]; } }
function mkScene(key, canvas, pid, opts) {
  if (!Diorama || App.noGL) return null;
  try { const s = new Diorama(canvas, pid, opts); scenes[key] = s; return s; } catch (e) { console.warn('WebGL unavailable', e); if (thumbR) { thumbR.release(); thumbR = null; } App.glFail = (App.glFail || 0) + 1; if (App.glFail >= 2) App.noGL = true; return null; }
}
let last = performance.now(), T0 = performance.now(), frameN = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const t = (now - T0) / 1000;
  if (route === 'lab') labLoop(dt, t);
  if (route === 'home') homeLoop(dt, t);
  if (route === 'analysis') for (const k of ['A', 'B']) if (scenes[k]) scenes[k].frame(1, t);
  if ((++frameN) % 3 === 0) for (const [k, sel] of [['hero', '#heroTags'], ['lab', '#labTags'], ['A', '#tagsA'], ['B', '#tagsB']]) {
    const s = scenes[k], box = $(sel); if (!box) continue;
    if (!s || !s.st || (k === 'lab' && App.mode2d) || ((k === 'A' || k === 'B') && App.an.map)) { if (box.innerHTML) box.innerHTML = ''; continue; } // 장면이 없으면 이전 세계의 표지도 지운다
    let an = s.anchors();
    if (k === 'hero') { const hc = $('.hero-copy'), sr = box.getBoundingClientRect(); if (hc) { const r = hc.getBoundingClientRect(), x1 = r.right - sr.left + 60, y1 = r.bottom - sr.top + 24; an = an.filter(a => !(a.x < x1 && a.y < y1)); } } // 브랜드 문구 위에는 장면 표지를 띄우지 않는다
    box.innerHTML = an.map(a => `<span class="ptag${a.sel ? ' sel' : ''}" style="left:${a.x.toFixed(0)}px;top:${a.y.toFixed(0)}px">${esc(a.txt)}</span>`).join('');
  }
  requestAnimationFrame(loop);
}

// =================== HOME ===================
let heroW = null, heroAcc = 0;
const TOUCHY = () => matchMedia('(pointer: coarse), (max-width: 860px)').matches;
// 첫 화면: 산호초 기준 세계를 대표 실험의 분기일(60일 차)부터 보여 준다 (화면용 상태 · 저장하지 않음)
const HERO_PID = 'coral';
function heroStart() { const st = createState(HERO_PID, 'hero-01'); while (st.day < 60) tick(st, [], 'hero-01'); return st; }
// 대표 실험 버튼 문구: 실제로 바꾸는 조건을 동사로
const REP_CTA = { forest: '비를 40% 줄여보기', wetland: '상류 유입수를 60% 줄여보기', lake: '인 유입을 2.5배로 늘려보기', rainforest: '범람을 1.6배 높여보기', savanna: '건기를 30일 늘려보기', desert: '폭염을 18일로 늘려보기', tundra: '해빙을 14일 앞당겨보기', taiga: '적설을 25일 늘려보기', grassland: '방목을 2.5배로 늘려보기', alpine: '기온을 3 °C 올려보기', coral: '열파를 30일로 늘려보기', island: '연결 통로를 막아보기' };
const repCta = pid => REP_CTA[pid] || PRESETS[pid].rep.label;
// 자유 실험: 같은 생태계의 손대지 않은 빈 세계가 있으면 그걸 다시 열고, 없으면 새로 만든다
function openFree(pid, tool) {
  let w = userWorlds().filter(x => x.pid === pid && !x.parentId && !x.inputs.length && !App.worlds.some(y => y.parentId === x.id)).pop();
  if (!w) { w = makeWorld({ pid, seed: 'bioverse-01', name: `${PRESETS[pid].name} · 세계 ${userWorlds().filter(x => x.pid === pid).length + 1}` }); /* 고정 시드: 같은 실험은 누구에게나 같은 결과(반복 실험은 분기 때 '새 시드') */ App.worlds.push(w); }
  App.cur = w.id; App.viewDay = w.state.day; App.labCam = null; if (tool) { App.tool = tool; App.panelOpen = true; } autosave(); location.hash = '#lab';
}
function renderHome() {
  $('#mver').textContent = MODEL_VERSION;
  const c = $('#heroCanvas');
  heroW = { st: heroStart(), inputs: [] };
  const s = mkScene('hero', c, 'coral', { zoom: 1.12, shiftX: 0.1, maxPolar: 1.2 });
  if (s) { s.setState(heroW.st); if (s.controls) { s.controls.autoRotate = !RM; s.controls.autoRotateSpeed = 0.6; s.controls.enableZoom = false; if (TOUCHY()) { s.controls.enabled = false; c.style.touchAction = 'pan-y'; } } } // 터치 화면: 미리보기는 보기만 하고 스크롤은 페이지로 (지도 조작은 실험실에서)
  else drawFallback(c, heroW.st);
  $('.stage-tag').hidden = !s || TOUCHY(); // 지도 대체 화면·터치 화면에서는 회전 안내를 숨긴다
  heroInfo(); heroCtas();
  // ecosystems
  const g = $('#ecoGrid'); g.innerHTML = '';
  for (const pid of Object.keys(PRESETS)) {
    const P = PRESETS[pid];
    const sps = P.species.map(k => `<span class="chip"><i style="background:${SPECIES[k].color}"></i>${SPECIES[k].name}</span>`).join('');
    const el = document.createElement('article'); el.className = 'eco';
    el.innerHTML = `<div class="thumb"><canvas width="480" height="300"></canvas></div><div class="body"><h3>${P.name}</h3><div class="q">${P.question}</div><div class="row"><button class="btn primary sm" data-rep="${pid}">${repCta(pid)}</button><button class="btn sm" data-new="${pid}">자유 실험</button></div><details><summary>지역 · 생물 ${P.species.length}종 · 실험 설명</summary><div>${P.region} · ${P.terrain}</div><div style="margin-top:6px">${P.blurb}</div><div style="margin-top:6px">${P.theme} · ${P.rep.fork}일 차에 갈라서 ${P.rep.obs}일 차에 비교</div><div class="sps">${sps}</div></details></div>`;
    g.appendChild(el);
    const cv = $('canvas', el); const thumbSt = () => { const st = createState(pid, 'thumb'); for (let k = 0; k < (P.rep.obs || 40); k++) tick(st, [], 'thumb'); return st; }; drawThumbMap(cv, pid, thumbSt); if (!App.noGL && Diorama) thumbQ.push([cv, pid]);
  }
  runThumbQ();
  $$('[data-rep]', g).forEach(b => b.onclick = () => startTour('home', b.dataset.rep));
  $$('[data-new]', g).forEach(b => b.onclick = () => openFree(b.dataset.new));
  $('#ecoMini').hidden = !CATALOG_ECO.some(e => !e.live);
  $('#ecoMini').innerHTML = CATALOG_ECO.filter(e => !e.live).map(e => `<div class="m"><div class="bar" style="background:linear-gradient(90deg,${e.c[0]},${e.c[1]})"></div><b>${e.name}<span>${e.n}종 · 2차</span></b><span class="muted">${e.region} · ${e.topic}</span></div>`).join('');
  renderSaved();
}
// 처음 온 사용자: 1분 실험이 주 버튼 · 돌아온 사용자: 마지막 세계와 날짜로 이어서
function heroCtas() {
  const u = userCtx(), w = byId(u.cur), back = App.returning && w && !w.demo;
  $('#heroCtas').innerHTML = `<button class="btn primary lg" id="ctaTour">산호초 실험 해보기</button><button class="btn lg" id="ctaPick">다른 생태계 고르기</button>`;
  $('#heroNote').innerHTML = back ? `<button class="btn sm ghost" id="ctaResume">이어서 실험하기 · ${esc(w.name)} ${clamp(u.viewDay, 0, w.state.day)}일 차</button>` : '';
  $('#ctaTour').onclick = () => startTour('home', HERO_PID);
  $('#ctaPick').onclick = () => $('#ecoSec').scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
  if ($('#ctaResume')) $('#ctaResume').onclick = () => { location.hash = '#lab'; };
}
const thumbCache = {}, thumbQ = [];
// 입체 썸네일은 한 번에 하나씩(첫 화면을 막지 않게). 만들 수 없으면 지도 썸네일이 그대로 남는다.
function runThumbQ() { if (runThumbQ.busy) return; const next = () => { const j = thumbQ.shift(); if (!j) { runThumbQ.busy = false; if (thumbR) { thumbR.release(); thumbR = null; } return; } runThumbQ.busy = true; try { drawThumb3D(j[0], j[1]); } catch (e) { console.warn('thumb', j[1], e); } setTimeout(next, thumbCache[j[1]] ? 0 : 60); }; runThumbQ.busy = true; setTimeout(next, 400); }
function drawThumb3D(cv, pid) {
  if (!thumbCache[pid]) {
    if (!thumbR) thumbR = mkShared(480, 300);
    const s = new Diorama(thumbR.domElement, pid, { noControls: true, preserve: true, lite: false, zoom: 1.12, renderer: thumbR });
    const st = createState(pid, 'thumb'); const P = PRESETS[pid]; for (let k = 0; k < ((P.rep && P.rep.obs) || 40); k++) tick(st, [], 'thumb');
    s.setState(st); s.frame(1, 0.5);
    thumbCache[pid] = thumbR.domElement.toDataURL('image/png'); s.dispose();
  }
  const img = new Image(); img.onload = () => { const x = cv.getContext('2d'); x.drawImage(img, 0, 0, cv.width, cv.height); }; img.src = thumbCache[pid];
}
const thumbMapCache = {};
function drawThumbMap(cv, pid, mk) { if (!drawMap) return; if (!thumbMapCache[pid]) thumbMapCache[pid] = mk(); const x = cv.getContext('2d'); x.fillStyle = '#151a16'; x.fillRect(0, 0, cv.width, cv.height); const off = document.createElement('canvas'); off.width = cv.width; off.height = cv.width; drawMap(off, thumbMapCache[pid], { labels: false }); x.drawImage(off, 0, (cv.height - cv.width) / 2); }
function drawFallback(cv, st) { if (cv && !cv.getContext('2d')) { const c2 = cv.cloneNode(false); cv.replaceWith(c2); cv = c2; } if (drawMap) { cv.width = cv.clientWidth * 1.5 || 300; cv.height = cv.clientHeight * 1.5 || 200; drawMap(cv, st); } }
function heroInfo() {
  const st = heroW.st, m = metricsOf(st);
  $('#heroInfo').textContent = `${dateLabel(st.day)} (${st.day}일 차) · 수온 ${fmt(st.sst)} °C · 정상 산호 피복 ${fmt(m.healthy)}%`;
}
function homeLoop(dt, t) {
  const s = scenes.hero; if (!heroW) return;
  heroAcc += dt * (RM ? 0 : 1.4);
  if (heroAcc >= 1) { heroAcc = 0; if (heroW.st.day >= 150) heroW.st = heroStart(); tick(heroW.st, [], 'hero-01'); if (s) s.setState(heroW.st); heroInfo(); }
  if (s) s.frame(RM ? 1 : heroAcc, t);
}
function renderSaved() {
  const L = $('#savedList');
  const ws = userWorlds();
  if (!ws.length) { L.innerHTML = '<div class="empty">아직 저장된 세계가 없습니다. 위에서 생태계를 골라 첫 세계를 만드세요.</div>'; return; }
  L.innerHTML = ws.map(w => {
    const m = w.metrics[w.state.day] || {}; const kids = App.worlds.filter(x => x.parentId === w.id).length;
    const par = w.parentId && byId(w.parentId);
    return `<div class="sv"><canvas width="168" height="168" data-th="${w.id}"></canvas><div style="min-width:0"><h4 title="${esc(w.name)}">${esc(w.name)}</h4><div class="muted" style="font-size:12.5px;margin:-2px 0 6px">${par ? `⑂ ${esc(forkLine(w))} · 원본 ${esc(par.name)}` : '원래 세계'}</div><div class="meta"><span>프리셋</span><b>${PRESETS[w.pid].name}</b><span>최신 기록</span><b>${w.state.day}일 차</b><span>생존 종 수</span><b>${m.richness ?? '—'}종</b><span>갈라진 세계</span><b>${kids}개</b><span>최근 편집</span><b>${new Date(w.edited).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' })}</b></div><div class="acts"><button class="btn sm primary" data-open="${w.id}">열기</button><button class="btn sm ghost" data-del="${w.id}">삭제</button></div></div></div>`;
  }).join('');
  $$('canvas[data-th]', L).forEach(c => drawMap && drawMap(c, byId(c.dataset.th).state));
  $$('[data-open]', L).forEach(b => b.onclick = () => { App.cur = b.dataset.open; App.viewDay = curW().state.day; App.labCam = null; location.hash = '#lab'; });
  $$('[data-del]', L).forEach(b => b.onclick = () => confirmDelete(byId(b.dataset.del)));
}
function confirmDelete(w) {
  const kids = []; const walk = x => App.worlds.filter(y => y.parentId === x.id).forEach(y => { kids.push(y); walk(y); }); walk(w);
  modal(`<h2>세계 삭제</h2><p class="note">"${esc(w.name)}"${kids.length ? `와 여기서 갈라진 세계 ${kids.length}개` : ''}를 이 브라우저에서 지웁니다. 되돌릴 수 없습니다.</p><div class="acts"><button class="btn ghost" data-x>취소</button><button class="btn" style="border-color:var(--danger);color:var(--danger)" id="mDel">삭제</button></div>`, root => {
    $('#mDel', root).onclick = () => { const ids = new Set([w.id, ...kids.map(k => k.id)]); App.worlds = App.worlds.filter(x => !ids.has(x.id)); if (ids.has(App.cur)) { App.cur = userWorlds()[0]?.id || null; App.viewDay = curW() ? curW().state.day : 0; } save(true); closeModal(); route === 'home' ? renderSaved() : go(); toast('세계를 삭제했습니다.'); };
  });
}

// =================== LAB ===================
const TOOL_NAMES = { species: '생물', env: '환경', events: '사건', world: '지표', multi: '내 세계', pick: '선택한 대상' };
function enterLab() {
  App.labVisited = true;
  if (!curW()) { if (!userWorlds().length) seedStarter(); else { App.cur = userWorlds()[0].id; App.viewDay = curW().state.day; } }
  const w = curW(); App.viewDay = clamp(App.viewDay, 0, w.state.day); App.picking = null;
  if (App.sel && App.sel.type === 'agent' && !stateAt(w, App.viewDay).agents.some(a => a.id === App.sel.id)) App.sel = null;
  bindLabOnce();
  setPanel(App.panelOpen, true);
  const s = mkScene('lab', $('#labCanvas'), w.pid, {});
  if (s) {
    s.setState(stateAt(w, App.viewDay), w.inputs);
    restoreLabCam(s, App.labCam);
    if (App.sel) s.select(App.sel);
    s.onSelLost = () => { $$('#camSeg button').forEach(x => x.classList.toggle('on', x.dataset.cam === 'diorama')); };
    $$('#camSeg button').forEach(x => x.classList.toggle('on', x.dataset.cam === s.camMode));
  } else { App.mode2d = true; }
  set2D(App.mode2d);
  renderTop(); renderSide(); renderTimeline(); renderLegend(); updView(); renderCoach();
  if (App.tour && App.tour.step === 1) flashWater();
  if (App.pendingForkPop) { App.pendingForkPop = false; setTimeout(() => showForkPop(), 60); }
  if (App.hint === 'timeline') { App.hint = null; const tr = $('#track'); tr.classList.add('hint'); tr.focus({ preventScroll: true }); setTimeout(() => tr.classList.remove('hint'), 3200); toast('날짜 막대를 누르거나 끌면 그날의 숲으로 이동해요. ← → 키로 하루씩 움직일 수 있어요.'); }
}
// 도구 패널: 첫 진입에는 접혀 있고, 도구·생물을 고르면 필요한 만큼만 연다
function setPanel(open, quiet) {
  App.panelOpen = !!open; $('#lab').classList.toggle('panel-open', App.panelOpen);
  $$('#rail button[data-tool]').forEach(x => { const on = App.panelOpen && x.dataset.tool === App.tool; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
  if (!quiet) { renderSide(); requestAnimationFrame(() => { scenes.lab && scenes.lab.resize(); if (App.mode2d) drawLabMap(); }); autosave(); }
}
function openTool(t) { App.tool = t; setPanel(true); }
let labBound = false;
function bindLabOnce() {
  if (labBound) return; labBound = true;
  $$('#rail button[data-tool]').forEach(b => b.onclick = () => { const t = b.dataset.tool; if (App.panelOpen && App.tool === t) setPanel(false); else openTool(t); });
  $('#tPlay').onclick = togglePlay;
  $('#tStepF').onclick = () => step(1); $('#tStepB').onclick = () => step(-1);
  $$('#speedSeg button').forEach(b => b.onclick = () => { App.speed = +b.dataset.s; $$('#speedSeg button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#tDay').onchange = e => setDay(+e.target.value);
  $('#tFork').onclick = e => { e.stopPropagation(); showForkPop(); };
  $('#tLatest').onclick = () => { App.playing = false; setDay(curW().state.day); };
  $('#tCompare').onclick = e => { e.stopPropagation(); openCompare(); };
  $('#tbSave').onclick = () => save(false);
  $$('#camSeg button').forEach(b => b.onclick = () => { const s = scenes.lab; if (!s) return; if ((b.dataset.cam === 'follow') && !(App.sel && App.sel.type === 'agent')) { toast('따라가기는 선택한 동물을 따라갑니다. 먼저 장면에서 동물을 누르세요.'); return; } s.setCamMode(b.dataset.cam); $$('#camSeg button').forEach(x => x.classList.toggle('on', x === b)); });
  $$('#viewSeg button').forEach(b => b.onclick = () => set2D(b.dataset.view === 'map'));
  const tr = $('#track');
  const scrub = e => { const r = tr.getBoundingClientRect(); const d = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * MAX_DAY); setDay(Math.min(d, curW().state.day)); };
  let tdown = null;
  tr.addEventListener('pointerdown', e => { const mk = e.target.closest('.mk[data-day]'); if (mk) { e.stopPropagation(); App.playing = false; updPlay(); hidePops(); setDay(Math.min(+mk.dataset.day, curW().state.day)); tdown = null; return; } if (e.target.closest('#trBranches g, .forkpop')) return; tr.setPointerCapture(e.pointerId); tdown = e.clientX; App.playing = false; updPlay(); hidePops(); scrub(e); tr.onpointermove = scrub; });
  tr.addEventListener('pointerup', e => { tr.onpointermove = null; if (tdown != null && Math.abs(e.clientX - tdown) < 6) showForkPop(); tdown = null; });
  tr.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { step(1); e.preventDefault(); } if (e.key === 'ArrowLeft') { step(-1); e.preventDefault(); } if (e.key === 'Enter') { showForkPop(); e.preventDefault(); } });
  const cv = $('#labCanvas'); let down = null;
  cv.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  cv.addEventListener('pointerup', e => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; const s = scenes.lab; if (!s) return; const hit = s.pick(e.clientX, e.clientY); onPick(hit); });
  // 지도 보기: 휠·버튼으로 확대, 끌어서 이동, 눌러서 동물·격자 선택
  const mp = $('#labMap');
  mapGestures(mp, { get: () => App.mapView, set: v => { App.mapView = v; drawLabMap(); }, tf: () => App.mapTf, tap: (px, py) => { if (App.mapTf && mapPick) onPick(mapPick(App.mapTf, stateAt(curW(), App.viewDay), px, py)); } });
  $$('#mapZoom button').forEach(b => b.onclick = () => { const z = b.dataset.z; if (z === 'fit') { App.mapView = null; drawLabMap(); return; } const tf = App.mapTf, sa = App.sel && App.sel.type === 'agent' && tf ? stateAt(curW(), App.viewDay).agents.find(x => x.id === App.sel.id) : null; // 선택한 개체가 있으면 그 개체를 중심으로 확대해 화면 밖으로 밀려나지 않게
    zoomMap(z === 'in' ? 1 / 1.4 : 1.4, sa ? tf.ox + sa.x * tf.s : mp.width / 2, sa ? tf.oy + sa.y * tf.s : mp.height / 2); });
  if (window.visualViewport) { const vv = visualViewport, fit = () => { const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop); document.documentElement.style.setProperty('--kb', kb > 80 ? kb + 'px' : '0px'); document.documentElement.style.setProperty('--vvh', vv.height + 'px'); }; vv.addEventListener('resize', fit); fit(); }
  addEventListener('resize', () => { for (const k in scenes) scenes[k].resize(); if (route === 'lab' && App.mode2d) drawLabMap(); if (route === 'analysis') setAnDay(App.an.day); });
  document.addEventListener('click', e => { if (!e.target.closest('.forkpop, .cmppop, #tFork, #tCompare, #track')) hidePops(); });
  addEventListener('keydown', e => {
    if (route !== 'lab' || e.target.matches('input,select,textarea') || $('#modalRoot').children.length) return;
    if (e.code === 'Space' && !e.target.matches('button,a,summary')) { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowRight' && e.target === document.body) step(1); if (e.key === 'ArrowLeft' && e.target === document.body) step(-1);
    if (e.key === 'f' || e.key === 'F') showForkPop();
    if (e.key === 'Escape') { hidePops(); App.picking = null; App.sel = null; scenes.lab && scenes.lab.select(null); if (App.tool === 'pick') setPanel(false); updView(); renderSide(); }
  });
}
function set2D(on) {
  App.mode2d = !!on || !scenes.lab;
  $$('#viewSeg button').forEach(b => { const v = b.dataset.view === 'map' ? App.mode2d : !App.mode2d; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); if (b.dataset.view === '3d') { b.disabled = !scenes.lab; b.title = scenes.lab ? '' : PRESETS[curW().pid].no3d ? '이 생태계는 지도 보기만 지원해요' : '이 기기에서는 입체 보기를 쓸 수 없어요'; } });
  $('#camSeg').hidden = App.mode2d;
  $('#glNote').hidden = !!scenes.lab;
  $('#labCanvas').hidden = App.mode2d; $('#labMap').hidden = !App.mode2d; $('#mapZoom').hidden = !App.mode2d; if (App.mode2d) drawLabMap();
  renderLegend();
}
function zoomView(v, tf, f, px, py) {
  v = v || { x0: 0, y0: 0, size: N };
  const cx = (px - tf.ox) / tf.s, cy = (py - tf.oy) / tf.s, size = clamp(v.size * f, 6, N), k = size / v.size;
  return size >= N ? null : clampView({ size, x0: cx - (cx - v.x0) * k, y0: cy - (cy - v.y0) * k });
}
function mapGestures(el, o) {
  const pts = new Map(); let g = null;
  const xy = (x, y) => { const r = el.getBoundingClientRect(); return [(x - r.left) * el.width / r.width, (y - r.top) * el.height / r.height]; };
  const begin = moved => { const p = [...pts.values()], v0 = o.get() ? { ...o.get() } : null;
    g = p.length >= 2 ? { pinch: true, d0: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) || 1, v: v0, m: xy((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2), moved: true } : p.length ? { x: p[0][0], y: p[0][1], v: v0, moved } : null; };
  el.addEventListener('pointerdown', e => { try { el.setPointerCapture(e.pointerId); } catch (_) { } pts.set(e.pointerId, [e.clientX, e.clientY]); begin(pts.size > 1); });
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId) || !g) return; pts.set(e.pointerId, [e.clientX, e.clientY]); const tf = o.tf(); if (!tf) return;
    if (g.pinch && pts.size >= 2) { const p = [...pts.values()], d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]); o.set(zoomView(g.v, tf, g.d0 / d, g.m[0], g.m[1])); return; }
    const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.hypot(dx, dy) > 6) g.moved = true;
    const v = g.v; if (!g.moved || !v || v.size >= N) return;
    const k = el.width / el.getBoundingClientRect().width / tf.s; o.set(clampView({ ...v, x0: v.x0 - dx * k, y0: v.y0 - dy * k }));
  });
  const end = e => { if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); const was = g;
    if (pts.size) { begin(true); return; } g = null;
    if (e.type === 'pointerup' && was && !was.moved && !was.pinch && o.tap) o.tap(...xy(e.clientX, e.clientY)); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => { e.preventDefault(); const tf = o.tf(); if (!tf) return; const [px, py] = xy(e.clientX, e.clientY); o.set(zoomView(o.get(), tf, e.deltaY > 0 ? 1.18 : 1 / 1.18, px, py)); }, { passive: false });
}
function clampView(v) { const size = clamp(v.size, 6, N); return { size, x0: clamp(v.x0, 0, N - size), y0: clamp(v.y0, 0, N - size) }; }
function zoomMap(f, px, py) {
  const tf = App.mapTf; if (!tf) return; const v = App.mapView || { x0: 0, y0: 0, size: N };
  const cx = (px - tf.ox) / tf.s, cy = (py - tf.oy) / tf.s, size = clamp(v.size * f, 6, N), k = size / v.size;
  App.mapView = size >= N ? null : clampView({ size, x0: cx - (cx - v.x0) * k, y0: cy - (cy - v.y0) * k }); drawLabMap();
}
function drawLabMap() {
  const c = $('#labMap'); if (!c.clientWidth) return; c.width = c.clientWidth * (devicePixelRatio || 1); c.height = c.clientHeight * (devicePixelRatio || 1);
  if (!drawMap) return; const st = stateAt(curW(), App.viewDay);
  const tf = App.mapTf = drawMap(c, st, { ...(App.labDiff ? { diff: App.labDiff, side: 'A', emph: true } : {}), view: App.mapView, sel: App.sel, events: curW().inputs });
  if (App.sel && App.sel.type === 'cell') { const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 2; x.strokeRect(tf.ox + App.sel.x * tf.s, tf.oy + App.sel.y * tf.s, tf.s, tf.s); }
}
// 물가 강조: 지금 물이 있는 격자를 잠깐 윤곽선으로
function flashWater() {
  const w = curW(), st = stateAt(w, App.viewDay); const k = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) if (keyCell(st, i)) k[i] = 1;
  App.labDiff = k; const s = scenes.lab;
  if (s) { s.setDiff(k, { side: 'A', label: keyText(w.pid).has }); s.emphasizeDiff(3000); }
  if (App.mode2d) drawLabMap();
  clearTimeout(flashWater.t); flashWater.t = setTimeout(() => { App.labDiff = null; if (scenes.lab) scenes.lab.setDiff(null); if (route === 'lab' && App.mode2d) drawLabMap(); }, 3600);
}
function onPick(hit) {
  if (App.picking && hit) { const i = hit.type === 'cell' ? hit.i : null; const x = hit.type === 'cell' ? hit.x : null; if (i != null) { App.picking.cb(x, hit.y); App.picking = null; updView(); } return; }
  App.sel = hit; scenes.lab && scenes.lab.select(hit);
  if (hit && !App.panelOpen) { App.tool = 'pick'; setPanel(true); }
  else if (!hit && App.tool === 'pick') setPanel(false);
  else renderSide();
  if (App.mode2d) drawLabMap();
}
function togglePlay() { if (App.busy) return; App.playing = !App.playing; App.acc = 0; if (App.playing) App.forkNote = null; updPlay(); updView(); }
function updPlay() {
  const b = $('#tPlay'); if (!b) return; b.textContent = App.playing ? '정지' : '재생'; b.setAttribute('aria-label', App.playing ? '정지' : '재생');
  const w = curW(); const tb = $('#tbPlay'); if (!tb) return;
  tb.textContent = App.playing ? (w && App.viewDay < w.state.day ? '기록 재생 중' : '재생 중 · ' + App.speed + '×') : '정지'; tb.className = 'chip hide-m' + (App.playing ? ' on' : '');
}
function step(d) { const w = curW(); if (d > 0 && App.viewDay >= w.state.day) { if (!advance(w)) return; w.edited = Date.now(); autosave(); } setDay(clamp(App.viewDay + d, 0, w.state.day)); }
function setDay(d) {
  const w = curW(); d = clamp(Math.round(d), 0, w.state.day); App.viewDay = d; App.acc = 1;
  const st = stateAt(w, d); checkSel(st); scenes.lab && scenes.lab.setState(st, w.inputs); updView(); renderSideLight();
}
// 날짜가 바뀌어도 같은 개체가 있으면 계속 따라가고, 없으면 선택을 풀고 알린다
function checkSel(st) {
  if (!App.sel || App.sel.type !== 'agent' || st.agents.some(a => a.id === App.sel.id)) return;
  App.sel = null; scenes.lab && scenes.lab.select(null);
  if (App.tool === 'pick') setPanel(false); else renderSide();
  toast('이 날짜에는 선택한 개체를 볼 수 없어요. 선택을 해제했어요.');
}
function labLoop(dt, t) {
  const w = curW(); if (!w) return; const s = scenes.lab;
  if (App.playing) {
    App.acc += dt * App.speed * 1.6;
    if (App.acc >= 1) {
      App.acc = 0;
      const tourEnd = App.tour && App.tour.step === 2 && App.viewDay >= DO();
      if (tourEnd) { App.playing = false; updPlay(); tourStep(3); }
      else if (App.viewDay < w.state.day) App.viewDay++;
      else if (App.viewDay >= MAX_DAY || !advance(w)) { App.playing = false; updPlay(); toast(`기록 한도 ${MAX_DAY}일에 도달했습니다.`); }
      else { App.viewDay = w.state.day; w.edited = Date.now(); autosave(); }
      const st = stateAt(w, App.viewDay); checkSel(st); s && s.setState(st, w.inputs); updView(); renderSideLight();
      if (App.tour && App.tour.step === 2) coachProgress();
    }
  }
  if (s && !App.mode2d) s.frame(App.playing && !RM ? Math.min(1, App.acc) : 1, t);
}
// 이 날짜의 실제 입력·사건 상태(예약 / 오늘 적용 중 / 실제로 일어난 변화 / 남은 영향)를 짧은 줄로
function eventLines(w, st) {
  const d = st.day, out = [], n1 = st.fire ? st.fire.reduce((a, v) => a + (v === 1), 0) : 0, n2 = st.fire ? st.fire.reduce((a, v) => a + (v === 2), 0) : 0;
  for (const e of w.inputs) {
    if (e.kind === 'env' && e.day < d && e.day >= d - 20) { const V = VARS[e.key]; if (V) out.push(['#8AB6CF', `${V.name} ${e.value}${V.unit ? ' ' + V.unit : ''} · ${e.day + 1}일 차부터 적용`]); continue; }
    if (e.kind !== 'event') continue;
    const E = EVENTS[e.type], end = e.start + Math.max(1, e.dur || 1);
    if (d < e.start) { if (e.start - d <= 30) out.push(['#9a948c', `예약 · ${E.name} ${e.start}일 차`]); continue; }
    if (e.type === 'fire') { if (n1) out.push(['#ff8a2a', `산불 연소 중 · 오늘 ${n1}칸 · 탄 자리 ${n2}칸`]); else if (d === e.start) out.push(['#c9b8a8', `발화 · ${n2}칸만 타고 번지지 않음`]); else if (d < end) out.push(['#c9b8a8', `산불 꺼짐${st.w.P > 10 ? ` · 오늘 비 ${fmt(st.w.P)} mm` : ''} · 탄 자리 ${n2}칸`]); else if (n2 && d < end + 60) out.push(['#5a524a', `산불 뒤 · 탄 자리 ${n2}칸`]); continue; }
    if (d >= end) continue;
    const txt = e.type === 'drought' ? `가뭄 진행 · 강수 −${e.rate}% (${e.start}–${end - 1}일 차)` : e.type === 'heat' ? `폭염 +${e.delta} °C 적용 · 오늘 ${fmt(st.w.T)} °C` : e.type === 'monsoon' ? `장마 지연 ${e.shift}일 적용 · 오늘 비 ${fmt(st.w.P)} mm` : e.type === 'flood' ? `범람 · 상류 유입 증가 (${e.start}–${end - 1}일 차)` : e.type === 'nutrient' ? `영양염 유입 (${e.start}–${end - 1}일 차)` : d === e.start ? `${E.name} · 오늘 적용` : '';
    if (txt) out.push([e.type === 'heat' ? '#e0905a' : e.type === 'drought' ? '#c8a070' : '#8AB6CF', txt]);
  }
  return out.slice(0, 3);
}
function updView() {
  const w = curW(), st = stateAt(w, App.viewDay);
  $('#sDay').textContent = App.viewDay; $('#sDate').textContent = dateLabel(App.viewDay);
  const wx = st.w, evl = eventLines(w, st); $('#sWx').innerHTML = `<span>${fmt(wx.T)} °C</span><span style="color:var(--water)">${fmt(wx.P)} mm</span><span>☼ ${fmt(wx.sun)} h</span>` + (evl.length ? `<div class="evl">${evl.map(([c, t]) => `<div><i style="background:${c}"></i>${t}</div>`).join('')}</div>` : '');
  const past = App.viewDay < w.state.day;
  $('#sRO').innerHTML = App.picking ? `<span class="pickhint">지도에서 위치를 누르세요 · Esc 취소</span>` : '';
  const touring = App.tour && App.tour.step <= 3; // 1분 실험 중에는 '지난 날짜' 안내를 숨기고 코치 카드의 버튼이 주 행동
  $('#tlDay').textContent = past && !touring ? `${App.viewDay}일 차 보는 중` : `${App.viewDay}일 차`; $('#tlDate').textContent = dateLabel(App.viewDay) + (past || touring ? '' : ' · 최신');
  $('#tlPast').hidden = !past || touring; $('#tlRecDay').textContent = w.state.day;
  const pb = $('#pastBanner'); pb.hidden = !past || touring || App.playing;
  if (!pb.hidden) pb.textContent = `${App.viewDay}일 차의 ${NOUN[w.pid]}${josa(NOUN[w.pid], '을', '를')} 보고 있어요. 이날부터 조건을 바꾸려면 새 세계를 만들어 주세요.`;
  // 상태별 주 행동 하나: 지난 날짜 → 새 세계 · 비교 상대 있음 → 두 세계 비교 · 그 외 → 재생
  const tgt = compareTarget(w), ready = !!tgt && w.state.day > tgt[1].forkDay;
  const main = touring ? null : past ? 'fork' : ready ? 'compare' : 'play';
  $('#tPlay').classList.toggle('main', main === 'play'); $('#tFork').classList.toggle('main', main === 'fork'); $('#tCompare').classList.toggle('main', main === 'compare');
  $('#tFork').textContent = past ? '이날부터 새 세계 만들기' : '새 세계 만들기';
  $('#tbDay').textContent = `${App.viewDay}일 차${past ? ' · 과거' : ''}`;
  renderForkNote(w);
  $('#tDay').value = App.viewDay; $('#tDay').max = w.state.day;
  $('#tRec').textContent = `기록 ${w.state.day}일 · 스냅샷 ${w.snaps.size}개`;
  const tr = $('#track'); tr.setAttribute('aria-valuenow', App.viewDay); tr.setAttribute('aria-valuetext', `${App.viewDay}일 차, ${dateLabel(App.viewDay)}`);
  $('#trHead').style.left = (App.viewDay / MAX_DAY * 100) + '%'; $('#trRec').style.width = (w.state.day / MAX_DAY * 100) + '%';
  const cb = $('#tCompare'); cb.title = tgt ? `${tgt[0].name} ↔ ${tgt[1].name}` : '비교할 세계가 아직 없어요';
  updPlay();
  if (App.mode2d) drawLabMap();
  syncUrl();
}
function renderTop() {
  const w = curW(), P = PRESETS[w.pid]; $('#tbName').textContent = w.name;
  const par = w.parentId && byId(w.parentId);
  $('#mWorld').innerHTML = `<b>${esc(w.name)}</b>${par ? `<br><span>⑂ ${esc(forkLine(w))}</span>` : ''}`;
  $('#tbInfo').innerHTML = (w.demo ? '<span class="chip ev">1분 실험 · 저장되지 않음</span>' : '') + (par ? `<span class="chip ev" title="원본 ${esc(par.name)}에서 갈라진 세계">⑂ ${esc(forkLine(w))}</span><span class="chip hide-m">원본 · ${esc(par.name)}</span>` : `<span class="chip hide-m">${P.name} · 원래 세계</span>`);
}
// 새 세계를 막 만든 직후: 지금 선택된 세계와 바뀐 조건을 장면 위에 분명히
function renderForkNote(w) {
  const el = $('#forkNote'), n = App.forkNote; if (!el) return;
  if (!n || n.id !== w.id || App.playing) { el.hidden = true; return; }
  const par = byId(w.parentId);
  el.hidden = false;
  el.innerHTML = `<span><b>새 세계 ‘${esc(w.name)}’을(를) 선택했어요</b><br>${esc(forkLine(w, { ba: true }))}${par ? ` · 원래 세계 ‘${esc(par.name)}’은(는) 그대로예요` : ''}</span><button class="btn sm ghost x" aria-label="안내 닫기">닫기</button>`;
  $('.x', el).onclick = () => { App.forkNote = null; el.hidden = true; };
}
function renderTimeline() {
  const w = curW();
  $('#ticks').innerHTML = [0, 30, 60, 90, 120, 150, 180].map(d => `<span style="left:${d / MAX_DAY * 100}%">${d}</span>`).join('');
  const mk = [];
  for (const i of w.inputs) {
    if (i.kind === 'event') mk.push(`<div class="mk" data-day="${i.start}" style="left:${i.start / MAX_DAY * 100}%" title="${esc(inputLabel(i))} · 눌러서 ${i.start}일 차로"></div>`);
    else mk.push(`<div class="mk env" data-day="${i.day}" style="left:${i.day / MAX_DAY * 100}%" title="${esc(inputLabel(i))} · ${i.day}일 입력 · 눌러서 이동"></div>`);
  }
  if (w.parentId) mk.push(`<div class="mk fork" data-day="${w.forkDay}" style="left:${w.forkDay / MAX_DAY * 100}%;border-color:var(--event)" title="이 세계의 분기일 · 눌러서 ${w.forkDay}일 차로"></div><span class="mklabel" style="left:${w.forkDay / MAX_DAY * 100}%">${w.forkDay}일 차 분기</span>`);
  $('#trMarks').innerHTML = mk.join('');
  // 가지: 이 세계에서 갈라진 세계들을 타임라인 아래 차선으로 그린다
  const kids = App.worlds.filter(x => x.parentId === w.id && !!x.demo === !!w.demo).sort((a, b) => a.forkDay - b.forkDay).slice(-4);
  const tr = $('#track'); tr.style.height = (38 + kids.length * 18) + 'px';
  const Wd = tr.clientWidth || 800;
  const X = d => d / MAX_DAY * Wd;
  $('#trBranches').innerHTML = `<svg width="${Wd}" height="${kids.length * 18 + 4}" viewBox="0 0 ${Wd} ${kids.length * 18 + 4}">${kids.map((c, k) => {
    const y = 10 + k * 18, x0 = X(c.forkDay), x1 = X(c.state.day), len = Math.max(1, x1 - x0) + 40, fresh = c.id === App.freshFork;
    const lbl = `${c.forkDay}일 차 분기 · ${c.name}`, tx = Math.max(x0 + 14, x1) + 6, right = tx + lbl.length * 7 > Wd;
    return `<g data-goto="${c.id}" tabindex="0" role="button" aria-label="${esc(c.name)} 세계로 이동" style="cursor:pointer"><path class="${fresh ? 'grow' : ''}" style="--len:${len}" d="M${x0} -16 C ${x0} ${y - 6}, ${x0 + 4} ${y}, ${x0 + 14} ${y} L ${Math.max(x0 + 14, x1)} ${y}" fill="none" stroke="var(--b)" stroke-width="3" stroke-dasharray="${fresh ? len + ' ' + len : '7 4'}" stroke-linecap="round"/><text x="${right ? x0 - 6 : tx}" y="${y + 4}" font-size="11.5" fill="var(--b)" text-anchor="${right ? 'end' : 'start'}">${esc(lbl)}</text><rect x="${x0}" y="${y - 8}" width="${Math.max(20, x1 - x0)}" height="16" fill="transparent"/></g>`;
  }).join('')}</svg>`;
  $$('#trBranches [data-goto]').forEach(g => { g.onclick = e => { e.stopPropagation(); switchWorld(g.dataset.goto); }; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); switchWorld(g.dataset.goto); } }; });
  App.freshFork = null;
  const p = $('#treePanel'); if (!p.hidden) { p.innerHTML = treeSVG(w, true); bindTree(p); }
}
function renderLegend() {
  const w = curW(); if (!w) return; const P = PRESETS[w.pid];
  if (App.mode2d) {
    const E = ECO2[w.pid];
    const L = E ? E.legend : w.pid === 'wetland' ? [['#5a97a0', '물'], ['#6f8a4c', '갈대·부들·줄'], ['#c2a77a', '드러난 바닥']] : w.pid === 'lake' ? [['#5a97a0', '물'], ['#4fae6e', '남조류가 많은 물'], ['#7f9a5a', '연안 땅'], ['#c2a77a', '드러난 바닥']] : null;
    $('#legend').innerHTML = L ? L.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('') : `<span><i style="background:#5a97a0"></i>물</span><span><i style="background:#5b7a3a;border-radius:50%"></i>나무 수관</span><span><i style="background:transparent;border:1.5px dashed #9fb89a"></i>숲 가장자리</span><span><i style="background:#a39a6e"></i>열린 땅</span><span><i style="background:#c2a77a"></i>드러난 바닥</span>`;
    $('#legend').innerHTML += evLegend(w);
    return;
  }
  const items = P.species.filter(k => SPECIES[k].unit === 'agent').map(k => `<span><i style="background:${SPECIES[k].color}"></i>${SPECIES[k].name}</span>`);
  if (w.pid === 'forest') items.push('<span><i style="background:#b59c72"></i>드러난 바닥</span>');
  if (w.pid === 'lake') items.push('<span><i style="background:#3cbf8a"></i>남조류 스컴</span>', '<span><i style="background:#8fd05a"></i>개구리밥</span>');
  if (w.pid === 'wetland') items.push('<span><i style="background:#b9ad6f"></i>갈대</span>', '<span><i style="background:#5f7d3a"></i>부들</span>');
  $('#legend').innerHTML = items.join('') + evLegend(w);
}
// 실제로 일어난 사건만 범례에 추가: 색 외에 테두리·무늬로도 구분된다
function evLegend(w) {
  const ev = (w.inputs || []).filter(e => e.kind === 'event'); if (!ev.length) return '';
  const st = stateAt(w, App.viewDay); const out = [];
  if (ev.some(e => e.type === 'fire')) out.push('<span><i style="background:transparent;border:1.5px dashed #ffb070;transform:rotate(45deg);border-radius:0"></i>발화 지점</span>', '<span><i style="background:#ff7a2a;outline:1.5px solid #3a1505"></i>불타는 칸</span>', '<span><i style="background:repeating-linear-gradient(45deg,#2a2420 0 2px,#6b6058 2px 4px)"></i>불탄 자리</span>');
  if (ev.some(e => e.cx != null && e.type !== 'fire')) out.push('<span><i style="background:transparent;border:1.5px dashed #e8e2d2;border-radius:50%"></i>예정 범위</span>');
  return out.join('');
}

// ---------- 1분 실험 (코치 카드) ----------
function startTour(from, pid) {
  if (pid && PRESETS[pid]) TOUR_PID = pid;
  if (App.tourBusy) return; App.tourBusy = true; setTimeout(() => App.tourBusy = false, 900);
  if (route === 'lab') saveLabCam();
  const prev = App.tour ? App.tour.prev : { cur: App.cur, viewDay: App.viewDay, tool: App.tool, panelOpen: App.panelOpen, sel: App.sel, cam: App.labCam };
  const A = ensureDemoA(DF(), true);
  App.tour = { step: 1, prev, from: from || route };
  App.cur = A.id; App.viewDay = DF(); App.panelOpen = false; App.sel = null; App.labCam = null; App.playing = false; App.mode2d = App.mode2d && true;
  if (route === 'lab') { teardownScenes(); App.labCam = null; enterLab(); } else location.hash = '#lab';
}
function endTour() {
  const t = App.tour; if (!t) return; App.tour = null;
  const p = t.prev; const pw = byId(p.cur);
  App.cur = pw && !pw.demo ? p.cur : (userWorlds()[0] || {}).id || null;
  App.viewDay = pw && !pw.demo ? p.viewDay : (curW() ? curW().state.day : 0);
  App.tool = p.tool || 'species'; App.panelOpen = !!p.panelOpen; App.sel = p.sel || null; App.labCam = p.cam || null; App.playing = false; App.labDiff = null;
}
function exitTour() { const from = App.tour && App.tour.from; endTour(); if (from === 'guide' || from === 'home') location.hash = '#' + from; else if (route === 'lab') { teardownScenes(); enterLab(); } else location.hash = '#lab'; }
function tourStep(n) {
  const t = App.tour; if (!t) return; t.step = n;
  if (n === 2) {
    const A = ensureDemoA(); const B = makeDemoB(A); t.b = B.id;
    App.freshFork = B.id; renderTimeline(); renderCoach();
    // 가지가 자라는 걸 보여 준 뒤, 새 세계로 넘어가 70일 차까지 재생
    setTimeout(() => { if (!App.tour || App.tour.step !== 2 || route !== 'lab') return; App.cur = B.id; App.viewDay = DF(); App.speed = 5; $$('#speedSeg button').forEach(x => x.classList.toggle('on', x.dataset.s === '5')); renderTop(); renderTimeline(); setDay(DF()); App.playing = !RM; if (RM) { setDay(DO()); tourStep(3); return; } updPlay(); renderCoach(); }, RM ? 200 : 1500);
  }
  if (n === 3) { App.speed = 1; $$('#speedSeg button').forEach(x => x.classList.toggle('on', x.dataset.s === '1')); renderCoach(); }
}
function tourCompare() {
  const pr = demoPair(); if (!pr) { startTour(); return; }
  App.an.a = pr[0].id; App.an.b = pr[1].id; App.an.day = DO(); App.an.focus = REP(TOUR_PID).metric; App.an.metrics = null; App.an.seedRuns = null;
  if (App.tour) App.tour.step = 4;
  location.hash = '#analysis';
}
function renderCoach() {
  const el = $('#coach'), t = App.tour;
  if (!t || route !== 'lab') { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false; const w = curW();
  let h = '';
  const P = PRESETS[TOUR_PID], Rp = REP(TOUR_PID), K = keyText(TOUR_PID), Bw = byId(t.b), An = App.worlds.find(x => x.demo === 'A');
  const cond = Bw ? forkLine(Bw, { ba: true }).replace(/^\d+일 차 분기 · /, '') : `${DF() + 1}일 차부터 ${Rp.label}`;
  if (t.step === 1) h = `<div class="ck">1분 실험 · 1/3 · 시작</div><h3>${DF()}일 차 ${P.name} · ${dateLabel(DF())}</h3><p>‘${esc(An ? An.name : w.name)}’의 ${DF()}일 차예요. 윤곽선이 깜빡인 곳이 지금 <b>${K.has}</b>${josa(K.has, '이', '가')} 있는 곳이에요.<br><b>${P.question}</b></p><div class="acts"><button class="btn primary" data-tour="fork">${Rp.label}</button><button class="btn ghost sm" data-tour="flash">${K.has} 다시 보기</button><button class="btn ghost sm" data-tour="exit">나가기</button></div>`;
  if (t.step === 2) { const d = App.viewDay, going = w.demo === 'B'; h = `<div class="ck">1분 실험 · 2/3 · 분기</div><h3>${DF()}일 차에서 ‘${esc(Bw ? Bw.name : Rp.name + ' B')}’가 생겼어요</h3><p>‘${esc(An ? An.name : '')}’는 그대로 두고, B에서만 <b>${esc(cond)}</b>.</p><div class="prog" role="progressbar" aria-valuemin="${DF()}" aria-valuemax="${DO()}" aria-valuenow="${d}"><i style="width:${going ? (d - DF()) / (DO() - DF()) * 100 : 0}%"></i></div><p class="muted" id="coachSt" style="font-size:12.5px;margin:6px 0 0">${going ? `두 세계를 ${DO()}일 차까지 진행하는 중 · ${d}일 차` : '가지가 자라는 중…'}</p><div class="acts"><button class="btn sm" data-tour="skip">${DO()}일 차로 건너뛰기</button><button class="btn ghost sm" data-tour="exit">나가기</button></div>`; }
  if (t.step === 3) h = `<div class="ck">1분 실험 · 3/3 · 비교</div><h3>A와 B 모두 ${DO()}일 차에 도착했어요</h3><p>같은 날짜, 같은 각도에서 어디가 달라졌는지 지도에서 확인해 보세요. 표시: <b>${K.lost}</b> · <b>${K.gained}</b></p><div class="acts"><button class="btn primary" data-tour="compare">두 세계 비교</button><button class="btn ghost sm" data-tour="exit">나가기</button></div>`;
  el.innerHTML = h;
  $$('[data-tour]', el).forEach(b => b.onclick = () => {
    const a = b.dataset.tour;
    if (a === 'fork') { b.disabled = true; tourStep(2); }
    if (a === 'flash') flashWater();
    if (a === 'skip') { App.playing = false; if (curW().demo !== 'B') { App.cur = t.b; renderTop(); renderTimeline(); } setDay(DO()); tourStep(3); }
    if (a === 'compare') tourCompare();
    if (a === 'exit') exitTour();
  });
  const f = $('.btn.primary', el); if (f && el.dataset.step !== String(t.step)) f.focus({ preventScroll: true });
  el.dataset.step = t.step;
}
// 재생 중에는 코치 카드 전체를 다시 그리지 않고 진행 막대만 고친다 (버튼 포커스 유지)
function coachProgress() {
  const el = $('#coach'), t = App.tour, w = curW(); if (!t || el.dataset.step !== '2' || !$('#coachSt', el)) { renderCoach(); return; }
  const d = App.viewDay, going = w.demo === 'B', pr = $('.prog', el);
  pr.setAttribute('aria-valuenow', d); $('i', pr).style.width = (going ? (d - DF()) / (DO() - DF()) * 100 : 0) + '%';
  $('#coachSt', el).textContent = going ? `두 세계를 ${DO()}일 차까지 진행하는 중 · ${d}일 차` : '가지가 자라는 중…';
}

// ---------- side panels ----------
function renderSide() {
  const el = $('#side'), w = curW(); if (!w) return; const st = stateAt(w, App.viewDay);
  if (!App.panelOpen) { el.innerHTML = ''; return; }
  let h = `<div class="sidehead"><b>${TOOL_NAMES[App.tool] || ''}</b><button class="btn sm ghost" data-close aria-label="도구 패널 닫기">닫기 ✕</button></div>`;
  if (w.demo && ['env', 'events', 'multi'].includes(App.tool)) h += `<div class="sec"><div class="notice">1분 실험의 예시 세계에서는 조건을 바꿀 수 없어요. 실험을 마친 뒤 <b>직접 조건 바꿔보기</b>로 내 세계에서 해 보세요.</div></div>`;
  h += selCard(w, st);
  if (App.tool === 'pick' && App.sel) h += `<div class="sec" style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn sm" data-opentool="species">생물 정보</button><button class="btn sm" data-opentool="world">지표</button><button class="btn sm" data-opentool="env">환경 바꾸기</button></div>`;
  if (App.tool === 'world') h += worldPanel(w, st);
  if (App.tool === 'species') h += speciesPanel(w, st);
  if (App.tool === 'env') h += envPanel(w, st);
  if (App.tool === 'events') h += eventsPanel(w, st);
  if (App.tool === 'multi') h += multiPanel(w);
  el.innerHTML = h; bindSide(el, w);
}
function renderSideLight() {
  if (!App.panelOpen) return;
  // 재생 중엔 가벼운 갱신: 선택 카드와 world 타일만
  const side = $('#side'), ae = document.activeElement;
  if (ae && side.contains(ae) && ae.matches('button,input,select,summary,textarea')) return; // 누른 버튼·입력칸의 포커스를 매 틱 빼앗지 않는다
  if (App.tool === 'world' || App.sel) { const y = $('#side').scrollTop; renderSide(); $('#side').scrollTop = y; }
  else if (App.tool === 'events' || App.tool === 'env') { const y = $('#side').scrollTop; const f = document.activeElement && document.activeElement.id; if (!f || !$('#side').contains(document.activeElement)) { renderSide(); $('#side').scrollTop = y; } }
}
function spark(arr, color = 'var(--accent)') {
  const v = arr.filter(x => x != null && !isNaN(x)); if (v.length < 2) return '<svg viewBox="0 0 100 26"></svg>';
  const mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1;
  const pts = arr.map((x, k) => x == null ? null : `${(k / (arr.length - 1) * 100).toFixed(1)},${(24 - (x - mn) / r * 22).toFixed(1)}`).filter(Boolean);
  return `<svg viewBox="0 0 100 26" preserveAspectRatio="none"><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/><circle cx="${pts[pts.length - 1].split(',')[0]}" cy="${pts[pts.length - 1].split(',')[1]}" r="2" fill="${color}"/></svg>`;
}
function selCard(w, st) {
  const s = App.sel; if (!s) return '';
  const T = getTerrain(w.pid);
  if (s.type === 'agent') {
    const a = st.agents.find(z => z.id === s.id);
    if (!a) return `<div class="sec selcard"><h2>선택한 개체</h2><p class="muted" style="margin:4px 0 0">#${s.id} 개체는 이 날짜에 없습니다. 아직 태어나지 않았거나 죽었습니다.</p></div>`;
    const S = SPECIES[a.sp];
    return `<div class="sec selcard"><div class="eyebrow">선택한 개체</div><h2>${S.name} <span class="mono muted" style="font-size:13px">#${a.id}</span></h2>
    <dl class="kv" style="margin-top:8px"><dt>에너지</dt><dd>${fmt(a.e, 2)}</dd></dl><div class="ebar"><i style="width:${a.e * 100}%;background:${a.e < 0.3 ? 'var(--danger)' : 'var(--accent)'}"></i></div>
    <dl class="kv" style="margin-top:8px"><dt>현재 행동</dt><dd style="font-family:var(--f-body)">${a.beh}</dd><dt>나이</dt><dd>${a.age < 25 && a.age < (stateAt(curW(), App.viewDay).day) ? '어린 개체 · ' : ''}${a.age}일</dd><dt>위치(격자)</dt><dd>${a.x | 0}, ${a.y | 0}</dd><dt>이동 기록</dt><dd>최근 ${a.trail.length}일</dd><dt>활동 시간대</dt><dd style="font-family:var(--f-body)">${S.time}</dd><dt>먹이 관계</dt><dd style="font-family:var(--f-body);text-align:right">${S.links}</dd></dl>
    <div style="display:flex;gap:6px;margin-top:10px"><button class="btn sm" data-follow>따라가기</button><button class="btn sm ghost" data-unsel>선택 해제</button></div></div>`;
  }
  const i = s.i, x = i % N, y = (i / N) | 0; let rows = '';
  if (ECO2[w.pid]) rows = ECO2[w.pid].cell(st, i, T).map(([a, b]) => `<dt>${esc(a)}</dt><dd style="font-family:var(--f-body)">${esc(b)}</dd>`).join('');
  else if (w.pid === 'forest') {
    rows = `<dt>표고</dt><dd>${Math.round(420 + T.elev[i] * 95)} m</dd><dt>토양 수분</dt><dd>${fmt(thetaOf(st, i))} vol%</dd><dt>하층 식생</dt><dd>${fmt(st.und[i], 0)} g/m²</dd><dt>수관 피복</dt><dd>${fmt(canopyFrac(st, i) * 100, 0)}%</dd><dt>신갈나무 LAI</dt><dd>${fmt(st.lai.quercus[i] * (st.cov.quercus[i] > 0.02 ? 1 : 0), 2)}</dd><dt>서어나무 LAI</dt><dd>${fmt(st.lai.carpinus[i] * (st.cov.carpinus[i] > 0.02 ? 1 : 0), 2)}</dd><dt>잣나무 LAI</dt><dd>${fmt(st.lai.pinus[i] * (st.cov.pinus[i] > 0.02 ? 1 : 0), 2)}</dd><dt>종자 자원</dt><dd>${fmt(st.seed[i], 1)}</dd><dt>산불 상태</dt><dd style="font-family:var(--f-body)">${['없음', '연소 중', '소실'][st.fire[i]] || '없음'}</dd>`;
  } else if (w.pid === 'wetland') {
    const d = st.L - T.elev[i];
    rows = `<dt>수심</dt><dd>${d > 0 ? fmt(d, 2) + ' m' : '노출(' + fmt(-d, 2) + ' m 위)'}</dd><dt>갈대 피복</dt><dd>${fmt(st.cov.phragmites[i] * 100, 0)}%</dd><dt>부들 피복</dt><dd>${fmt(st.cov.typha[i] * 100, 0)}%</dd><dt>줄 피복</dt><dd>${fmt(st.cov.zizania[i] * 100, 0)}%</dd><dt>곤충 자원</dt><dd>${fmt(st.insect[i], 1)}</dd><dt>소형 어류</dt><dd>${fmt(st.fishB[i], 1)} g/m²</dd>`;
  } else {
    const d = st.L - T.elev[i];
    rows = d > 0 ? `<dt>수심</dt><dd>${fmt(d, 1)} m</dd><dt>국지 용존산소</dt><dd>${fmt(cellDO(st, i), 1)} mg/L</dd><dt>개구리밥 피복</dt><dd>${fmt(st.duck[i] * 100, 0)}%</dd><dt>마름 피복</dt><dd>${fmt(st.trapa[i] * 100, 0)}%</dd><dt>저서 먹이</dt><dd>${fmt(st.benth[i], 1)}</dd>` : `<dt>연안 육지</dt><dd>해발 ${fmt(T.elev[i] - st.L, 1)} m</dd>`;
  }
  return `<div class="sec selcard"><div class="eyebrow">선택한 격자</div><h2>격자 (${x}, ${y})</h2><dl class="kv" style="margin-top:8px">${rows}</dl><div style="display:flex;gap:6px;margin-top:10px"><button class="btn sm ghost" data-unsel>선택 해제</button></div></div>`;
}
function worldPanel(w, st) {
  const P = PRESETS[w.pid], ms = w.metrics.slice(0, App.viewDay + 1), m = ms[App.viewDay] || metricsOf(st);
  const tiles = P.metrics.filter(k => k !== 'precip').slice(0, 8).map(k => {
    const M = METRICS[k]; const arr = ms.map(x => x && x[k]);
    return `<div class="tile"><div class="l">${M.name}</div><div class="v">${fmt(m[k], M.fmt)}<small>${M.unit}</small></div>${spark(arr, M.sp ? SPECIES[k].color : 'var(--accent)')}</div>`;
  }).join('');
  const log = w.log.filter(l => l.day <= App.viewDay).slice(-40).reverse();
  const P2 = w.pid === 'lake' ? `<dt>성층</dt><dd style="font-family:var(--f-body)">${st.strat ? '형성(표층−심층 >3 °C)' : '혼합'}</dd><dt>조류경보</dt><dd style="font-family:var(--f-body)">${alertLevel(m.mcCells)}</dd>` : w.pid === 'wetland' ? `<dt>수위</dt><dd>${fmt(st.L, 2)} m</dd>` : w.pid === 'forest' ? `<dt>표고 자실체</dt><dd>${fmt(st.fruit, 2)}</dd>` : '';
  return `<div class="sec"><div class="eyebrow">${NOUN[w.pid]} 상태</div><h2>${P.name}</h2><p class="muted" style="margin:2px 0 10px;font-size:13px">${P.region} · ${P.terrain}</p>
  <dl class="kv"><dt>날짜</dt><dd>${App.viewDay}일 · ${dateLabel(App.viewDay)}</dd><dt>기온 / 강수</dt><dd>${fmt(st.w.T)} °C / ${fmt(st.w.P)} mm</dd><dt>잠재 증발산</dt><dd>${fmt(st.w.pet)} mm</dd>${P2}<dt>생존 종 수</dt><dd>${m.richness}종</dd><dt>동물 개체</dt><dd>${st.agents.length}</dd></dl></div>
  <div class="sec"><h3>주요 지표 · 0–${App.viewDay}일</h3><div class="tiles">${tiles}</div></div>
  <div class="sec"><h3>사건과 변화 기록</h3>${log.length ? `<ul class="log">${log.map(l => `<li class="${l.kind}" data-day="${l.day}"><span class="d">${l.day}일</span><span>${esc(l.text)}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:0;font-size:13px">아직 기록이 없습니다. 재생하면 출생, 아사, 사건 시작과 종료가 여기에 쌓입니다.</p>'}</div>
  <div class="sec"><h3>복원 검증</h3><p class="muted" style="margin:0 0 8px;font-size:13px">0일부터 연속 실행한 상태와, 가장 가까운 스냅샷에서 입력을 다시 재생해 복원한 상태의 해시를 비교합니다.</p><button class="btn sm" data-verify>${App.viewDay}일 차 검증</button><div id="verifyOut" class="mono" style="font-size:12px;margin-top:8px"></div></div>`;
}
const alertLevel = c => c >= 1e6 ? '조류 대발생' : c >= 1e4 ? '경계' : c >= 1e3 ? '관심' : '해당 없음';
function speciesPanel(w, st) {
  const P = PRESETS[w.pid], cnt = {}; for (const a of st.agents) cnt[a.sp] = (cnt[a.sp] || 0) + 1;
  const m = metricsOf(st);
  const unitVal = k => { const S = SPECIES[k]; if (S.unit === 'agent') return `${cnt[k] || 0}개체`; if (k === 'lentinula') return `자실체 ${fmt(st.fruit, 2)}`; if (k === 'daphnia') return `${fmt(st.D, 1)}/L`; if (k === 'microcystis') return `${fmt(st.Mc * 20000, 0)}/mL`; if (k === 'spirodela') return `${fmt(m.duck, 1)}%`; if (k === 'trapa') return `${fmt(m.trapa, 1)}%`; if (w.pid === 'wetland') return `${fmt(m[{ phragmites: 'reed', typha: 'typha', zizania: 'zizania' }[k]], 1)}%`; const c = st.cov[k]; let s = 0; for (const v of c) s += v; return `피복 ${fmt(s / c.length * 100, 0)}%`; };
  const unitName = { agent: '개체 (위치·행동 추적)', grid: '격자별 피복률·생물량', community: '군집 지표' };
  const cards = P.species.map(k => {
    const S = SPECIES[k], open = App.openSp === k;
    const mdl = S.model ? `<div class="mdl"><span class="tag">모델 설정값 · 보정 전</span>하루 최대 섭취 ${S.model.gain} · 유지 비용 ${S.model.cost} · 이동 반경 ${S.model.speed}격자/일${S.model.birth[0] < 400 ? ` · 번식 창 ${dateLabel(S.model.birth[0] - 121)}–${dateLabel(S.model.birth[1] - 121)}` : ''}</div>` : '';
    return `<div class="spcard"><button data-sp="${k}" aria-expanded="${open}"><span class="dot" style="background:${S.color}"></span><span><span class="nm">${S.name}</span><span class="sci">${S.sci}</span></span><span class="ct">${unitVal(k)}</span></button>${open ? `<div class="det"><div class="src"><span class="tag">실제 생태 정보 · ${P.region.split(' (')[0]}</span>${S.fact}</div><dl><dt>생태 역할</dt><dd>${S.role}</dd><dt>서식 위치</dt><dd>${S.habitat}</dd><dt>먹이</dt><dd>${S.diet}</dd><dt>먹이 연결</dt><dd>${S.links}</dd><dt>활동 시간</dt><dd>${S.time}</dd><dt>번식</dt><dd>${S.reprod}</dd><dt>적합 범위</dt><dd>${S.tol}</dd><dt>표현 단위</dt><dd>${unitName[S.unit]}</dd></dl>${mdl}${S.unit === 'agent' ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><input type="number" id="addN" value="5" min="1" max="40" aria-label="투입 개체 수"><button class="btn sm" data-add="${k}">${App.sel && App.sel.type === 'cell' ? '선택 격자에' : '중앙에'} 투입</button></div>` : ''}</div>` : ''}</div>`;
  }).join('');
  return `<div class="sec"><div class="eyebrow">생물 도감</div><h2>생물 ${P.species.length}종</h2><p style="margin:2px 0 6px;font-size:13px">장면에서 동물이나 땅을 누르면 이름과 현재 상태가 위에 나타나요.</p><p class="muted" style="margin:2px 0 10px;font-size:13px">동물은 개체 단위로, 식생은 격자 피복으로, 균류·플랑크톤은 군집 지표로 계산합니다. 먹이망이 닫히지 않는 관계는 배경 자원층(곤충, 저서동물, 소형 어류)으로 처리합니다.</p><input type="search" id="spq" placeholder="종 이름 또는 학명 검색" style="width:100%;margin-bottom:10px" aria-label="종 검색"><div id="splist">${cards}</div></div>`;
}
// 기준값 대비 변화 설명: 강수량 60% → "기준보다 비 40% 감소"
function changeDesc(pid, k, val) {
  const V = VARS[k], base = PRESETS[pid].defaults[k];
  if (val == null) return '자동';
  if (base == null) return `${fmt(val, V.step < 1 ? 1 : 0)} ${V.unit}`;
  const d = +val - base, r = n => Math.round(Math.abs(n) * 10) / 10;
  if (Math.abs(d) < 1e-9) return '기준값';
  const up = d > 0;
  if (k === 'precip') return `기준보다 비 ${r(d)}% ${up ? '증가' : '감소'}`;
  if (V.unit === '% 기본값') return `기준보다 ${V.name.replace(/^(평균|기준|외부) /, '')} ${r(d)}% ${up ? '증가' : '감소'}`;
  if (V.unit === '% 강도') return `${V.name} ${fmt(val, 0)}% (기준 ${base}%)`;
  if (V.unit === '°C') return `기준보다 ${up ? '+' : '−'}${r(d)} °C`;
  if (k === 'sun') return `기준보다 일조 ${up ? '+' : '−'}${r(d)} h`;
  return `기준 ${base} → ${fmt(val, V.step < 1 ? 2 : 0)} ${V.unit}`;
}
const unitOf = V => V.unit.replace(' 기본값', '').replace(' 강도', '');
const BASIC_VARS = ['tAnn', 'precip', 'sun'];
function envPanel(w, st) {
  // 읽는 순서: 현재 적용값 → 바꿀 값 → 적용일. 적용 상태는 저장된 입력 기록에서 계산한다
  const P = PRESETS[w.pid], past = App.viewDay < w.state.day, applyDay = App.viewDay + 1;
  const row = k => {
    const V = VARS[k]; const cur = st.p[k];
    const isTw = k === 'tw'; const cv = isTw && cur == null ? st.Tw : cur;
    const pend = App.envDraft && App.envDraft[k] !== undefined ? App.envDraft[k] : null;
    const val = pend != null ? pend : cv;
    const curDesc = cur == null ? '' : changeDesc(w.pid, k, cur);
    return `<div class="var"><div class="h"><b>${V.name}</b><span class="no">${unitOf(V)}</span></div>
    <div class="cur"><span>현재 적용값 <b class="mono">${isTw && cur == null ? '자동(기온 추종) ' + fmt(cv) + ' ' + unitOf(V) : fmtVal(k, cv)}</b>${curDesc && curDesc !== '기준값' ? ' · ' + curDesc : ' · 기준값'}</span></div>
    <div class="ctl"><input type="range" min="${V.min}" max="${V.max}" step="${V.step}" value="${val}" data-vr="${k}" aria-label="${V.name} 바꿀 값 (${unitOf(V)})" ${w.demo ? 'disabled' : ''}><span class="numu"><input type="number" min="${V.min}" max="${V.max}" step="${V.step}" value="${(+val).toFixed(V.step < 1 ? (V.step < 0.1 ? 2 : 1) : 0)}" data-vn="${k}" aria-label="${V.name} 바꿀 값" inputmode="decimal" ${w.demo ? 'disabled' : ''}><small>${unitOf(V)}</small></span></div>
    ${pend != null ? `<div class="pend">${fmtVal(k, cv)} → <b>${fmtVal(k, pend)}</b> · <span class="mono">${applyDay}일 차부터</span> · ${past ? '새 세계에 적용' : `‘${esc(w.name)}’에 적용`}</div>` : ''}
    <div class="muted" style="font-size:12.5px">${V.hint}</div></div>`;
  };
  const BV = P.basic || BASIC_VARS, basic = P.vars.filter(k => BV.includes(k)), adv = P.vars.filter(k => !BV.includes(k));
  const advOpen = App.envDraft && adv.some(k => App.envDraft[k] !== undefined);
  const nPend = App.envDraft ? Object.keys(App.envDraft).length : 0;
  const hist = w.inputs.filter(i => i.kind === 'env');
  const active = {}; for (const i of hist) if (i.day + 1 <= App.viewDay) active[i.key] = i; // 이날 실제로 적용 중인 입력
  const status = i => i.day + 1 > App.viewDay ? '적용 예정' : active[i.key] === i ? '적용 중' : '이후 값으로 바뀜';
  return `<div class="sec"><div class="eyebrow">환경 조건 · ${esc(w.name)}</div><h2>비·기온·햇빛 바꾸기</h2>
  ${past ? `<div class="notice">${App.viewDay}일 차의 ${NOUN[w.pid]}${josa(NOUN[w.pid], '을', '를')} 보고 있어요. 값을 고른 뒤 <b>이날부터 새 세계에서 바꾸기</b>를 누르면 ${App.viewDay}일 차에서 갈라진 새 세계에 들어가고, 원래 세계 ‘${esc(w.name)}’은(는) 그대로예요. <span style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn sm ghost" data-latest>최신 상태로</button></span></div>` : `<p class="muted" style="margin:2px 0 4px;font-size:13px">지금은 최신 기록 <b class="mono">${App.viewDay}일 차</b>예요. 값을 바꾸고 적용하면 <b class="mono">${applyDay}일 차</b>부터 반영돼요.</p>`}
  ${basic.map(row).join('')}
  ${adv.length ? `<details class="adv" ${advOpen ? 'open' : ''}><summary>상세 설정 · ${adv.length}개</summary>${adv.map(row).join('')}</details>` : ''}</div>
  ${hist.length ? `<div class="sec"><h3>변경 기록 · ${App.viewDay}일 차 기준</h3><div class="sched">${hist.map(i => { const c = condOf(w, i), stt = status(i); return `<div class="it"><span>${esc(c.ba)}</span><span class="chip ${stt === '적용 중' ? 'on' : ''}" style="height:22px">${stt === '적용 중' ? '● ' : stt === '적용 예정' ? '○ ' : '– '}${stt}</span><span class="mono muted">${c.apply}일 차부터</span>${i.inherited ? '<small>원래 세계에서 이어받음</small>' : ''}</div>`; }).join('')}</div></div>` : ''}
  ${w.demo ? '' : past ? `<div class="applybar"><span>${nPend ? `변경 ${nPend}개 · ${applyDay}일 차부터` : '값을 먼저 골라 주세요'}<span class="tgt">적용 대상: ${App.viewDay}일 차에서 갈라질 새 세계</span></span><span style="display:flex;gap:6px"><button class="btn sm ghost" data-envreset ${nPend ? '' : 'disabled'}>되돌리기</button><button class="btn sm event" data-envfork ${nPend ? '' : 'disabled'}>이날부터 새 세계에서 바꾸기</button></span></div>`
    : `<div class="applybar"><span>${nPend ? `변경 ${nPend}개 · ${applyDay}일 차부터 적용` : '바꾼 값 없음'}<span class="tgt">적용 대상: ‘${esc(w.name)}’${w.parentId && w.forkDay === App.viewDay ? ' (방금 갈라진 새 세계)' : ''}</span></span><span style="display:flex;gap:6px"><button class="btn sm ghost" data-envreset ${nPend ? '' : 'disabled'}>되돌리기</button><button class="btn sm primary" data-envapply ${nPend ? '' : 'disabled'}>적용</button></span></div>`}`;
}
// 산불 예보: 같은 세계를 앞으로 돌려 본 낙엽층 건조도(결정론적 모델 결과). 젖은 날 발화하면 번지지 않는다는 걸 미리 보여 준다
const fireFc = {};
function fireOutlook(w, d) {
  const key = w.id + '|' + App.viewDay + '|' + w.inputs.length + '|' + d.cx + ',' + d.cy;
  if (!fireFc[key]) {
    const st = cloneState(stateAt(w, App.viewDay)), out = {}, j = d.cy * N + d.cx;
    while (st.day < Math.min(MAX_DAY, App.viewDay + 60)) { tick(st, w.inputs, seedAt(w, st.day + 1)); out[st.day] = [Math.min(1, Math.max(0, 0.65 * Math.min(1, (st.dryD || 0) / 6) + 0.35 * Math.min(1, Math.max(0, (38 - thetaOf(st, j)) / 18)))), st.w.P]; }
    fireFc[key] = out;
  }
  const f = fireFc[key], v = f[d.start]; if (!v) return '';
  const lv = v[1] > 10 ? ['#8AB6CF', `그날 비 ${fmt(v[1])} mm — 불이 붙자마자 꺼져요`] : v[0] >= 0.5 ? ['#e0905a', '연료가 말라 있어 잘 번져요'] : v[0] >= 0.25 ? ['#d8c27a', '보통 — 조금 번질 수 있어요'] : ['#9ab3a0', '연료가 젖어 있어 거의 번지지 않아요'];
  let alt = null; if (v[0] < 0.5 || v[1] > 10) for (let k = d.start + 1; k <= d.start + 40 && f[k]; k++) if (f[k][0] >= 0.5 && f[k][1] <= 10) { alt = k; break; }
  return `<div class="notice" style="margin-top:10px;font-size:12.5px"><b style="color:${lv[0]}">모델 예보 · ${d.start}일 차 낙엽층 건조도 ${Math.round(v[0] * 100)}%</b><br>${lv[1]}${alt ? `<br><button class="btn sm" data-fdry="${alt}" style="margin-top:6px">${alt}일 차(건조도 ${Math.round(f[alt][0] * 100)}%)로 바꾸기</button>` : ''}</div>`;
}
function eventsPanel(w, st) {
  const P = PRESETS[w.pid];
  const t = App.evType && P.events.includes(App.evType) ? App.evType : P.events[0]; App.evType = t;
  const E = EVENTS[t], d = App.evDraft && App.evDraft.type === t ? App.evDraft : (App.evDraft = { type: t, start: App.viewDay + 1, dur: E.dur, intensity: 0.8, rate: t === 'drought' ? 60 : 50, delta: 4, shift: 14, radius: 3, cx: 16, cy: 16, target: 'zacco' });
  d.start = Math.max(d.start, App.viewDay + 1);
  const F = f => ({
    intensity: `<label>강도<div><input type="range" min="0.1" max="1" step="0.05" value="${d.intensity}" data-ef="intensity"><span class="mono">${d.intensity}</span></div></label>`,
    duration: `<label>기간<div><input type="number" min="1" max="90" value="${d.dur}" data-ef="dur"> 일</div></label>`,
    rate: `<label>${t === 'drought' ? '강수 감소율' : '비율'}<div><input type="range" min="5" max="100" step="5" value="${d.rate}" data-ef="rate"><span class="mono">${d.rate}%</span></div></label>`,
    delta: `<label>기온 상승분<div><input type="number" min="1" max="12" step="0.5" value="${d.delta}" data-ef="delta"> °C</div></label>`,
    shift: `<label>지연 일수<div><input type="number" min="1" max="45" value="${d.shift}" data-ef="shift"> 일</div></label>`,
    radius: `<label>반경<div><input type="number" min="1" max="10" value="${d.radius}" data-ef="radius"> 격자</div></label>`,
    target: `<label>대상 어류<div><select data-ef="target">${['zacco', 'carassius'].map(s => `<option value="${s}" ${d.target === s ? 'selected' : ''}>${SPECIES[s].name}</option>`).join('')}</select></div></label>`,
  }[f] || '');
  const evs = w.inputs.filter(i => i.kind === 'event');
  const status = i => App.viewDay < i.start ? '예약됨' : App.viewDay < i.start + i.dur ? '진행 중' : '종료';
  return `<div class="sec"><div class="eyebrow">사건</div><h2>사건 예약</h2>${App.viewDay < w.state.day ? `<div class="notice" style="margin-bottom:10px">${App.viewDay}일 차의 ${NOUN[w.pid]}${josa(NOUN[w.pid], '을', '를')} 보고 있어요. 이날부터 조건을 바꾸려면 새 세계를 만들어 주세요. 예약하면 이 날짜에서 갈라진 새 세계에 들어가요.</div>` : ''}<p class="muted" style="margin:2px 0 10px;font-size:13px">시점·기간·강도를 정해 충격이나 개입을 예약합니다. 실행되면 타임라인에 마커가 남습니다.</p>
  <div class="evlist">${P.events.map(k => `<button data-ev="${k}" class="${k === t ? 'on' : ''}"><span>${EVENTS[k].name}</span><small>#${String(EVENTS[k].no).padStart(2, '0')} ${EVENTS[k].cat}</small></button>`).join('')}</div>
  <p style="font-size:13px;margin:12px 0 0">${E.desc}</p>${t === 'fire' && w.pid === 'forest' ? fireOutlook(w, d) : ''}
  <div class="form"><label>시작일<div><input type="number" min="${App.viewDay + 1}" max="${MAX_DAY}" value="${d.start}" data-ef="start"> 일 차 <span class="muted">(${dateLabel(d.start)})</span></div></label>${E.fields.map(F).join('')}
  ${E.spatial ? `<label>위치<div><span class="mono">(${d.cx}, ${d.cy})</span><button class="btn sm" data-pick>지도에서 선택</button></div></label>` : `<label>대상<div class="muted">생태계 전체</div></label>`}
  <button class="btn event" data-evadd>${App.viewDay < w.state.day ? '분기해서 예약' : '사건 예약'}</button></div></div>
  <div class="sec"><h3>이 세계의 사건</h3>${evs.length ? `<div class="sched">${evs.map(i => `<div class="it"><span>${esc(inputLabel(i))}</span><span class="chip ${status(i) === '진행 중' ? 'ev' : ''}" style="height:22px">${status(i)}</span>${i.inherited ? '<small>원본 세계에서 이어받음</small>' : ''}</div>`).join('')}</div>` : '<p class="muted" style="margin:0;font-size:13px">예약된 사건이 없습니다.</p>'}</div>`;
}
function multiPanel(w) {
  const root = rootOf(w), fam = App.worlds.filter(x => rootOf(x) === root);
  return `<div class="sec"><div class="eyebrow">내 세계</div><h2>분기 트리</h2><p style="margin:2px 0 6px;font-size:13px">새 세계를 만들어도 원래 세계는 그대로 남아 있어요.</p><p class="muted" style="margin:2px 0 8px;font-size:13px">가로축은 날짜입니다. 노드를 누르면 그 세계로 이동합니다.</p><div class="tree">${treeSVG(w, false)}</div></div>
  <div class="sec"><h3>세계 목록 · ${fam.length}개</h3><div class="wl">${fam.map(x => { const p = x.parentId && byId(x.parentId); return `<div class="w ${x.id === w.id ? 'cur' : ''}"><span style="width:10px;height:10px;border-radius:50%;background:${x.parentId ? 'var(--b)' : 'var(--a)'}"></span><div style="min-width:0"><div class="n">${esc(x.name)}</div><small>${p ? `⑂ ${esc(forkLine(x))} · 원본 ${esc(p.name)}` : '원래 세계'} · 최신 기록 ${x.state.day}일 차</small></div><div style="display:flex;gap:4px">${x.id !== w.id ? `<button class="btn sm" data-goto="${x.id}">열기</button>` : '<span class="chip on">현재</span>'}${p ? `<button class="btn sm ghost" data-cmp="${x.id}" title="원본과 비교">비교</button>` : ''}</div></div>`; }).join('')}</div>
  <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><input type="text" id="rename" value="${esc(w.name)}" aria-label="현재 세계 이름" style="flex:1;min-width:0"><button class="btn sm" data-rename>이름 변경</button></div>
  <div style="display:flex;gap:6px;margin-top:8px"><button class="btn sm ghost" data-delw>현재 세계 삭제</button></div></div>`;
}
function treeSVG(w, wide) {
  const root = rootOf(w), fam = []; const walk = (x, depth) => { fam.push({ x, depth }); App.worlds.filter(y => y.parentId === x.id).sort((a, b) => a.forkDay - b.forkDay).forEach(y => walk(y, depth + 1)); }; walk(root, 0);
  const W = wide ? 900 : 300, rowH = 30, H = fam.length * rowH + 26, L = wide ? 150 : 8, R = W - 14;
  const X = d => L + d / MAX_DAY * (R - L);
  const pos = {}; fam.forEach((f, k) => pos[f.x.id] = 16 + k * rowH);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="분기 트리">`;
  for (const d of [0, 30, 60, 90, 120, 150, 180]) s += `<line x1="${X(d)}" x2="${X(d)}" y1="4" y2="${H - 12}" stroke="var(--line)" stroke-width="1"/><text x="${X(d)}" y="${H - 1}" fill="var(--faint)" font-size="10" text-anchor="middle" font-family="IBM Plex Mono">${d}</text>`;
  for (const { x } of fam) {
    const y = pos[x.id], cur = x.id === w.id, col = x.parentId ? 'var(--b)' : 'var(--a)';
    if (x.parentId && pos[x.parentId] != null) s += `<path d="M${X(x.forkDay)} ${pos[x.parentId]} C ${X(x.forkDay) + 10} ${pos[x.parentId]}, ${X(x.forkDay) - 4} ${y}, ${X(x.forkDay) + 8} ${y}" fill="none" stroke="var(--event)" stroke-width="1.5"/>`;
    s += `<line x1="${X(x.parentId ? x.forkDay : 0)}" x2="${X(x.state.day)}" y1="${y}" y2="${y}" stroke="${col}" stroke-width="${cur ? 4 : 2.5}" stroke-linecap="round" ${x.parentId ? 'stroke-dasharray="6 3"' : ''}/>`;
    if (x.parentId) s += `<circle cx="${X(x.forkDay)}" cy="${y}" r="4" fill="var(--event)"/>`;
    s += `<g data-goto="${x.id}" style="cursor:pointer"><rect x="${X(x.state.day) - 3}" y="${y - 7}" width="${wide ? 0 : 0}" height="14" fill="transparent"/><circle cx="${X(x.state.day)}" cy="${y}" r="${cur ? 6 : 4.5}" fill="${cur ? 'var(--text)' : col}" stroke="var(--bg)" stroke-width="2"/></g>`;
    if (wide) s += `<text x="${L - 8}" y="${y + 4}" text-anchor="end" fill="${cur ? 'var(--text)' : 'var(--muted)'}" font-size="12" data-goto="${x.id}" style="cursor:pointer">${esc(x.name.length > 18 ? x.name.slice(0, 17) + '…' : x.name)}</text>`;
    else s += `<text x="${Math.min(X(x.state.day) - 8, W - 10)}" y="${y - 8}" text-anchor="end" fill="${cur ? 'var(--text)' : 'var(--muted)'}" font-size="11" data-goto="${x.id}" style="cursor:pointer">${esc(x.name.length > 22 ? x.name.slice(0, 21) + '…' : x.name)}</text>`;
  }
  return s + '</svg>';
}
function bindTree(el) { $$('[data-goto]', el).forEach(b => b.onclick = () => switchWorld(b.dataset.goto)); }
function switchWorld(id) { App.cur = id; const w = curW(); App.viewDay = Math.min(App.viewDay, w.state.day); App.sel = null; App.envDraft = null; hidePops(); teardownScenes(); enterLab(); autosave(); }
function bindSide(el, w) {
  $$('[data-close]', el).forEach(b => b.onclick = () => { if (App.tool === 'pick') { App.sel = null; scenes.lab && scenes.lab.select(null); } setPanel(false); $('#rail button[data-tool]').focus(); });
  $$('[data-opentool]', el).forEach(b => b.onclick = () => openTool(b.dataset.opentool));
  $$('[data-forkhere]', el).forEach(b => b.onclick = e => { e.stopPropagation(); showForkPop(); });
  $$('[data-latest]', el).forEach(b => b.onclick = () => setDay(w.state.day));
  $$('[data-unsel]', el).forEach(b => b.onclick = () => { App.sel = null; scenes.lab && scenes.lab.select(null); if (App.tool === 'pick') setPanel(false); else renderSide(); if (App.mode2d) drawLabMap(); });
  $$('[data-follow]', el).forEach(b => b.onclick = () => { scenes.lab && scenes.lab.setCamMode('follow'); $$('#camSeg button').forEach(x => x.classList.toggle('on', x.dataset.cam === 'follow')); });
  $$('.log li', el).forEach(li => li.onclick = () => setDay(+li.dataset.day));
  const v = $('[data-verify]', el); if (v) v.onclick = () => {
    const d = App.viewDay; const t0 = performance.now();
    const a = hashState(freshRun(w, d).st); w._view = null; const b = hashState(stateAt(w, d)); const ms = performance.now() - t0;
    const snap = Math.max(...[...w.snaps.keys()].filter(k => k <= d));
    $('#verifyOut').innerHTML = `연속 실행 <b>${a}</b><br>스냅샷 ${snap}일 + 입력 재생 <b>${b}</b><br><span style="color:${a === b ? 'var(--accent)' : 'var(--danger)'}">${a === b ? '✓ 일치' : '✕ 불일치'}</span> · ${ms.toFixed(0)} ms · ${MODEL_VERSION}`;
  };
  // species
  $$('[data-sp]', el).forEach(b => b.onclick = () => { App.openSp = App.openSp === b.dataset.sp ? null : b.dataset.sp; renderSide(); });
  const q = $('#spq', el); if (q) q.oninput = () => { const s = q.value.trim().toLowerCase(); $$('.spcard', el).forEach(c => { const k = $('[data-sp]', c).dataset.sp; c.hidden = s && !(SPECIES[k].name.includes(s) || SPECIES[k].sci.toLowerCase().includes(s)); }); };
  $$('[data-add]', el).forEach(b => b.onclick = () => {
    const n = clamp(+$('#addN', el).value || 5, 1, 40), sp = b.dataset.add;
    const cx = App.sel && App.sel.type === 'cell' ? App.sel.x + 0.5 : N / 2, cy = App.sel && App.sel.type === 'cell' ? App.sel.y + 0.5 : N / 2;
    commitInput({ kind: 'add', sp, n, cx, cy }, `${SPECIES[sp].name} ${n}개체 투입`);
  });
  // env
  const draft = (k, val) => { App.envDraft = App.envDraft || {}; const V = VARS[k]; val = clamp(+val, V.min, V.max); const st = stateAt(w, App.viewDay); if (Math.abs(val - (st.p[k] ?? NaN)) < 1e-9) delete App.envDraft[k]; else App.envDraft[k] = val; const y = el.scrollTop; renderSide(); $('#side').scrollTop = y; };
  $$('[data-vr]', el).forEach(r => { r.oninput = () => { const nEl = $(`[data-vn="${r.dataset.vr}"]`, el); nEl.value = r.value; }; r.onchange = () => draft(r.dataset.vr, r.value); });
  $$('[data-vn]', el).forEach(r => { r.onchange = () => draft(r.dataset.vn, r.value); r.onfocus = () => setTimeout(() => r.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300); });
  // 과거 날짜: 기존 분기 로직으로 새 세계를 만든 뒤, 고른 값은 그대로 들고 가서 확인·적용
  const ef = $('[data-envfork]', el); if (ef) ef.onclick = () => {
    const draftKeep = { ...(App.envDraft || {}) }; if (!Object.keys(draftKeep).length) return; ef.disabled = true;
    const d = App.viewDay, nw = forkWorld(w, d, { name: `조건을 바꾼 ${NOUN[w.pid]} ${nextLetter(w)}`, change: null });
    selectNewWorld(nw, d); App.envDraft = draftKeep; App.tool = 'env'; setPanel(true);
    toast(`‘${nw.name}’을(를) ${d}일 차에서 만들었어요. 고른 값을 확인하고 적용을 누르세요.`);
  };
  const er = $('[data-envreset]', el); if (er) er.onclick = () => { App.envDraft = null; renderSide(); };
  const ea = $('[data-envapply]', el); if (ea) ea.onclick = () => {
    const ent = Object.entries(App.envDraft || {}); if (!ent.length) return;
    if (w.demo) return;
    if (App.viewDay < w.state.day) { const [k, v] = ent[0]; openFork({ kind: 'env', key: k, value: v }); return; }
    for (const [k, v] of ent) commitInput({ kind: 'env', key: k, value: v }, null, true);
    if (w.parentId && w.forkDay === App.viewDay && /^(변경 없음|시드 변경)$/.test(w.changed || '')) { w.changed = ent.map(([k, v]) => envLabel(w.pid, k, v)).join(', '); renderTop(); }
    toast(`${w.inputs.slice(-ent.length).map(i => condOf(w, i).ba).join(', ')} · ${App.viewDay + 1}일 차부터 반영돼요.`);
    App.envDraft = null; renderSide(); renderTimeline();
  };
  // events
  $$('[data-ev]', el).forEach(b => b.onclick = () => { App.evType = b.dataset.ev; App.evDraft = null; renderSide(); });
  $$('[data-fdry]', el).forEach(b => b.onclick = () => { App.evDraft.start = +b.dataset.fdry; renderSide(); });
  $$('[data-ef]', el).forEach(i => i.onchange = () => { const k = i.dataset.ef; App.evDraft[k] = k === 'target' ? i.value : +i.value; const y = el.scrollTop; renderSide(); $('#side').scrollTop = y; });
  $$('input[type=range][data-ef]', el).forEach(i => i.oninput = () => { i.nextElementSibling.textContent = i.value + (i.dataset.ef === 'rate' ? '%' : ''); });
  const pk = $('[data-pick]', el); if (pk) pk.onclick = () => { App.picking = { cb: (x, y) => { App.evDraft.cx = x; App.evDraft.cy = y; renderSide(); toast(`위치 (${x}, ${y})를 선택했습니다.`); } }; updView(); };
  const ad = $('[data-evadd]', el); if (ad) ad.onclick = () => {
    const d = App.evDraft, E = EVENTS[d.type];
    const inp = { kind: 'event', type: d.type, start: clamp(d.start, App.viewDay + 1, MAX_DAY), dur: E.fields.includes('duration') ? d.dur : 1, intensity: d.intensity, rate: d.rate, delta: d.delta, shift: d.shift, radius: d.radius, cx: d.cx, cy: d.cy, target: d.target };
    if (w.demo) { toast('1분 실험의 예시 세계에서는 조건을 바꿀 수 없어요.'); return; }
    if (App.viewDay < w.state.day) { openFork(inp); return; }
    commitInput(inp, `${E.name} 예약 · ${inp.start}일 시작`);
  };
  // multiverse
  bindTree(el);
  $$('[data-cmp]', el).forEach(b => b.onclick = () => { const x = byId(b.dataset.cmp); App.an.a = x.parentId; App.an.b = x.id; App.an.focus = null; App.an.metrics = null; App.an.day = x.state.day > x.forkDay ? Math.min(App.viewDay > x.forkDay ? App.viewDay : x.state.day, x.state.day) : x.forkDay; location.hash = '#analysis'; });
  const rn = $('[data-rename]', el); if (rn) rn.onclick = () => { const v = $('#rename', el).value.trim(); if (v) { w.name = v; w.edited = Date.now(); renderTop(); renderSide(); autosave(); toast('이름을 바꿨습니다.'); } };
  const dw = $('[data-delw]', el); if (dw) dw.onclick = () => confirmDelete(w);
}
function commitInput(inp, msg, quiet) {
  const w = curW(); if (w.demo) { toast('1분 실험의 예시 세계에서는 조건을 바꿀 수 없어요.'); return; } inp.id = nid('i'); inp.day = App.viewDay; inp.created = App.viewDay; inp.own = true;
  w.inputs.push(inp); w._view = null; w.edited = Date.now();
  { const c = condOf(w, inp); w.log.push({ day: App.viewDay, text: `입력: ${c.ba} · ${c.apply}일 차부터 적용`, kind: 'inp' }); }
  autosave(); renderTimeline(); if (!quiet) { toast(msg + ' · 다음 틱부터 반영됩니다.'); renderSide(); }
  if (route === 'lab' && App.viewDay <= w.state.day) { setDay(App.viewDay); renderLegend(); } // 예약 표시(지도 핀·입체 고리·상태 줄)를 바로 갱신
}

// ---------- FORK dialog ----------
function openFork(preset) {
  const w = curW(), P = PRESETS[w.pid], d = App.viewDay;
  if (w.demo) { toast('1분 실험의 예시 세계에서는 새 세계를 만들 수 없어요. 실험을 마치고 ‘직접 조건 바꿔보기’를 눌러 주세요.'); return; }
  hidePops();
  App.playing = false; updPlay();
  const kind = preset ? (preset.kind === 'env' ? 'env' : 'event') : 'env';
  const vk = preset && preset.kind === 'env' ? preset.key : (P.rep && P.rep.input.kind === 'env' ? P.rep.input.key : P.vars[0]);
  const vv = preset && preset.kind === 'env' ? preset.value : (VARS[vk] ? stateAt(w, d).p[vk] : 100);
  modal(`<h2>이날에서 새 세계 만들기</h2><p class="muted" style="margin:0 0 12px">${d}일 차 ${NOUN[w.pid]}의 전체 상태와 그때까지의 조건을 이어받은 새 세계를 만들어요. 원래 세계는 바뀌지 않아요.</p>
  <dl class="kv" style="margin-bottom:12px"><dt>원본 세계</dt><dd style="font-family:var(--f-body)">${esc(w.name)}</dd><dt>분기일</dt><dd>${d}일 차 · ${dateLabel(d)}</dd><dt>조건 적용</dt><dd>${d + 1}일 차부터</dd><dt>이어받는 입력</dt><dd>${w.inputs.filter(i => (i.created ?? i.day) <= d).length}개</dd></dl>
  <div class="form" style="margin-top:0">
    <label>세계 이름<div><input type="text" id="fName" value="${esc(`조건을 바꾼 ${NOUN[w.pid]} ${nextLetter(w)}`)}" style="width:100%"></div></label>
    <label>변경할 조건<div><select id="fKind"><option value="env" ${kind === 'env' ? 'selected' : ''}>환경 변수</option><option value="event" ${kind === 'event' ? 'selected' : ''}>사건</option><option value="none">조건 그대로 (시드만)</option></select></div></label>
    <div id="fBody"></div>
    <label>시드<div><select id="fSeed"><option value="same">원본과 같은 시드 (기본 실험)</option><option value="new">새 시드 (반복 실험)</option></select></div></label>
  </div>
  <p class="note" style="margin-top:12px">바꾼 조건은 <b>${d + 1}일 차부터</b> 새 세계에만 반영돼요.</p>
  <div class="acts"><button class="btn ghost" data-x>취소</button><button class="btn event" id="fGo">세계 만들기</button></div>`, root => {
    const body = $('#fBody', root);
    let evInp = preset && preset.kind === 'event' ? preset : null;
    const draw = () => {
      const k = $('#fKind', root).value;
      if (k === 'env') body.innerHTML = `<label>변수<div><select id="fVar">${P.vars.map(x => `<option value="${x}" ${x === vk ? 'selected' : ''}>#${VARS[x].no} ${VARS[x].name} (${VARS[x].unit})</option>`).join('')}</select></div></label><label>새 값<div><input type="number" id="fVal" value="${vv ?? ''}" step="any"> <span class="muted" id="fCur"></span></div></label>`;
      else if (k === 'event') body.innerHTML = evInp ? `<label>사건<div>${esc(inputLabel(evInp))}</div></label>` : `<label>사건<div><select id="fEv">${P.events.map(x => `<option value="${x}">${EVENTS[x].name}</option>`).join('')}</select></div></label><p class="muted" style="font-size:12.5px;margin:0">기본값으로 분기일 다음 날 시작합니다. 세부 값은 Events 패널에서 조절할 수 있습니다.</p>`;
      else body.innerHTML = '';
      const fv = $('#fVar', root); if (fv) { const upd = () => { const st = stateAt(w, d); const k2 = fv.value; $('#fCur', root).textContent = `현재 적용값 ${fmtVal(k2, st.p[k2])}`; }; fv.onchange = () => { $('#fVal', root).value = stateAt(w, d).p[fv.value] ?? ''; upd(); }; upd(); }
    };
    $('#fKind', root).onchange = draw; draw();
    $('#fGo', root).onclick = e => {
      if (e.currentTarget.disabled) return; e.currentTarget.disabled = true; // 두 번 눌러도 세계는 하나만
      const k = $('#fKind', root).value; let change = null;
      if (k === 'env') { const key = $('#fVar', root).value, V = VARS[key]; const raw = $('#fVal', root).value; const val = raw === '' && key === 'tw' ? null : clamp(+raw, V.min, V.max); change = { label: envLabel(w.pid, key, val), input: { kind: 'env', key, value: val } }; }
      if (k === 'event') { const inp = evInp || (() => { const t = $('#fEv', root).value, E = EVENTS[t]; return { kind: 'event', type: t, start: d + 1, dur: E.dur, intensity: 0.8, rate: t === 'drought' ? 60 : 50, delta: 4, shift: 14, radius: 3, cx: 16, cy: 16, target: 'zacco' }; })(); inp.start = Math.max(inp.start, d + 1); change = { label: inputLabel(inp), input: inp }; }
      const nw = forkWorld(w, d, { name: $('#fName', root).value.trim() || '새 세계', change, newSeed: $('#fSeed', root).value === 'new' });
      closeModal(); selectNewWorld(nw, d);
    };
  });
}

// ---------- 타임라인에서 바로 가지 만들기 ----------
const envLabel = (pid, key, val) => { const V = VARS[key]; if (val == null) return `${V.name} 자동`; const d = changeDesc(pid, key, val); return `${V.name} ${fmt(val, V.step < 1 ? 2 : 0)}${unitOf(V) === '%' ? '%' : ' ' + unitOf(V)}${d && d !== '기준값' && !d.startsWith(V.name) ? ` (${d})` : ''}`; };
const QUICK = { // [버튼 이름, 입력, 새 세계 이름]
  forest: [['비 40% 줄이기', { kind: 'env', key: 'precip', value: 60 }, '비를 줄인 숲'], ['30일 가뭄 −70%', { kind: 'event', type: 'drought', rate: 70, dur: 30 }, '가뭄을 겪은 숲'], ['폭염 +5 °C · 10일', { kind: 'event', type: 'heat', delta: 5, dur: 10 }, '폭염을 겪은 숲'], ['벌목 80% · 계곡', { kind: 'event', type: 'logging', rate: 80, radius: 4, cx: 17, cy: 14, dur: 1 }, '계곡을 벌목한 숲']],
  wetland: [['상류 유량 40%', { kind: 'env', key: 'flow', value: 40 }, '유량을 줄인 습지'], ['30일 가뭄 −70%', { kind: 'event', type: 'drought', rate: 70, dur: 30 }, '가뭄을 겪은 습지'], ['하천 범람', { kind: 'event', type: 'flood', intensity: 0.8, dur: 4 }, '범람한 습지']],
  lake: [['인 유입 250%', { kind: 'env', key: 'pload', value: 250 }, '인이 늘어난 호수'], ['폭염 +5 °C · 14일', { kind: 'event', type: 'heat', delta: 5, dur: 14 }, '폭염을 겪은 호수'], ['피라미 어획 70%', { kind: 'event', type: 'fishing', target: 'zacco', rate: 70, dur: 1 }, '피라미를 어획한 호수']],
};
for (const pid of Object.keys(PRESETS)) if (!QUICK[pid]) { const P = PRESETS[pid], n = P.noun; QUICK[pid] = [[P.rep.label, P.rep.input, P.rep.name]]; if (P.events.includes('heat')) QUICK[pid].push(['폭염 +5 °C · 10일', { kind: 'event', type: 'heat', delta: 5, dur: 10 }, `폭염을 겪은 ${n}`]); if (P.events.includes('drought')) QUICK[pid].push(['30일 가뭄 −70%', { kind: 'event', type: 'drought', rate: 70, dur: 30 }, `가뭄을 겪은 ${n}`]); }
function hidePops() { $$('.forkpop, .cmppop').forEach(p => p.remove()); }
const hideForkPop = hidePops;
function showForkPop() {
  hidePops(); const w = curW(), d = App.viewDay;
  if (w.demo) { toast('1분 실험의 예시 세계에서는 새 세계를 만들 수 없어요. 실험을 마치고 ‘직접 조건 바꿔보기’를 눌러 주세요.'); return; }
  App.playing = false; updPlay();
  const el = document.createElement('div'); el.className = 'forkpop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `${d}일 차에서 새 세계 만들기`); el.style.left = clamp(d / MAX_DAY * 100, 12, 84) + '%';
  el.innerHTML = `<div class="fp-h"><b>${d}일 차 · ${dateLabel(d)}</b>에서 새 세계 만들기<br><span>바꾼 조건은 ${d + 1}일 차부터 새 세계에만 반영돼요</span></div>${QUICK[w.pid].map(([l], k) => `<button data-q="${k}">${l}</button>`).join('')}<button data-q="custom" class="muted">조건 직접 고르기…</button>`;
  $('#track').appendChild(el);
  $$('[data-q]', el).forEach(b => b.onclick = e => { e.stopPropagation(); hidePops(); if (b.dataset.q === 'custom') { openFork(); return; } quickFork(...QUICK[w.pid][+b.dataset.q]); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { hidePops(); $('#tFork').focus(); } });
  $('button', el).focus({ preventScroll: true });
}
function quickFork(label, tmpl, nm) {
  const w = curW(), d = App.viewDay; if (App.busy) return; App.busy = true; setTimeout(() => App.busy = false, 600);
  const inp = tmpl.kind === 'event' ? { intensity: 0.8, rate: 50, delta: 4, shift: 14, radius: 3, cx: 16, cy: 16, target: 'zacco', ...tmpl, start: d + 1 } : { ...tmpl };
  const nw = forkWorld(w, d, { name: `${nm || label} ${nextLetter(w)}`, change: { label: inp.kind === 'env' ? envLabel(w.pid, inp.key, inp.value) : inputLabel(inp), input: inp } });
  selectNewWorld(nw, d);
}
// 분기 직후: 새 세계를 선택하고(원래 세계는 그대로) 무엇이 바뀌었는지 장면 위에 남긴다
function selectNewWorld(nw, d) {
  App.envDraft = null; App.cur = nw.id; App.viewDay = d; App.sel = null; App.freshFork = nw.id; App.forkNote = { id: nw.id }; App.playing = false;
  autosave(); hidePops(); teardownScenes(); enterLab();
  toast(`‘${nw.name}’을(를) 만들고 선택했어요 · ${forkLine(nw)}`);
}
// 비교 대상: 부모가 있으면 부모와, 없으면 가장 최근에 갈라진 세계와
function compareTarget(w) {
  if (!w) return null;
  if (w.parentId && byId(w.parentId)) return [byId(w.parentId), w];
  const kids = App.worlds.filter(x => x.parentId === w.id && !!x.demo === !!w.demo);
  return kids.length ? [w, kids[kids.length - 1]] : null;
}
// =================== ANALYSIS ===================
function openCompare() {
  const w = curW(), t = compareTarget(w);
  if (!t) {
    hidePops();
    const el = document.createElement('div'); el.className = 'cmppop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '비교할 세계가 없어요');
    el.innerHTML = `<b>비교할 세계가 아직 없어요</b><p>같은 날에서 갈라진 두 세계가 있어야 나란히 볼 수 있어요.</p><div class="acts"><button class="btn sm event" data-c="fork">${App.viewDay}일 차에서 새 세계 만들기</button><button class="btn sm" data-c="tour">1분 실험 해보기</button></div>`;
    $('#timeline').appendChild(el);
    $('[data-c=fork]', el).onclick = e => { e.stopPropagation(); hidePops(); showForkPop(); };
    $('[data-c=tour]', el).onclick = () => { hidePops(); startTour('lab', curW().pid); };
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { hidePops(); $('#tCompare').focus(); } });
    $('button', el).focus({ preventScroll: true });
    return;
  }
  if (App.busy) return; App.busy = true; setTimeout(() => App.busy = false, 600);
  // 현재 세계와 그 기준 세계를 현재 날짜에서 비교. 한쪽 기록이 짧으면 같은 조건 그대로 그날까지 이어서 계산한다
  const want = Math.max(App.viewDay, t[1].forkDay + 1), ext = [];
  for (const x of t) if (x.state.day < want && x.state.day < MAX_DAY) { simulateTo(x, Math.min(MAX_DAY, want)); ext.push(x); }
  if (ext.length) { autosave(); App.anNote = `비교하려고 ${ext.map(x => `‘${x.name}’`).join(', ')}을(를) 같은 조건 그대로 ${want}일 차까지 이어서 계산했어요.`; }
  App.an.a = t[0].id; App.an.b = t[1].id; App.an.focus = null; App.an.metrics = null;
  App.an.day = App.viewDay > t[1].forkDay ? App.viewDay : Math.min(Math.min(t[0].state.day, t[1].state.day), t[1].forkDay + 40); App.an.seedRuns = null; location.hash = '#analysis';
}
function enterAnalysis() {
  if (!App.worlds.length) seedStarter();
  let A = byId(App.an.a), B = byId(App.an.b);
  if (!A || !B || A.pid !== B.pid || A.id === B.id) {
    const cw = curW();
    const t = (cw && !cw.demo && compareTarget(cw)) || (() => { const kid = userWorlds().find(x => x.parentId && byId(x.parentId)); return kid ? [byId(kid.parentId), kid] : null; })() || demoPair();
    if (t) { [A, B] = t; App.an.a = A.id; App.an.b = B.id; App.an.focus = null; App.an.metrics = null; } else { A = B = null; }
  }
  if (!A) {
    $('#abar').innerHTML = '';
    $('#abody').innerHTML = `<div class="empty-cmp"><div class="eyebrow">세계 비교</div><h2>비교할 세계가 아직 없어요</h2><p>같은 날에서 갈라진 두 세계가 있어야 같은 날짜·같은 각도로 나란히 볼 수 있어요.</p><div class="acts"><button class="btn primary" id="emTour">1분 실험 시작</button><button class="btn" id="emLab">실험실에서 날짜 고르기</button></div></div>`;
    $('#emTour').onclick = () => startTour('analysis', curW() ? curW().pid : 'forest');
    $('#emLab').onclick = () => { App.pendingForkPop = true; location.hash = '#lab'; };
    return;
  }
  const P = PRESETS[A.pid], fork = forkInfo(A, B);
  App.an.focus = App.an.focus && METRICS[App.an.focus] ? App.an.focus : focusMetric(A.pid, fork.inp);
  if (!App.an.metrics || !App.an.metrics.every(k => METRICS[k])) App.an.metrics = P.chain.map(c => c[0]).filter(k => METRICS[k] && k !== App.an.focus);
  const fam = App.worlds.filter(x => x.pid === A.pid && !!x.demo === !!A.demo);
  const opt = sel => fam.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)} · 최신 ${x.state.day}일 차</option>`).join('');
  $('#abar').innerHTML = `<span class="sel"><b style="background:var(--a)">A</b><select id="aSel" aria-label="기준 세계 A">${opt(A.id)}</select></span><span class="vs">↔</span><span class="sel"><b style="background:var(--b)">B</b><select id="bSel" aria-label="실험 세계 B">${opt(B.id)}</select></span><span style="flex:1"></span><span class="anstatus" id="anStatus" aria-live="polite"></span>`;
  const reAn = () => { App.an.seedRuns = null; App.an.focus = null; App.an.metrics = null; $('#anStatus').textContent = '두 세계를 불러오는 중…'; setTimeout(() => { teardownScenes(); enterAnalysis(); }, 20); };
  $('#aSel').onchange = e => { App.an.a = e.target.value; reAn(); };
  $('#bSel').onchange = e => { App.an.b = e.target.value; reAn(); };
  const common = Math.min(A.state.day, B.state.day);
  if (App.an.day <= fork.day && A.id !== B.id && common > fork.day) App.an.day = Math.min(common, fork.day + 40);
  const req0 = App.an.day; // 요청한 날짜(공통 범위 밖이면 setAnDay가 안내 후 맞춘다)
  const conds = [...fork.own.map(i => condOf(B, i)), ...fork.onlyA.map(i => ({ ba: 'A만: ' + condOf(A, i).ba, apply: condOf(A, i).apply }))];
  const condTxt = conds.length ? conds.map(c => `${c.apply}일 차부터 ${c.ba}`).join(' · ') : (fork.diffs.includes('시드 다름') ? '조건은 같고 우연(시드)만 다름' : '조건 차이 없음');
  const mine = App.tour && App.tour.prev ? byId(App.tour.prev.cur) : null;
  const mineW = A.demo ? (mine && !mine.demo ? mine : byId(userCtx().cur)) : null, mineOk = mineW && !mineW.demo;
  const nextbox = A.demo ? `<div class="nextbox"><div><div class="ck" style="color:var(--accent)">예시 실험 끝 · 다음 단계</div><b>이번엔 ${P.name}에서 조건을 직접 골라 보세요.</b></div><div class="acts"><button class="btn primary" id="tbFree">${P.name}에서 직접 실험하기</button>${mineOk ? `<button class="btn" id="tbMine">내 ${NOUN[mineW.pid]} 실험으로 돌아가기</button>` : ''}<button class="btn sm ghost" id="tbAgain">처음부터 다시</button></div></div>` : '';
  $('#abody').innerHTML = `
  <div class="anhead" aria-label="비교 요약"><span class="tagA">A</span><span class="w">${esc(A.name)}</span><span class="vs muted">↔</span><span class="tagB">B</span><span class="w">${esc(B.name)}</span><span class="c">· <b class="mono" id="anHeadDay"></b> 비교 · ${fork.day}일 차 분기 · ${esc(condTxt)}</span></div>
  <div class="anctl">
    <button class="btn sm" id="anPlay">재생</button>
    <div class="anday"><span class="eyebrow">비교 날짜 · A와 B 같은 날</span><b id="anDayL"></b></div>
    <input type="range" id="anDay" min="0" max="${common}" value="${Math.min(App.an.day, common)}" aria-label="비교 날짜">
    <div class="seg" id="anView" role="group" aria-label="보기 방식"><button data-v="map">지도 보기</button><button data-v="3d">입체 보기</button></div>
    <button class="btn sm tgl" id="anDiff" aria-pressed="${App.an.diff !== false}">차이 표시</button>
    ${A.pid === 'forest' || anFocus(A, B) ? `<label class="chip" style="cursor:pointer" title="두 장면과 지도를 같은 ${anFocus(A, B) ? '사건 위치' : '물가 영역'}·같은 각도로 맞춥니다"><input type="checkbox" id="anShore" ${App.an.shore !== false ? 'checked' : ''} style="margin:0"> ${anFocus(A, B) ? '사건 위치에 맞춤' : '물가에 맞춤'}</label>` : ''}
  </div>
  <div class="anrange notice" id="anRange" hidden></div>
  <p class="ansay" id="anSay" aria-live="polite"></p>
  <div class="abtabs" role="tablist" aria-label="보는 세계"><button role="tab" data-tab="A" id="tabA" aria-controls="scA">A 기준<span class="tn"> · ${esc(A.name)}</span></button><button role="tab" data-tab="B" id="tabB" aria-controls="scB">B 실험<span class="tn"> · ${esc(B.name)}</span></button></div>
  <div class="twin">
    <div class="sc" id="scA" role="tabpanel" aria-labelledby="tabA"><canvas id="cvA" aria-label="${esc(A.name)} 장면"></canvas><canvas id="mA" class="map" hidden aria-label="${esc(A.name)} 지도. 두 손가락으로 확대, 끌어서 이동"></canvas><div class="mapzoom2" data-mz hidden><button class="btn icon" data-az="in" aria-label="두 지도 확대">+</button><button class="btn icon" data-az="out" aria-label="두 지도 축소">−</button><button class="btn sm" data-az="fit">맞춤</button></div><div class="tags" id="tagsA"></div><div class="lab"><b style="color:var(--a)">A</b>${esc(A.name)} · <span class="mono" id="dA"></span></div><div class="sclg"><i class="lg-ol"></i>A의 ${keyText(A.pid).has} 중 B에서 달라진 곳</div></div>
    <div class="sc" id="scB" role="tabpanel" aria-labelledby="tabB"><canvas id="cvB" aria-label="${esc(B.name)} 장면"></canvas><canvas id="mB" class="map" hidden aria-label="${esc(B.name)} 지도. 두 손가락으로 확대, 끌어서 이동"></canvas><div class="mapzoom2" data-mz hidden><button class="btn icon" data-az="in" aria-label="두 지도 확대">+</button><button class="btn icon" data-az="out" aria-label="두 지도 축소">−</button><button class="btn sm" data-az="fit">맞춤</button></div><div class="tags" id="tagsB"></div><div class="lab"><b style="color:var(--b)">B</b>${esc(B.name)} · <span class="mono" id="dB"></span></div><div class="sclg"><i class="lg-ex"></i>${keyText(A.pid).lost} <i class="lg-fl" style="margin-left:6px"></i>${keyText(A.pid).gained}</div></div>
  </div>
  <div class="keynums" id="keyNums"></div>
  <div class="card2"><h3><span>${METRICS[App.an.focus].name} <span class="muted" style="font-size:12px">${METRICS[App.an.focus].unit}</span></span><span class="legendA"><span><svg viewBox="0 0 26 8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--a)" stroke-width="2"/></svg>A ${esc(A.name)}</span><span><svg viewBox="0 0 26 8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--b)" stroke-width="2" stroke-dasharray="5 3"/></svg>B ${esc(B.name)}</span></span></h3>
  <div class="charts" id="focusChart"></div><p class="muted" style="font-size:12.5px;margin:6px 0 0">그래프를 누르면 두 지도와 숫자가 같은 날짜로 함께 이동해요. 세로 점선은 ${fork.day}일 차 분기, 금색 띠는 분기 이후 공통 기록 구간이에요. <span class="seg" role="group" aria-label="그래프 가로축" style="display:inline-flex;vertical-align:middle;margin-left:4px"><button data-al="abs" class="${App.an.align === 'abs' ? 'on' : ''}">날짜</button><button data-al="since" class="${App.an.align === 'since' ? 'on' : ''}">분기 후 경과일</button></span></p></div>
  ${rerunBox(A, B, fork)}
  ${nextbox}
  <details class="more card2"><summary>변화 경로와 결과 설명</summary><p class="sentence" id="sentence" style="margin-top:10px"></p><div class="chain" id="chain"></div><p class="muted" style="font-size:12.5px;margin:10px 0 0" id="scope"></p></details>
  <details class="more card2"><summary>다른 지표 그래프</summary><div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 12px" id="mChips"></div><div class="charts" id="charts"></div></details>
  <details class="more card2" id="logBox"><summary>근거 로그 · 비교 날짜 ±5일</summary><ul class="log" id="anLog" style="margin-top:10px"></ul></details>
  <details class="more card2"><summary>시드 반복 실행</summary><div style="margin-top:10px"><button class="btn sm" id="seedRun">시드 5개로 실행</button><div id="seedOut" class="muted" style="font-size:13px;margin-top:8px">같은 조건을 시드 5개로 다시 계산해 B−A 차이의 중앙값과 범위를 보여줍니다. 한 번의 실행에서 보인 차이가 우연인지 확인할 때 씁니다.</div></div></details>`;
  $$('[data-al]').forEach(b => b.onclick = () => { App.an.align = b.dataset.al; drawCharts(); $$('[data-al]').forEach(x => x.classList.toggle('on', x === b)); });
  if (A.demo) {
    $('#tbFree').onclick = () => { App.labReturn = null; const pid = A.pid; endTour(); openFree(pid, 'env'); };
    if ($('#tbMine')) $('#tbMine').onclick = () => { App.labReturn = null; const id = mineW.id, vd = mine && mine.id === id ? null : clamp(userCtx().viewDay, 0, mineW.state.day); endTour(); App.cur = id; if (vd != null) App.viewDay = vd; location.hash = '#lab'; };
    $('#tbAgain').onclick = () => startTour(App.tour ? App.tour.from : 'guide');
  }
  bindRerun(A, B, fork);
  App.an.zv = App.an.zvKey === A.id + B.id ? App.an.zv : undefined; App.an.zvKey = A.id + B.id; // 세계 쌍이 바뀌면 확대 범위는 기본으로
  for (const k of ['A', 'B']) mapGestures($('#m' + k), { get: () => anView(A), set: v => { App.an.zv = v || 'full'; setAnDay(App.an.day); }, tf: () => App.an.tf });
  $$('[data-az]').forEach(b => b.onclick = () => { const z = b.dataset.az, c = $('#m' + (App.an.tab || 'B')), tf = App.an.tf; if (z === 'fit') { App.an.zv = undefined; setAnDay(App.an.day); return; } if (!tf || !c) return; App.an.zv = zoomView(anView(A), tf, z === 'in' ? 1 / 1.4 : 1.4, c.width / 2, c.height / 2) || 'full'; setAnDay(App.an.day); });
  const back = $('#anBack'); if (back) { const r = App.labReturn && byId(App.labReturn.cur); back.innerHTML = A.demo ? '1분 실험 나가기' : r ? `실험실로 돌아가기<span class="lng"> · ${esc(r.name)} ${App.labReturn.viewDay}일 차</span>` : '실험실로 돌아가기'; back.onclick = A.demo ? (e => { e.preventDefault(); exitTour(); }) : null; }
  const sa = mkScene('A', $('#cvA'), A.pid, { zoom: 1.3 }), sb = sa ? mkScene('B', $('#cvB'), B.pid, { zoom: 1.3 }) : null;
  if (sa && sb) { let lock = false; sa.onCam = () => { if (lock) return; lock = true; sb.copyCamera(sa); lock = false; }; sb.onCam = () => { if (lock) return; lock = true; sa.copyCamera(sb); lock = false; }; }
  App.an.fc = anFocus(A, B);
  const shoreOn = () => (A.pid === 'forest' || !!App.an.fc) && App.an.shore !== false;
  const applyShore = () => { if (sa) { sa.focusShore(shoreOn(), App.an.fc); if (sb) sb.copyCamera(sa); } };
  applyShore();
  if ($('#anShore')) $('#anShore').onchange = e => { App.an.shore = e.target.checked; App.an.zv = undefined; applyShore(); setAnDay(App.an.day); };
  setAnView(App.an.map !== false || !sb);
  $$('#anView button').forEach(b => b.onclick = () => setAnView(b.dataset.v === 'map'));
  setAnTab(App.an.tab || 'B', true);
  $$('.abtabs [role=tab]').forEach(b => { b.onclick = () => setAnTab(b.dataset.tab); b.onkeydown = e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = b.dataset.tab === 'A' ? 'B' : 'A'; setAnTab(n); $(`.abtabs [data-tab=${n}]`).focus(); } }; });
  $('#anDay').oninput = e => setAnDay(+e.target.value);
  // '차이 표시'와 '위치 강조'는 같은 상태 하나를 공유한다
  $('#anDiff').onclick = () => { App.an.diff = App.an.diff === false; if (!App.an.diff) App.an.emphUntil = 0; setAnDay(App.an.day); };
  let anTimer = null; $('#anPlay').onclick = e => { if (anTimer) { clearInterval(anTimer); anTimer = null; e.target.textContent = '재생'; return; } const end = Math.min(A.state.day, B.state.day); if (App.an.day >= end) setAnDay(fork.day); e.target.textContent = '정지'; anTimer = setInterval(() => { if (route !== 'analysis' || App.an.day >= Math.min(A.state.day, B.state.day)) { clearInterval(anTimer); anTimer = null; const b = $('#anPlay'); if (b) b.textContent = '재생'; return; } setAnDay(App.an.day + 1); }, 220); };
  $('#seedRun').onclick = () => runSeeds(A, B);
  if (App.anNote) { $('#anStatus').textContent = App.anNote; App.anNote = null; }
  drawCharts(); setAnDay(req0);
}
function setAnView(map) {
  App.an.map = !!map || !scenes.A;
  $$('#anView button').forEach(b => { const on = (b.dataset.v === 'map') === App.an.map; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); if (b.dataset.v === '3d') { b.disabled = !scenes.A; b.title = scenes.A ? '' : PRESETS[byId(App.an.a).pid].no3d ? '이 생태계는 지도 보기만 지원해요' : '이 기기에서는 입체 보기를 쓸 수 없어요'; } });
  for (const k of ['A', 'B']) { $('#cv' + k).hidden = App.an.map; $('#m' + k).hidden = !App.an.map; const z = $('#sc' + k + ' [data-mz]'); if (z) z.hidden = !App.an.map; }
  if ($('#anDay')) setAnDay(App.an.day);
}
function setAnTab(t, quiet) {
  App.an.tab = t;
  $$('.abtabs [role=tab]').forEach(b => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; b.classList.toggle('on', on); });
  $('#scA').classList.toggle('act', t === 'A'); $('#scB').classList.toggle('act', t === 'B');
  if (!quiet) requestAnimationFrame(() => { for (const k of ['A', 'B']) scenes[k] && scenes[k].resize(); setAnDay(App.an.day); });
}
function forkInfo(A, B) {
  // 공통 조상 시점과 조건 차이
  const anc = x => { const L = [x]; while (x.parentId && byId(x.parentId)) { x = byId(x.parentId); L.push(x); } return L; };
  let day = 0; if (B.parentId === A.id) day = B.forkDay; else if (A.parentId === B.id) day = A.forkDay; else { const la = anc(A), lb = anc(B); const common = la.find(x => lb.includes(x)); day = Math.min(...[A, B].map(z => { let y = z; while (y.parentId && y.parentId !== (common && common.id) && byId(y.parentId)) y = byId(y.parentId); return y === common ? z.state.day : y.forkDay; })); }
  const key = i => JSON.stringify([i.kind, i.key, i.value, i.type, i.start, i.dur, i.rate, i.delta, i.shift, i.intensity, i.sp, i.n, i.day]);
  const ka = new Set(A.inputs.map(key)), kb = new Set(B.inputs.map(key));
  const own = B.inputs.filter(i => !ka.has(key(i)));
  const diffs = [...own.map(i => 'B: ' + inputLabel(i)), ...A.inputs.filter(i => !kb.has(key(i))).map(i => 'A: ' + inputLabel(i))];
  if (seedAt(A, MAX_DAY) !== seedAt(B, MAX_DAY)) diffs.push('시드 다름');
  return { day, diffs, inp: own[0] || null, own, onlyA: A.inputs.filter(i => !kb.has(key(i)) && i.own && !i.inherited) };
}
// "무엇을 바꿨나" 문장: 실제 입력 기록에서 만든다
function changeText(A, B, f) {
  const i = f.inp;
  if (!i) return { title: f.diffs.length ? f.diffs.join(', ') : '조건 차이 없음', sub: `${f.day}일 차에 갈라진 두 세계 · ${f.diffs.includes('시드 다름') ? '우연(시드)만 다름' : '같은 조건'}` };
  let title, sub;
  if (i.kind === 'env') { const c = condOf(B, i); title = c.ba; sub = `${c.apply}일 차부터 적용 · ${f.day}일 차 분기`; }
  else if (i.kind === 'event') { title = EVENTS[i.type].name; sub = `${inputLabel(i).replace(EVENTS[i.type].name, '').replace(/^ /, '')} · ${f.day}일 차 분기`; }
  else { title = inputLabel(i); sub = `${i.day}일 차 · ${f.day}일 차 분기`; }
  if (f.own.length > 1) sub += ` · 바꾼 조건 ${f.own.length}개`;
  return { title, sub };
}
function focusMetric(pid, inp) {
  const P = PRESETS[pid]; const has = k => k && METRICS[k] && (P.metrics.includes(k) || P.chain.some(c => c[0] === k));
  let k = null;
  if (P.rep && inp && inp.kind === 'env' && inp.key === P.rep.input.key) k = P.rep.metric;
  else if (inp && inp.kind === 'env') k = (({ forest: { precip: 'water', conc: 'soil', tAnn: 'soil', sun: 'und', soil0: 'soil', regen: 'und', harvest: 'herb' }, wetland: { precip: 'level', flow: 'level', conc: 'level', tAnn: 'level', sun: 'reed', soil0: 'level', pload: 'reed', regen: 'tadpole', harvest: 'pelophylax' }, lake: { precip: 'tp', flow: 'tp', tAnn: 'tw', tw: 'chl', sun: 'chl', pload: 'chl', regen: 'daphnia', harvest: 'fish' } })[pid] || {})[inp.key];
  else if (inp && inp.kind === 'event') k = (({ forest: { drought: 'water', monsoon: 'water', flood: 'water', heat: 'soil', fire: 'burn', logging: 'und', planting: 'lai' }, wetland: { drought: 'level', monsoon: 'level', flood: 'level', heat: 'level', predator: 'pelophylax', planting: 'reed' }, lake: { drought: 'tp', heat: 'chl', nutrient: 'chl', fishing: 'fish', predator: 'fish', monsoon: 'tp' } })[pid] || {})[inp.type];
  else if (inp && inp.kind === 'add') k = inp.sp;
  return has(k) ? k : P.chain.find(c => c[0] !== 'precip')[0];
}
function setAnDay(d) {
  // 비교 날짜는 하나: 지도·강조·문장·숫자·그래프 커서가 모두 이 값으로 함께 바뀐다
  const A = byId(App.an.a), B = byId(App.an.b); if (!A || !B || !$('#anDay')) return;
  const common = Math.min(A.state.day, B.state.day), req = Math.round(d), f = forkInfo(A, B);
  d = clamp(req, 0, common); App.an.day = d;
  // 공통 기록 범위 밖이면 한쪽만 다른 날짜로 보여 주지 않고, 범위 안 날짜로 맞춘 뒤 알린다
  const R = $('#anRange');
  if (A.state.day !== B.state.day) {
    const short = A.state.day < B.state.day ? A : B, long = short === A ? B : A;
    R.hidden = false;
    R.innerHTML = `<span>${req > common ? `<b>${req}일 차</b>는 ‘${esc(short.name)}’의 기록(최신 ${short.state.day}일 차)보다 뒤라서 <b>${common}일 차</b>로 맞췄어요.` : `두 세계를 같은 날짜로 비교할 수 있는 범위는 <b>0–${common}일 차</b>예요. ‘${esc(long.name)}’은(는) ${long.state.day}일 차까지 있어요.`}</span>${short.state.day < MAX_DAY ? `<button class="btn sm" id="anExt">‘${esc(short.name)}’도 ${long.state.day}일 차까지 계산</button>` : ''}`;
    const ex = $('#anExt'); if (ex) ex.onclick = () => { ex.disabled = true; $('#anStatus').textContent = '계산 중…'; setTimeout(() => { simulateTo(short, long.state.day); if (!short.demo) autosave(); App.an.day = req > common ? req : long.state.day; App.anNote = `‘${short.name}’을(를) 같은 조건 그대로 ${short.state.day}일 차까지 이어서 계산했어요.`; teardownScenes(); enterAnalysis(); }, 20); };
  } else if (req > common) {
    const to = Math.min(MAX_DAY, req);
    R.hidden = false; R.innerHTML = `<span><b>${req}일 차</b>는 두 세계의 기록(최신 ${common}일 차)보다 뒤라서 <b>${common}일 차</b>로 맞췄어요.</span>${common < MAX_DAY ? `<button class="btn sm" id="anExt">두 세계를 ${to}일 차까지 계산</button>` : ''}`;
    const ex = $('#anExt'); if (ex) ex.onclick = () => { ex.disabled = true; $('#anStatus').textContent = '계산 중…'; setTimeout(() => { for (const x of [A, B]) { simulateTo(x, to); } if (!A.demo) autosave(); App.an.day = to; App.anNote = `두 세계를 같은 조건 그대로 ${to}일 차까지 이어서 계산했어요.`; teardownScenes(); enterAnalysis(); }, 20); };
  } else R.hidden = true;
  const sa = stateAt(A, d), sb = stateAt(B, d);
  const df = diffField(sa, sb), show = App.an.diff !== false;
  if (scenes.A) { scenes.A.setState(sa, A.inputs); scenes.A.setDiff(show ? df : null, { side: 'A' }); }
  if (scenes.B) { scenes.B.setState(sb, B.inputs); scenes.B.setDiff(show ? df : null, { side: 'B' }); }
  if (App.an.map) drawAnMaps(sa, sb, show ? df : null, A.inputs, B.inputs);
  $('#anDiff').setAttribute('aria-pressed', show); $('#anDiff').textContent = show ? '차이 표시 켜짐' : '차이 표시 꺼짐';
  // 2 · 지도 위 한 문장 (실제 조건과 지표로만)
  const say = $('#anSay'), KT = keyText(A.pid); let t;
  if (A.id === B.id) t = '같은 세계를 A와 B로 골랐어요. B에서 다른 세계를 고르세요.';
  else if (d <= f.day) t = `${d}일 차는 분기(${f.day}일 차) 전이라 두 세계가 같아요. 날짜를 ${f.day + 1}일 차 뒤로 옮겨 보세요.`;
  else if (fireN(sa) + '' !== fireN(sb) + '') { const [a1, a2] = fireN(sa), [b1, b2] = fireN(sb); t = `‘${B.name}’ — 오늘 타는 칸 ${b1}, 불탄 자리 ${b2}칸 (A는 ${a1} · ${a2}칸)${df.exposed ? ` · ${KT.lost} ${df.exposed}칸` : ''}`; }
  else if (df.wetA !== df.wetB) t = `${bWho(B)} ${KT.has}${josa(KT.has, '이', '가')} ${df.wetA}칸에서 ${df.wetB}칸으로 ${df.wetB < df.wetA ? '줄었어요' : '늘었어요'}.`;
  else if (df.exposed || df.flooded) t = `${KT.has}${josa(KT.has, '은', '는')} 두 세계 모두 ${df.wetA}칸이지만, 위치가 ${df.exposed + df.flooded}칸 달라요.`;
  else t = `이날은 두 세계의 ${KT.has}${josa(KT.has, '이', '가')} ${df.wetA}칸으로 같아요. 아래 수치로 차이를 확인하세요.`;
  say.textContent = `${d}일 차 · ${t}`; say.classList.toggle('none', !(df.exposed || df.flooded || fireN(sa) + '' !== fireN(sb) + '') || d <= f.day);
  // 4 · 핵심 숫자: '드러난 물가'(A 물 → B 마른 땅)와 '수면 면적 차이'(B − A)는 따로 센다
  const k = App.an.focus, M = METRICS[k], va = seriesOf(A, k)[d], vb = seriesOf(B, k)[d];
  const dw = df.wetB - df.wetA, pu = isPctUnit(M), sp = A.pid === 'coral' ? coralSplit(sb, df) : null;
  $('#keyNums').classList.toggle('has3', k !== 'water');
  $('#keyNums').innerHTML = `<div class="kn kc"><div class="l">${KT.has} · 칸 수</div><div class="v mono"><span class="a">A ${df.wetA}칸</span><span class="ar">→</span><span class="b">B ${df.wetB}칸</span><small>${dw === 0 ? '차이 없음' : `B−A ${dw > 0 ? '+' : '−'}${Math.abs(dw)}칸`}</small></div></div>
  <div class="kn"><div class="l"><i class="lg-ex"></i>${KT.lost} · A에만 ${KT.has}</div><div class="v mono">${df.exposed}칸${df.flooded ? `<small>${KT.gained} ${df.flooded}칸</small>` : ''}</div>${sp && df.exposed ? `<div class="split">B에서 백화 ${sp.bl}칸 · 소실 ${sp.dead}칸</div>` : ''}${df.exposed || df.flooded ? `<button class="btn sm" id="dfBtn">지도에서 위치 강조</button>` : ''}</div>
  ${k === 'water' ? '' : `<div class="kn"><div class="l">${M.name}${pu ? '' : ` <span class="muted">${M.unit}</span>`}</div><div class="v mono"><span class="a">A ${fmt(va, M.fmt)}${pu ? '%' : ''}</span><span class="ar">→</span><span class="b">B ${fmt(vb, M.fmt)}${pu ? '%' : ''}</span><small>${dText(va, vb, M)}</small></div></div>`}`;
  const eb = $('#dfBtn'); if (eb) eb.onclick = emphDiff;
  $('#dA').textContent = `${d}일 차 · ${dateLabel(d)}`; $('#dB').textContent = `${d}일 차 · ${dateLabel(d)}`;
  $('#anDay').value = d; $('#anDayL').textContent = `${d}일 차 · ${dateLabel(d)}`; $('#anHeadDay').textContent = `${d}일 차`;
  if ($('#rrDay')) $('#rrDay').textContent = d;
  updateCursor(); anLog(); syncUrl();
}
// 비율 지표(%)는 %p 차이로, 기준값이 0에 가까우면 상대 증감률을 쓰지 않는다
const isPctUnit = M => /%$/.test(M.unit || '') && !/vol%/.test(M.unit || '');
function dText(va, vb, M) {
  if (va == null || vb == null) return '—';
  const dv = vb - va, dg = M.fmt ?? 1; if (Math.abs(dv) < 0.5 * 10 ** -dg) return '차이 없음';
  const pu = isPctUnit(M), s = (dv > 0 ? '+' : '−') + fmt(Math.abs(dv), dg) + (pu ? '%p' : ''), base = Math.max(Math.abs(va), Math.abs(vb));
  const rel = !pu && Math.abs(va) >= 0.05 * base && Math.abs(va) > 1e-6 ? dv / Math.abs(va) * 100 : null;
  return s + (rel != null && Math.abs(rel) < 1000 ? ` (${rel > 0 ? '+' : ''}${rel.toFixed(0)}%)` : '');
}
// B 쪽 이름: 예시 실험이면 "열파가 긴 세계", 아니면 ‘세계 이름’
function bWho(B) { if (B.demo && B.name === `${REP(B.pid).name} B`) { const r = REP(B.pid); if (r && r.name) return r.name.replace(new RegExp(NOUN[B.pid] + '$'), '세계').replace(/^\s+|\s+$/g, '') + '에서'; } return `‘${B.name}’에서`; }
// 산호초: A에서 정상이던 군락이 B에서 백화 상태인지 소실 상태인지 (B 칸의 백화·소실 피복 중 큰 쪽)
function coralSplit(sb, df) {
  let bl = 0, dead = 0; const ks = Object.keys(sb.cov || {});
  for (let i = 0; i < df.length; i++) if (df[i] === 1) { let b = 0, d = 0; for (const k of ks) { const c = sb.cov[k][i]; if (!(c > 0)) continue; b += c * sb.g[k + '_b'][i]; d += c * sb.g[k + '_d'][i]; } if (d > b) dead++; else bl++; }
  return { bl, dead };
}
const fireN = st => st.fire ? [st.fire.reduce((a, v) => a + (v === 1), 0), st.fire.reduce((a, v) => a + (v === 2), 0)] : [0, 0];
// 비교 초점: 위치가 있는 사건(산불·벌목·식재 등)이 있으면 그 자리, 없으면 숲의 물가
function anFocus(A, B) { const e = [...B.inputs, ...A.inputs].find(i => i.kind === 'event' && i.cx != null); return e ? [e.cx + 0.5, e.cy + 0.5] : null; }
function drawAnMaps(sa, sb, df, ia, ib) {
  const emph = App.an.emphUntil && performance.now() < App.an.emphUntil;
  const A = byId(App.an.a), view = anView(A);
  for (const [k, st, ev] of [['A', sa, ia], ['B', sb, ib]]) { const c = $('#m' + k); if (!c || !c.clientWidth || !drawMap) continue; c.width = c.clientWidth * (devicePixelRatio || 1); c.height = c.clientHeight * (devicePixelRatio || 1); const tf = drawMap(c, st, { diff: df, side: k, emph, events: ev, view }); if (tf) App.an.tf = tf; c.style.touchAction = view && view.size < N ? 'none' : 'pan-y'; }
}
// 두 비교 지도가 함께 쓰는 범위: 사용자가 확대·이동했으면 그 값, 아니면 사건 위치/물가 맞춤 또는 전체
function anView(A) {
  const z = App.an.zv; if (z === 'full') return null; if (z) return z;
  return A && App.an.shore !== false && focusView && (App.an.fc || A.pid === 'forest') ? focusView(A.pid, 16, App.an.fc) : null;
}
// ---------- 결과에서 '다른 값으로 다시 비교': 같은 시작 상태·같은 기준 세계 A·같은 관측일, 바꾼 값만 다르게 ----
function rerunSpec(A, B, f) {
  const i = f.inp; if (!i || i.kind !== 'env' || f.own.length !== 1 || !VARS[i.key]) return null;
  return { key: i.key, V: VARS[i.key], cur: i.value, base: stateAt(A, f.day + 1).p[i.key] };
}
function rerunBox(A, B, f) {
  const r = rerunSpec(A, B, f); if (!r) return '';
  const V = r.V, v = App.an.rrVal != null && App.an.rrKey === A.id + r.key ? App.an.rrVal : r.cur, dg = V.step < 1 ? (V.step < 0.1 ? 2 : 1) : 0;
  const tgt = A.demo ? `대상: 예시 세계(저장되지 않음) · 기준 세계 ‘${esc(A.name)}’는 그대로` : `대상: 내 세계 ‘${esc(A.name)}’의 ${f.day}일 차에서 새 가지를 만들어 저장 · 기존 세계는 그대로`;
  return `<div class="rerun card2" id="rerun"><h3>다른 값으로 다시 비교</h3><p class="muted" style="margin:0;font-size:13px">${V.name}만 바꿔요. 시작 상태(${f.day}일 차), 기준 세계 A, 관측일(<span id="rrDay">${App.an.day}</span>일 차)은 그대로예요. 기준값 ${fmtVal(r.key, r.base)} · 지금 B ${fmtVal(r.key, r.cur)}</p>
  <div class="ctl"><input type="range" min="${V.min}" max="${V.max}" step="${V.step}" value="${v}" id="rrR" aria-label="${V.name} 새 값"><span class="numu"><input type="number" inputmode="decimal" min="${V.min}" max="${V.max}" step="${V.step}" value="${(+v).toFixed(dg)}" id="rrN" aria-label="${V.name} 새 값"><small>${unitOf(V)}</small></span></div>
  <button class="btn ${A.demo ? 'primary' : 'event'}" id="rrGo">${A.demo ? `예시 세계에서 ${V.name} ${fmtVal(r.key, v)}로 다시 비교` : `내 세계에 새 가지 만들어 비교 · ${V.name} ${fmtVal(r.key, v)}`}</button><p class="tgt">${tgt}</p></div>`;
}
function bindRerun(A, B, f) {
  const r = rerunSpec(A, B, f), box = $('#rerun'); if (!r || !box) return;
  const R = $('#rrR', box), Nn = $('#rrN', box), go = $('#rrGo', box), V = r.V;
  const setV = x => { x = clamp(+x, V.min, V.max); App.an.rrVal = x; App.an.rrKey = A.id + r.key; R.value = x; Nn.value = (+x).toFixed(V.step < 1 ? (V.step < 0.1 ? 2 : 1) : 0); go.textContent = A.demo ? `예시 세계에서 ${V.name} ${fmtVal(r.key, x)}로 다시 비교` : `내 세계에 새 가지 만들어 비교 · ${V.name} ${fmtVal(r.key, x)}`; go.disabled = Math.abs(x - r.cur) < 1e-9; };
  R.oninput = () => setV(R.value); Nn.onchange = () => setV(Nn.value); setV(R.value);
  go.onclick = () => {
    const val = App.an.rrVal, day = App.an.day; go.disabled = true; $('#anStatus').textContent = '다시 계산하는 중…';
    setTimeout(() => {
      const change = { label: envLabel(A.pid, r.key, val), input: { kind: 'env', key: r.key, value: val } };
      let nb;
      if (A.demo) { App.worlds = App.worlds.filter(w => w.demo !== 'B'); nb = forkWorld(A, f.day, { name: `${NOUN[A.pid]} B · ${V.name} ${fmtVal(r.key, val)}`, change, demo: 'B' }); }
      else { const base = B.parentId && byId(B.parentId) ? byId(B.parentId) : A; nb = forkWorld(base, f.day, { name: `${base.name.replace(/\s*[A-Z]$/, '')} · ${V.name} ${fmtVal(r.key, val)}`, change }); }
      simulateTo(nb, Math.max(day, Math.min(B.state.day, MAX_DAY))); if (!A.demo) autosave();
      App.an.b = nb.id; App.an.day = day; App.an.seedRuns = null; App.an.rrVal = null;
      App.anNote = A.demo ? `예시 세계 B를 ${V.name} ${fmtVal(r.key, val)}로 다시 계산했어요 (저장 안 됨).` : `새 세계 ‘${nb.name}’을(를) 만들어 저장했어요.`;
      teardownScenes(); enterAnalysis();
    }, 20);
  };
}
function emphDiff() {
  for (const k of ['A', 'B']) scenes[k] && scenes[k].emphasizeDiff(2600);
  App.an.diff = true;
  App.an.emphUntil = performance.now() + 2600; setAnDay(App.an.day);
  setTimeout(() => { if (route === 'analysis') setAnDay(App.an.day); }, 2650);
  $('.twin').scrollIntoView({ block: 'nearest', behavior: RM ? 'auto' : 'smooth' });
}
// 1 = A에선 물, B에선 드러난 바닥 · 3 = B에서만 물에 잠김 · 2 = 다른 지표 차이가 큰 격자
function diffField(a, b) {
  const out = new Uint8Array(N * N); const T = getTerrain(a.pid); let exposed = 0, flooded = 0, wetA = 0, wetB = 0;
  const wet = keyCell;
  for (let i = 0; i < N * N; i++) {
    const wa = wet(a, i), wb = wet(b, i); if (wa) wetA++; if (wb) wetB++;
    if (wa && !wb) { out[i] = 1; exposed++; continue; }
    if (!wa && wb) { out[i] = 3; flooded++; continue; }
    let m = 0;
    if (ECO2[a.pid]) m = 0;
    else if (a.pid === 'forest') m = Math.abs(b.und[i] - a.und[i]) / 70 + (a.fire[i] !== b.fire[i] ? 1 : 0) + Math.abs(canopyFrac(b, i) - canopyFrac(a, i)) * 2;
    else if (a.pid === 'wetland') m = Math.abs((b.cov.phragmites[i] + b.cov.typha[i] + b.cov.zizania[i]) - (a.cov.phragmites[i] + a.cov.typha[i] + a.cov.zizania[i])) * 3;
    else m = Math.abs(b.duck[i] - a.duck[i]) * 3 + Math.abs(b.trapa[i] - a.trapa[i]) * 3;
    if (m > 1) out[i] = 2;
  }
  out.exposed = exposed; out.flooded = flooded; out.wetA = wetA; out.wetB = wetB; return out;
}
function seriesOf(w, k) { return w.metrics.map(m => m ? (k === 'herb' ? m.herb : k === 'fish' ? m.fish : m[k]) : null); }
function firstDiv(A, B, k, from) {
  const a = seriesOf(A, k), b = seriesOf(B, k), n = Math.min(a.length, b.length);
  const vals = a.slice(0, n).filter(v => v != null); if (!vals.length) return null;
  const rng = Math.max(...vals) - Math.min(...vals); const scale = Math.max(rng, Math.abs(vals[vals.length - 1]) * 0.5, 1e-6);
  const M = METRICS[k] || {}; const thr = k === 'precip' ? 0.5 : M.sp || k === 'herb' || k === 'fish' ? Math.max(2, 0.05 * scale) : M.log ? Math.max(500, scale * 0.08) : 0.05 * scale;
  if (k === 'precip') { for (let d = from + 1; d < n; d++) if (Math.abs(b[d] - a[d]) > thr) return { day: d, sign: Math.sign(b[d] - a[d]) }; return null; }
  for (let d = from + 1; d < n - 2; d++) {
    if ([0, 1, 2].every(o => Math.abs(b[d + o] - a[d + o]) > thr && Math.sign(b[d + o] - a[d + o]) === Math.sign(b[d] - a[d]))) return { day: d, sign: Math.sign(b[d] - a[d]) };
  }
  return null;
}
function drawCharts() {
  const A = byId(App.an.a), B = byId(App.an.b), P = PRESETS[A.pid], f = forkInfo(A, B);
  const all = [...new Set([...P.chain.map(c => c[0]), ...P.metrics])].filter(k => METRICS[k] && k !== App.an.focus);
  $('#mChips').innerHTML = all.map(k => `<button class="chip ${App.an.metrics.includes(k) ? 'on' : ''}" data-mk="${k}">${METRICS[k].name}</button>`).join('');
  $$('[data-mk]').forEach(b => b.onclick = () => { const k = b.dataset.mk; App.an.metrics = App.an.metrics.includes(k) ? App.an.metrics.filter(x => x !== k) : [...App.an.metrics, k]; drawCharts(); updateCursor(); });
  const maxD = Math.max(A.state.day, B.state.day), common = Math.min(A.state.day, B.state.day);
  const off = App.an.align === 'since' ? f.day : 0;
  $('#focusChart').innerHTML = chartSVG(App.an.focus, seriesOf(A, App.an.focus), seriesOf(B, App.an.focus), { maxD, common, fork: f.day, off, tall: true });
  $('#charts').innerHTML = App.an.metrics.filter(k => k !== App.an.focus).map(k => chartSVG(k, seriesOf(A, k), seriesOf(B, k), { maxD, common, fork: f.day, off })).join('') || '<div class="empty">위에서 지표를 하나 이상 고르세요.</div>';
  $$('#abody .chart svg').forEach(svg => {
    const h = e => { const r = svg.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width * 600; const d = Math.round((x - 44) / (600 - 44 - 10) * maxD); if (d >= 0) setAnDay(d); };
    svg.addEventListener('pointerdown', e => { svg.setPointerCapture(e.pointerId); h(e); svg.onpointermove = h; }); svg.addEventListener('pointerup', () => svg.onpointermove = null);
  });
  // chain
  const chain = P.chain.map(([k, label]) => ({ k, label, div: firstDiv(A, B, k, f.day) }));
  $('#chain').innerHTML = chain.map((c, n) => `${n ? '<div class="ar"></div>' : ''}<button class="nd ${c.div ? 'div' : ''}" data-cd="${c.div ? c.div.day : ''}"><span class="o"></span><span>${c.label}<br><span class="muted" style="font-size:12px">${METRICS[c.k].name}</span></span><span class="dd">${c.div ? `${c.div.day}일 · B ${c.div.sign < 0 ? '낮음' : '높음'}` : '차이 없음'}</span></button>`).join('');
  $$('[data-cd]').forEach(b => b.onclick = () => { if (b.dataset.cd) setAnDay(+b.dataset.cd); });
  // sentence (실제 실행값으로만 생성)
  const ds = chain.filter(c => c.div && c.k !== 'precip');
  let s;
  if (A.id === B.id) s = '같은 세계를 A와 B로 골랐습니다. 다른 세계를 B로 선택하세요.';
  else if (!ds.length) s = `두 세계는 ${f.day}일 차에 갈라졌습니다. 공통 기록 기간(0–${common}일) 안에서 변화 경로 지표의 차이가 판정 기준을 넘지 않았습니다. 더 재생하거나 조건을 크게 바꿔 보세요.`;
  else {
    const p0 = ds[0], rest = ds.slice(1, 3);
    s = `두 세계는 ${f.day}일 차에 갈라졌습니다. B의 ${METRICS[p0.k].name}${josa(METRICS[p0.k].name, '은', '는')} ${p0.div.day}일 차부터 A보다 ${p0.div.sign < 0 ? '낮았고' : '높았고'}`;
    s += rest.length ? ', ' + rest.map(c => `${METRICS[c.k].name} 차이는 ${c.div.day}일 차부터 커졌습니다`).join('. ') + '.' : ', 이후 다른 경로 지표의 차이는 아직 기준을 넘지 않았습니다.';
  }
  $('#sentence').textContent = s;
  $('#scope').textContent = `판정 기준: 분기 이후 3일 연속 B−A가 A 변동폭의 5%를 넘은 첫날(개체수는 최소 2개체). ${f.diffs.length > 1 ? '조건이 둘 이상 달라 함께 바뀐 조건을 모두 표기했습니다: ' + f.diffs.join(', ') + '.' : ''} 결과는 이 시뮬레이션의 설정과 규칙을 설명합니다.`;
  updateCursor();
}
const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); if (c < 0xac00 || c > 0xd7a3) return b; return (c - 0xac00) % 28 ? a : b; };
function chartSVG(k, a, b, { maxD, common, fork, off, tall }) {
  const M = METRICS[k], W = 600, H = tall ? 170 : 118, L = 44, R = 10, Tp = 8, Bt = 20;
  const vals = [...a, ...b].filter(v => v != null && !isNaN(v));
  let mn = Math.min(...vals), mx = Math.max(...vals); if (M.log) { mn = Math.log10(Math.max(1, mn)); mx = Math.log10(Math.max(10, mx)); }
  if (k === 'precip' || M.sp || k === 'richness') mn = Math.min(0, mn);
  if (mx - mn < 1e-6) { mx += 1; mn -= 1; } const pad = (mx - mn) * 0.08; mx += pad; if (mn !== 0) mn -= pad;
  const X = d => L + d / maxD * (W - L - R), Y = v => { if (M.log) v = Math.log10(Math.max(1, v)); return Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - Bt); };
  const line = (arr) => arr.map((v, d) => v == null ? null : `${X(d).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean).join(' ');
  let s = `<div class="chart" data-k="${k}"><div class="ch"><span>${M.name} <span class="muted" style="font-size:12px">${M.unit}</span></span><span class="rd" data-rd="${k}"></span></div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${M.name} A·B 비교 그래프" style="height:${H}px">`;
  s += `<rect x="${X(fork)}" y="${Tp}" width="${Math.max(0, X(common) - X(fork))}" height="${H - Tp - Bt}" fill="rgba(213,173,114,.06)"/>`;
  for (let g = 0; g <= 3; g++) { const yv = mn + (mx - mn) * g / 3, y = Tp + (1 - g / 3) * (H - Tp - Bt); s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${L - 6}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${M.log ? '10^' + yv.toFixed(1) : fmtAxis(yv)}</text>`; }
  const step = maxD > 120 ? 30 : maxD > 50 ? 15 : 10;
  for (let d = 0; d <= maxD; d += step) { const lbl = off ? d - off : d; s += `<text x="${X(d)}" y="${H - 5}" text-anchor="middle" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${off && lbl > 0 ? '+' : ''}${lbl}</text>`; }
  s += `<line x1="${X(fork)}" x2="${X(fork)}" y1="${Tp}" y2="${H - Bt}" stroke="var(--event)" stroke-width="1" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>`;
  if (k === 'precip') {
    const bw = Math.max(1, (W - L - R) / maxD * 0.4);
    a.forEach((v, d) => { if (v > 0.1) s += `<rect x="${X(d) - bw}" y="${Y(v)}" width="${bw}" height="${Y(0) - Y(v)}" fill="var(--a)" opacity=".8"/>`; });
    b.forEach((v, d) => { if (v > 0.1) s += `<rect x="${X(d)}" y="${Y(v)}" width="${bw}" height="${Y(0) - Y(v)}" fill="var(--b)" opacity=".8"/>`; });
  } else {
    s += `<polyline points="${line(a)}" fill="none" stroke="var(--a)" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    s += `<polyline points="${line(b)}" fill="none" stroke="var(--b)" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`;
  }
  s += `<line class="cur" x1="0" x2="0" y1="${Tp}" y2="${H - Bt}" stroke="var(--text)" stroke-width="1" vector-effect="non-scaling-stroke"/></svg></div>`;
  return s;
}
const fmtAxis = v => Math.abs(v) >= 1000 ? (v / 1000).toFixed(0) + 'k' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1);
function updateCursor() {
  const A = byId(App.an.a), B = byId(App.an.b); if (!A || !B || !$('#charts')) return;
  const d = App.an.day, maxD = Math.max(A.state.day, B.state.day), x = 44 + d / maxD * (600 - 54);
  $$('#abody .chart .cur').forEach(l => { l.setAttribute('x1', x); l.setAttribute('x2', x); });
  $$('[data-rd]').forEach(el => {
    const k = el.dataset.rd, M = METRICS[k]; const a = seriesOf(A, k)[d], b = seriesOf(B, k)[d];
    const u = isPctUnit(M) ? '%' : '';
    el.innerHTML = `<span style="color:var(--a)">A ${fmt(a, M.fmt)}${u}</span><span style="color:var(--b)">B ${fmt(b, M.fmt)}${u}</span><span>${a != null && b != null && Math.abs(b - a) >= 0.5 * 10 ** -(M.fmt ?? 1) ? 'B−A ' : ''}${dText(a, b, M)}</span>`;
  });
}
function anLog() {
  const A = byId(App.an.a), B = byId(App.an.b), d = App.an.day;
  const rows = [...A.log.map(l => ({ ...l, w: 'A' })), ...B.log.filter(l => l.day > forkInfo(A, B).day || A.id === B.id).map(l => ({ ...l, w: 'B' }))].filter(l => Math.abs(l.day - d) <= 5).sort((x, y) => x.day - y.day);
  $('#anLog').innerHTML = rows.length ? rows.map(l => `<li class="${l.kind}" data-day="${l.day}"><span class="d">${l.w} ${l.day}</span><span>${esc(l.text)}</span></li>`).join('') : '<li style="cursor:default"><span class="d">—</span><span class="muted">이 구간에 기록된 사건이 없습니다.</span></li>';
  $$('#anLog li[data-day]').forEach(li => li.onclick = () => setAnDay(+li.dataset.day));
}
function runSeeds(A, B) {
  const out = $('#seedOut'); out.innerHTML = '계산 중…';
  setTimeout(() => {
    const k = App.an.focus || App.an.metrics.find(x => x !== 'precip') || 'richness', D = Math.min(A.state.day, B.state.day), M = METRICS[k];
    const diffs = [];
    for (let s = 1; s <= 5; s++) { const seed = 'rep-' + s; const ra = freshRun(A, D, seed).ms, rb = freshRun(B, D, seed).ms; diffs.push(ra.map((m, d) => (rb[d] ? (k === 'herb' ? rb[d].herb : rb[d][k]) : 0) - (k === 'herb' ? m.herb : m[k]))); }
    const med = [], lo = [], hi = [];
    for (let d = 0; d <= D; d++) { const v = diffs.map(x => x[d]).sort((p, q) => p - q); med.push(v[2]); lo.push(v[0]); hi.push(v[4]); }
    const W = 600, H = 120, L = 44, R = 10, Tp = 8, Bt = 18; const all = [...lo, ...hi]; let mn = Math.min(0, ...all), mx = Math.max(0, ...all); if (mx - mn < 1e-6) mx = mn + 1;
    const X = d => L + d / D * (W - L - R), Y = v => Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - Bt);
    const band = hi.map((v, d) => `${X(d)},${Y(v)}`).join(' ') + ' ' + lo.map((v, d) => `${X(d)},${Y(v)}`).reverse().join(' ');
    out.innerHTML = `<div style="color:var(--text);margin-bottom:6px">${M.name} · B−A · 실행 5회 · 0–${D}일</div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:120px"><polygon points="${band}" fill="rgba(138,182,207,.22)"/><line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line-2)" vector-effect="non-scaling-stroke"/><polyline points="${med.map((v, d) => `${X(d)},${Y(v)}`).join(' ')}" fill="none" stroke="var(--b)" stroke-width="2" vector-effect="non-scaling-stroke"/><text x="${L - 6}" y="${Y(mx) + 10}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${fmtAxis(mx)}</text><text x="${L - 6}" y="${Y(mn)}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${fmtAxis(mn)}</text><text x="${X(D)}" y="${H - 3}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${D}일</text></svg><div class="mono" style="font-size:12px;margin-top:4px">${D}일 차 B−A 중앙값 ${fmt(med[D], M.fmt)} · 범위 ${fmt(lo[D], M.fmt)} ~ ${fmt(hi[D], M.fmt)} · n=5</div><div style="font-size:12.5px;margin-top:4px">${M.name}${josa(M.name, '은', '는')} 위 기본 그래프의 지표입니다.</div>`;
  }, 30);
}

// =================== GUIDE ===================
// 가이드를 여는 동안 실험은 멈추고(go에서 정지), 실험실 맥락(App.cur/viewDay/tool/카메라)은 그대로 둔다
let guideBound = false;
function renderGuide() {
  const w = byId(userCtx().cur);
  // 실험실에서 왔다면 '자유 실험' 대신 '실험실로 돌아가기'(세계·날짜 표시)를 보여 준다
  const back = !!w && !w.demo && App.returning !== undefined && (App.labVisited || App.returning);
  $('#gResume').hidden = !back; $('#gFree').hidden = back; if (back) $('#gResume').textContent = `실험실로 돌아가기 · ${w.name} ${clamp(userCtx().viewDay, 0, w.state.day)}일 차`;
  if (guideBound) return; guideBound = true;
  $('#gStart').onclick = () => startTour('guide');
  $('#gFree').onclick = () => { location.hash = '#lab'; };
  $('#gResume').onclick = () => { location.hash = '#lab'; };
  $$('[data-g]').forEach(b => b.onclick = () => {
    const a = b.dataset.g;
    if (a === 'look') { App.tool = 'species'; App.panelOpen = true; location.hash = '#lab'; }
    if (a === 'time') { App.hint = 'timeline'; location.hash = '#lab'; }
    if (a === 'fork') { App.pendingForkPop = true; location.hash = '#lab'; }
    if (a === 'compare') { const A = ensureDemoA(); if (!App.worlds.some(x => x.demo === 'B')) makeDemoB(A); tourCompare(); }
    if (a === 'map') { App.mode2d = true; location.hash = '#lab'; }
    if (a === 'mine') { App.tool = 'multi'; App.panelOpen = true; location.hash = '#lab'; }
  });
}

// =================== LIBRARY ===================
let libTab = 'eco';
function renderLibrary() {
  const nE = Object.keys(PRESETS).length, nS = Object.keys(SPECIES).length, nV = LIVE_VAR_NOS.length, nEv = LIVE_EVENT_NOS.length;
  const hh = $('#libHead'); if (hh) hh.textContent = `실험 가능 · 생태계 ${nE}종 · 생물 ${nS}종 · 환경 변수 ${nV}개 · 사건 ${nEv}종`;
  const tabs = [['eco', `생태계 ${nE}`], ['sp', `생물 ${nS} / 목표 ${CATALOG_ECO.reduce((a, e) => a + e.sp.split(', ').length, 0)}`], ['var', `환경 변수 ${nV} / 목표 ${CATALOG_VARS.length}`], ['ev', `사건 ${nEv} / 목표 ${CATALOG_EVENTS.length}`]];
  $('#libTabs').innerHTML = tabs.map(([k, l]) => `<button class="chip ${libTab === k ? 'on' : ''}" data-lt="${k}">${l}</button>`).join('');
  $$('[data-lt]').forEach(b => b.onclick = () => { libTab = b.dataset.lt; renderLibrary(); });
  const st = live => `<span class="status ${live ? 'live' : 'next'}">${live ? 'LIVE' : '예정'}</span>`;
  let h = '';
  if (libTab === 'eco') h = `<table class="tbl"><thead><tr><th>프리셋</th><th>대표 지역</th><th>생물 콘텐츠 후보</th><th>종</th><th>지형과 실험 주제</th><th>상태</th></tr></thead><tbody>${CATALOG_ECO.map(e => `<tr class="${e.live ? 'live' : ''}"><td><b>${e.name}</b></td><td>${e.region}</td><td>${e.sp}</td><td class="mono">${e.n}</td><td>${e.topic}</td><td>${st(e.live)}</td></tr>`).join('')}</tbody></table>`;
  if (libTab === 'sp') { const liveNames = new Set(Object.values(SPECIES).map(s => s.name)); const rows = []; CATALOG_ECO.forEach(e => e.sp.split(', ').forEach(n => rows.push([e.name, n]))); h = `<table class="tbl"><thead><tr><th>#</th><th>생물</th><th>생태계</th><th>학명 · 모델 표현</th><th>상태</th></tr></thead><tbody>${rows.map(([e, n], k) => { const sp = Object.values(SPECIES).find(s => n.startsWith(s.name) || s.name === n); const live = !!sp && liveNames.has(sp.name) && PRESETS[Object.keys(PRESETS).find(p => PRESETS[p].name === e)]?.species.some(x => SPECIES[x] === sp); return `<tr class="${live ? 'live' : ''}"><td class="n">${k + 1}</td><td>${n}</td><td>${e}</td><td>${live ? `<i>${sp.sci}</i> · ${{ agent: '개체', grid: '격자 피복', community: '군집 지표' }[sp.unit]}` : '<span class="muted">출시 전 학명·지역 공존 검토</span>'}</td><td>${st(live)}</td></tr>`; }).join('')}</tbody></table>`; }
  if (libTab === 'var') h = `<table class="tbl"><thead><tr><th>#</th><th>분류</th><th>변수</th><th>입력 범위 예시</th><th>적용 대상과 연결 지표</th><th>상태</th></tr></thead><tbody>${CATALOG_VARS.map(v => `<tr class="${LIVE_VAR_NOS.includes(v[0]) ? 'live' : ''}"><td class="n">${v[0]}</td><td>${v[1]}</td><td><b>${v[2]}</b></td><td class="mono">${v[3]}</td><td>${v[4]}</td><td>${st(LIVE_VAR_NOS.includes(v[0]))}</td></tr>`).join('')}</tbody></table>`;
  if (libTab === 'ev') h = `<table class="tbl"><thead><tr><th>#</th><th>분류</th><th>사건</th><th>대상 / 입력 / 관측 변화</th><th>상태</th></tr></thead><tbody>${CATALOG_EVENTS.map(v => `<tr class="${LIVE_EVENT_NOS.includes(v[0]) ? 'live' : ''}"><td class="n">${v[0]}</td><td>${v[1]}</td><td><b>${v[2]}</b></td><td>${v[3]}</td><td>${st(LIVE_EVENT_NOS.includes(v[0]))}</td></tr>`).join('')}</tbody></table>`;
  $('#libBody').innerHTML = `<div class="tbl-wrap">${h}</div>`;
}

// =================== util UI ===================
function modal(html, bind) {
  const r = $('#modalRoot'); r.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="card">${html}</div></div>`;
  const m = r.firstChild; $$('[data-x]', m).forEach(b => b.onclick = closeModal); m.onclick = e => { if (e.target === m) closeModal(); };
  m.onkeydown = e => { if (e.key === 'Escape') closeModal(); };
  bind && bind(m); const f = $('input,select,button', m); f && f.focus();
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
let toastT; function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3600); }

// =================== boot ===================
(async function boot() {
  try { const mm = await import('./map2d.js'); drawMap = mm.drawMap; mapPick = mm.mapPick; focusView = mm.focusView; } catch (e) { console.warn('2D 지도 모듈 오류', e); }
  try { const m = await import('./scene.js'); Diorama = m.Diorama; mkShared = m.sharedRenderer; }
  catch (e) { console.warn('3D 모듈을 불러오지 못해 2D 지도로 표시합니다.', e); }
  App.returning = load(); if (!App.returning) { seedStarter(); save(true); }
  go(); requestAnimationFrame(loop);
})();
