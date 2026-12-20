// =====================================================================
//  텍스처 아틀라스
//  [원리: 텍스처 매핑 — UV 좌표]
//  사진과 글자를 큰 이미지 한 장(2048×2048)에 모아 붙여 둔다.
//  조각 하나하나는 이 큰 이미지의 '어느 부분(UV 사각형)'을 보여 줄지만 기억한다.
//  → 수천 개의 조각을 그리기 호출 한 번(draw call)으로 렌더링할 수 있어 빠르다.
//
//  배치:  위쪽 3/4 = 사진 칸 (사진 수에 맞춰 칸 크기를 정함, 최대 256px) / 아래쪽 1/4 = 글자 칸 (48×48, 최대 420자)
// =====================================================================
import * as THREE from 'three';

export const ATLAS = 2048;
const GLYPH = 48, PHOTO_AREA = 1536;
let PHOTO = 256, COLS = 8, ROWS = 6;
const cv = document.createElement('canvas');
cv.width = cv.height = ATLAS;
const ctx = cv.getContext('2d', { willReadFrequently: true });

export const atlasTexture = new THREE.CanvasTexture(cv);
// 셰이더에서 색을 직접 다루므로 색 공간 변환 없이 원래 값 그대로 읽는다
atlasTexture.colorSpace = THREE.NoColorSpace;
atlasTexture.generateMipmaps = true;
atlasTexture.minFilter = THREE.LinearMipmapLinearFilter;
atlasTexture.anisotropy = 4;

// 캔버스 픽셀 사각형 → UV 사각형 [u0, v0, u1, v1] (텍스처는 아래에서 위로 v가 커진다)
const uvRect = (x, y, w, h) => [x / ATLAS, 1 - (y + h) / ATLAS, (x + w) / ATLAS, 1 - y / ATLAS];

let photoCount = 0;
// 사진 n장이 다 들어가는 가장 큰 칸 크기를 고른다 (사진 8장이면 256px, 100장이면 약 170px)
export function layoutAtlas(n) {
  PHOTO = 256;
  while (PHOTO > 48 && Math.floor(ATLAS / PHOTO) * Math.floor(PHOTO_AREA / PHOTO) < n) PHOTO -= 2;
  COLS = Math.floor(ATLAS / PHOTO); ROWS = Math.floor(PHOTO_AREA / PHOTO);
  return COLS * ROWS;
}
export function resetAtlas() {
  ctx.clearRect(0, 0, ATLAS, ATLAS);
  photoCount = 0;
  glyphs.clear();
  atlasTexture.needsUpdate = true;
}

// 사진 한 장을 사진 칸에 넣는다. 비율은 유지(가로세로 중 긴 쪽을 256에 맞춤).
// 돌려주는 값: 사진이 놓인 UV 사각형, 가로세로 비율, 밝기 데이터(점으로 분해할 때 씀)
export function addPhoto(source) {
  if (photoCount >= COLS * ROWS) return null;
  const sw = source.width || source.naturalWidth, sh = source.height || source.naturalHeight;
  const sc = PHOTO / Math.max(sw, sh), w = Math.round(sw * sc), h = Math.round(sh * sc);
  const col = photoCount % COLS, row = Math.floor(photoCount / COLS);
  const x = col * PHOTO + Math.floor((PHOTO - w) / 2), y = row * PHOTO + Math.floor((PHOTO - h) / 2);
  ctx.drawImage(source, x, y, w, h);
  photoCount++;
  atlasTexture.needsUpdate = true;
  const data = ctx.getImageData(x, y, w, h);
  // 밝기(0=검정, 1=흰색) 배열
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const d = data.data;
    lum[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  }
  return { uv: uvRect(x, y, w, h), aspect: w / h, w, h, lum };
}

// 글자 한 개를 글자 칸에 그린다 (흰 글자 + 투명 배경 → 셰이더에서 먹색으로 칠함)
const glyphs = new Map();
export function addGlyph(ch) {
  if (glyphs.has(ch)) return glyphs.get(ch);
  const i = glyphs.size;
  const per = Math.floor(ATLAS / GLYPH);
  if (i >= per * Math.floor((ATLAS - PHOTO_AREA) / GLYPH)) return null;
  const col = i % per, row = Math.floor(i / per);
  const x = col * GLYPH, y = PHOTO_AREA + row * GLYPH;
  ctx.save();
  ctx.font = `500 ${GLYPH * 0.72}px "Noto Sans KR", sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, x + GLYPH / 2, y + GLYPH / 2 + 2);
  const adv = Math.max(0.3, ctx.measureText(ch).width / GLYPH);
  ctx.restore();
  atlasTexture.needsUpdate = true;
  const g = { uv: uvRect(x, y, GLYPH, GLYPH), adv };
  glyphs.set(ch, g);
  return g;
}
