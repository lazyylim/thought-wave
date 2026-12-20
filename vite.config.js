// =====================================================================
//  Vite 설정 + 'days 폴더 읽기' 플러그인
//
//  브라우저는 보안상 내 컴퓨터의 폴더 목록을 직접 볼 수 없다.
//  그래서 로컬 서버(Vite)가 대신 days/ 폴더를 읽어서 알려 준다.
//
//    /days-api/list            → 날짜 폴더 목록
//    /days-api/day?name=폴더   → 그 폴더의 사진(촬영 시각), 스캔, 메모
//    /days-api/thumb?name=&file= → 사진 썸네일 (긴 변 384px, 처음 한 번만 만들어 .cache에 저장)
//
//  원본 사진(5712×4284, 장당 3MB)을 그대로 보내면 너무 무거워서,
//  macOS에 기본으로 있는 sips 명령으로 작게 줄인 사본을 만들어 보낸다. (아이폰 HEIC도 JPG로 바뀜)
//  ※ 위 주소들은 npm run dev 로 실행할 때만 동작한다.
//
//  배포(npm run build)할 때는 서버가 없으므로, 같은 내용을 미리 파일로 만들어 dist/days-data/에 넣는다.
//    days-data/list.json        → 폴더 목록
//    days-data/d0/day.json      → 그 폴더의 사진·스캔·메모 목록
//    days-data/d0/p000.jpg …    → 사진 썸네일, 스캔 파일
// =====================================================================
import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DAYS = path.join(ROOT, 'days');
const CACHE = path.join(ROOT, '.cache', 'thumbs');
const PHOTO_EXT = /\.(jpe?g|png|heic|heif)$/i;
const SCAN_EXT = /\.(ply|glb)$/i;

// ---------- EXIF에서 촬영 시각 읽기 ----------
// JPEG 파일 앞부분의 EXIF 블록에서 DateTimeOriginal("2026:12:15 16:03:51")을 찾는다.
function exifDate(file) {
  let b;
  try {
    const fd = fs.openSync(file, 'r');
    b = Buffer.alloc(196608);
    const n = fs.readSync(fd, b, 0, b.length, 0);
    fs.closeSync(fd);
    b = b.subarray(0, n);
  } catch { return null; }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let o = 2;
  while (o < b.length - 10) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1], len = b.readUInt16BE(o + 2);
    if (marker === 0xe1 && b.toString('latin1', o + 4, o + 10) === 'Exif\0\0') return tiffDate(b, o + 10);
    if (marker === 0xda) return null;
    o += 2 + len;
  }
  return null;
}
function tiffDate(b, t) {
  try {
    const le = b.toString('latin1', t, t + 2) === 'II';
    const u16 = p => (le ? b.readUInt16LE(p) : b.readUInt16BE(p));
    const u32 = p => (le ? b.readUInt32LE(p) : b.readUInt32BE(p));
    const ifd = off => {
      const n = u16(t + off), tags = {};
      for (let i = 0; i < n; i++) {
        const e = t + off + 2 + i * 12;
        tags[u16(e)] = { type: u16(e + 2), cnt: u32(e + 4), at: e + 8, val: u32(e + 8) };
      }
      return tags;
    };
    const str = tg => {
      if (!tg || tg.type !== 2) return null;
      const s = tg.cnt > 4 ? t + tg.val : tg.at;
      return b.toString('latin1', s, s + tg.cnt - 1);
    };
    const ifd0 = ifd(u32(t + 4));
    let d = null;
    if (ifd0[0x8769]) { const ex = ifd(ifd0[0x8769].val); d = str(ex[0x9003]) || str(ex[0x9004]); }
    d = d || str(ifd0[0x0132]);
    const m = d && d.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/);
    return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}` } : null;
  } catch { return null; }
}

const pad = n => String(n).padStart(2, '0');
function localStamp(ms) {
  const d = new Date(ms);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
// 시각 정하기: ① 파일 이름 앞의 시각(0912_desk.jpg) ② EXIF 촬영 시각 ③ 파일 수정 시각
// 날짜: EXIF가 없으면, 하루짜리 폴더(2026-12-14)는 폴더 이름의 날짜를, 기간 폴더는 파일 수정 날짜를 쓴다
function whenOf(file, name, dayDate) {
  const st = fs.statSync(file);
  const base = /\.(jpe?g)$/i.test(name) ? exifDate(file) : null;
  const w = base ? { ...base, src: 'exif' } : { ...localStamp(st.mtimeMs), src: 'mtime' };
  if (!base && dayDate) w.date = dayDate;
  const full = name.match(/^(\d{4})(\d{2})(\d{2})[_\- ](\d{2})(\d{2})/);
  if (full) return { date: `${full[1]}-${full[2]}-${full[3]}`, time: `${full[4]}:${full[5]}`, src: 'name' };
  const hm = name.match(/^(\d{2})(\d{2})[_\- ]/);
  if (hm && +hm[1] < 24 && +hm[2] < 60) return { ...w, time: `${hm[1]}:${hm[2]}`, src: 'name' };
  return w;
}

// 폴더/파일 이름 검사 (다른 경로로 빠져나가지 못하게)
const safe = s => typeof s === 'string' && s.length > 0 && !s.includes('/') && !s.includes('\\') && !s.includes('..');

// ---------- 썸네일 (동시에 4개까지만 만들기) ----------
let running = 0;
const queue = [];
function runQueued(fn) {
  return new Promise((res, rej) => {
    const go = () => { running++; fn().then(res, rej).finally(() => { running--; queue.length && queue.shift()(); }); };
    running < 4 ? go() : queue.push(go);
  });
}
function makeThumb(src, out) {
  return runQueued(() => new Promise((res, rej) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFile('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '384', src, '--out', out], err => (err ? rej(err) : res()));
  }));
}

function listDays() {
  if (!fs.existsSync(DAYS)) return [];
  return fs.readdirSync(DAYS, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}/.test(d.name))
    .map(d => {
      const files = fs.readdirSync(path.join(DAYS, d.name));
      return {
        name: d.name,
        photos: files.filter(f => PHOTO_EXT.test(f)).length,
        scans: files.filter(f => SCAN_EXT.test(f)).length,
        memo: files.includes('memo.txt'),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readDay(name) {
  const dir = path.join(DAYS, name);
  const files = fs.readdirSync(dir).filter(f => !f.startsWith('.')).sort();
  const q = f => `name=${encodeURIComponent(name)}&file=${encodeURIComponent(f)}`;
  const dayDate = name.includes("~") ? null : name.slice(0, 10);   // 기간 폴더(~)가 아니면 폴더 이름의 날짜
  return {
    name,
    start: name.slice(0, 10),
    photos: files.filter(f => PHOTO_EXT.test(f)).map(f => ({ file: f, ...whenOf(path.join(dir, f), f, dayDate), url: `/days-api/thumb?${q(f)}` })),
    scans: files.filter(f => SCAN_EXT.test(f)).map(f => ({ file: f, ...whenOf(path.join(dir, f), f, dayDate), url: `/days-api/file?${q(f)}` })),
    memo: files.includes('memo.txt') ? fs.readFileSync(path.join(dir, 'memo.txt'), 'utf8') : null,
  };
}

// ---------- 배포용: 폴더 내용을 미리 파일로 만들기 ----------
async function writeStaticDays(outDir) {
  const root = path.join(outDir, 'days-data');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  const list = listDays();
  for (const [k, d] of list.entries()) {
    const id = 'd' + k, dir = path.join(root, id);
    fs.mkdirSync(dir, { recursive: true });
    const day = readDay(d.name);
    // 사진: 캐시에 있는 썸네일을 쓰고, 없으면 새로 만든다
    await Promise.all(day.photos.map(async (p, i) => {
      const src = path.join(DAYS, d.name, p.file);
      const cached = path.join(CACHE, d.name, p.file + '.jpg');
      if (!fs.existsSync(cached) || fs.statSync(cached).mtimeMs < fs.statSync(src).mtimeMs) await makeThumb(src, cached);
      const out = `p${String(i).padStart(3, '0')}.jpg`;
      fs.copyFileSync(cached, path.join(dir, out));
      p.url = `days-data/${id}/${out}`;
    }));
    day.scans.forEach((sc, i) => {
      const out = `s${String(i).padStart(3, '0')}${path.extname(sc.file).toLowerCase()}`;
      fs.copyFileSync(path.join(DAYS, d.name, sc.file), path.join(dir, out));
      sc.url = `days-data/${id}/${out}`;
    });
    fs.writeFileSync(path.join(dir, 'day.json'), JSON.stringify(day));
    d.json = `days-data/${id}/day.json`;
  }
  fs.writeFileSync(path.join(root, 'list.json'), JSON.stringify(list));
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '');   // GitHub Pages가 파일을 거르지 않게
  console.log(`  days-data: 폴더 ${list.length}개를 배포용 파일로 만들었어요`);
}

function daysPlugin() {
  let outDir = 'dist', building = false;
  return {
    name: 'days-folder',
    configResolved(cfg) { outDir = path.resolve(cfg.root, cfg.build.outDir); building = cfg.command === 'build'; },
    // 빌드가 끝나면 dist/에 자료 파일을 만든다
    async closeBundle() { if (building) await writeStaticDays(outDir); },
    configureServer(server) {
      server.middlewares.use('/days-api', async (req, res) => {
        const url = new URL(req.url, 'http://x');
        const name = url.searchParams.get('name'), file = url.searchParams.get('file');
        const json = v => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(v)); };
        const fail = (code, msg) => { res.statusCode = code; res.end(msg); };
        try {
          if (url.pathname === '/list') return json(listDays());
          if (!safe(name) || !fs.existsSync(path.join(DAYS, name))) return fail(404, 'no such day');
          if (url.pathname === '/day') return json(readDay(name));
          if (!safe(file)) return fail(400, 'bad file');
          const src = path.join(DAYS, name, file);
          if (!fs.existsSync(src)) return fail(404, 'no such file');
          if (url.pathname === '/thumb') {
            const out = path.join(CACHE, name, file + '.jpg');
            if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs) await makeThumb(src, out);
            res.setHeader('Content-Type', 'image/jpeg');
            res.setHeader('Cache-Control', 'no-cache');
            return fs.createReadStream(out).pipe(res);
          }
          if (url.pathname === '/file') {
            res.setHeader('Content-Type', 'application/octet-stream');
            return fs.createReadStream(src).pipe(res);
          }
          fail(404, 'unknown');
        } catch (e) {
          fail(500, String(e && e.message || e));
        }
      });
    },
  };
}

export default defineConfig({
  // './' = 어느 주소 아래에 올려도(예: lazyylim.github.io/thought-wave/) 파일을 찾을 수 있게 상대 경로로
  base: './',
  plugins: [daysPlugin()],
  server: { watch: { ignored: ['**/days/**', '**/.cache/**', '**/reference/**'] } },
});
