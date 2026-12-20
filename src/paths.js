// =====================================================================
//  보이지 않는 흐름 경로 (스플라인 + 복제 + 트위스트)
//
//  3D 툴로 치면 이런 오브젝트 구성이다:
//
//    [스플라인]  스케치1의 C커브를 따라 찍은 제어점 → CatmullRomCurve3
//        ↓
//    [복제]      그 스플라인을 10~16개로 복제, 조금씩 어긋나게 (MoGraph 클로너)
//        ↓
//    [트위스트]  경로를 감아서 소용돌이로 만듦 (디포머/모디파이어)
//        ↓       감긴 정도(unwind)를 키프레임으로 풀면 → C커브로 솟음
//    [흔들림]    노이즈로 경로를 살짝 흔들어 살아있는 흐름처럼
//
//  경로 자체는 화면에 그리지 않는다. 사진·글 조각이 이 경로를 따라 흐르며 형태를 만든다.
//  (패널의 '스플라인 경로 보기'를 켜면 설명용으로 가는 선이 보인다.)
// =====================================================================
import * as THREE from 'three';
import { noise, ss, lerp } from './noise.js';

// ---------- 1. 스플라인: 스케치에서 딴 제어점 ----------
// [원리: 점·선 — 스플라인(곡선)]
// sketch1.jpg 위의 C커브를 따라 점을 찍은 좌표 (종이 기준, 오른쪽 +x, 위쪽 +y).
// 흐름 방향: 아래 가운데 → 오른쪽으로 휘며 → 오른쪽 벽을 타고 위로 → 위를 넘어 왼쪽 → 왼쪽 끝 입술이 위로 말림
const SKETCH_C = [
  [-0.06, -1.00], [-0.034, -0.80], [-0.006, -0.571], [0.109, -0.40], [0.337, -0.286],
  [0.68, -0.143], [0.909, 0.029], [0.994, 0.257], [0.937, 0.543], [0.737, 0.743],
  [0.394, 0.80], [0.051, 0.729], [-0.234, 0.60], [-0.491, 0.457], [-0.749, 0.371],
  [-0.934, 0.414], [-1.006, 0.557], [-0.991, 0.729],
];
// 종이 좌표 → 3D 월드 좌표로 옮기는 값 (크기와 위치)
const SCALE = 3.8;
const PAPER_C = [0.35, 0.2];  // 종이 위 C커브의 안쪽 중심
export const CENTER_C = new THREE.Vector2(1.7, 0.3);    // C커브의 중심 (월드)
// sketch2에서 소용돌이 중심은 C커브 중심보다 아래 → 소용돌이에서 C로 풀릴 때 '솟아오르는' 움직임이 생긴다
export const CENTER_W = new THREE.Vector2(1.45, -0.95); // 소용돌이 중심 (월드)
export const TILT = 0.95;  // 소용돌이 원판의 기울기 (sketch2의 납작한 타원 = 기울어진 원판을 정면에서 본 모습)

const toWorld = ([x, y], i, n) => {
  const u = i / (n - 1);
  // 깊이(z): 밑동은 화면 안쪽, 끝의 입술은 카메라 쪽으로 넘어온다 (부서지는 파도처럼)
  const z = lerp(-0.7, 0.9, ss(0.35, 1, u));
  return new THREE.Vector3((x - PAPER_C[0]) * SCALE + CENTER_C.x, (y - PAPER_C[1]) * SCALE + CENTER_C.y, z);
};
export const controlPoints = SKETCH_C.map((p, i) => toWorld(p, i, SKETCH_C.length));

// CatmullRomCurve3: 제어점을 모두 지나가는 부드러운 3D 곡선 (centripetal = 꺾이는 곳에서 덜 튀는 방식)
export const baseSpline = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal');

// 곡선 위를 같은 간격으로 M개 샘플링 (getSpacedPoints = 호 길이 기준 등간격)
export const M = 180;
const basePts = baseSpline.getSpacedPoints(M - 1);

// 샘플 점을 C커브 중심 기준의 극좌표(거리 r, 각도 phi)로 바꿔 둔다. 복제본을 '곡선 바깥/안쪽'으로 밀 때 쓴다.
const rB = new Float32Array(M), phiB = new Float32Array(M), zB = new Float32Array(M);
{
  let prev = 0;
  for (let m = 0; m < M; m++) {
    const p = basePts[m];
    const dx = p.x - CENTER_C.x, dy = p.y - CENTER_C.y;
    let a = Math.atan2(dy, dx);
    if (m > 0) { while (a - prev > Math.PI) a -= 2 * Math.PI; while (a - prev < -Math.PI) a += 2 * Math.PI; }
    prev = a;
    rB[m] = Math.hypot(dx, dy); phiB[m] = a; zB[m] = p.z;
  }
}
function baseAt(s, out) {
  const f = Math.min(M - 1.0001, Math.max(0, s * (M - 1))), i = Math.floor(f), t = f - i;
  out.r = lerp(rB[i], rB[i + 1], t); out.phi = lerp(phiB[i], phiB[i + 1], t); out.z = lerp(zB[i], zB[i + 1], t);
  return out;
}

// ---------- 2. 복제 (MoGraph 클로너) ----------
// [원리: 복제와 이펙터]
// 경로를 최대 16개 복제한다. 각 복제본은 단면 위의 한 점(해바라기 씨 배열)에 배치되어
// 나란히 흐르되, 가로(ox)·깊이(oz)로 조금씩 어긋나고 시작/끝 위치, 풀리는 타이밍도 조금씩 다르다.
export const MAX_CLONES = 16;
const clones = [];
let rnd = 7;
const rand = () => (rnd = rnd * 16807 % 2147483647) / 2147483647;
for (let c = 0; c < MAX_CLONES; c++) clones.push({ ox: 0, oz: 0, a: 0, b: 1, lag: 0, seed: rand() * 100 });

// 복제본마다 미리 계산해 두는 두 가지 모양
//   C 모양  : 완전히 풀린 상태 (스케치1)
//   W 모양  : 완전히 감긴 소용돌이 (스케치2), 반지름 1 기준
// 각 모양을 '점의 위치'가 아니라 '한 걸음마다 나아가는 방향(각도 th)과 걸음 길이(ds)'로 저장한다.
const SH = clones.map(() => ({
  thC: new Float32Array(M), dsC: new Float32Array(M), zC: new Float32Array(M), cC: new THREE.Vector2(),
  thW: new Float32Array(M), dsW: new Float32Array(M), zW: new Float32Array(M), cW: new THREE.Vector2(),
}));
const xs = new Float32Array(M), ys = new Float32Array(M);

// 점 목록 → 방향 각도(th)와 걸음 길이(ds)
function anglesOf(th, ds, cen) {
  let prev = 0, sx = 0, sy = 0;
  for (let m = 0; m < M; m++) { sx += xs[m]; sy += ys[m]; }
  cen.set(sx / M, sy / M);
  for (let m = 0; m < M - 1; m++) {
    const dx = xs[m + 1] - xs[m], dy = ys[m + 1] - ys[m];
    let a = Math.atan2(dy, dx);
    if (m > 0) { while (a - prev > Math.PI) a -= 2 * Math.PI; while (a - prev < -Math.PI) a += 2 * Math.PI; }
    prev = a; th[m] = a; ds[m] = Math.hypot(dx, dy);
  }
  th[M - 1] = th[M - 2]; ds[M - 1] = 0;
}

const tmp = { r: 0, phi: 0, z: 0 };
function buildC(c) {
  const k = clones[c], sh = SH[c];
  for (let m = 0; m < M; m++) {
    const s = k.a + (m / (M - 1)) * (k.b - k.a);
    baseAt(s, tmp);
    // 복제본 어긋남: 밑동에서는 넓게 벌어지고(스케치의 갈라지는 가닥), 입술 근처에서 다시 조금 벌어진다
    const w = 0.5 + 0.35 * (1 - ss(0, 0.35, s)) + 0.25 * ss(0.82, 1, s);
    const r = tmp.r + k.ox * w;
    xs[m] = CENTER_C.x + r * Math.cos(tmp.phi);
    ys[m] = CENTER_C.y + r * Math.sin(tmp.phi);
    sh.zC[m] = tmp.z + k.oz * 0.7;
  }
  anglesOf(sh.thC, sh.dsC, sh.cC);
}

const PHI_END = Math.PI * 0.5;   // 감긴 상태에서 경로 끝이 놓이는 각도 (소용돌이 맨 위)
const TURNS = 2.6;               // 트위스트 1일 때 감기는 바퀴 수
function buildW(c, turns) {
  const k = clones[c], sh = SH[c];
  for (let m = 0; m < M; m++) {
    const s = m / (M - 1);
    // 중심에서 바깥으로 갈수록 반지름이 커지는 나선. 복제본끼리는 반지름이 조금씩 달라 겹겹이 끼워진다.
    const r = 0.05 + 0.95 * Math.pow(s, 0.9) + k.ox * 0.115 * (0.3 + 0.7 * s);
    // (1-s)^1.5: 중심 쪽일수록 더 촘촘히 감긴다 → 중심으로 갈수록 빽빽한 소용돌이 (sketch2)
    const phi = PHI_END - turns * 2 * Math.PI * Math.pow(1 - s, 1.5) + k.ox * 0.15;
    xs[m] = r * Math.cos(phi); ys[m] = r * Math.sin(phi);
    // 깔때기: 중심일수록 화면 안쪽으로 (소용돌이에 입체감)
    sh.zW[m] = -0.35 * (1 - r) + k.oz * 0.1;
  }
  anglesOf(sh.thW, sh.dsW, sh.cW);
}

let curTwist = 1, curCount = 14;
export function setCloneCount(n) {
  curCount = n;
  rnd = 7;
  for (let c = 0; c < MAX_CLONES; c++) {
    const k = clones[c];
    // 해바라기 배열: 단면 원 안에 고르게 퍼짐 → 경로 다발이 납작한 띠가 아니라 부피를 가진 몸통이 된다
    const rr = Math.sqrt((c + 0.5) / n), ang = c * 2.39996 + 0.4;
    k.ox = rr * Math.cos(ang);   // 가로(곡선 바깥/안쪽) 어긋남, -1~1
    k.oz = rr * Math.sin(ang);   // 깊이 어긋남, -1~1
    k.a = rand() * 0.05;         // 시작 위치 어긋남
    k.b = 0.94 + rand() * 0.06;  // 끝 위치 어긋남
    k.lag = rand() * 0.1;        // 풀리기 시작하는 타이밍 어긋남
    buildC(c); buildW(c, TURNS * curTwist);
  }
}
function setTwist(tw) {
  if (tw === curTwist) return;
  curTwist = tw;
  for (let c = 0; c < MAX_CLONES; c++) buildW(c, TURNS * tw);
}
setCloneCount(14);

// 계산 결과: 복제본마다 M개의 3D 점 (x,y,z 반복)
export const P = clones.map(() => new Float32Array(M * 3));

// ---------- 3. 풀림 (트위스트를 키프레임으로 푸는 정도) ----------
// 경로 위치 s(0=중심, 1=끝)가 지금 얼마나 풀렸는지 0~1.
// 바깥(끝)부터 먼저 풀리고, 풀리는 '앞머리'가 중심 쪽으로 이동한다 — 고사리 순이 펴지듯.
const FRONT = 0.35;   // 풀리는 앞머리의 폭 (작을수록 감긴 부분과 펴진 부분의 경계가 뚜렷)
export function unrollAt(c, s, U) {
  const Uc = Math.min(1, Math.max(0, U * 1.12 - clones[c].lag));
  return ss(0, 1, (Uc * (1 + FRONT) - (1 - s)) / FRONT);
}

// ---------- 4. 모디파이어 스택 계산 ----------
// [원리: 모디파이어 — 트위스트(비틀기) 디포머 + 곡률 보간]
// 감긴 모양과 풀린 모양 사이를 '점의 위치'로 섞으면 경로가 녹아내리듯 움직여 부자연스럽다.
// 대신 '한 걸음마다 꺾이는 각도'를 섞은 뒤, 첫 점부터 한 걸음씩 이어 그린다(각도 적분).
// 그러면 말려 있던 종이가 펴지듯, 휘어 있던 정도가 풀리면서 모양이 자연스럽게 펴진다.
// state:
//   unwind  0~1  풀림 정도 (키프레임)
//   radius       소용돌이 반지름 (키프레임)
//   spin         소용돌이 회전 각도 (키프레임의 회전 속도를 쌓은 값)
//   spinLock     풀리기 시작하는 순간의 회전 각도 (풀리는 방향을 항상 같게 맞추는 데 씀)
//   twist        트위스트 세기 (패널 슬라이더, 1 = 기본)
//   count        복제 수
//   t            시간(초)
const uA = new Float32Array(M), thA = new Float32Array(M);
export function updatePaths(state) {
  const { unwind: U, radius: Rw, spin, spinLock, twist, count, t } = state;
  setTwist(twist);
  const cs = Math.cos(spin), sn = Math.sin(spin);
  for (let c = 0; c < count; c++) {
    const sh = SH[c], k = clones[c], out = P[c];
    // 감긴 각도를 2π(한 바퀴) 단위로 맞춰, 풀릴 때 항상 시계 반대 방향으로 펴지게 한다
    const d = sh.thC[M - 1] - (sh.thW[M - 1] + spinLock);
    const off = spin + Math.floor((d + 0.5 * Math.PI) / (2 * Math.PI)) * 2 * Math.PI;

    // (1) 각도 적분: 한 걸음씩 이어 그리기
    let x = 0, y = 0, sx = 0, sy = 0, su = 0;
    for (let m = 0; m < M; m++) {
      const u = unrollAt(c, m / (M - 1), U);
      const th = lerp(sh.thW[m] + off, sh.thC[m], u);
      const ds = lerp(sh.dsW[m] * Rw, sh.dsC[m], u);
      uA[m] = u; thA[m] = th;
      out[m * 3] = x; out[m * 3 + 1] = y;
      sx += x; sy += y; su += u;
      x += ds * Math.cos(th); y += ds * Math.sin(th);
    }
    // (2) 위치 맞추기: 모양의 무게중심을 소용돌이 자리 → C커브 자리로 옮긴다 (= 솟아오름)
    const G = su / M;
    const wx = CENTER_W.x + (sh.cW.x * cs - sh.cW.y * sn) * Rw;
    const wy = CENTER_W.y + (sh.cW.x * sn + sh.cW.y * cs) * Rw;
    const tx = lerp(wx, sh.cC.x, G), ty = lerp(wy, sh.cC.y, G);
    const dx = tx - sx / M, dy = ty - sy / M;

    for (let m = 0; m < M; m++) {
      const u = uA[m], th = thA[m];
      const X = out[m * 3] + dx, Y = out[m * 3 + 1] + dy;
      // (3) 기울이기: 감긴 부분은 기울어진 원판 위에 놓인다
      const tau = (1 - u) * TILT, ly = Y - ty;
      // (4) [원리: 노이즈 디스플레이스] 진행 방향의 옆으로 살짝 흔들기
      const s = m / (M - 1);
      const wob = noise(k.seed, s * 4 - t * 0.22, t * 0.05) * 0.12;
      out[m * 3]     = X - Math.sin(th) * wob;
      out[m * 3 + 1] = ty + ly * Math.cos(tau) + Math.cos(th) * wob;
      out[m * 3 + 2] = lerp(sh.zW[m] * Rw, sh.zC[m], u) - ly * Math.sin(tau) + noise(k.seed + 50, s * 3, t * 0.07) * 0.1;
    }
  }
}

// 복제본 c의 위치 s(0~1)에 있는 점
export function pointAt(c, s, out) {
  const arr = P[c];
  const f = Math.min(M - 1.0001, Math.max(0, s * (M - 1))), i = Math.floor(f), t = f - i;
  const o = i * 3;
  out.set(lerp(arr[o], arr[o + 3], t), lerp(arr[o + 1], arr[o + 4], t), lerp(arr[o + 2], arr[o + 5], t));
  return out;
}
