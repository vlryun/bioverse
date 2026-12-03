// BIOVERSE app — HOME / LAB / ANALYSIS / LIBRARY
import { PRESETS, SPECIES, VARS, EVENTS, METRICS, N, MAX_DAY, CATALOG_ECO, CATALOG_VARS, CATALOG_EVENTS, LIVE_VAR_NOS, LIVE_EVENT_NOS } from './data.js';
import { createState, tick, metricsOf, cloneState, hashState, dateLabel, MODEL_VERSION, getTerrain, canopyFrac, thetaOf, cellDO, wetCell } from './sim.js';

let Diorama = null, drawMap = null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v, d = 1) => v == null || isNaN(v) ? '—' : Math.abs(v) >= 10000 ? Math.round(v).toLocaleString('ko-KR') : (+v).toFixed(d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STORE = 'bioverse.v1';

// =================== World model ===================
const App = { worlds: [], cur: null, viewDay: 0, playing: false, speed: 1, tool: 'world', sel: null, acc: 0, mode2d: false, picking: null, an: { a: null, b: null, day: 0, metrics: null, align: 'abs', seedRuns: null }, openSp: null, evType: null };
let uid = Date.now() % 100000;
const nid = p => p + (uid++).toString(36);

function makeWorld({ pid, name, seed, parent = null, forkDay = 0, inputs = [], seeds = null, changed = '' }) {
  const w = { id: nid('w'), name, pid, seeds: seeds || [{ from: 0, seed: seed || 'bv-' + Math.random().toString(36).slice(2, 8) }], parentId: parent ? parent.id : null, forkDay, inputs, changed, created: Date.now(), edited: Date.now(), snaps: new Map(), metrics: [], log: [] };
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
function forkWorld(parent, day, { name, change, newSeed }) {
  const inherited = parent.inputs.filter(i => (i.created ?? i.day) <= day).map(i => ({ ...i, inherited: true }));
  const seeds = parent.seeds.filter(s => s.from <= day).map(s => ({ ...s }));
  if (newSeed) seeds.push({ from: day + 1, seed: 'bv-' + Math.random().toString(36).slice(2, 8) });
  const w = makeWorld({ pid: parent.pid, name, parent, forkDay: day, inputs: inherited, seeds, changed: change ? change.label : (newSeed ? '시드 변경' : '변경 없음') });
  if (change) { const inp = { ...change.input, id: nid('i'), day, created: day, own: true }; w.inputs.push(inp); w.log.push({ day, text: '분기 조건: ' + change.label, kind: 'inp' }); }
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

// ---------- persistence (recipe only; 상태는 결정론적으로 재계산) ----------
function save(silent) {
  try {
    const data = App.worlds.map(w => ({ id: w.id, name: w.name, pid: w.pid, seeds: w.seeds, parentId: w.parentId, forkDay: w.forkDay, inputs: w.inputs, changed: w.changed, created: w.created, edited: w.edited, frontier: w.state.day }));
    localStorage.setItem(STORE, JSON.stringify({ v: MODEL_VERSION, worlds: data, cur: App.cur }));
    if (!silent) toast('저장했습니다. 이 브라우저에 세계 ' + data.length + '개가 남아 있습니다.');
  } catch (e) { if (!silent) toast('브라우저 저장소를 쓸 수 없어 저장하지 못했습니다. 탭을 닫으면 세계가 사라집니다.'); }
}
let saveT; const autosave = () => { clearTimeout(saveT); saveT = setTimeout(() => save(true), 800); };
function load() {
  let raw = null; try { raw = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { }
  if (!raw || !raw.worlds || !raw.worlds.length) return false;
  const map = {};
  const ordered = []; const pending = [...raw.worlds];
  while (pending.length) { const k = pending.findIndex(r => !r.parentId || map[r.parentId]); if (k < 0) break; const r = pending.splice(k, 1)[0]; map[r.id] = r; ordered.push(r); }
  for (const r of ordered) {
    const parent = r.parentId ? byId(r.parentId) : null;
    let w;
    if (parent) { w = makeWorld({ pid: r.pid, name: r.name, parent, forkDay: r.forkDay, inputs: r.inputs, seeds: r.seeds, changed: r.changed }); for (const inp of r.inputs) if (inp.own && inp.day === r.forkDay) w.log.push({ day: r.forkDay, text: '분기 조건: ' + r.changed, kind: 'inp' }); }
    else w = makeWorld({ pid: r.pid, name: r.name, seeds: r.seeds, inputs: r.inputs, changed: r.changed });
    w.id = r.id; w.created = r.created; w.edited = r.edited;
    simulateTo(w, r.frontier); App.worlds.push(w);
  }
  App.cur = raw.cur && byId(raw.cur) ? raw.cur : App.worlds[0].id;
  return true;
}
function seedExample() {
  const A = makeWorld({ pid: 'forest', name: '기준 세계 A', seed: 'bioverse-01' });
  App.worlds.push(A); simulateTo(A, 90);
  const B = forkWorld(A, 30, { name: 'B · 강수 −40%', change: { label: '평균 강수량 60% (−40%)', input: { kind: 'env', key: 'precip', value: 60 } } });
  simulateTo(B, 90);
  App.cur = B.id; App.an.a = A.id; App.an.b = B.id; App.an.day = 60;
  return [A, B];
}

// =================== Routing ===================
let route = 'home';
function go() {
  const h = (location.hash || '#home').slice(1);
  route = ['home', 'lab', 'analysis', 'library'].includes(h) ? h : 'home';
  $$('.view').forEach(v => v.classList.toggle('on', v.id === route));
  App.playing = false; updPlay();
  teardownScenes();
  if (route === 'home') renderHome();
  if (route === 'lab') enterLab();
  if (route === 'analysis') enterAnalysis();
  if (route === 'library') renderLibrary();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', go);

// =================== Scenes ===================
const scenes = {}; // key → Diorama
function teardownScenes() { for (const k in scenes) { try { scenes[k].dispose(); } catch (e) { } delete scenes[k]; } }
function mkScene(key, canvas, pid, opts) {
  if (!Diorama) return null;
  try { const s = new Diorama(canvas, pid, opts); scenes[key] = s; return s; } catch (e) { console.warn('WebGL unavailable', e); return null; }
}
let last = performance.now(), T0 = performance.now(), frameN = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; const t = (now - T0) / 1000;
  if (route === 'lab') labLoop(dt, t);
  if (route === 'home') homeLoop(dt, t);
  if (route === 'analysis') for (const k of ['A', 'B']) if (scenes[k]) scenes[k].frame(1, t);
  if ((++frameN) % 3 === 0) for (const [k, sel] of [['hero', '#heroTags'], ['lab', '#labTags'], ['A', '#tagsA'], ['B', '#tagsB']]) {
    const s = scenes[k], box = $(sel); if (!s || !box || !s.st) continue;
    if (k === 'lab' && App.mode2d) { box.innerHTML = ''; continue; }
    box.innerHTML = s.anchors().map(a => `<span class="ptag" style="left:${a.x.toFixed(0)}px;top:${a.y.toFixed(0)}px">${esc(a.txt)}</span>`).join('');
  }
  requestAnimationFrame(loop);
}

// =================== HOME ===================
let heroW = null, heroAcc = 0;
function renderHome() {
  $('#mver').textContent = MODEL_VERSION;
  const c = $('#heroCanvas');
  heroW = { st: createState('forest', 'hero-01'), inputs: [] };
  const s = mkScene('hero', c, 'forest', { zoom: 1.12, shiftX: 0.1 });
  if (s) { s.setState(heroW.st); if (s.controls) { s.controls.autoRotate = !RM; s.controls.autoRotateSpeed = 0.6; s.controls.enableZoom = false; } }
  else drawFallback(c, heroW.st);
  heroInfo();
  // ecosystems
  const g = $('#ecoGrid'); g.innerHTML = '';
  for (const pid of ['forest', 'wetland', 'lake']) {
    const P = PRESETS[pid];
    const sps = P.species.map(k => `<span class="chip"><i style="background:${SPECIES[k].color}"></i>${SPECIES[k].name}</span>`).join('');
    const el = document.createElement('article'); el.className = 'eco';
    el.innerHTML = `<div class="thumb"><canvas width="480" height="300"></canvas></div><div class="body"><h3>${P.name}<small>${P.en.toUpperCase()}</small></h3><div class="reg">${P.region} · ${P.terrain}</div><div class="q">${P.question}</div><div class="muted" style="font-size:13.5px">${P.blurb}</div><div class="sps">${sps}</div><div class="row"><button class="btn primary sm" data-new="${pid}">이 생태계로 실험 시작</button><span class="chip">${P.theme}</span></div></div>`;
    g.appendChild(el);
    const cv = $('canvas', el); try { drawThumb3D(cv, pid); } catch (e) { drawFallback(cv, createState(pid, 'thumb')); }
  }
  $$('[data-new]', g).forEach(b => b.onclick = () => { const pid = b.dataset.new; const w = makeWorld({ pid, name: `${PRESETS[pid].name} · 세계 ${App.worlds.filter(x => x.pid === pid).length + 1}` }); App.worlds.push(w); App.cur = w.id; App.viewDay = 0; autosave(); location.hash = '#lab'; });
  $('#ecoMini').innerHTML = CATALOG_ECO.filter(e => !e.live).map(e => `<div class="m"><div class="bar" style="background:linear-gradient(90deg,${e.c[0]},${e.c[1]})"></div><b>${e.name}<span>${e.n}종 · 2차</span></b><span class="muted">${e.region} · ${e.topic}</span></div>`).join('');
  renderSaved();
}
const thumbCache = {};
function drawThumb3D(cv, pid) {
  if (!thumbCache[pid]) {
    const off = document.createElement('canvas'); off.width = 480; off.height = 300; off.style.width = '480px'; off.style.height = '300px';
    document.body.appendChild(off); off.style.position = 'fixed'; off.style.left = '-9999px';
    const s = new Diorama(off, pid, { noControls: true, preserve: true, lite: false, zoom: 1.12 });
    const st = createState(pid, 'thumb'); for (let k = 0; k < 40; k++) tick(st, [], 'thumb');
    s.setState(st); s.frame(1, 0);
    thumbCache[pid] = off.toDataURL('image/png'); s.dispose(); off.remove();
  }
  const img = new Image(); img.onload = () => { const x = cv.getContext('2d'); x.drawImage(img, 0, 0, cv.width, cv.height); }; img.src = thumbCache[pid];
}
function drawFallback(cv, st) { if (drawMap) { cv.width = cv.clientWidth * 1.5 || 300; cv.height = cv.clientHeight * 1.5 || 200; drawMap(cv, st); } }
function heroInfo() {
  const st = heroW.st, m = metricsOf(st);
  $('#heroInfo').textContent = `온대 산림 · ${dateLabel(st.day)} (${st.day}일 차) · 토양 수분 ${fmt(m.soil)} vol% · 기온 ${fmt(st.w.T)} °C`;
  $('#heroCount').textContent = `동물 ${st.agents.length}개체`;
}
function homeLoop(dt, t) {
  const s = scenes.hero; if (!heroW) return;
  heroAcc += dt * (RM ? 0 : 1.4);
  if (heroAcc >= 1) { heroAcc = 0; if (heroW.st.day >= 150) heroW.st = createState('forest', 'hero-01'); tick(heroW.st, [], 'hero-01'); if (s) s.setState(heroW.st); heroInfo(); }
  if (s) s.frame(RM ? 1 : heroAcc, t);
}
function renderSaved() {
  const L = $('#savedList');
  if (!App.worlds.length) { L.innerHTML = '<div class="empty">아직 저장된 세계가 없습니다. 위에서 생태계를 골라 첫 세계를 만드세요.</div>'; return; }
  L.innerHTML = App.worlds.map(w => {
    const m = w.metrics[w.state.day] || {}; const kids = App.worlds.filter(x => x.parentId === w.id).length;
    const par = w.parentId && byId(w.parentId);
    return `<div class="sv"><canvas width="168" height="168" data-th="${w.id}"></canvas><div style="min-width:0"><h4 title="${esc(w.name)}">${esc(w.name)}</h4><div class="meta"><span>프리셋</span><b>${PRESETS[w.pid].name}</b><span>경과일</span><b>${w.state.day}일</b><span>생존 종 수</span><b>${m.richness ?? '—'}종</b><span>분기</span><b>${kids}개${par ? ' · ' + w.forkDay + '일 분기' : ''}</b><span>최근 편집</span><b>${new Date(w.edited).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' })}</b></div><div class="acts"><button class="btn sm primary" data-open="${w.id}">열기</button><button class="btn sm ghost" data-del="${w.id}">삭제</button></div></div></div>`;
  }).join('');
  $$('canvas[data-th]', L).forEach(c => drawMap && drawMap(c, byId(c.dataset.th).state));
  $$('[data-open]', L).forEach(b => b.onclick = () => { App.cur = b.dataset.open; App.viewDay = curW().state.day; location.hash = '#lab'; });
  $$('[data-del]', L).forEach(b => b.onclick = () => confirmDelete(byId(b.dataset.del)));
}
function confirmDelete(w) {
  const kids = []; const walk = x => App.worlds.filter(y => y.parentId === x.id).forEach(y => { kids.push(y); walk(y); }); walk(w);
  modal(`<h2>세계 삭제</h2><p class="note">"${esc(w.name)}"${kids.length ? `와 여기서 갈라진 세계 ${kids.length}개` : ''}를 이 브라우저에서 지웁니다. 되돌릴 수 없습니다.</p><div class="acts"><button class="btn ghost" data-x>취소</button><button class="btn" style="border-color:var(--danger);color:var(--danger)" id="mDel">삭제</button></div>`, root => {
    $('#mDel', root).onclick = () => { const ids = new Set([w.id, ...kids.map(k => k.id)]); App.worlds = App.worlds.filter(x => !ids.has(x.id)); if (ids.has(App.cur)) App.cur = App.worlds[0]?.id || null; save(true); closeModal(); route === 'home' ? renderSaved() : go(); toast('세계를 삭제했습니다.'); };
  });
}

// =================== LAB ===================
function enterLab() {
  if (!curW()) { if (!App.worlds.length) seedExample(); App.cur = App.cur || App.worlds[0].id; }
  const w = curW(); App.viewDay = clamp(App.viewDay, 0, w.state.day); App.sel = null; App.picking = null;
  const s = mkScene('lab', $('#labCanvas'), w.pid, {});
  if (s) {
    s.setState(stateAt(w, App.viewDay));
    s.onCam = null;
  } else { App.mode2d = true; }
  set2D(App.mode2d);
  bindLabOnce();
  renderTop(); renderSide(); renderTimeline(); renderLegend(); updView();
}
let labBound = false;
function bindLabOnce() {
  if (labBound) return; labBound = true;
  $$('#rail button').forEach(b => b.onclick = () => { if (b.dataset.tool === 'analysis') { openCompare(); return; } App.tool = b.dataset.tool; $$('#rail button').forEach(x => x.classList.toggle('on', x === b)); renderSide(); });
  $('#tPlay').onclick = togglePlay;
  $('#tStepF').onclick = () => step(1); $('#tStepB').onclick = () => step(-1);
  $$('#speedSeg button').forEach(b => b.onclick = () => { App.speed = +b.dataset.s; $$('#speedSeg button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#tDay').onchange = e => setDay(+e.target.value);
  $('#tFork').onclick = () => openFork();
  $('#tCompare').onclick = openCompare;
  $('#tTree').onclick = () => { const p = $('#treePanel'); p.hidden = !p.hidden; if (!p.hidden) p.innerHTML = treeSVG(curW(), true); bindTree(p); };
  $('#tbSave').onclick = () => save(false);
  $$('#camSeg button').forEach(b => b.onclick = () => { const s = scenes.lab; if (!s) return; if ((b.dataset.cam === 'follow') && !(App.sel && App.sel.type === 'agent')) { toast('Follow는 선택한 동물을 따라갑니다. 먼저 장면에서 동물을 누르세요.'); return; } s.setCamMode(b.dataset.cam); $$('#camSeg button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#btn2d').onclick = () => set2D(!App.mode2d);
  const tr = $('#track');
  const scrub = e => { const r = tr.getBoundingClientRect(); const d = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * MAX_DAY); setDay(Math.min(d, curW().state.day)); };
  let tdown = null;
  tr.addEventListener('pointerdown', e => { if (e.target.closest('#trBranches g, .forkpop')) return; tr.setPointerCapture(e.pointerId); tdown = e.clientX; App.playing = false; updPlay(); hideForkPop(); scrub(e); tr.onpointermove = scrub; });
  tr.addEventListener('pointerup', e => { tr.onpointermove = null; if (tdown != null && Math.abs(e.clientX - tdown) < 6) showForkPop(); tdown = null; });
  tr.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { step(1); e.preventDefault(); } if (e.key === 'ArrowLeft') { step(-1); e.preventDefault(); } });
  const cv = $('#labCanvas'); let down = null;
  cv.addEventListener('pointerdown', e => down = [e.clientX, e.clientY]);
  cv.addEventListener('pointerup', e => { if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return; const s = scenes.lab; if (!s) return; const hit = s.pick(e.clientX, e.clientY); onPick(hit); });
  $('#labMap').addEventListener('click', e => { const c = e.target, r = c.getBoundingClientRect(); const sz = Math.min(r.width, r.height); const ox = (r.width - sz) / 2, oy = (r.height - sz) / 2; const x = Math.floor((e.clientX - r.left - ox) / sz * N), y = Math.floor((e.clientY - r.top - oy) / sz * N); if (x >= 0 && y >= 0 && x < N && y < N) onPick({ type: 'cell', i: y * N + x, x, y }); });
  addEventListener('resize', () => { for (const k in scenes) scenes[k].resize(); if (App.mode2d) drawLabMap(); });
  addEventListener('keydown', e => {
    if (route !== 'lab' || e.target.matches('input,select,textarea') || $('#modalRoot').children.length) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowRight' && e.target === document.body) step(1); if (e.key === 'ArrowLeft' && e.target === document.body) step(-1);
    if (e.key === 'f' || e.key === 'F') openFork();
    if (e.key === 'Escape') { App.picking = null; App.sel = null; scenes.lab && scenes.lab.select(null); updView(); renderSide(); }
  });
}
function set2D(on) {
  App.mode2d = on || !scenes.lab; $('#btn2d').classList.toggle('on', App.mode2d); $('#btn2d').setAttribute('aria-pressed', App.mode2d);
  $('#labCanvas').hidden = App.mode2d; $('#labMap').hidden = !App.mode2d; if (App.mode2d) drawLabMap();
}
function drawLabMap() { const c = $('#labMap'); c.width = c.clientWidth * (devicePixelRatio || 1); c.height = c.clientHeight * (devicePixelRatio || 1); drawMap && drawMap(c, stateAt(curW(), App.viewDay)); }
function onPick(hit) {
  if (App.picking && hit) { const i = hit.type === 'cell' ? hit.i : null; const x = hit.type === 'cell' ? hit.x : null; if (i != null) { App.picking.cb(x, hit.y); App.picking = null; updView(); } return; }
  App.sel = hit; scenes.lab && scenes.lab.select(hit);
  if (hit && hit.type === 'agent') toolTo('world');
  renderSide();
}
function toolTo(t) { App.tool = t; $$('#rail button').forEach(x => x.classList.toggle('on', x.dataset.tool === t)); }
function togglePlay() { App.playing = !App.playing; App.acc = 0; updPlay(); }
function updPlay() { const b = $('#tPlay'); if (!b) return; b.textContent = App.playing ? '정지' : '재생'; const w = curW(); $('#tbPlay').textContent = App.playing ? (w && App.viewDay < w.state.day ? '기록 재생 중' : '재생 중 · ' + App.speed + '×') : '정지'; $('#tbPlay').className = 'chip' + (App.playing ? ' on' : ''); }
function step(d) { const w = curW(); if (d > 0 && App.viewDay >= w.state.day) { if (!advance(w)) return; w.edited = Date.now(); autosave(); } setDay(clamp(App.viewDay + d, 0, w.state.day)); }
function setDay(d) {
  const w = curW(); d = clamp(Math.round(d), 0, w.state.day); App.viewDay = d; App.acc = 1;
  const st = stateAt(w, d); scenes.lab && scenes.lab.setState(st); updView(); renderSideLight();
}
function labLoop(dt, t) {
  const w = curW(); if (!w) return; const s = scenes.lab;
  if (App.playing) {
    App.acc += dt * App.speed * 1.6;
    if (App.acc >= 1) {
      App.acc = 0;
      if (App.viewDay < w.state.day) App.viewDay++;
      else if (App.viewDay >= MAX_DAY || !advance(w)) { App.playing = false; updPlay(); toast(`기록 한도 ${MAX_DAY}일에 도달했습니다.`); }
      else { App.viewDay = w.state.day; w.edited = Date.now(); autosave(); }
      const st = stateAt(w, App.viewDay); s && s.setState(st); updView(); renderSideLight();
      if (App.mode2d) drawLabMap();
    }
  }
  if (s && !App.mode2d) s.frame(App.playing && !RM ? Math.min(1, App.acc) : 1, t);
}
function updView() {
  const w = curW(), st = stateAt(w, App.viewDay);
  $('#sDay').textContent = App.viewDay; $('#sDate').textContent = dateLabel(App.viewDay);
  const wx = st.w; $('#sWx').innerHTML = `<span>${fmt(wx.T)} °C</span><span style="color:var(--water)">${fmt(wx.P)} mm</span><span>☼ ${fmt(wx.sun)} h</span>`;
  const past = App.viewDay < w.state.day;
  $('#sRO').innerHTML = App.picking ? `<span class="pickhint">지도에서 위치를 누르세요 · Esc 취소</span>` : past ? `<span class="ro">과거 탐색 중 · 읽기 전용 (기록 ${w.state.day}일)</span>` : '';
  $('#tDay').value = App.viewDay; $('#tDay').max = w.state.day;
  $('#tRec').textContent = `기록 ${w.state.day}일 · ${w.snaps.size}개 스냅샷`;
  const tr = $('#track'); tr.setAttribute('aria-valuenow', App.viewDay);
  $('#trHead').style.left = (App.viewDay / MAX_DAY * 100) + '%'; $('#trRec').style.width = (w.state.day / MAX_DAY * 100) + '%';
  updPlay();
  if (App.mode2d) drawLabMap();
}
function renderTop() {
  const w = curW(), P = PRESETS[w.pid]; $('#tbName').textContent = w.name;
  const par = w.parentId && byId(w.parentId);
  $('#tbInfo').innerHTML = `<span class="chip hide-m">${P.name}</span>` + (par ? `<span class="chip ev" title="원본 ${esc(par.name)}, ${w.forkDay}일 차에서 분기">⑂ ${esc(par.name)} · ${w.forkDay}일 분기</span>` : '<span class="chip hide-m">원본 세계</span>') + `<span class="chip hide-m mono">seed ${esc(w.seeds[w.seeds.length - 1].seed)}</span>`;
}
function renderTimeline() {
  const w = curW();
  $('#ticks').innerHTML = [0, 30, 60, 90, 120, 150, 180].map(d => `<span style="left:${d / MAX_DAY * 100}%">${d}</span>`).join('');
  const mk = [];
  for (const i of w.inputs) {
    if (i.kind === 'event') mk.push(`<div class="mk" style="left:${i.start / MAX_DAY * 100}%" title="${esc(inputLabel(i))}"></div>`);
    else mk.push(`<div class="mk env" style="left:${i.day / MAX_DAY * 100}%" title="${esc(inputLabel(i))} · ${i.day}일 입력"></div>`);
  }
  if (w.parentId) mk.push(`<div class="mk fork" style="left:${w.forkDay / MAX_DAY * 100}%;border-color:var(--event)" title="이 세계의 분기일"></div>`);
  $('#trMarks').innerHTML = mk.join('');
  // 가지: 이 세계에서 갈라진 세계들을 타임라인 아래 차선으로 그린다
  const kids = App.worlds.filter(x => x.parentId === w.id).sort((a, b) => a.forkDay - b.forkDay).slice(-4);
  const tr = $('#track'); tr.style.height = (38 + kids.length * 16) + 'px';
  const Wd = tr.clientWidth || 800;
  const X = d => d / MAX_DAY * Wd;
  $('#trBranches').innerHTML = `<svg width="${Wd}" height="${kids.length * 16 + 4}" viewBox="0 0 ${Wd} ${kids.length * 16 + 4}">${kids.map((c, k) => {
    const y = 10 + k * 16, x0 = X(c.forkDay), x1 = X(c.state.day), len = Math.max(1, x1 - x0) + 40, fresh = c.id === App.freshFork;
    return `<g data-goto="${c.id}" style="cursor:pointer"><path class="${fresh ? 'grow' : ''}" style="--len:${len}" d="M${x0} -16 C ${x0} ${y - 6}, ${x0 + 4} ${y}, ${x0 + 14} ${y} L ${Math.max(x0 + 14, x1)} ${y}" fill="none" stroke="var(--b)" stroke-width="3" stroke-dasharray="${fresh ? len + ' ' + len : '7 4'}" stroke-linecap="round"/><circle cx="${x0}" cy="-14" r="0"/><text x="${Math.max(x0 + 14, x1) + 6}" y="${y + 4}" font-size="11" fill="var(--b)">${esc(c.name)}</text><rect x="${x0}" y="${y - 7}" width="${Math.max(20, x1 - x0)}" height="14" fill="transparent"/></g>`;
  }).join('')}</svg>`;
  $$('#trBranches [data-goto]').forEach(g => g.onclick = e => { e.stopPropagation(); switchWorld(g.dataset.goto); });
  App.freshFork = null;
  const p = $('#treePanel'); if (!p.hidden) { p.innerHTML = treeSVG(w, true); bindTree(p); }
}
function renderLegend() {
  const w = curW(), P = PRESETS[w.pid];
  const items = P.species.filter(k => SPECIES[k].unit === 'agent').map(k => `<span><i style="background:${SPECIES[k].color}"></i>${SPECIES[k].name}</span>`);
  if (w.pid === 'forest') items.push('<span><i style="background:#8a6a43"></i>마른 토양</span>', '<span><i style="background:#e0632e"></i>산불</span>');
  if (w.pid === 'lake') items.push('<span><i style="background:#3cbf8a"></i>남조류 스컴</span>', '<span><i style="background:#8fd05a"></i>개구리밥</span>');
  if (w.pid === 'wetland') items.push('<span><i style="background:#b9ad6f"></i>갈대</span>', '<span><i style="background:#5f7d3a"></i>부들</span>');
  $('#legend').innerHTML = items.join('');
}

// ---------- side panels ----------
function renderSide() {
  const el = $('#side'), w = curW(), st = stateAt(w, App.viewDay);
  let h = selCard(w, st);
  if (App.tool === 'world') h += worldPanel(w, st);
  if (App.tool === 'species') h += speciesPanel(w, st);
  if (App.tool === 'env') h += envPanel(w, st);
  if (App.tool === 'events') h += eventsPanel(w, st);
  if (App.tool === 'multi') h += multiPanel(w);
  el.innerHTML = h; bindSide(el, w);
}
function renderSideLight() {
  // 재생 중엔 가벼운 갱신: 선택 카드와 world 타일만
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
    <dl class="kv" style="margin-top:8px"><dt>현재 행동</dt><dd style="font-family:var(--f-body)">${a.beh}</dd><dt>나이</dt><dd>${a.age < 25 && a.age >= 0 ? '어린 개체 · ' : ''}${a.age}일</dd><dt>위치(격자)</dt><dd>${a.x | 0}, ${a.y | 0}</dd><dt>이동 기록</dt><dd>최근 ${a.trail.length}일</dd><dt>활동 시간대</dt><dd style="font-family:var(--f-body)">${S.time}</dd><dt>먹이 관계</dt><dd style="font-family:var(--f-body);text-align:right">${S.links}</dd></dl>
    <div style="display:flex;gap:6px;margin-top:10px"><button class="btn sm" data-follow>Follow 카메라</button><button class="btn sm ghost" data-unsel>선택 해제</button></div></div>`;
  }
  const i = s.i, x = i % N, y = (i / N) | 0; let rows = '';
  if (w.pid === 'forest') {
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
  const P2 = w.pid === 'lake' ? `<dt>성층</dt><dd style="font-family:var(--f-body)">${st.strat ? '형성(표층−심층 >3 °C)' : '혼합'}</dd><dt>조류경보</dt><dd style="font-family:var(--f-body)">${alertLevel(m.mcCells)}</dd>` : w.pid === 'wetland' ? `<dt>수위</dt><dd>${fmt(st.L, 2)} m</dd>` : `<dt>표고 자실체</dt><dd>${fmt(st.fruit, 2)}</dd>`;
  return `<div class="sec"><div class="eyebrow">World</div><h2>${P.name}</h2><p class="muted" style="margin:2px 0 10px;font-size:13px">${P.region} · ${P.terrain}</p>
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
  return `<div class="sec"><div class="eyebrow">Species</div><h2>생물 ${P.species.length}종</h2><p class="muted" style="margin:2px 0 10px;font-size:13px">동물은 개체 단위로, 식생은 격자 피복으로, 균류·플랑크톤은 군집 지표로 계산합니다. 먹이망이 닫히지 않는 관계는 배경 자원층(곤충, 저서동물, 소형 어류)으로 처리합니다.</p><input type="search" id="spq" placeholder="종 이름 또는 학명 검색" style="width:100%;margin-bottom:10px" aria-label="종 검색"><div id="splist">${cards}</div></div>`;
}
function envPanel(w, st) {
  const P = PRESETS[w.pid], past = App.viewDay < w.state.day;
  const rows = P.vars.map(k => {
    const V = VARS[k]; const cur = st.p[k];
    const isTw = k === 'tw'; const cv = isTw && cur == null ? st.Tw : cur;
    const pend = App.envDraft && App.envDraft[k] !== undefined ? App.envDraft[k] : null;
    const val = pend != null ? pend : cv;
    return `<div class="var"><div class="h"><b>${V.name}</b><span class="no">#${String(V.no).padStart(2, '0')} · ${V.cat}</span></div>
    <div class="ctl"><input type="range" min="${V.min}" max="${V.max}" step="${V.step}" value="${val}" data-vr="${k}" aria-label="${V.name}"><input type="number" min="${V.min}" max="${V.max}" step="${V.step}" value="${(+val).toFixed(V.step < 1 ? (V.step < 0.1 ? 2 : 1) : 0)}" data-vn="${k}" aria-label="${V.name} 값"></div>
    <div class="cur"><span>현재 ${isTw && cur == null ? '자동(기온 추종) ' + fmt(cv) : fmt(cv, V.step < 1 ? 2 : 0)} ${V.unit}</span>${pend != null ? `<span class="chg">→ ${fmt(pend, V.step < 1 ? 2 : 0)}</span>` : ''}</div>
    <div class="muted" style="font-size:12.5px">${V.hint}</div><div class="aff">${V.affects.filter(a => P.metrics.includes(a) || a === 'herb' || a === 'fish').map(a => `<span class="chip wa">${METRICS[a].name}</span>`).join('')}</div></div>`;
  }).join('');
  const nPend = App.envDraft ? Object.keys(App.envDraft).length : 0;
  const hist = w.inputs.filter(i => i.kind === 'env');
  return `<div class="sec"><div class="eyebrow">Environment</div><h2>지속 조건</h2><p class="muted" style="margin:2px 0 4px;font-size:13px">값을 바꾼 뒤 적용하면 <b class="mono">${App.viewDay}일</b> 입력으로 기록되고 다음 틱부터 반영됩니다. 사건 효과는 이 값과 따로 저장됩니다.</p>${rows}</div>
  ${hist.length ? `<div class="sec"><h3>변경 기록</h3><div class="sched">${hist.map(i => `<div class="it"><span>${esc(inputLabel(i))}</span><span class="mono muted">${i.day}일</span>${i.inherited ? '<small>원본 세계에서 이어받음</small>' : ''}</div>`).join('')}</div></div>` : ''}
  <div class="applybar"><span>${nPend ? `변경 ${nPend}개 대기` : '변경 없음'}${past ? ' · 과거 시점' : ''}</span><span style="display:flex;gap:6px"><button class="btn sm ghost" data-envreset ${nPend ? '' : 'disabled'}>되돌리기</button><button class="btn sm primary" data-envapply ${nPend ? '' : 'disabled'}>${past ? '분기해서 적용' : '적용'}</button></span></div>`;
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
  return `<div class="sec"><div class="eyebrow">Events</div><h2>사건 예약</h2><p class="muted" style="margin:2px 0 10px;font-size:13px">시점·기간·강도를 정해 충격이나 개입을 예약합니다. 실행되면 타임라인에 마커가 남습니다.</p>
  <div class="evlist">${P.events.map(k => `<button data-ev="${k}" class="${k === t ? 'on' : ''}"><span>${EVENTS[k].name}</span><small>#${String(EVENTS[k].no).padStart(2, '0')} ${EVENTS[k].cat}</small></button>`).join('')}</div>
  <p style="font-size:13px;margin:12px 0 0">${E.desc}</p>
  <div class="form"><label>시작일<div><input type="number" min="${App.viewDay + 1}" max="${MAX_DAY}" value="${d.start}" data-ef="start"> 일 차 <span class="muted">(${dateLabel(d.start)})</span></div></label>${E.fields.map(F).join('')}
  ${E.spatial ? `<label>위치<div><span class="mono">(${d.cx}, ${d.cy})</span><button class="btn sm" data-pick>지도에서 선택</button></div></label>` : `<label>대상<div class="muted">생태계 전체</div></label>`}
  <button class="btn event" data-evadd>${App.viewDay < w.state.day ? '분기해서 예약' : '사건 예약'}</button></div></div>
  <div class="sec"><h3>이 세계의 사건</h3>${evs.length ? `<div class="sched">${evs.map(i => `<div class="it"><span>${esc(inputLabel(i))}</span><span class="chip ${status(i) === '진행 중' ? 'ev' : ''}" style="height:22px">${status(i)}</span>${i.inherited ? '<small>원본 세계에서 이어받음</small>' : ''}</div>`).join('')}</div>` : '<p class="muted" style="margin:0;font-size:13px">예약된 사건이 없습니다.</p>'}</div>`;
}
function multiPanel(w) {
  const root = rootOf(w), fam = App.worlds.filter(x => rootOf(x) === root);
  return `<div class="sec"><div class="eyebrow">Multiverse</div><h2>분기 트리</h2><p class="muted" style="margin:2px 0 8px;font-size:13px">가로축은 날짜입니다. 노드를 누르면 그 세계로 이동합니다.</p><div class="tree">${treeSVG(w, false)}</div></div>
  <div class="sec"><h3>세계 목록 · ${fam.length}개</h3><div class="wl">${fam.map(x => { const p = x.parentId && byId(x.parentId); return `<div class="w ${x.id === w.id ? 'cur' : ''}"><span style="width:10px;height:10px;border-radius:50%;background:${x.parentId ? 'var(--b)' : 'var(--a)'}"></span><div style="min-width:0"><div class="n">${esc(x.name)}</div><small>${p ? `${x.forkDay}일 분기 · ${esc(x.changed)}` : '원본'} · 기록 ${x.state.day}일</small></div><div style="display:flex;gap:4px">${x.id !== w.id ? `<button class="btn sm" data-goto="${x.id}">열기</button>` : '<span class="chip on">현재</span>'}${p ? `<button class="btn sm ghost" data-cmp="${x.id}" title="원본과 비교">비교</button>` : ''}</div></div>`; }).join('')}</div>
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
function switchWorld(id) { App.cur = id; const w = curW(); App.viewDay = Math.min(App.viewDay, w.state.day); App.sel = null; App.envDraft = null; teardownScenes(); enterLab(); autosave(); }
function bindSide(el, w) {
  $$('[data-unsel]', el).forEach(b => b.onclick = () => { App.sel = null; scenes.lab && scenes.lab.select(null); renderSide(); });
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
  $$('[data-vn]', el).forEach(r => r.onchange = () => draft(r.dataset.vn, r.value));
  const er = $('[data-envreset]', el); if (er) er.onclick = () => { App.envDraft = null; renderSide(); };
  const ea = $('[data-envapply]', el); if (ea) ea.onclick = () => {
    const ent = Object.entries(App.envDraft || {}); if (!ent.length) return;
    if (App.viewDay < w.state.day) { const [k, v] = ent[0]; openFork({ kind: 'env', key: k, value: v }); return; }
    for (const [k, v] of ent) commitInput({ kind: 'env', key: k, value: v }, null, true);
    toast(`${ent.map(([k, v]) => VARS[k].name).join(', ')} 변경을 ${App.viewDay}일 입력으로 기록했습니다. 다음 틱부터 반영됩니다.`);
    App.envDraft = null; renderSide(); renderTimeline();
  };
  // events
  $$('[data-ev]', el).forEach(b => b.onclick = () => { App.evType = b.dataset.ev; App.evDraft = null; renderSide(); });
  $$('[data-ef]', el).forEach(i => i.onchange = () => { const k = i.dataset.ef; App.evDraft[k] = k === 'target' ? i.value : +i.value; const y = el.scrollTop; renderSide(); $('#side').scrollTop = y; });
  $$('input[type=range][data-ef]', el).forEach(i => i.oninput = () => { i.nextElementSibling.textContent = i.value + (i.dataset.ef === 'rate' ? '%' : ''); });
  const pk = $('[data-pick]', el); if (pk) pk.onclick = () => { App.picking = { cb: (x, y) => { App.evDraft.cx = x; App.evDraft.cy = y; renderSide(); toast(`위치 (${x}, ${y})를 선택했습니다.`); } }; updView(); };
  const ad = $('[data-evadd]', el); if (ad) ad.onclick = () => {
    const d = App.evDraft, E = EVENTS[d.type];
    const inp = { kind: 'event', type: d.type, start: clamp(d.start, App.viewDay + 1, MAX_DAY), dur: E.fields.includes('duration') ? d.dur : 1, intensity: d.intensity, rate: d.rate, delta: d.delta, shift: d.shift, radius: d.radius, cx: d.cx, cy: d.cy, target: d.target };
    if (App.viewDay < w.state.day) { openFork(inp); return; }
    commitInput(inp, `${E.name} 예약 · ${inp.start}일 시작`);
  };
  // multiverse
  bindTree(el);
  $$('[data-cmp]', el).forEach(b => b.onclick = () => { const x = byId(b.dataset.cmp); App.an.a = x.parentId; App.an.b = x.id; App.an.day = Math.min(App.viewDay, x.state.day); location.hash = '#analysis'; });
  const rn = $('[data-rename]', el); if (rn) rn.onclick = () => { const v = $('#rename', el).value.trim(); if (v) { w.name = v; w.edited = Date.now(); renderTop(); renderSide(); autosave(); toast('이름을 바꿨습니다.'); } };
  const dw = $('[data-delw]', el); if (dw) dw.onclick = () => confirmDelete(w);
}
function commitInput(inp, msg, quiet) {
  const w = curW(); inp.id = nid('i'); inp.day = App.viewDay; inp.created = App.viewDay; inp.own = true;
  w.inputs.push(inp); w._view = null; w.edited = Date.now();
  w.log.push({ day: App.viewDay, text: '입력: ' + inputLabel(inp), kind: 'inp' });
  autosave(); renderTimeline(); if (!quiet) { toast(msg + ' · 다음 틱부터 반영됩니다.'); renderSide(); }
}

// ---------- FORK dialog ----------
function openFork(preset) {
  const w = curW(), P = PRESETS[w.pid], d = App.viewDay;
  App.playing = false; updPlay();
  const kind = preset ? (preset.kind === 'env' ? 'env' : 'event') : 'env';
  const vk = preset && preset.kind === 'env' ? preset.key : 'precip';
  const vv = preset && preset.kind === 'env' ? preset.value : (VARS[vk] ? stateAt(w, d).p[vk] : 100);
  modal(`<h2>여기서 세계 만들기</h2><p class="muted" style="margin:0 0 12px">선택한 시점의 전체 상태와 그때 예약된 사건을 이어받은 새 세계를 만듭니다. 원본 세계는 바뀌지 않습니다.</p>
  <dl class="kv" style="margin-bottom:12px"><dt>원본 세계</dt><dd style="font-family:var(--f-body)">${esc(w.name)}</dd><dt>분기일</dt><dd>${d}일 · ${dateLabel(d)}</dd><dt>이어받는 입력</dt><dd>${w.inputs.filter(i => (i.created ?? i.day) <= d).length}개</dd></dl>
  <div class="form" style="margin-top:0">
    <label>세계 이름<div><input type="text" id="fName" value="${esc('B · ' + (preset ? (preset.kind === 'env' ? VARS[preset.key].name + ' 변경' : EVENTS[preset.type].name) : '강수 −40%'))}" style="width:100%"></div></label>
    <label>변경할 조건<div><select id="fKind"><option value="env" ${kind === 'env' ? 'selected' : ''}>환경 변수</option><option value="event" ${kind === 'event' ? 'selected' : ''}>사건</option><option value="none">조건 그대로 (시드만)</option></select></div></label>
    <div id="fBody"></div>
    <label>시드<div><select id="fSeed"><option value="same">원본과 같은 시드 (기본 실험)</option><option value="new">새 시드 (반복 실험)</option></select></div></label>
  </div>
  <p class="note" style="margin-top:12px">적용 단위: 분기일 ${d}일의 입력으로 기록되고 ${d + 1}일 틱부터 반영됩니다.</p>
  <div class="acts"><button class="btn ghost" data-x>취소</button><button class="btn event" id="fGo">세계 만들기</button></div>`, root => {
    const body = $('#fBody', root);
    let evInp = preset && preset.kind === 'event' ? preset : null;
    const draw = () => {
      const k = $('#fKind', root).value;
      if (k === 'env') body.innerHTML = `<label>변수<div><select id="fVar">${P.vars.map(x => `<option value="${x}" ${x === vk ? 'selected' : ''}>#${VARS[x].no} ${VARS[x].name} (${VARS[x].unit})</option>`).join('')}</select></div></label><label>새 값<div><input type="number" id="fVal" value="${vv ?? ''}" step="any"> <span class="muted" id="fCur"></span></div></label>`;
      else if (k === 'event') body.innerHTML = evInp ? `<label>사건<div>${esc(inputLabel(evInp))}</div></label>` : `<label>사건<div><select id="fEv">${P.events.map(x => `<option value="${x}">${EVENTS[x].name}</option>`).join('')}</select></div></label><p class="muted" style="font-size:12.5px;margin:0">기본값으로 분기일 다음 날 시작합니다. 세부 값은 Events 패널에서 조절할 수 있습니다.</p>`;
      else body.innerHTML = '';
      const fv = $('#fVar', root); if (fv) { const upd = () => { const st = stateAt(w, d); const k2 = fv.value; $('#fCur', root).textContent = `현재 ${st.p[k2] == null ? '자동' : fmt(st.p[k2], 2)} ${VARS[k2].unit}`; }; fv.onchange = () => { $('#fVal', root).value = stateAt(w, d).p[fv.value] ?? ''; upd(); }; upd(); }
    };
    $('#fKind', root).onchange = draw; draw();
    $('#fGo', root).onclick = () => {
      const k = $('#fKind', root).value; let change = null;
      if (k === 'env') { const key = $('#fVar', root).value, V = VARS[key]; const raw = $('#fVal', root).value; const val = raw === '' && key === 'tw' ? null : clamp(+raw, V.min, V.max); change = { label: `${V.name} ${val == null ? '자동' : fmt(val, V.step < 1 ? 2 : 0) + ' ' + V.unit}`, input: { kind: 'env', key, value: val } }; }
      if (k === 'event') { const inp = evInp || (() => { const t = $('#fEv', root).value, E = EVENTS[t]; return { kind: 'event', type: t, start: d + 1, dur: E.dur, intensity: 0.8, rate: t === 'drought' ? 60 : 50, delta: 4, shift: 14, radius: 3, cx: 16, cy: 16, target: 'zacco' }; })(); inp.start = Math.max(inp.start, d + 1); change = { label: inputLabel(inp), input: inp }; }
      const nw = forkWorld(w, d, { name: $('#fName', root).value.trim() || '새 세계', change, newSeed: $('#fSeed', root).value === 'new' });
      closeModal(); App.envDraft = null; App.cur = nw.id; App.viewDay = d; autosave();
      teardownScenes(); enterLab(); toast(`"${nw.name}"을(를) ${d}일 차에서 만들었습니다. 재생하면 두 세계가 따로 진행됩니다.`);
    };
  });
}

// ---------- 타임라인에서 바로 가지 만들기 ----------
const QUICK = {
  forest: [['강수 −40%', { kind: 'env', key: 'precip', value: 60 }], ['30일 가뭄 −70%', { kind: 'event', type: 'drought', rate: 70, dur: 30 }], ['폭염 +5 °C · 10일', { kind: 'event', type: 'heat', delta: 5, dur: 10 }], ['벌목 80% · 계곡', { kind: 'event', type: 'logging', rate: 80, radius: 4, cx: 17, cy: 14, dur: 1 }]],
  wetland: [['상류 유량 40%', { kind: 'env', key: 'flow', value: 40 }], ['30일 가뭄 −70%', { kind: 'event', type: 'drought', rate: 70, dur: 30 }], ['하천 범람', { kind: 'event', type: 'flood', intensity: 0.8, dur: 4 }]],
  lake: [['인 유입 250%', { kind: 'env', key: 'pload', value: 250 }], ['폭염 +5 °C · 14일', { kind: 'event', type: 'heat', delta: 5, dur: 14 }], ['피라미 어획 70%', { kind: 'event', type: 'fishing', target: 'zacco', rate: 70, dur: 1 }]],
};
function hideForkPop() { const p = $('.forkpop'); p && p.remove(); }
function showForkPop() {
  hideForkPop(); const w = curW(), d = App.viewDay;
  const el = document.createElement('div'); el.className = 'forkpop'; el.style.left = clamp(d / MAX_DAY * 100, 8, 88) + '%';
  el.innerHTML = `<div class="fp-h"><b>${d}일 · ${dateLabel(d)}</b>에서 가지 만들기</div>${QUICK[w.pid].map(([l], k) => `<button data-q="${k}">${l}</button>`).join('')}<button data-q="custom" class="muted">조건 직접 고르기…</button>`;
  $('#track').appendChild(el);
  $$('[data-q]', el).forEach(b => b.onclick = e => { e.stopPropagation(); hideForkPop(); if (b.dataset.q === 'custom') { openFork(); return; } quickFork(...QUICK[w.pid][+b.dataset.q]); });
}
function quickFork(label, tmpl) {
  const w = curW(), d = App.viewDay;
  const inp = tmpl.kind === 'event' ? { intensity: 0.8, rate: 50, delta: 4, shift: 14, radius: 3, cx: 16, cy: 16, target: 'zacco', ...tmpl, start: d + 1 } : { ...tmpl };
  const horizon = Math.min(MAX_DAY, Math.max(w.state.day, d + 60));
  simulateTo(w, horizon);
  const nw = forkWorld(w, d, { name: 'B · ' + label, change: { label: inp.kind === 'env' ? inputLabel(inp) : inputLabel(inp), input: inp } });
  simulateTo(nw, horizon); autosave();
  App.freshFork = nw.id; renderTimeline(); renderSide();
  toast(`${d}일 차에서 "${nw.name}" 가지가 생겼습니다. 두 세계를 같은 카메라로 비교합니다.`);
  setTimeout(() => { if (route !== 'lab') return; App.an.a = w.id; App.an.b = nw.id; App.an.day = Math.min(horizon, d + 30); App.an.seedRuns = null; location.hash = '#analysis'; }, RM ? 300 : 1400);
}

// =================== ANALYSIS ===================
function openCompare() {
  const w = curW();
  if (w.parentId) { App.an.a = w.parentId; App.an.b = w.id; }
  else { const kid = App.worlds.find(x => x.parentId === w.id); if (kid) { App.an.a = w.id; App.an.b = kid.id; } else { toast('비교할 세계가 없습니다. 먼저 "여기서 세계 만들기"로 분기하세요.'); return; } }
  App.an.day = App.viewDay; App.an.seedRuns = null; location.hash = '#analysis';
}
function enterAnalysis() {
  if (!App.worlds.length) seedExample();
  let A = byId(App.an.a), B = byId(App.an.b);
  if (!A || !B || A.pid !== B.pid) {
    const kid = App.worlds.find(x => x.parentId); if (kid) { A = byId(kid.parentId); B = kid; } else { A = App.worlds[0]; B = App.worlds[0]; }
    App.an.a = A.id; App.an.b = B.id;
  }
  const P = PRESETS[A.pid];
  if (!App.an.metrics || !App.an.metrics.every(k => P.metrics.includes(k) || k === 'herb' || k === 'fish')) App.an.metrics = P.chain.map(c => c[0]).filter(k => METRICS[k]);
  const fam = App.worlds.filter(x => x.pid === A.pid);
  const opt = sel => fam.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)} (${x.state.day}일)</option>`).join('');
  const fork = forkInfo(A, B);
  $('#abar').innerHTML = `<span class="sel"><b style="background:var(--a)">A</b><select id="aSel" aria-label="기준 세계 A">${opt(A.id)}</select></span><span class="sel"><b style="background:var(--b)">B</b><select id="bSel" aria-label="실험 세계 B">${opt(B.id)}</select></span>
   <span class="chip ev">분기 ${fork.day}일 · ${dateLabel(fork.day)}</span>${fork.diffs.map(s => `<span class="chip wa">${esc(s)}</span>`).join('') || '<span class="chip">조건 차이 없음</span>'}
   <span style="flex:1"></span><div class="seg" role="group" aria-label="그래프 정렬"><button data-al="abs" class="${App.an.align === 'abs' ? 'on' : ''}">시뮬레이션 날짜</button><button data-al="since" class="${App.an.align === 'since' ? 'on' : ''}">분기 후 경과일</button></div>`;
  $('#aSel').onchange = e => { App.an.a = e.target.value; App.an.seedRuns = null; teardownScenes(); enterAnalysis(); };
  $('#bSel').onchange = e => { App.an.b = e.target.value; App.an.seedRuns = null; teardownScenes(); enterAnalysis(); };
  $$('[data-al]').forEach(b => b.onclick = () => { App.an.align = b.dataset.al; enterAnalysis2(); $$('[data-al]').forEach(x => x.classList.toggle('on', x === b)); });
  const common = Math.min(A.state.day, B.state.day);
  if (App.an.day <= fork.day && A.id !== B.id) App.an.day = Math.min(common, fork.day + 40);
  App.an.day = clamp(App.an.day, 0, Math.max(A.state.day, B.state.day));
  $('#abody').innerHTML = `<div class="twin"><div class="sc" id="scA"><canvas id="cvA" aria-label="세계 A 장면"></canvas><div class="tags" id="tagsA"></div><div class="lab"><b style="color:var(--a)">A</b>${esc(A.name)} · <span class="mono" id="dA"></span></div></div><div class="sc" id="scB"><canvas id="cvB" aria-label="세계 B 장면"></canvas><div class="tags" id="tagsB"></div><div class="lab"><b style="color:var(--b)">B</b>${esc(B.name)} · <span class="mono" id="dB"></span></div></div></div>
  <div style="display:flex;gap:10px;align-items:center;margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="anPlay">재생</button><input type="range" id="anDay" min="0" max="${Math.max(A.state.day, B.state.day)}" value="${App.an.day}" style="flex:1;min-width:160px" aria-label="비교 날짜"><span class="mono" id="anDayL"></span><label class="chip" style="cursor:pointer"><input type="checkbox" id="anDiff" ${App.an.diff !== false ? 'checked' : ''} style="margin:0"> 차이 격자 표시</label><span id="dfInfo" style="display:inline-flex;gap:6px;flex-wrap:wrap"></span><span class="muted" style="font-size:12.5px">공통 기록 0–${common}일 · 카메라 동기화</span></div>
  <div class="agrid"><div class="card2"><h3><span>그래프 · 같은 시간축</span><span class="legendA"><span><svg viewBox="0 0 26 8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--a)" stroke-width="2"/></svg>A 실선</span><span><svg viewBox="0 0 26 8"><line x1="0" y1="4" x2="26" y2="4" stroke="var(--b)" stroke-width="2" stroke-dasharray="5 3"/></svg>B 점선</span></span></h3>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px" id="mChips"></div><div class="charts" id="charts"></div></div>
  <div style="display:grid;gap:14px;align-content:start;min-width:0"><div class="card2"><h3>결과 설명</h3><p class="sentence" id="sentence"></p><p class="muted" style="font-size:12.5px;margin:10px 0 0" id="scope"></p></div>
  <div class="card2"><h3>변화 경로 <span class="muted" style="font-size:12px">모델 규칙에 기록된 연결</span></h3><div class="chain" id="chain"></div></div>
  <div class="card2"><h3><span>시드 반복 실행</span><button class="btn sm" id="seedRun">시드 5개로 실행</button></h3><div id="seedOut" class="muted" style="font-size:13px">같은 조건을 시드 5개로 다시 계산해 B−A 차이의 중앙값과 범위를 보여줍니다. 한 번의 실행에서 보인 차이가 우연인지 확인할 때 씁니다.</div></div>
  <div class="card2"><h3>근거 로그 · 선택 날짜 ±5일</h3><ul class="log" id="anLog"></ul></div></div></div>`;
  const sa = mkScene('A', $('#cvA'), A.pid, { zoom: 1.3 }), sb = mkScene('B', $('#cvB'), B.pid, { zoom: 1.3 });
  if (sa && sb) { let lock = false; sa.onCam = () => { if (lock) return; lock = true; sb.copyCamera(sa); lock = false; }; sb.onCam = () => { if (lock) return; lock = true; sa.copyCamera(sb); lock = false; }; }
  if (!sa) { drawFallback($('#cvA'), stateAt(A, App.an.day)); drawFallback($('#cvB'), stateAt(B, App.an.day)); }
  $('#anDay').oninput = e => setAnDay(+e.target.value);
  $('#anDiff').onchange = e => { App.an.diff = e.target.checked; setAnDay(App.an.day); };
  let anTimer = null; $('#anPlay').onclick = e => { if (anTimer) { clearInterval(anTimer); anTimer = null; e.target.textContent = '재생'; return; } e.target.textContent = '정지'; anTimer = setInterval(() => { if (route !== 'analysis' || App.an.day >= Math.max(A.state.day, B.state.day)) { clearInterval(anTimer); anTimer = null; const b = $('#anPlay'); if (b) b.textContent = '재생'; return; } setAnDay(App.an.day + 1); }, 220); };
  $('#seedRun').onclick = () => runSeeds(A, B);
  enterAnalysis2(); setAnDay(App.an.day);
}
function forkInfo(A, B) {
  // 공통 조상 시점과 조건 차이
  const anc = x => { const L = [x]; while (x.parentId && byId(x.parentId)) { x = byId(x.parentId); L.push(x); } return L; };
  let day = 0; if (B.parentId === A.id) day = B.forkDay; else if (A.parentId === B.id) day = A.forkDay; else { const la = anc(A), lb = anc(B); const common = la.find(x => lb.includes(x)); day = Math.min(...[A, B].map(z => { let y = z; while (y.parentId && y.parentId !== (common && common.id) && byId(y.parentId)) y = byId(y.parentId); return y === common ? z.state.day : y.forkDay; })); }
  const key = i => JSON.stringify([i.kind, i.key, i.value, i.type, i.start, i.dur, i.rate, i.delta, i.shift, i.intensity, i.sp, i.n, i.day]);
  const ka = new Set(A.inputs.map(key)), kb = new Set(B.inputs.map(key));
  const diffs = [...B.inputs.filter(i => !ka.has(key(i))).map(i => 'B: ' + inputLabel(i)), ...A.inputs.filter(i => !kb.has(key(i))).map(i => 'A: ' + inputLabel(i))];
  if (seedAt(A, MAX_DAY) !== seedAt(B, MAX_DAY)) diffs.push('시드 다름');
  return { day, diffs };
}
function enterAnalysis2() { drawCharts(); }
function setAnDay(d) {
  const A = byId(App.an.a), B = byId(App.an.b); d = clamp(Math.round(d), 0, Math.max(A.state.day, B.state.day)); App.an.day = d;
  const da = Math.min(d, A.state.day), db = Math.min(d, B.state.day);
  const sa = stateAt(A, da), sb = stateAt(B, db);
  const df = diffField(sa, sb);
  if (scenes.A) scenes.A.setState(sa); if (scenes.B) { scenes.B.setState(sb); scenes.B.setDiff(App.an.diff !== false ? df : null); }
  $('#dfInfo').innerHTML = df.exposed || df.flooded ? `${df.exposed ? `<span class="chip ev"><i style="background:var(--event)"></i>B에서 드러난 물가 ${df.exposed}격자</span>` : ''}${df.flooded ? `<span class="chip wa"><i style="background:var(--water)"></i>B에서만 잠긴 격자 ${df.flooded}</span>` : ''}` : `<span class="chip">물가 차이 없음</span>`;
  if (!scenes.A) { drawFallback($('#cvA'), sa); drawFallback($('#cvB'), sb); }
  $('#dA').textContent = `${da}일 · ${dateLabel(da)}${d > A.state.day ? ' (기록 끝)' : ''}`; $('#dB').textContent = `${db}일 · ${dateLabel(db)}${d > B.state.day ? ' (기록 끝)' : ''}`;
  $('#anDay').value = d; $('#anDayL').textContent = `${d}일`;
  updateCursor(); anLog();
}
// 1 = A에선 물, B에선 드러난 바닥 · 3 = B에서만 물에 잠김 · 2 = 다른 지표 차이가 큰 격자
function diffField(a, b) {
  const out = new Uint8Array(N * N); const T = getTerrain(a.pid); let exposed = 0, flooded = 0;
  const wet = (s, i) => a.pid === 'forest' ? wetCell(s, i) : s.L - T.elev[i] > 0.03;
  for (let i = 0; i < N * N; i++) {
    const wa = wet(a, i), wb = wet(b, i);
    if (wa && !wb) { out[i] = 1; exposed++; continue; }
    if (!wa && wb) { out[i] = 3; flooded++; continue; }
    let m = 0;
    if (a.pid === 'forest') m = Math.abs(b.und[i] - a.und[i]) / 70 + (a.fire[i] !== b.fire[i] ? 1 : 0) + Math.abs(canopyFrac(b, i) - canopyFrac(a, i)) * 2;
    else if (a.pid === 'wetland') m = Math.abs((b.cov.phragmites[i] + b.cov.typha[i] + b.cov.zizania[i]) - (a.cov.phragmites[i] + a.cov.typha[i] + a.cov.zizania[i])) * 3;
    else m = Math.abs(b.duck[i] - a.duck[i]) * 3 + Math.abs(b.trapa[i] - a.trapa[i]) * 3;
    if (m > 1) out[i] = 2;
  }
  out.exposed = exposed; out.flooded = flooded; return out;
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
  const all = [...new Set([...P.chain.map(c => c[0]), ...P.metrics])].filter(k => METRICS[k]);
  $('#mChips').innerHTML = all.map(k => `<button class="chip ${App.an.metrics.includes(k) ? 'on' : ''}" data-mk="${k}">${METRICS[k].name}</button>`).join('');
  $$('[data-mk]').forEach(b => b.onclick = () => { const k = b.dataset.mk; App.an.metrics = App.an.metrics.includes(k) ? App.an.metrics.filter(x => x !== k) : [...App.an.metrics, k]; drawCharts(); updateCursor(); });
  const maxD = Math.max(A.state.day, B.state.day), common = Math.min(A.state.day, B.state.day);
  const off = App.an.align === 'since' ? f.day : 0;
  $('#charts').innerHTML = App.an.metrics.map(k => chartSVG(k, seriesOf(A, k), seriesOf(B, k), { maxD, common, fork: f.day, off })).join('') || '<div class="empty">위에서 지표를 하나 이상 고르세요.</div>';
  $$('#charts svg').forEach(svg => {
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
    s += rest.length ? ', ' + rest.map(c => `${METRICS[c.k].name} 차이는 ${c.div.day}일 차부터 커졌습니다`).join(', ') + '.' : ', 이후 다른 경로 지표의 차이는 아직 기준을 넘지 않았습니다.';
  }
  $('#sentence').textContent = s;
  $('#scope').textContent = `판정 기준: 분기 이후 3일 연속 B−A가 A 변동폭의 5%를 넘은 첫날(개체수는 최소 2개체). ${f.diffs.length > 1 ? '조건이 둘 이상 달라 함께 바뀐 조건을 모두 표기했습니다: ' + f.diffs.join(', ') + '.' : ''} 결과는 이 시뮬레이션의 설정과 규칙을 설명합니다.`;
  updateCursor();
}
const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); if (c < 0xac00 || c > 0xd7a3) return b; return (c - 0xac00) % 28 ? a : b; };
function chartSVG(k, a, b, { maxD, common, fork, off }) {
  const M = METRICS[k], W = 600, H = 118, L = 44, R = 10, Tp = 8, Bt = 20;
  const vals = [...a, ...b].filter(v => v != null && !isNaN(v));
  let mn = Math.min(...vals), mx = Math.max(...vals); if (M.log) { mn = Math.log10(Math.max(1, mn)); mx = Math.log10(Math.max(10, mx)); }
  if (k === 'precip' || M.sp || k === 'richness') mn = Math.min(0, mn);
  if (mx - mn < 1e-6) { mx += 1; mn -= 1; } const pad = (mx - mn) * 0.08; mx += pad; if (mn !== 0) mn -= pad;
  const X = d => L + d / maxD * (W - L - R), Y = v => { if (M.log) v = Math.log10(Math.max(1, v)); return Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - Bt); };
  const line = (arr) => arr.map((v, d) => v == null ? null : `${X(d).toFixed(1)},${Y(v).toFixed(1)}`).filter(Boolean).join(' ');
  let s = `<div class="chart" data-k="${k}"><div class="ch"><span>${M.name} <span class="muted" style="font-size:12px">${M.unit}</span></span><span class="rd" data-rd="${k}"></span></div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${M.name} A·B 비교 그래프">`;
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
  $$('#charts .cur').forEach(l => { l.setAttribute('x1', x); l.setAttribute('x2', x); });
  $$('[data-rd]').forEach(el => {
    const k = el.dataset.rd, M = METRICS[k]; const a = seriesOf(A, k)[d], b = seriesOf(B, k)[d];
    const df = a != null && b != null ? b - a : null; const pct = a != null && b != null && a > 0 ? (b - a) / a * 100 : null;
    el.innerHTML = `<span style="color:var(--a)">A ${fmt(a, M.fmt)}</span><span style="color:var(--b)">B ${fmt(b, M.fmt)}</span><span>B−A ${df == null ? '—' : (df > 0 ? '+' : '') + fmt(df, M.fmt)}</span>${pct != null ? `<span>${pct > 0 ? '+' : ''}${pct.toFixed(1)}%</span>` : ''}`;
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
    const k = App.an.metrics.find(x => x !== 'precip') || 'richness', D = Math.min(A.state.day, B.state.day), M = METRICS[k];
    const diffs = [];
    for (let s = 1; s <= 5; s++) { const seed = 'rep-' + s; const ra = freshRun(A, D, seed).ms, rb = freshRun(B, D, seed).ms; diffs.push(ra.map((m, d) => (rb[d] ? (k === 'herb' ? rb[d].herb : rb[d][k]) : 0) - (k === 'herb' ? m.herb : m[k]))); }
    const med = [], lo = [], hi = [];
    for (let d = 0; d <= D; d++) { const v = diffs.map(x => x[d]).sort((p, q) => p - q); med.push(v[2]); lo.push(v[0]); hi.push(v[4]); }
    const W = 600, H = 120, L = 44, R = 10, Tp = 8, Bt = 18; const all = [...lo, ...hi]; let mn = Math.min(0, ...all), mx = Math.max(0, ...all); if (mx - mn < 1e-6) mx = mn + 1;
    const X = d => L + d / D * (W - L - R), Y = v => Tp + (1 - (v - mn) / (mx - mn)) * (H - Tp - Bt);
    const band = hi.map((v, d) => `${X(d)},${Y(v)}`).join(' ') + ' ' + lo.map((v, d) => `${X(d)},${Y(v)}`).reverse().join(' ');
    out.innerHTML = `<div style="color:var(--text);margin-bottom:6px">${M.name} · B−A · 실행 5회 · 0–${D}일</div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:120px"><polygon points="${band}" fill="rgba(138,182,207,.22)"/><line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line-2)" vector-effect="non-scaling-stroke"/><polyline points="${med.map((v, d) => `${X(d)},${Y(v)}`).join(' ')}" fill="none" stroke="var(--b)" stroke-width="2" vector-effect="non-scaling-stroke"/><text x="${L - 6}" y="${Y(mx) + 10}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${fmtAxis(mx)}</text><text x="${L - 6}" y="${Y(mn)}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${fmtAxis(mn)}</text><text x="${X(D)}" y="${H - 3}" text-anchor="end" font-size="10" fill="var(--faint)" font-family="IBM Plex Mono">${D}일</text></svg><div class="mono" style="font-size:12px;margin-top:4px">${D}일 차 B−A 중앙값 ${fmt(med[D], M.fmt)} · 범위 ${fmt(lo[D], M.fmt)} ~ ${fmt(hi[D], M.fmt)} · n=5</div><div style="font-size:12.5px;margin-top:4px">${M.name}${josa(M.name, '은', '는')} 그래프의 첫 지표를 씁니다. 선택한 지표 순서를 바꾸면 다른 지표로 다시 계산할 수 있습니다.</div>`;
  }, 30);
}

// =================== LIBRARY ===================
let libTab = 'eco';
function renderLibrary() {
  const tabs = [['eco', '생태계 12'], ['sp', '생물 100'], ['var', '환경 변수 30'], ['ev', '사건 40']];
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
$('#ctaExample').onclick = () => { const ex = App.worlds.find(w => w.name === 'B · 강수 −40%'); if (ex) { App.cur = ex.id; } else { const [A, B] = seedExample(); save(true); } App.an.a = curW().parentId || App.an.a; App.an.b = App.cur; App.an.day = 60; location.hash = '#analysis'; };
$('#ctaLab').onclick = e => { e.preventDefault(); const w = makeWorld({ pid: 'forest', name: `온대 산림 · 세계 ${App.worlds.filter(x => x.pid === 'forest').length + 1}` }); App.worlds.push(w); App.cur = w.id; App.viewDay = 0; autosave(); location.hash = '#lab'; };
(async function boot() {
  try { const m = await import('./scene.js'); Diorama = m.Diorama; drawMap = m.drawMap; }
  catch (e) { console.warn('3D 모듈을 불러오지 못해 2D 지도로 표시합니다.', e); }
  if (!load()) { seedExample(); save(true); }
  go(); requestAnimationFrame(loop);
})();
