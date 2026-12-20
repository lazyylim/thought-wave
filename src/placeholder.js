// =====================================================================
//  임시 하루 자료
//  days/ 폴더가 비어 있을 때 대신 쓰는 사진 8장과 메모 9줄.
//  사진은 캔버스에 간단한 장면을 그려서 만든다 (창문, 책, 컵, 그릇, 메모지, 나무, 건물, 스탠드).
// =====================================================================

// 0~1 사이 고정 난수 (매번 같은 그림이 나오도록)
function rng(seed) { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; }

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// 사진처럼 보이게: 비네팅(가장자리 어둡게) + 입자(그레인)
function finish(c, seed) {
  const x = c.getContext('2d'), r = rng(seed);
  const g = x.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.2, c.width / 2, c.height / 2, c.width * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  const img = x.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 22; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(img, 0, 0);
  return c;
}

const SCENES = [
  ['07:55', (x, w, h) => { // 아침 창문
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#eef2f5'); g.addColorStop(1, '#9aa3ad');
    x.fillStyle = '#5b6168'; x.fillRect(0, 0, w, h);
    x.fillStyle = g; x.fillRect(w * 0.18, h * 0.12, w * 0.64, h * 0.7);
    x.strokeStyle = '#3a3f45'; x.lineWidth = 9;
    x.strokeRect(w * 0.18, h * 0.12, w * 0.64, h * 0.7);
    x.beginPath(); x.moveTo(w * 0.5, h * 0.12); x.lineTo(w * 0.5, h * 0.82); x.moveTo(w * 0.18, h * 0.47); x.lineTo(w * 0.82, h * 0.47); x.stroke();
    x.fillStyle = '#2c3036'; x.fillRect(0, h * 0.86, w, h * 0.14);
  }],
  ['09:40', (x, w, h) => { // 책상 위 펼친 책
    x.fillStyle = '#7d756b'; x.fillRect(0, 0, w, h);
    x.save(); x.translate(w / 2, h / 2); x.rotate(-0.12);
    x.fillStyle = '#f2efe8'; x.fillRect(-w * 0.38, -h * 0.3, w * 0.76, h * 0.6);
    x.fillStyle = '#c9c4ba'; x.fillRect(-2, -h * 0.3, 4, h * 0.6);
    x.fillStyle = '#55524d';
    for (let i = 0; i < 9; i++) { x.fillRect(-w * 0.33, -h * 0.23 + i * h * 0.05, w * (0.26 - (i % 3) * 0.03), 3); x.fillRect(w * 0.04, -h * 0.23 + i * h * 0.05, w * (0.27 - (i % 4) * 0.02), 3); }
    x.restore();
  }],
  ['11:15', (x, w, h) => { // 위에서 본 커피잔
    x.fillStyle = '#b9b2a8'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#e9e7e3'; x.beginPath(); x.ellipse(w * 0.5, h * 0.52, w * 0.3, h * 0.38, 0, 0, 7); x.fill();
    x.fillStyle = '#f7f6f3'; x.beginPath(); x.ellipse(w * 0.5, h * 0.5, w * 0.2, h * 0.26, 0, 0, 7); x.fill();
    x.fillStyle = '#3b2e25'; x.beginPath(); x.ellipse(w * 0.5, h * 0.5, w * 0.16, h * 0.21, 0, 0, 7); x.fill();
    x.strokeStyle = '#e9e7e3'; x.lineWidth = 14; x.beginPath(); x.arc(w * 0.78, h * 0.52, h * 0.1, -1.2, 1.2); x.stroke();
  }],
  ['12:20', (x, w, h) => { // 점심 그릇
    x.fillStyle = '#4a4744'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#d8d4cc'; x.beginPath(); x.arc(w * 0.5, h * 0.5, h * 0.42, 0, 7); x.fill();
    x.fillStyle = '#a7865e'; x.beginPath(); x.arc(w * 0.5, h * 0.5, h * 0.32, 0, 7); x.fill();
    const r = rng(5);
    for (let i = 0; i < 40; i++) { x.fillStyle = r() < 0.5 ? '#efe9dc' : '#5c7a3c'; x.beginPath(); x.arc(w * 0.5 + (r() - 0.5) * h * 0.5, h * 0.5 + (r() - 0.5) * h * 0.5, 4 + r() * 8, 0, 7); x.fill(); }
  }],
  ['14:30', (x, w, h) => { // 손글씨 메모지
    x.fillStyle = '#8b8f94'; x.fillRect(0, 0, w, h);
    x.save(); x.translate(w / 2, h / 2); x.rotate(0.08);
    x.fillStyle = '#f4f1e6'; x.fillRect(-w * 0.32, -h * 0.4, w * 0.64, h * 0.8);
    x.strokeStyle = '#2a2d33'; x.lineWidth = 3; const r = rng(9);
    for (let i = 0; i < 7; i++) { x.beginPath(); let px = -w * 0.26; x.moveTo(px, -h * 0.3 + i * h * 0.09); while (px < w * (0.12 + r() * 0.12)) { px += 8 + r() * 10; x.lineTo(px, -h * 0.3 + i * h * 0.09 + (r() - 0.5) * 8); } x.stroke(); }
    x.restore();
  }],
  ['16:05', (x, w, h) => { // 길가의 나무
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#dfe4e8'); g.addColorStop(1, '#a3a8a0');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 5; i++) {
      const tx = w * (0.1 + i * 0.2 + (r() - 0.5) * 0.06);
      x.fillStyle = '#3d3a35'; x.fillRect(tx - 5, h * 0.35, 10, h * 0.65);
      x.fillStyle = `rgba(55,70,50,${0.7 + r() * 0.3})`; x.beginPath(); x.arc(tx, h * 0.32, h * (0.15 + r() * 0.08), 0, 7); x.fill();
    }
    x.fillStyle = '#77736b'; x.fillRect(0, h * 0.85, w, h * 0.15);
  }],
  ['18:40', (x, w, h) => { // 해 질 녘 건물
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#c9b9a8'); g.addColorStop(1, '#f0dcc4');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    const r = rng(12); let bx = 0;
    while (bx < w) { const bw = 30 + r() * 50, bh = h * (0.3 + r() * 0.5); x.fillStyle = '#2b2b30'; x.fillRect(bx, h - bh, bw - 4, bh);
      x.fillStyle = '#e9d9a8'; for (let k = 0; k < 6; k++) if (r() < 0.4) x.fillRect(bx + 6 + (k % 2) * (bw / 2 - 6), h - bh + 10 + Math.floor(k / 2) * 18, 7, 9);
      bx += bw; }
  }],
  ['21:10', (x, w, h) => { // 밤, 스탠드 불빛
    x.fillStyle = '#16181c'; x.fillRect(0, 0, w, h);
    const g = x.createRadialGradient(w * 0.6, h * 0.75, 4, w * 0.6, h * 0.75, h * 0.7);
    g.addColorStop(0, 'rgba(255,240,210,0.95)'); g.addColorStop(1, 'rgba(255,240,210,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(w * 0.52, h * 0.3); x.lineTo(w * 0.68, h * 0.3); x.lineTo(w * 0.95, h); x.lineTo(w * 0.25, h); x.fill();
    x.fillStyle = '#3a3c40'; x.beginPath(); x.moveTo(w * 0.5, h * 0.3); x.lineTo(w * 0.7, h * 0.3); x.lineTo(w * 0.64, h * 0.16); x.lineTo(w * 0.56, h * 0.16); x.fill();
  }],
];

export const PLACEHOLDER_MEMOS = [
  '08:40 알람 다섯 번 끔',
  '09:12 이거 해볼까?',
  '10:30 마감 3일 전',
  '12:05 배고프다',
  '13:20 그때 그 말',
  '15:45 레퍼런스 더 찾기',
  '17:10 창밖이 너무 밝다',
  '20:30 답장해야 함',
  '23:15 내일 할 일',
];

// 임시 하루: [{ kind:'photo', when, date, label, source }, { kind:'memo', when, date, label, text }]
const DEMO_DATE = '2026-12-14';
export function placeholderDay() {
  const items = [];
  SCENES.forEach(([time, draw], i) => {
    const w = i % 3 === 1 ? 240 : 320, h = i % 3 === 1 ? 320 : 240; // 가로 사진, 세로 사진 섞기
    const c = canvas(w, h);
    draw(c.getContext('2d'), w, h);
    items.push({ kind: 'photo', when: stamp(DEMO_DATE, time), date: DEMO_DATE, label: time, source: finish(c, 31 + i) });
  });
  for (const line of PLACEHOLDER_MEMOS) {
    const [time, ...rest] = line.split(' ');
    items.push({ kind: 'memo', when: stamp(DEMO_DATE, time), date: DEMO_DATE, label: time, text: rest.join(' ') });
  }
  return items;
}

function stamp(date, time) {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}
