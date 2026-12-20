// =====================================================================
//  파도처럼 생각이 몰려온다 — 메인 코드
//  3D 툴(블렌더, C4D 등)의 원리를 Three.js 코드로 직접 구현한다.
//  각 구역 제목의 [원리: ...] 표시가 발표 때 설명할 3D 프로그램 개념이다.
//
//  파일 구성
//    noise.js     노이즈 노드, 보간 함수
//    timeline.js  한 턴의 키프레임 (쌓임 → 솟음 → 부서짐 → 빈 화면)
//    paths.js     보이지 않는 흐름 경로 (스플라인 → 복제 → 트위스트)
//    atlas.js     사진·글자를 한 장에 모은 텍스처 아틀라스
//    fragments.js 사진·메모 조각 (등장 → 조각남 → 경로를 따라 흐름)
//    loader.js    days/ 폴더의 사진·메모·스캔 불러오기 (vite.config.js가 폴더를 읽어 줌)
//    placeholder.js 자료가 없을 때 쓰는 임시 사진·메모
//    spray.js     부서짐 — 끝에서 흰색으로 사라지는 물보라 점
//    main.js      장면·카메라·렌더링·패널 (이 파일)
// =====================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TURN, PHASES, TRACKS, P_UNROLL, sample, spinAt, phaseAt, keyPositions } from './timeline.js';
import { M, MAX_CLONES, P, controlPoints, updatePaths, setCloneCount, pointAt } from './paths.js';
import { fragmentMesh, fragmentMaterial, buildDay, updateFragments, resetFlow, seek, setInput, setBreak, setColor, currentItem, setCamera } from './fragments.js';
import { sprayMesh, sprayScale, updateSpray } from './spray.js';
import { placeholderDay } from './placeholder.js';
import { listDays, loadDay } from './loader.js';

// ---------- 장면 · 카메라 · 렌더러 ----------
// [원리: 카메라와 시점 / 렌더링]
// Scene = 3D 툴의 장면(아웃라이너), PerspectiveCamera = 원근 카메라,
// WebGLRenderer = 렌더 엔진. Fog(안개)는 멀리 있는 것일수록 흰 배경에 녹아들게 한다.
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0xffffff, 1);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xffffff, 13, 30);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 80);
const TARGET = new THREE.Vector3(0.3, -0.1, 0);   // 카메라가 바라보는 점

// [원리: 카메라와 시점 — 궤도 카메라]
// OrbitControls = 3D 툴의 뷰포트 회전(오빗). 드래그하면 TARGET을 중심으로 카메라가 돈다.
// damping(감속)을 켜면 손을 놓은 뒤에도 부드럽게 멈춘다. (⑤단계에서 범위 제한·기본 시점 복귀 추가)
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.copy(TARGET);
controls.enablePan = false;

// ---------- 스플라인 경로 보기 (설명용 선) ----------
// [원리: 점·선 — 와이어프레임 표시]
// 평소에는 경로가 보이지 않는다. 패널에서 켜면 각 복제 경로를 가는 회색 선으로 그린다.
// 선의 진하기: 시작(소용돌이 중심)은 연하게, 끝(부서지는 입술)으로 갈수록 진하게 → 흐름 방향을 읽을 수 있다.
const debug = new THREE.Group();
scene.add(debug);
const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 });
const lines = [];
for (let c = 0; c < MAX_CLONES; c++) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P[c], 3).setUsage(THREE.DynamicDrawUsage));
  const col = new Float32Array(M * 3);
  for (let m = 0; m < M; m++) { const v = 0.7 - 0.5 * (m / (M - 1)); col[m * 3] = col[m * 3 + 1] = col[m * 3 + 2] = v; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const line = new THREE.Line(g, lineMat);
  line.frustumCulled = false;
  debug.add(line);
  lines.push(line);
}
// 흐름 방향 표시: 경로마다 작은 점 하나가 시작 → 끝으로 미끄러진다
const dotGeo = new THREE.BufferGeometry();
const dotPos = new Float32Array(MAX_CLONES * 3);
dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3).setUsage(THREE.DynamicDrawUsage));
const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ color: 0x141a24, size: 5, sizeAttenuation: false }));
dots.frustumCulled = false;
debug.add(dots);
// 스케치에서 딴 제어점(CatmullRom 스플라인의 점): 완전히 풀린 C커브일 때 경로가 이 점들을 지난다
const cpGeo = new THREE.BufferGeometry().setFromPoints(controlPoints);
const cps = new THREE.Points(cpGeo, new THREE.PointsMaterial({ color: 0x9aa0a8, size: 6, sizeAttenuation: false }));
debug.add(cps);

// ---------- 조각 (사진·메모) ----------
scene.add(fragmentMesh);
setCamera(camera.position);
scene.add(sprayMesh);
let ready = false;

// ---------- 패널 (모디파이어 스택) ----------
const $ = id => document.getElementById(id);
const ui = {
  path: $('mPath'), clone: $('mClone'), twist: $('mTwist'), input: $('mIn'), brk: $('mBreak'),
  day: $('mDay'), dayInfo: $('dayInfo'), color: $('mColor'),
  vClone: $('vClone'), vTwist: $('vTwist'), time: $('tlTime'), play: $('play'), bar: $('bar'),
};
let cloneCount = +ui.clone.value;
ui.clone.addEventListener('input', () => {
  cloneCount = +ui.clone.value; ui.vClone.textContent = cloneCount; setCloneCount(cloneCount);
});
ui.twist.addEventListener('input', () => { ui.vTwist.textContent = (+ui.twist.value).toFixed(2); });
ui.input.addEventListener('change', () => setInput(ui.input.checked));
ui.brk.addEventListener('change', () => setBreak(ui.brk.checked));
ui.color.addEventListener('change', () => setColor(ui.color.checked));

// ---------- 자료 폴더 고르기 ----------
// days/ 안의 날짜 폴더 목록을 받아 선택 상자에 넣는다. 고르면 그 폴더의 자료로 한 턴을 새로 만든다.
// 폴더가 없거나 비어 있으면 임시 자료로 재생한다.
const fontsReady = document.fonts ? document.fonts.load('500 35px "Noto Sans KR"').catch(() => {}) : Promise.resolve();
let loadToken = 0;
async function useDay(name) {
  const token = ++loadToken;
  let list = null;
  if (name) {
    ui.dayInfo.textContent = '불러오는 중…';
    try {
      list = await loadDay(name, (k, n) => { if (token === loadToken) ui.dayInfo.textContent = `불러오는 중… ${k} / ${n}`; });
    } catch (e) { console.warn(e); }
    if (token !== loadToken) return;          // 그사이 다른 폴더를 골랐으면 버린다
  }
  await fontsReady;
  if (token !== loadToken) return;
  const empty = !list || !list.length;
  buildDay(empty ? placeholderDay() : list);
  ready = true;
  time = 0; resetFlow(); seek(time, cloneCount);
  if (!name) ui.dayInfo.textContent = '자료 폴더 · days/ (없으면 임시 자료)';
  else if (empty) ui.dayInfo.textContent = '이 폴더가 비어 있어 임시 자료로 재생';
  else {
    const c = k => list.filter(it => it.kind === k).length;
    ui.dayInfo.textContent = [c('photo') && `사진 ${c('photo')}`, c('memo') && `메모 ${c('memo')}`, c('scan') && `스캔 ${c('scan')}`].filter(Boolean).join(' · ');
  }
}
ui.day.addEventListener('change', () => { localStorage.setItem('tw-day', ui.day.value); useDay(ui.day.value); });
listDays().then(days => {
  for (const d of days) {
    const o = document.createElement('option');
    o.value = d.name;
    o.textContent = `${d.name.replace('~', ' ~ ')}  (${d.photos + d.scans}${d.memo ? ' + 메모' : ''})`;
    ui.day.appendChild(o);
  }
  // 지난번에 고른 폴더, 없으면 자료가 있는 첫 폴더
  const saved = localStorage.getItem('tw-day');
  const pick = days.find(d => d.name === saved) || days.find(d => d.photos + d.scans > 0 || d.memo);
  ui.day.value = saved === '' ? '' : pick ? pick.name : '';
  useDay(ui.day.value);
});

// ---------- 왼쪽 위 날짜·시각 ----------
// 지금 소용돌이로 들어오고 있는 자료의 날짜와 시각. 쌓임 단계에서만 보이고, 솟음부터는 흐려진다.
const stampEl = $('stamp');
let stampText = '';
function updateStamp() {
  const it = ready && ui.input.checked ? currentItem(time) : null;
  const show = it && time < PHASES[1].b * TURN;
  let text = '';
  if (it && it.date) {
    const [, m, d] = it.date.split('-').map(Number);
    text = `<b>${m}월 ${d}일</b>${it.label || ''}`;
  } else if (it) text = it.label || '';
  if (text !== stampText) { stampEl.innerHTML = text; stampText = text; }
  stampEl.style.opacity = show && text ? (time < PHASES[0].b * TURN ? 1 : 0.4) : 0;
}

const panel = $('panel'), tog = $('tog');
function setPanel(show) { panel.classList.toggle('hide', !show); tog.style.display = show ? 'none' : 'block'; }
tog.addEventListener('click', () => setPanel(true));
addEventListener('keydown', e => {
  if ((e.target.tagName === 'INPUT' && e.target.type === 'range') || e.target.tagName === 'SELECT') return;
  if (e.key === 'h' || e.key === 'H' || e.key === 'ㅗ') setPanel(panel.classList.contains('hide'));
});
if (innerWidth < 600) setPanel(false);

// ---------- 키프레임 타임라인 UI ----------
// 단계(쌓임/솟음/부서짐/빈 화면)를 띠로, 키프레임을 마름모로, 현재 위치를 세로선(플레이헤드)으로 표시.
// 타임라인을 누르거나 끌면 그 시점으로 이동한다 (3D 툴의 타임라인 스크럽).
ui.bar.innerHTML =
  PHASES.map(ph => `<div class="ph" style="left:${ph.a * 100}%;width:${(ph.b - ph.a) * 100}%"><i>${ph.name}</i></div>`).join('') +
  keyPositions().map(p => `<span class="k" style="left:${p * 100}%"></span>`).join('') +
  '<span class="head" id="head"></span>';
const head = $('head');
const phEls = [...ui.bar.querySelectorAll('.ph')];
let playing = true, scrubbing = false;
ui.play.addEventListener('click', () => { playing = !playing; ui.play.textContent = playing ? '일시정지' : '재생'; });
function scrubTo(e) {
  const r = ui.bar.getBoundingClientRect();
  setProgress(Math.min(0.9999, Math.max(0, (e.clientX - r.left) / r.width)));
}
ui.bar.addEventListener('pointerdown', e => { scrubbing = true; ui.bar.setPointerCapture(e.pointerId); scrubTo(e); });
ui.bar.addEventListener('pointermove', e => { if (scrubbing) scrubTo(e); });
ui.bar.addEventListener('pointerup', () => { scrubbing = false; });
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- 화면 크기 ----------
function resize() {
  const w = innerWidth, h = innerHeight, a = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = a;
  // 세로로 긴 화면에서도 전체가 들어오도록 카메라를 뒤로 뺀다
  const dist = 15 * Math.max(1, Math.pow(1.6 / a, 0.9));
  if (!resize.done) { camera.position.set(TARGET.x, TARGET.y + 0.4, dist); resize.done = true; }
  // 안개 거리도 카메라 거리에 맞춘다 → 세로로 긴 화면에서 카메라가 멀어져도 흐려지지 않게
  const k = dist / 15;
  scene.fog.near = 13 * k; scene.fog.far = 30 * k;
  for (const m of [fragmentMaterial, sprayMesh.material]) { m.uniforms.uFogNear.value = 13 * k; m.uniforms.uFogFar.value = 30 * k; }
  camera.updateProjectionMatrix();
  // 물보라 점 크기를 화면 해상도에 맞춤 (점 크기는 픽셀 단위라서)
  sprayScale.value = renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
new ResizeObserver(resize).observe(document.body);
resize();

// ---------- 시간 · 루프 ----------
// [원리: 시간과 움직임 / 키프레임 재생]
// requestAnimationFrame = 타임라인 재생 버튼. 매 프레임:
//   시간 증가 → 진행도 p 계산 → 키프레임 값 보간 → 경로(모디파이어 스택) 다시 계산 → 렌더
let time = 0;          // 한 턴 안에서 흐른 시간(초)
let clock = 0;         // 전체 흐른 시간 (흔들림 노이즈용)
function setProgress(p) { time = p * TURN; if (ready) seek(time, cloneCount); }

// 풀리기 시작하는 순간의 회전 각도 (매 턴 같은 값)
const SPIN_LOCK = spinAt(P_UNROLL);
const state = { unwind: 0, radius: 1, spin: 0, spinLock: SPIN_LOCK, twist: 1, count: cloneCount, t: 0 };
const tmpV = new THREE.Vector3();
let last = performance.now();

// ---------- 성능 표시 (F 키) ----------
// 화면 오른쪽 아래에 초당 프레임 수(fps)와 한 프레임 계산에 걸린 시간(ms)을 보여 준다. 60fps 확인용.
const fpsEl = document.createElement('div');
fpsEl.style.cssText = 'position:fixed;right:14px;bottom:12px;font:12px/1 "Noto Sans KR",sans-serif;color:#6b717b;font-variant-numeric:tabular-nums;display:none;pointer-events:none';
document.body.appendChild(fpsEl);
addEventListener('keydown', e => { if (e.key === 'f' || e.key === 'F' || e.key === 'ㄹ') fpsEl.style.display = fpsEl.style.display === 'none' ? 'block' : 'none'; });
let fpsAcc = 0, fpsN = 0, cpuAcc = 0;

function frame(now) {
  const t0 = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  clock += dt;
  if (playing && !scrubbing) {
    time += dt;
    if (time >= TURN) { time -= TURN; resetFlow(); }   // 한 턴이 끝나면 처음부터 같은 하루를 다시 (루프)
  }
  const p = time / TURN;

  // 키프레임 값 읽기
  state.unwind = sample(TRACKS.unwind, p);
  state.radius = sample(TRACKS.whirlRadius, p);
  state.spin = spinAt(p);
  state.twist = +ui.twist.value;
  state.count = cloneCount;
  state.t = clock;
  updatePaths(state);
  if (ready) updateFragments(time, dt, cloneCount, playing && !scrubbing);
  if (playing && !scrubbing) updateSpray(dt, clock);
  updateStamp();

  // 설명용 선 갱신
  debug.visible = ui.path.checked;
  if (debug.visible) {
    for (let c = 0; c < MAX_CLONES; c++) {
      lines[c].visible = c < cloneCount;
      if (c < cloneCount) lines[c].geometry.attributes.position.needsUpdate = true;
    }
    for (let c = 0; c < MAX_CLONES; c++) {
      if (c < cloneCount) pointAt(c, (clock * 0.12 + c * 0.071) % 1, tmpV);
      else tmpV.set(0, 0, -999);
      dotPos[c * 3] = tmpV.x; dotPos[c * 3 + 1] = tmpV.y; dotPos[c * 3 + 2] = tmpV.z;
    }
    dotGeo.attributes.position.needsUpdate = true;
    cps.visible = state.unwind > 0.95;
  }

  // 타임라인 UI
  head.style.left = p * 100 + '%';
  const cur = phaseAt(p);
  phEls.forEach((el, i) => el.classList.toggle('on', PHASES[i] === cur));
  ui.time.textContent = `${cur.name} · ${fmt(time)} / ${fmt(TURN)}`;

  controls.update();
  renderer.render(scene, camera);

  fpsAcc += dt; fpsN++; cpuAcc += performance.now() - t0;
  if (fpsAcc > 0.5) { fpsEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · 계산 ${(cpuAcc / fpsN).toFixed(1)}ms`; window.__tw.cpu = cpuAcc / fpsN; fpsAcc = 0; fpsN = 0; cpuAcc = 0; }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 브라우저 콘솔에서 확인용: __tw.setProgress(0.8) 처럼 특정 시점으로 이동할 수 있다
window.__tw = { setProgress, get p() { return time / TURN; }, pause: v => { playing = !v; } };
