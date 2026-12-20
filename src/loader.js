// =====================================================================
//  하루(또는 일주일) 자료 불러오기
//  서버(vite.config.js의 days 플러그인)가 알려 준 목록을 받아서
//    사진 → 이미지,  메모 → 한 줄씩,  스캔(.ply/.glb) → 점 구름
//  으로 바꾼 뒤, 시간순 '자료 목록'을 만든다.
//
//  자료 하나 = { kind:'photo'|'memo'|'scan', when(정렬용 숫자), date:'2026-12-15', label:'07:03', ... }
// =====================================================================
import * as THREE from 'three';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

// 개발할 때(npm run dev)는 로컬 서버에 묻고, 배포본(GitHub Pages)에서는 빌드 때 미리 만든 파일을 읽는다
const STATIC = import.meta.env.PROD;
const BASE = import.meta.env.BASE_URL;
const staticDays = new Map();
export async function listDays() {
  try {
    const r = await fetch(STATIC ? BASE + 'days-data/list.json' : '/days-api/list');
    if (!r.ok) return [];
    const list = await r.json();
    for (const d of list) if (d.json) staticDays.set(d.name, d.json);
    return list;
  } catch { return []; }
}

const stamp = (date, time) => {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = (time || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
};

function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('사진을 읽지 못함: ' + url));
    img.src = url;
  });
}

// ---------- 메모 ----------
// 한 줄 형식 (날짜는 생략 가능):
//   09:12 이거 해볼까?
//   12-15 09:12 이거 해볼까?
//   2026-12-15 09:12 이거 해볼까?
//   12-16            ← 날짜만 있는 줄은 그 아래 메모들의 날짜가 된다
//   # 로 시작하는 줄  ← 설명(주석). 화면에 나오지 않는다
export function parseMemo(text, startDate) {
  // (1) 줄 읽기: 날짜·시각·내용으로 나눈다
  const rows = [];
  let curDate = startDate;
  const year = startDate.slice(0, 4);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const dOnly = line.match(/^(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})$/);
    if (dOnly) { curDate = `${dOnly[1] || year}-${dOnly[2].padStart(2, '0')}-${dOnly[3].padStart(2, '0')}`; continue; }
    const m = line.match(/^(?:(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})\s+)?(\d{1,2}):(\d{2})\s+(.+)$/);
    let date = curDate, time = null, body = line;
    if (m) {
      if (m[3]) date = `${m[1] || year}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      time = `${m[4].padStart(2, '0')}:${m[5]}`;
      body = m[6].trim();
      curDate = date;
    }
    rows.push({ date, time, body, when: time ? stamp(date, time) : null });
  }
  // (2) 시각이 없는 줄: 그날 안에서 앞뒤 메모 사이(없으면 09:00~22:00)에 고르게 나눠 놓는다
  //     → 하루 동안 띄엄띄엄 떠오른 생각처럼 사진들 사이사이에 섞여 들어온다
  for (let i = 0; i < rows.length;) {
    if (rows[i].when != null) { i++; continue; }
    let j = i;
    while (j < rows.length && rows[j].when == null && rows[j].date === rows[i].date) j++;
    const d = rows[i].date;
    const prev = i > 0 && rows[i - 1].date === d ? rows[i - 1].when : stamp(d, '09:00');
    const next = j < rows.length && rows[j].date === d && rows[j].when != null ? rows[j].when : Math.max(prev, stamp(d, '22:00'));
    for (let k = i; k < j; k++) rows[k].when = prev + (next - prev) * (k - i + 1) / (j - i + 1);
    i = j;
  }
  // (3) 긴 글은 문장 단위로 나눠 여러 개의 생각으로 (차례로 이어서 들어온다)
  const out = [];
  for (const r of rows) {
    splitMemo(r.body).forEach((piece, k) => {
      out.push({ kind: 'memo', when: r.when + k * 1000, date: r.date, label: k === 0 && r.time ? r.time : '', text: piece });
    });
  }
  return out;
}

// 긴 메모 나누기: 문장 끝(. ? !)에서 자르고, 짧은 문장은 이어 붙이고, 그래도 길면 쉼표·띄어쓰기에서 자른다
const PIECE = 46;
export function splitMemo(text) {
  if (text.length <= PIECE || !/\s/.test(text)) return [text];   // 짧거나 띄어쓰기 없는 한 덩어리(주소 등)는 그대로
  // 문장 끝에서 자르되, '1. 결과물'처럼 번호 뒤의 점에서는 자르지 않는다
  const sentences = text.split(/(?<=[^\d\s][.?!。])\s+/);
  const pieces = [];
  for (let sen of sentences) {
    while (sen.length > PIECE + 14) {
      let cut = sen.lastIndexOf(', ', PIECE), skip = 2;
      if (cut < PIECE * 0.5) { cut = sen.lastIndexOf(' ', PIECE); skip = 1; }
      if (cut < PIECE * 0.5) { cut = PIECE; skip = 0; }
      pieces.push(sen.slice(0, cut + (skip === 2 ? 1 : 0)).trim());
      sen = sen.slice(cut + skip).trim();
    }
    const lastP = pieces[pieces.length - 1];
    // 짧은 문장은 앞 문장에 붙인다 (예: '둔다. 제출.')
    if (lastP && (lastP.length + sen.length + 1 <= PIECE || sen.length < 8) && /[.?!]$/.test(lastP)) pieces[pieces.length - 1] = lastP + ' ' + sen;
    else if (sen) pieces.push(sen);
  }
  return pieces;
}

// ---------- 스캔 → 점 구름 ----------
// [원리: 점·선·면 메쉬 → 점]
// 메쉬(면)면 MeshSurfaceSampler로 표면 위의 점을 무작위로 뽑고, 원래 점 구름(PLY)이면 점을 골라 쓴다.
// 색은 밝기만 남겨 먹색~회색 톤으로. 스캔의 구멍이나 뜯긴 가장자리는 그대로 둔다(점이 없는 곳 = 빈 기억).
const TARGET_POINTS = 1800;
function sampleGeometry(geo, matrix, count, map, out) {
  const hasFaces = !geo.userData.pointsOnly && geo.attributes.position.count >= 3;
  const pos = new THREE.Vector3(), nrm = new THREE.Vector3(), col = new THREE.Color(1, 1, 1), uv = new THREE.Vector2();
  const color = geo.attributes.color;
  if (hasFaces) {
    const mesh = new THREE.Mesh(geo);
    const sampler = new MeshSurfaceSampler(mesh).build();
    for (let i = 0; i < count; i++) {
      sampler.sample(pos, nrm, color ? col : undefined, geo.attributes.uv ? uv : undefined);
      pos.applyMatrix4(matrix);
      out.push(pos.x, pos.y, pos.z, lumAt(map, uv, color ? col : null));
    }
  } else {
    const p = geo.attributes.position;
    for (let i = 0; i < count; i++) {
      const k = Math.floor(Math.random() * p.count);
      pos.fromBufferAttribute(p, k).applyMatrix4(matrix);
      if (color) col.fromBufferAttribute(color, k);
      out.push(pos.x, pos.y, pos.z, color ? lum(col) : 0.5);
    }
  }
}
const lum = c => c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
function lumAt(map, uv, col) {
  if (map) {
    const x = Math.floor(((uv.x % 1) + 1) % 1 * (map.w - 1)), y = Math.floor((1 - ((uv.y % 1) + 1) % 1) * (map.h - 1));
    const i = (y * map.w + x) * 4, d = map.data;
    return (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
  }
  return col ? lum(col) : 0.5;
}
// 텍스처 이미지의 픽셀을 읽을 수 있게 캔버스에 그려 둔다
function readMap(tex) {
  const img = tex && tex.image;
  if (!img || !img.width) return null;
  const w = Math.min(512, img.width), h = Math.round(img.height * w / img.width);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  return { w, h, data: x.getImageData(0, 0, w, h).data };
}

async function loadScan(url, file) {
  const raw = [];
  if (/\.ply$/i.test(file)) {
    const geo = await new PLYLoader().loadAsync(url);
    if (!geo.index) geo.userData.pointsOnly = true; // 면 정보가 없으면 원래부터 점 구름
    sampleGeometry(geo, new THREE.Matrix4(), TARGET_POINTS, null, raw);
  } else {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const meshes = [];
    gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    const total = meshes.reduce((s, m) => s + m.geometry.attributes.position.count, 0) || 1;
    for (const m of meshes) {
      const n = Math.max(50, Math.round(TARGET_POINTS * m.geometry.attributes.position.count / total));
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      sampleGeometry(m.geometry, m.matrixWorld, n, readMap(mat && mat.map), raw);
    }
  }
  // 크기 맞추기: 가운데를 원점으로, 가장 긴 변을 1로
  const n = raw.length / 4, box = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) box.expandByPoint(v.set(raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2]));
  const c = box.getCenter(new THREE.Vector3()), s = 1 / Math.max(1e-6, ...box.getSize(new THREE.Vector3()).toArray());
  const points = new Float32Array(n * 3), lums = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    points[i * 3] = (raw[i * 4] - c.x) * s; points[i * 3 + 1] = (raw[i * 4 + 1] - c.y) * s; points[i * 3 + 2] = (raw[i * 4 + 2] - c.z) * s;
    lums[i] = raw[i * 4 + 3];
  }
  return { points, lums };
}

// ---------- 한 폴더 전체 ----------
// onProgress(불러온 수, 전체 수)
export async function loadDay(name, onProgress = () => {}) {
  const r = await fetch(STATIC ? BASE + staticDays.get(name) : '/days-api/day?name=' + encodeURIComponent(name));
  if (!r.ok) throw new Error('폴더를 읽지 못함');
  const day = await r.json();
  if (STATIC) for (const f of [...day.photos, ...day.scans]) f.url = BASE + f.url;
  const total = day.photos.length + day.scans.length;
  let done = 0;
  const tick = () => onProgress(++done, total);
  const items = [];
  await Promise.all([
    ...day.photos.map(async p => {
      try {
        const img = await loadImage(p.url);
        items.push({ kind: 'photo', when: stamp(p.date, p.time), date: p.date, label: p.time, source: img, file: p.file });
      } catch (e) { console.warn(e.message); }
      tick();
    }),
    ...day.scans.map(async s => {
      try {
        const cloud = await loadScan(s.url, s.file);
        items.push({ kind: 'scan', when: stamp(s.date, s.time), date: s.date, label: s.time, ...cloud, file: s.file });
      } catch (e) { console.warn('스캔을 읽지 못함:', s.file, e); }
      tick();
    }),
  ]);
  if (day.memo) items.push(...parseMemo(day.memo, day.start));
  return items;
}
