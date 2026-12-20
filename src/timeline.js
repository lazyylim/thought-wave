// =====================================================================
//  한 턴의 키프레임
//  [원리: 키프레임과 보간]
//  3D 툴의 타임라인처럼, 몇 개의 시점(키)에만 값을 적어 두고
//  그 사이는 자동으로 보간(interpolation)한다.
//  p = 한 턴 안의 진행도 (0 = 시작, 1 = 끝). 한 턴이 끝나면 처음으로 돌아가 반복(루프)한다.
// =====================================================================
import { ss, lerp } from './noise.js';

// 한 턴의 길이(초). 하루를 이 시간으로 압축해서 보여 준다.
export const TURN = 42;

// 한 턴의 단계 (타임라인에 표시)
//  쌓임 18초 → 솟음 11초 → 부서짐 9초 → 빈 화면 3초
export const PHASES = [
  { name: '쌓임', a: 0.00, b: 0.43 },   // 사진·메모가 하나씩 들어와 조각나며 소용돌이에 쌓임
  { name: '솟음', a: 0.43, b: 0.70 },   // 소용돌이가 풀리며 C커브로 솟음
  { name: '부서짐', a: 0.70, b: 0.92 }, // 왼쪽 위 끝에서 하얗게 부서짐
  { name: '빈 화면', a: 0.92, b: 1.00 },// 잠깐 비었다가 처음부터 같은 하루가 다시
];
export const P_UNROLL = 0.43;   // 풀리기 시작하는 지점

// 트랙 = 값 하나의 키프레임 목록. [진행도 p, 값, 보간 방식]
//  'ease'   : 천천히 출발해서 천천히 도착 (그래프 에디터의 베지어 곡선과 같은 느낌)
//  'linear' : 일정한 속도로 변화
export const TRACKS = {
  // 소용돌이 반지름(월드 단위). 쌓일수록 커진다.
  whirlRadius: [[0, 0.9, 'linear'], [0.43, 3.0, 'ease'], [1, 3.0]],
  // 소용돌이 회전 속도(라디안/초). 쌓일수록 빨라지고, 풀리면서 서서히 멈춘다.
  spinSpeed: [[0, 0.35, 'ease'], [0.38, 1.3, 'ease'], [0.52, 0.35, 'ease'], [0.68, 0], [1, 0]],
  // 풀림 정도. 0 = 완전히 감긴 소용돌이, 1 = 완전히 풀린 C커브
  unwind: [[0, 0], [P_UNROLL, 0, 'ease'], [0.70, 1], [1, 1]],
  // 조각남 진행도. 0 = 모든 사진이 아직 온전한 한 장, 1 = 모두 조각남.
  // 사진은 들어온 순서대로 이 값이 자기 차례를 넘을 때 흐름 위에서 조각난다.
  // (늦게 들어온 사진 몇 장은 솟음 단계에서도 큰 사진으로 실려 가다 조각난다)
  shatter: [[0, 0], [0.10, 0, 'ease'], [0.40, 0.75, 'ease'], [0.58, 1], [1, 1]],
};

// 트랙에서 진행도 p일 때의 값을 구한다 (키 사이 보간)
export function sample(track, p) {
  for (let k = 0; k < track.length - 1; k++) {
    const a = track[k], b = track[k + 1];
    if (p <= b[0]) {
      let t = (p - a[0]) / (b[0] - a[0] || 1);
      t = Math.min(1, Math.max(0, t));
      if (a[2] !== 'linear') t = ss(0, 1, t);
      return lerp(a[1], b[1], t);
    }
  }
  return track[track.length - 1][1];
}

// 지금 진행도 p가 어느 단계인지
export function phaseAt(p) {
  return PHASES.find(ph => p >= ph.a && p < ph.b) || PHASES[PHASES.length - 1];
}

// 모든 트랙의 키 위치(타임라인에 마름모로 표시할 곳)
export function keyPositions() {
  const set = new Set();
  for (const tr of Object.values(TRACKS)) for (const k of tr) set.add(k[0]);
  return [...set].sort((a, b) => a - b);
}

// 회전 각도 = 회전 속도를 시간에 따라 쌓은 값(적분).
// 미리 표로 계산해 두면, 타임라인을 어디로 옮겨도(스크럽) 같은 각도가 나온다.
const SPIN_TABLE = new Float32Array(1001);
for (let i = 1; i <= 1000; i++) {
  const p = (i - 0.5) / 1000;
  SPIN_TABLE[i] = SPIN_TABLE[i - 1] + sample(TRACKS.spinSpeed, p) * TURN / 1000;
}
export function spinAt(p) {
  const f = Math.min(999.999, Math.max(0, p * 1000)), i = Math.floor(f);
  return lerp(SPIN_TABLE[i], SPIN_TABLE[i + 1], f - i);
}
