// M28 视频壁纸诊断：造一套编码矩阵 + 用 ffprobe 读事实。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ffmpeg, ffprobe, bigVideo, outDir } from '../lib/env.mjs';

// fixture 是现造的大二进制，进 out/fixtures（gitignored），不入仓库。
const dir = path.join(outDir(import.meta.url), 'fixtures');
fs.mkdirSync(dir, { recursive: true });

const SRC = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=3'];

const jobs = [
  ['a-h264.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '28']],
  ['b-hevc8.mp4', ['-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-x265-params', 'log-level=error']],
  ['c-hevc10.mp4', ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1', '-x265-params', 'log-level=error']],
  ['d-vp9.webm', ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-pix_fmt', 'yuv420p']],
  ['e-av1.mp4', ['-c:v', 'libaom-av1', '-cpu-used', '8', '-crf', '40', '-b:v', '0', '-pix_fmt', 'yuv420p']],
  // VP9 装进 mkv：Chromium 不开 mkv，用来验「走系统解码器」那条路（run.mjs 第 9 例）。
  ['f-vp9.mkv', ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-pix_fmt', 'yuv420p']],
];

for (const [name, args] of jobs) {
  const out = path.join(dir, name);
  if (fs.existsSync(out)) { console.log('exists ' + name); continue; }
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...SRC, ...args, out], { stdio: 'pipe' });
    console.log('made ' + name + ' ' + fs.statSync(out).size);
  } catch (e) {
    console.log('FAILED ' + name + ': ' + String(e.stderr || e.message).slice(0, 300));
  }
}

// 中文 + 空格路径：H.264 的副本
const cn = path.join(dir, '中文 空格.mp4');
if (!fs.existsSync(cn)) { fs.copyFileSync(path.join(dir, 'a-h264.mp4'), cn); console.log('made 中文 空格.mp4'); }

// 容器/索引损坏：截掉后 70%
const broken = path.join(dir, 'g-broken.mp4');
if (!fs.existsSync(broken)) {
  const buf = fs.readFileSync(path.join(dir, 'a-h264.mp4'));
  fs.writeFileSync(broken, buf.subarray(0, Math.floor(buf.length * 0.3)));
  console.log('made g-broken.mp4 ' + fs.statSync(broken).size);
}

// 大文件：用户自备的 200 MB 级视频（只引用，不复制；PENGUIN_BIG_VIDEO 可覆盖，缺了下面 ffprobe 报 MISSING）
const big = bigVideo;
const missing = path.join(dir, 'h-missing.mp4');
try { fs.unlinkSync(missing); } catch {}

const targets = [...jobs.map(([n]) => path.join(dir, n)), cn, broken, big, missing];
console.log('\n--- ffprobe ---');
for (const file of targets) {
  if (!fs.existsSync(file)) { console.log(path.basename(file) + ':\tMISSING'); continue; }
  let facts = 'ERROR';
  try {
    const raw = execFileSync(ffprobe, ['-v', 'error', '-show_entries',
      'stream=codec_type,codec_name,profile,pix_fmt,width,height:format=duration,format_name,size',
      '-of', 'json', file], { stdio: 'pipe' }).toString();
    const j = JSON.parse(raw);
    const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
    const a = (j.streams || []).find((s) => s.codec_type === 'audio') || {};
    const f = j.format || {};
    facts = [v.codec_name, v.profile || '-', v.pix_fmt || '-', (v.width || '?') + 'x' + (v.height || '?'),
      'dur=' + Number(f.duration || 0).toFixed(2), 'size=' + f.size, 'audio=' + (a.codec_name || 'none'),
      f.format_name].join(' ');
  } catch (e) {
    facts = 'PROBE FAILED ' + String(e.stderr || e.message).slice(0, 160);
  }
  console.log(path.basename(file) + ':\t' + facts);
}
