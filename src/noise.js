// =====================================================================
//  심플렉스 노이즈 (3D)
//  [원리: 노드 — 노이즈 텍스처 노드]
//  3D 툴의 'Noise Texture' 노드와 같은 역할. 공간 좌표(x,y,z)를 넣으면
//  -1~1 사이의 부드러운 무작위 값이 나온다. 경로의 흔들림, 난류에 쓰인다.
// =====================================================================
const G = [1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1];
const perm = new Uint8Array(512);
{
  const p = [...Array(256).keys()];
  let s = 11;
  const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
function cr(gi, x, y, z) {
  let t = .6 - x * x - y * y - z * z;
  if (t < 0) return 0;
  t *= t;
  const g = gi * 3;
  return t * t * (G[g] * x + G[g + 1] * y + G[g + 2] * z);
}
export function noise(x, y, z) {
  const s = (x + y + z) / 3, i = Math.floor(x + s), j = Math.floor(y + s), k = Math.floor(z + s), t = (i + j + k) / 6;
  const x0 = x - i + t, y0 = y - j + t, z0 = z - k + t;
  let i1, j1, k1, i2, j2, k2;
  if (x0 >= y0) {
    if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
    else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
  } else {
    if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
    else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
    else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
  }
  const ii = i & 255, jj = j & 255, kk = k & 255;
  return 32 * (cr(perm[ii + perm[jj + perm[kk]]] % 12, x0, y0, z0)
    + cr(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12, x0 - i1 + 1 / 6, y0 - j1 + 1 / 6, z0 - k1 + 1 / 6)
    + cr(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12, x0 - i2 + 1 / 3, y0 - j2 + 1 / 3, z0 - k2 + 1 / 3)
    + cr(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12, x0 - .5, y0 - .5, z0 - .5));
}

// 자주 쓰는 보간 함수
// smoothstep: 0→1로 부드럽게 (이즈 인/아웃). 키프레임 보간 곡선으로도 쓴다.
export const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = x => Math.min(1, Math.max(0, x));
