// =====================================================================
//  부서짐 — 물보라 점
//  [원리: 파티클 시스템 (이미터 + 이펙터)]
//  조각이 경로 끝(왼쪽 위 입술)에 닿으면, 그 자리에서 작은 점 몇 개가 '방출'된다(이미터).
//  점마다 수명(life 0→1)이 있고, 사는 동안
//    · 경로 방향을 이어 받아 날아가다 공기 저항으로 느려지고 (감쇠)
//    · 노이즈 난류에 살짝 흔들리며 (난류 이펙터)
//    · 회색 → 흰색으로 바래서 흰 배경 속으로 사라진다 (색 그라디언트)
//  안개처럼 퍼지지 않도록 속도·개수·크기를 작게 절제했다.
// =====================================================================
import * as THREE from 'three';
import { noise } from './noise.js';

const MAX = 9000;
const pos = new Float32Array(MAX * 3), vel = new Float32Array(MAX * 3);
const life = new Float32Array(MAX).fill(1), dur = new Float32Array(MAX), size = new Float32Array(MAX);
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));

export const sprayScale = { value: 800 };   // 화면 해상도에 맞춘 점 크기 배율 (main.js에서 설정)
const material = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {
    uScale: sprayScale,
    uGray: { value: new THREE.Color(0.30, 0.33, 0.38) },
    uFogNear: { value: 13 }, uFogFar: { value: 30 },
  },
  vertexShader: /* glsl */`
    attribute float aLife; attribute float aSize;
    uniform float uScale, uFogNear, uFogFar;
    varying float vL; varying float vFog;
    void main(){
      vL = aLife;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      // 수명이 다하면 크기 0 (그리지 않음). 사는 동안 아주 조금 커진다
      gl_PointSize = aLife >= 1.0 ? 0.0 : aSize * (1.0 + aLife * 0.5) * uScale / -mv.z;
      vFog = smoothstep(uFogNear, uFogFar, -mv.z);
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 uGray;
    varying float vL; varying float vFog;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      // 색: 회색 → 흰색 (배경과 같은 색이 되면서 사라진다)
      vec3 c = mix(uGray, vec3(1.0), pow(vL, 0.6));
      c = mix(c, vec3(1.0), vFog);
      float a = smoothstep(0.5, 0.3, d) * (1.0 - smoothstep(0.75, 1.0, vL)) * 0.9;
      gl_FragColor = vec4(c, a);
    }`,
});
export const sprayMesh = new THREE.Points(geo, material);
sprayMesh.frustumCulled = false;

let cur = 0, alive = 0;

// (x,y,z)에서 방향 (tx,ty,tz)로 점 n개 방출
export function spawnSpray(x, y, z, tx, ty, tz, n) {
  const tl = Math.hypot(tx, ty, tz) || 1;
  tx /= tl; ty /= tl; tz /= tl;
  for (let k = 0; k < n; k++) {
    const i = cur; cur = (cur + 1) % MAX;
    const o = i * 3;
    pos[o] = x + (Math.random() - 0.5) * 0.06;
    pos[o + 1] = y + (Math.random() - 0.5) * 0.06;
    pos[o + 2] = z + (Math.random() - 0.5) * 0.06;
    // 흐르던 방향을 이어 받되, 조금씩 다른 각도로 흩어진다 (위쪽으로 살짝 더)
    const sp = 0.25 + Math.random() * 0.55;
    vel[o] = tx * sp + (Math.random() - 0.5) * 0.25;
    vel[o + 1] = ty * sp + (Math.random() - 0.3) * 0.25;
    vel[o + 2] = tz * sp + (Math.random() - 0.5) * 0.2;
    life[i] = 0;
    dur[i] = 0.9 + Math.random() * 1.2;
    // 크기: 대부분 아주 작고, 가끔 조금 큰 방울
    size[i] = 0.018 + Math.pow(Math.random(), 3) * 0.05;
  }
}

// 모두 지우기 (멈춘 상태에서 타임라인을 옮겨도 화면에 남지 않게 GPU 쪽 값도 바로 갱신)
export function clearSpray() { life.fill(1); geo.attributes.aLife.needsUpdate = true; alive = 0; }

export function updateSpray(dt, t) {
  const drag = Math.exp(-dt * 1.3);
  alive = 0;
  for (let i = 0; i < MAX; i++) {
    if (life[i] >= 1) continue;
    alive++;
    const o = i * 3;
    // 난류 이펙터: 위치에 따라 다른 방향으로 살짝 밀기
    const n = noise(pos[o] * 1.2, pos[o + 1] * 1.2, t * 0.3 + i * 0.01);
    vel[o] += n * 0.5 * dt;
    vel[o + 1] += (0.12 + n * 0.25) * dt;   // 아주 약하게 떠오름 (증발하듯)
    vel[o] *= drag; vel[o + 1] *= drag; vel[o + 2] *= drag;
    pos[o] += vel[o] * dt; pos[o + 1] += vel[o + 1] * dt; pos[o + 2] += vel[o + 2] * dt;
    life[i] = Math.min(1, life[i] + dt / dur[i]);
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.aLife.needsUpdate = true;
  geo.attributes.aSize.needsUpdate = true;
}
export const sprayAlive = () => alive;
