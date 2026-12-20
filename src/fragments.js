// =====================================================================
//  조각 (입력되는 하루의 사진·메모)
//
//  한 자료가 거치는 과정:
//    1) 등장   : 사진 한 장 / 메모 한 줄이 흐름(경로) 위에 온전한 모습으로 나타나
//               큰 사진 그대로 경로를 따라 실려 간다 (경로 방향으로 살짝 기울어짐)
//    2) 조각남 : 타임라인의 '조각남' 키프레임이 자기 차례에 오면, 실려 가던 그 자리에서
//               사진은 작은 타일과 점으로, 메모는 글자로 하나씩 떨어져 나간다
//    3) 흐름   : 조각들이 여러 경로에 나뉘어 실려 흐르며 파도의 몸통을 만든다
//               (쌓임 단계에서는 소용돌이 안쪽으로 가라앉아 중심이 빽빽해지고,
//                솟음 단계에서 경로가 풀리면 끝 쪽으로 흘러간다)
//
//  [원리: 복제와 이펙터 / 인스턴싱]
//  수천 개의 조각을 각각 오브젝트로 만들면 느리다. 사각형 판 하나를 '인스턴스'로 수천 번 복제하고,
//  복제본마다 위치·방향·크기·UV만 다르게 준다 (= MoGraph 클로너 + 이펙터, 블렌더의 인스턴스).
//  → 그리기 호출 1번으로 전부 렌더링.
// =====================================================================
import * as THREE from 'three';
import { atlasTexture, addPhoto, addGlyph, resetAtlas, layoutAtlas } from './atlas.js';
import { pointAt, unrollAt } from './paths.js';
import { ss, lerp, clamp01 } from './noise.js';
import { TURN, PHASES, TRACKS, sample } from './timeline.js';
import { spawnSpray, clearSpray } from './spray.js';

const TILE = 0, GLYPH = 1, DOT = 2;
const MAX = 24000;
const ACC_END = PHASES[0].b * TURN;     // 쌓임 단계가 끝나는 시각(초)
const RISE_START = PHASES[1].a * TURN;  // 솟음 시작
const BREAK_END = PHASES[2].b * TURN;   // 부서짐 끝

// ---------- 인스턴스 지오메트리 ----------
// 기본 모양 = 1×1 사각형 판 (점 4개, 면 2개). 이것을 MAX번 인스턴싱한다.
const plane = new THREE.PlaneGeometry(1, 1);
const geo = new THREE.InstancedBufferGeometry();
geo.index = plane.index;
geo.setAttribute('position', plane.attributes.position);
geo.setAttribute('uv', plane.attributes.uv);

const aPos = new Float32Array(MAX * 3);    // 위치
const aDir = new Float32Array(MAX * 3);    // 경로 진행 방향 (스플라인에 정렬할 때 씀)
const aSize = new Float32Array(MAX * 2);   // 가로, 세로 크기
const aUV = new Float32Array(MAX * 4);     // 아틀라스에서 보여 줄 UV 사각형
const aState = new Float32Array(MAX * 3);  // 정렬 정도(0=정면, 1=경로 방향), 불투명도, 흰색으로 바랜 정도
const aKind = new Float32Array(MAX);       // 0 타일, 1 글자, 2 점
const inst = (arr, n, dynamic) => {
  const a = new THREE.InstancedBufferAttribute(arr, n);
  if (dynamic) a.setUsage(THREE.DynamicDrawUsage);
  return a;
};
geo.setAttribute('iPos', inst(aPos, 3, true));
geo.setAttribute('iDir', inst(aDir, 3, true));
geo.setAttribute('iSize', inst(aSize, 2, true));
geo.setAttribute('iUV', inst(aUV, 4, false));
geo.setAttribute('iState', inst(aState, 3, true));
geo.setAttribute('iKind', inst(aKind, 1, false));
geo.instanceCount = 0;

// ---------- 셰이더 (머티리얼 노드를 코드로) ----------
// [원리: 노드 — 셰이더 / 스플라인에 정렬]
// 버텍스 셰이더: 판의 가로축을 경로의 진행 방향(iDir)에 맞추고, 세로축은 카메라 쪽을 보게 한다.
//               (C4D의 '스플라인에 정렬' 태그와 같은 효과)
// 프래그먼트 셰이더: 사진은 밝기를 구해 먹색~흰색으로 바꾸고(흑백 처리), 글자와 점은 먹색으로 칠한다.
export const fragmentMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: {
    uMap: { value: atlasTexture },
    uInk: { value: new THREE.Color(0.08, 0.10, 0.14) },
    uColor: { value: 0 },                // 1이면 사진 원본 색
    uFogNear: { value: 13 }, uFogFar: { value: 30 },
  },
  vertexShader: /* glsl */`
    attribute vec3 iPos; attribute vec3 iDir; attribute vec2 iSize; attribute vec4 iUV;
    attribute vec3 iState; attribute float iKind;
    uniform float uFogNear, uFogFar;
    varying vec2 vUv; varying vec2 vQ; varying float vA; varying float vW; varying float vKind; varying float vFog;
    void main(){
      vec3 toCam = normalize(cameraPosition - iPos);
      float tl = length(iDir);
      vec3 t = tl > 1e-5 ? iDir / tl : vec3(1.0, 0.0, 0.0);
      vec3 ay0 = cross(toCam, t);
      float al = length(ay0);
      ay0 = al > 1e-5 ? ay0 / al : vec3(0.0, 1.0, 0.0);
      // 정렬 0: 화면에 똑바로(온전한 사진·메모) / 정렬 1: 경로 방향을 따라 눕는다(흐르는 조각)
      vec3 ax = mix(vec3(1.0, 0.0, 0.0), t, iState.x);
      vec3 ay = mix(vec3(0.0, 1.0, 0.0), ay0, iState.x);
      ax = length(ax) > 1e-3 ? normalize(ax) : t;
      ay = length(ay) > 1e-3 ? normalize(ay) : ay0;
      vec3 p = iPos + ax * position.x * iSize.x + ay * position.y * iSize.y;
      vec4 mv = viewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      vUv = mix(iUV.xy, iUV.zw, uv);
      vQ = uv; vA = iState.y; vW = iState.z; vKind = iKind;
      vFog = smoothstep(uFogNear, uFogFar, -mv.z);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D uMap; uniform vec3 uInk; uniform float uColor;
    varying vec2 vUv; varying vec2 vQ; varying float vA; varying float vW; varying float vKind; varying float vFog;
    void main(){
      vec3 col; float a;
      if (vKind < 0.5) {
        // 사진 타일: 밝기 → 먹색(어두움)~종이색(밝음)
        vec4 tx = texture2D(uMap, vUv);
        float l = dot(tx.rgb, vec3(0.299, 0.587, 0.114));
        vec3 g = mix(uInk, vec3(0.965), smoothstep(0.04, 0.96, l));
        col = mix(g, tx.rgb, uColor); a = tx.a;
      } else if (vKind < 1.5) {
        // 글자: 아틀라스의 흰 글자 모양을 먹색으로
        a = texture2D(uMap, vUv).a; col = uInk;
      } else {
        // 점: 동그란 먹물 방울
        float d = length(vQ - 0.5);
        a = smoothstep(0.5, 0.28, d); col = uInk;
      }
      col = mix(col, vec3(1.0), max(vW, vFog));   // 흰색으로 바래기 + 안개
      a *= vA;
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a);
    }`,
});

export const fragmentMesh = new THREE.Mesh(geo, fragmentMaterial);
fragmentMesh.frustumCulled = false;

// ---------- 조각 데이터 (조각마다 하나씩) ----------
let N = 0;
const fItem = new Int16Array(MAX), fKind = new Uint8Array(MAX);
const lx = new Float32Array(MAX), ly = new Float32Array(MAX), lz = new Float32Array(MAX); // 온전한 모습일 때 자료 안에서의 위치
const wW = new Float32Array(MAX), wH = new Float32Array(MAX);       // 온전할 때 크기
const flW = new Float32Array(MAX), flH = new Float32Array(MAX);     // 흐를 때 크기
const fC = new Uint8Array(MAX);                                     // 실려 갈 경로 번호
const fS = new Float32Array(MAX), fSRest = new Float32Array(MAX), fSEntry = new Float32Array(MAX);
const fV = new Float32Array(MAX), fRel = new Uint8Array(MAX);       // 흐르는 속도, 풀려나 흐르기 시작했는지
const jr = new Float32Array(MAX), jz = new Float32Array(MAX);       // 경로에서 살짝 비껴난 정도 (몸통에 두께)
const delay = new Float32Array(MAX), tBreak = new Float32Array(MAX), alpha0 = new Float32Array(MAX);
const sBr = new Float32Array(MAX), broken = new Uint8Array(MAX);  // 부서지는 위치(끝 근처), 이미 부서졌는지

export const items = [];   // 자료 목록 (시간순)

let rs = 1;
const rand = () => (rs = rs * 16807 % 2147483647) / 2147483647;
const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;

function addFrag(item, kind, x, y, w, h, fw, fh, uv, a) {
  if (N >= MAX) return -1;
  const i = N++;
  fItem[i] = item; fKind[i] = kind; lx[i] = x; ly[i] = y; lz[i] = 0;
  wW[i] = w; wH[i] = h; flW[i] = fw; flH[i] = fh; alpha0[i] = a;
  aUV.set(uv, i * 4); aKind[i] = kind;
  fC[i] = Math.floor(rand() * 16);
  fSEntry[i] = (rand() - 0.5) * 0.05;   // 조각날 때 사진 자리에서 경로 앞뒤로 살짝 흩어지는 정도
  // 가라앉을 깊이: 중심(0) 쪽에 더 많이 → 중심으로 갈수록 빽빽하고 진해진다 (뇌처럼 겹겹이)
  fSRest[i] = 0.03 + 0.87 * Math.pow(rand(), 1.7);
  jr[i] = gauss() * 0.17; jz[i] = gauss() * 0.22;
  delay[i] = rand() * 1.6;              // 한꺼번에가 아니라 조각이 하나씩 떨어져 나가게
  // 부서지는 자리: 경로 끝 근처에서 조각마다 조금씩 다르게 → 한 줄로 잘린 듯 보이지 않게
  sBr[i] = 0.935 + rand() * 0.05;
  return i;
}

// 글자 목록을 한 줄 최대 max자로 나눈다. 띄어쓰기에서 끊고, 띄어쓰기 없이 긴 덩어리(주소 등)는 그냥 자른다
const WRAP = 12;
const INK_DOTS = false;   // 사진·메모에서 나오는 작은 잉크 점 조각 (false = 만들지 않음)
function wrapChars(chars, max) {
  const lines = [];
  let cur = [];
  for (let i = 0; i < chars.length;) {
    // 다음 낱말(띄어쓰기 전까지)
    let j = i;
    while (j < chars.length && chars[j][0] !== ' ') j++;
    let word = chars.slice(i, j);
    while (word.length > max) {                       // 한 줄보다 긴 낱말
      if (cur.length) { lines.push(cur); cur = []; }
      lines.push(word.slice(0, max)); word = word.slice(max);
    }
    if (cur.length && cur.length + word.length > max) { lines.push(cur); cur = []; }
    cur.push(...word);
    // 띄어쓰기는 줄 가운데에서만 넣는다
    while (j < chars.length && chars[j][0] === ' ') { if (cur.length && cur.length < max) cur.push(chars[j]); j++; }
    i = j;
  }
  while (cur.length && cur[cur.length - 1][0] === ' ') cur.pop();
  if (cur.length) lines.push(cur);
  return lines;
}

// ---------- 하루(또는 일주일)치 자료 → 조각으로 ----------
// dayItems: loader.js / placeholder.js가 만든 자료 목록
//   { kind:'photo', when, date, label, source }  사진
//   { kind:'memo',  when, date, label, text }    메모 한 줄
//   { kind:'scan',  when, date, label, points, lums }  스캔 점 구름
export function buildDay(dayItems) {
  N = 0; rs = 1; items.length = 0;
  const list = dayItems.map((it, i) => ({ ...it, order: i }));
  list.sort((a, b) => a.when - b.when || a.order - b.order);   // 시간순

  const n = list.length;
  if (!n) { geo.instanceCount = 0; return; }
  const mn = list[0].when, mx = list[n - 1].when;
  const nPhotos = list.filter(it => it.kind === 'photo').length;
  const nScans = list.filter(it => it.kind === 'scan').length;
  resetAtlas();
  layoutAtlas(nPhotos);

  // 자료 수에 맞춰 조각 수를 나눈다 → 자료가 적어도 파도가 보이고, 많아도 느려지지 않게
  //  · 자료가 많을수록 한 장은 조금 작게(그래도 읽히는 크기), 타일은 굵게, 점은 적게
  const L = Math.min(1.5, Math.max(0.95, 1.5 * Math.sqrt(12 / n)));            // 온전한 사진의 긴 변
  const across = Math.round(Math.min(14, Math.max(6, 14 * Math.sqrt(10 / Math.max(1, nPhotos))))); // 가로 타일 수
  // 잉크 점(사진의 어두운 곳에서 생기는 점, 글자 주변 가루): 지금은 끔 → 타일과 글자만으로 흐름을 만든다
  //  다시 켜려면 INK_DOTS를 true로
  const dotsPerPhoto = INK_DOTS ? Math.round(Math.min(2200, Math.max(20, 9000 / Math.max(1, nPhotos)))) : 0;
  const dotsPerScan = Math.round(Math.min(1800, Math.max(300, 6000 / Math.max(1, nScans))));
  const hold = 2.2;
  // 메모 글자: 글자 크기와 한 줄 글자 수, 글자 하나에 붙는 잉크 가루 수
  const memoChars = list.reduce((sum, it) => sum + (it.kind === 'memo' ? it.text.length : 0), 0);
  const memoH = Math.min(0.3, Math.max(0.19, L * 0.2));
  const dotsPerGlyph = INK_DOTS ? Math.round(Math.min(9, Math.max(1, 3000 / Math.max(1, memoChars)))) : 0;

  // 메모 글자는 사진 조각 뒤에 따로 만든다 → 그리는 순서가 나중이라 사진에 가려지지 않는다
  const memoJobs = [];
  // 등장 순서의 간격: 자료마다 '무게'만큼 시간을 차지한다 (긴 메모일수록 다음 자료가 조금 늦게 나옴)
  const weight = it => it.kind === 'memo' ? 1 + it.text.length / 25 : 0.6;
  const wTotal = list.reduce((sum, it) => sum + weight(it), 0);
  let wAcc = 0, memoK = 0;
  list.forEach((it, k) => {
    const wRank = (wAcc + weight(it) / 2) / wTotal;
    wAcc += weight(it);
    // 등장 시각: 실제 시각의 비율과 순서를 반반 섞어 쌓임 단계(0~18초) 안에 배치
    const f = 0.3 * ((it.when - mn) / Math.max(1, mx - mn)) + 0.7 * wRank;
    const tAppear = 0.4 + f * (ACC_END - 2.5);
    // 조각나는 시각: '조각남' 트랙이 이 자료의 차례(q)를 넘는 순간 (키프레임으로 조절)
    const q = (k + 0.5) / n;
    let pSh = 0;
    while (pSh < 1 && sample(TRACKS.shatter, pSh) < q) pSh += 0.002;
    const isMemo = it.kind === 'memo';
    // 메모는 소용돌이 바깥쪽(빽빽한 중심과 겹치지 않는 곳)에 띄운다
    // (메모는 황금비 간격으로 바깥 고리 둘레에 고르게 흩어 놓아 서로 덜 겹치게)
    const sEntry = isMemo ? 0.62 + 0.35 * ((memoK++ * 0.618034) % 1) : 0.62 + rand() * 0.35;
    // 메모는 읽을 만큼만 온전히 머문다 (글이 길수록 조금 더). 사진은 '조각남' 트랙 차례대로
    const readT = Math.min(3.0, Math.max(1.6, 0.9 + 0.05 * (it.text || '').length));
    const shPlan = isMemo ? Math.min(Math.max(tAppear + hold, pSh * TURN), tAppear + readT) : Math.max(tAppear + hold, pSh * TURN);
    const item = {
      kind: it.kind, label: it.label, date: it.date, when: it.when,
      tAppear, shPlan,
      c: Math.floor(rand() * 10),      // 실려 갈 경로 (복제 경로 중 하나)
      sEntry, sRest: isMemo ? sEntry - 0.05 : Math.max(0.3, sEntry - 0.15 - rand() * 0.2),  // 처음 놓이는 자리, 가라앉는 자리
      // 앞뒤로 조금씩 어긋나게 (겹쳐도 구분되게). 메모는 사진보다 카메라 쪽으로 띄워 읽히게
      dz: it.kind === 'memo' ? 0.45 + rand() * 0.25 : (rand() - 0.5) * 0.5,
      spin: rand() * 6.28,             // 스캔이 처음 놓이는 각도
      s: -1, rel: 0, sh: -1, rot: 0,
      pos: new THREE.Vector3(), ax: new THREE.Vector3(1, 0, 0), ay: new THREE.Vector3(0, 1, 0), az: new THREE.Vector3(0, 0, 1),
    };
    const idx = items.length;
    items.push(item);

    if (it.kind === 'photo') {
      const ph = addPhoto(it.source);
      if (!ph) return;
      const W = ph.aspect >= 1 ? L : L * ph.aspect, H = ph.aspect >= 1 ? L / ph.aspect : L;
      const tile = L / across, cols = Math.max(1, Math.round(W / tile)), rows = Math.max(1, Math.round(H / tile));
      const [u0, v0, u1, v1] = ph.uv;
      // (1) 타일: 사진을 격자로 자른 조각
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const tw = W / cols, th = H / rows;
        const uv = [u0 + (u1 - u0) * cx / cols, v0 + (v1 - v0) * cy / rows, u0 + (u1 - u0) * (cx + 1) / cols, v0 + (v1 - v0) * (cy + 1) / rows];
        // 흐를 때는 작게 → 무거운 덩어리가 아니라 잘게 부서진 기억처럼
        const fs = Math.min(0.62, 0.075 / Math.max(tw, th));
        addFrag(idx, TILE, -W / 2 + (cx + 0.5) * tw, -H / 2 + (cy + 0.5) * th, tw * 1.01, th * 1.01, tw * fs, th * fs, uv, 0.95);
      }
      // (2) 점: 사진의 어두운 곳일수록 점이 많이 생긴다 (밝기 기반 점묘)
      let made = 0, tries = 0;
      while (made < dotsPerPhoto && tries < dotsPerPhoto * 30) {
        tries++;
        const px = Math.floor(rand() * ph.w), py = Math.floor(rand() * ph.h);
        const dark = 1 - ph.lum[py * ph.w + px];
        if (rand() > Math.pow(dark, 1.4) * 1.3 + 0.03) continue;
        const sz = 0.03 + rand() * 0.035;
        addFrag(idx, DOT, (px / ph.w - 0.5) * W, (0.5 - py / ph.h) * H, 0, 0, sz, sz, [0, 0, 1, 1], 0.25 + 0.6 * dark);
        made++;
      }
    } else if (it.kind === 'scan') {
      // 스캔: 점 구름 그대로 등장(천천히 돎) → 점들이 풀려 흐름에 합류
      const cnt = it.points.length / 3, step = Math.max(1, cnt / dotsPerScan);
      for (let q = 0; q < cnt; q += step) {
        const j = Math.floor(q), sz = 0.028 + rand() * 0.02;
        // 원래 색은 밝기만 남겨 먹색~회색으로 (어두운 곳일수록 진하게)
        const i = addFrag(idx, DOT, it.points[j * 3] * L, it.points[j * 3 + 1] * L, sz, sz, sz, sz, [0, 0, 1, 1], 0.35 + 0.55 * (1 - it.lums[j]));
        if (i >= 0) lz[i] = it.points[j * 3 + 2] * L;
      }
    } else memoJobs.push(() => {
      // 메모: "09:12  이거 해볼까?" — 시각은 연하게, 내용은 진하게
      // 긴 글은 여러 줄로 감싸서(줄바꿈) 사진처럼 한 덩어리의 글 판으로 흘러간다
      const chars = [];
      const pushText = (str, a) => { for (const ch of str) chars.push([ch, a]); };
      if (it.label) { pushText(it.label, 0.45); chars.push([' ', 0]); chars.push([' ', 0]); }
      pushText(it.text, 0.95);
      const lines = wrapChars(chars, WRAP);
      const lineH = memoH * 1.3, top = (lines.length - 1) * lineH / 2;
      lines.forEach((line, li) => {
        let x = 0;
        const placed = line.map(([ch, a]) => {
          const g = (ch === ' ' ? null : addGlyph(ch)) || { adv: 0.32 };
          const cx = x + g.adv * memoH / 2; x += g.adv * memoH + 0.012;
          return { a, g, cx };
        });
        const total = x, gy = top - li * lineH;
        for (const p of placed) {
          if (!p.g.uv) continue;
          const gx = p.cx - total / 2;
          // 흐를 때는 글자를 작게(0.55배) → 글자 더미가 소용돌이를 덮지 않게
          addFrag(idx, GLYPH, gx, gy, memoH, memoH, memoH * 0.55, memoH * 0.55, p.g.uv, p.a);
          // 글자 주변의 잉크 가루 — 메모도 흐름에 부피를 보탠다 (글자가 많을수록 적게)
          for (let d = 0; d < dotsPerGlyph; d++) {
            const sz = 0.025 + rand() * 0.03;
            addFrag(idx, DOT, gx + (rand() - 0.5) * memoH * 0.6, gy + (rand() - 0.5) * memoH * 0.6, 0, 0, sz, sz, [0, 0, 1, 1], 0.3 + rand() * 0.4);
          }
        }
      });
    });
  });
  for (const job of memoJobs) job();

  // 부서지는 순서: 바깥에 있던 조각(먼저 풀림)부터 → 중심에 있던 조각이 마지막
  for (let i = 0; i < N; i++) {
    const outer = (fSRest[i] - 0.03) / 0.87;
    tBreak[i] = lerp(BREAK_END - 1.5, RISE_START + 6, outer) + (rand() - 0.5) * 3;
  }
  geo.instanceCount = N;
  geo.attributes.iUV.needsUpdate = true;
  geo.attributes.iKind.needsUpdate = true;
  resetFlow();
}

// ---------- 흐름 시뮬레이션 (경로 위의 위치 s만 계산) ----------
// [원리: 이펙터 — 시간에 따라 복제본의 속성을 바꿈]
export function resetFlow() {
  fS.fill(-1, 0, N); fRel.fill(0, 0, N); broken.fill(0, 0, N);
  for (const it of items) { it.s = -1; it.rel = 0; it.sh = -1; }
  clearSpray();
}
const Ta = new THREE.Vector3(), Tb = new THREE.Vector3();
// 경로 방향의 화면 속 기울기 → 사진이 뒤집히지 않게 ±90° 안으로 접고, 절반만 기울인다
function tiltAt(c, s) {
  pointAt(c, Math.min(1, s + 0.01), Ta); pointAt(c, Math.max(0, s - 0.01), Tb);
  let a = Math.atan2(Ta.y - Tb.y, Ta.x - Tb.x);
  if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
  return a * 0.55;
}
function simulate(tt, dt, count) {
  const U = sample(TRACKS.unwind, tt / TURN);
  const sink = 1 - Math.exp(-dt * 0.35);
  // (1) 온전한 사진: 경로 위의 한 점(s)에 실려 간다
  for (const it of items) {
    if (tt < it.tAppear) continue;
    const c = it.c % count;
    if (it.s < 0) { it.s = it.sEntry; it.rot = tiltAt(c, it.s); }
    if (!it.rel) {
      it.s += (it.sRest - it.s) * sink;
      if (U > 0 && unrollAt(c, it.s, U) > 0.35) it.rel = 1;
    } else {
      it.s = Math.min(0.9, it.s + dt * 0.07);
    }
    // 기울기는 천천히 따라간다 (갑자기 돌지 않게)
    let d = tiltAt(c, it.s) - it.rot;
    it.rot += d * (1 - Math.exp(-dt * 2.5));
    // 자기 차례가 오면 조각남. 끝(입술)에 너무 가까워지면 차례 전이라도 조각난다.
    if (it.sh < 0 && (tt >= it.shPlan || it.s > 0.82)) it.sh = tt;
  }
  // (2) 조각: 사진이 조각난 뒤, 자기 경로로 옮겨 타 흐른다
  for (let i = 0; i < N; i++) {
    const it = items[fItem[i]];
    if (it.sh < 0 || tt < it.sh + delay[i]) continue;
    if (fS[i] < 0) fS[i] = Math.max(0.02, Math.min(0.97, it.s + fSEntry[i]));
    if (!fRel[i]) {
      // 쌓임: 소용돌이 안쪽으로 천천히 가라앉음
      fS[i] += (fSRest[i] - fS[i]) * sink;
      // 경로가 풀려 이 조각 자리까지 펴지면 → 끝(입술) 쪽으로 흐르기 시작
      if (U > 0 && unrollAt(fC[i] % count, fS[i], U) > 0.35) {
        fRel[i] = 1;
        fV[i] = (sBr[i] - fS[i]) / Math.max(1.5, tBreak[i] - tt);
      }
    } else {
      fS[i] += fV[i] * dt;
    }
  }
}
// 타임라인을 옮겼을 때: 처음부터 그 시각까지 빠르게 다시 계산
export function seek(tt, count) {
  resetFlow();
  for (let t = 0; t < tt; t += 0.1) simulate(t, Math.min(0.1, tt - t), count);
  // 이미 끝을 지난 조각은 '부서진 것'으로 표시 (물보라는 다시 만들지 않음)
  for (let i = 0; i < N; i++) if (fS[i] >= sBr[i]) broken[i] = 1;
}

// ---------- 매 프레임 갱신 ----------
const P0 = new THREE.Vector3(), Pa = new THREE.Vector3(), Pb = new THREE.Vector3(), T = new THREE.Vector3();
const Wp = new THREE.Vector3(), Jp = new THREE.Vector3();
export let inputOn = true, breakOn = true;
export function setInput(on) { inputOn = on; }
export function setBreak(on) { breakOn = on; }
// 사진 원본 색 켜기/끄기 (기본은 먹색 흑백)
export function setColor(on) { fragmentMaterial.uniforms.uColor.value = on ? 1 : 0; }

// 카메라 위치 (사진 판이 카메라 쪽을 보도록 축을 정할 때 씀)
let camPos = new THREE.Vector3(0, 0, 15);
export function setCamera(v) { camPos = v; }

// 온전한 모습일 때 조각 i의 위치
// [원리: 로컬 좌표 → 월드 좌표] 조각은 사진 안에서의 자리(lx, ly)만 기억하고,
// 사진 판의 축(ax: 경로 방향으로 기울인 가로, ay: 세로, az: 깊이)에 곱해 월드 위치를 얻는다.
let nowT = 0;
function wholePos(it, i, out) {
  let x = lx[i], z = lz[i];
  if (it.kind === 'scan') {   // 스캔은 세로축으로 천천히 돈다
    const r = it.spin + nowT * 0.5, c = Math.cos(r), sn = Math.sin(r);
    x = lx[i] * c + lz[i] * sn; z = -lx[i] * sn + lz[i] * c;
  }
  const k = it.scale;
  return out.copy(it.pos).addScaledVector(it.ax, x * k).addScaledVector(it.ay, ly[i] * k).addScaledVector(it.az, z * k);
}

export function updateFragments(tt, dt, count, playing) {
  nowT = tt;
  if (playing) simulate(tt, dt, count);
  // 자료(사진 판)마다: 경로 위의 자리 + 기울어진 축
  for (const it of items) {
    if (it.s < 0) continue;
    pointAt(it.c % count, it.s, it.pos);
    it.pos.z += it.dz;
    it.ax.set(Math.cos(it.rot), Math.sin(it.rot), 0);
    Wp.subVectors(camPos, it.pos).normalize();
    it.ay.crossVectors(Wp, it.ax).normalize();
    it.az.crossVectors(it.ax, it.ay);
    it.fade = ss(it.tAppear, it.tAppear + 0.8, tt);
    it.scale = lerp(0.8, 1, it.fade);
  }
  for (let i = 0; i < N; i++) {
    const it = items[fItem[i]], o = i * 3;
    let a = 0, align = 0, w = 0, h = 0, white = 0;
    if (tt < it.tAppear || it.s < 0) {
      a = 0;
    } else if (fS[i] < 0) {
      // 1) 온전한 모습: 경로에 실린 사진 판 안의 제자리 → 한 장의 사진 / 한 줄의 글로 보인다
      if (!inputOn) { a = 0; }
      else {
        wholePos(it, i, Wp);
        aPos[o] = Wp.x; aPos[o + 1] = Wp.y; aPos[o + 2] = Wp.z;
        aDir[o] = it.ax.x; aDir[o + 1] = it.ax.y; aDir[o + 2] = it.ax.z;
        align = 1;
        w = wW[i] * it.scale; h = wH[i] * it.scale;
        // 사진의 점은 조각날 때 나타나고, 스캔은 처음부터 점 구름으로 보인다
        a = fKind[i] === DOT && it.kind !== 'scan' ? 0 : alpha0[i] * it.fade;
      }
    } else if (fS[i] < (breakOn ? sBr[i] : 0.995)) {
      // 2)·3) 조각나서 경로로: 자료 위치 → 경로 위치로 날아가 붙는다
      const c = fC[i] % count, s = fS[i];
      pointAt(c, s, P0);
      pointAt(c, Math.min(1, s + 0.006), Pa); pointAt(c, Math.max(0, s - 0.006), Pb);
      T.subVectors(Pa, Pb);
      // 경로에서 옆(jr)·깊이(jz)로 살짝 비껴 → 선이 아니라 두께 있는 흐름
      const tl = Math.hypot(T.x, T.y) || 1;
      Jp.set(P0.x - T.y / tl * jr[i], P0.y + T.x / tl * jr[i], P0.z + jz[i]);
      const k = ss(0, 1, (tt - it.sh - delay[i]) / 1.4);
      wholePos(it, i, Wp);
      // 날아가는 동안 살짝 바깥으로 튀었다가 경로에 붙는다
      const pop = Math.sin(Math.PI * k) * 0.35;
      aPos[o] = lerp(Wp.x, Jp.x, k) + lx[i] * pop;
      aPos[o + 1] = lerp(Wp.y, Jp.y, k) + ly[i] * pop;
      aPos[o + 2] = lerp(Wp.z, Jp.z, k);
      // 방향: 사진 판의 가로축 → 조각 자기 경로의 진행 방향
      const tn = Math.hypot(T.x, T.y, T.z) || 1;
      aDir[o] = lerp(it.ax.x, T.x / tn, k); aDir[o + 1] = lerp(it.ax.y, T.y / tn, k); aDir[o + 2] = lerp(it.ax.z, T.z / tn, k);
      align = 1;
      const wk = fKind[i] === DOT && it.kind !== 'scan' ? 1 : k;
      w = lerp(wW[i] * it.scale, flW[i], wk); h = lerp(wH[i] * it.scale, flH[i], wk);
      // 흐르는 타일은 조금 옅게 (겹칠수록 진해지도록)
      const flowA = fKind[i] === TILE ? lerp(1, 0.8, k) : fKind[i] === GLYPH ? lerp(1, 0.7, k) : 1;
      a = alpha0[i] * (fKind[i] === DOT && it.kind !== 'scan' ? k : flowA);
      if (breakOn) {
        // [부서짐 준비] 끝에 가까워질수록 더 잘게 쪼개져 점 크기로 작아지고, 회색으로 바랜다
        const z = ss(sBr[i] - 0.14, sBr[i], s);
        const dot = 0.035;
        w = lerp(w, Math.min(w, dot), z); h = lerp(h, Math.min(h, dot), z);
        white = z * 0.55;
      } else {
        a *= 1 - ss(0.95, 0.995, s);   // 부서짐을 끄면: 끝에서 그냥 옅어지기만
      }
    } else if (breakOn && !broken[i]) {
      // [부서짐] 끝에 닿은 순간: 조각은 사라지고 그 자리에서 작은 점(물보라)이 몇 개 방출된다
      broken[i] = 1;
      const c = fC[i] % count;
      pointAt(c, Math.min(1, sBr[i] + 0.006), Pa); pointAt(c, sBr[i] - 0.006, Pb);
      T.subVectors(Pa, Pb);
      const n = fKind[i] === TILE ? 4 : fKind[i] === GLYPH ? 3 : 1;
      spawnSpray(aPos[o], aPos[o + 1], aPos[o + 2], T.x, T.y, T.z, n);
    }
    aSize[i * 2] = a > 0 ? w : 0; aSize[i * 2 + 1] = a > 0 ? h : 0;
    aState[o] = align; aState[o + 1] = a; aState[o + 2] = white;
  }
  geo.attributes.iPos.needsUpdate = true;
  geo.attributes.iDir.needsUpdate = true;
  geo.attributes.iSize.needsUpdate = true;
  geo.attributes.iState.needsUpdate = true;
}

// 지금 화면에 들어오고 있는 자료 (구석의 날짜·시각 표시용, ④단계)
export function currentItem(tt) {
  let cur = null;
  for (const it of items) if (it.tAppear <= tt) cur = it;
  return cur;
}
export const fragmentCount = () => N;
