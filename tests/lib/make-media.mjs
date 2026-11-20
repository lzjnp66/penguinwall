// M32 · 通用音视频 fixture 现造器（大二进制不入仓库，按需现造）。
// 用法：node tests/lib/make-media.mjs [输出目录]    （默认 tests/out/media，gitignored）
// 造：tone.mp3（1kHz 正弦 3s）、tone.ogg（同）、bars.mp4（testsrc2 彩条 3s）。
// 需要 ffmpeg（PENGUIN_FFMPEG 指向含 bin/ 的目录）。m28 的编码矩阵另由 tests/m28/make-fixtures.mjs 造。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ffmpeg, testsRoot } from './env.mjs';

const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(testsRoot, 'out', 'media');
fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(ffmpeg)) {
  console.log('SKIP: 找不到 ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG=<含 bin/ 的目录>');
  process.exit(0);
}

const jobs = [
  ['tone.mp3', ['-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3', '-c:a', 'libmp3lame', '-b:a', '128k']],
  ['tone.ogg', ['-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3', '-c:a', 'libvorbis', '-q:a', '4']],
  ['bars.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '28']],
];
for (const [name, args] of jobs) {
  const out = path.join(dir, name);
  if (fs.existsSync(out)) { console.log('exists ' + name); continue; }
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args, out], { stdio: 'pipe' });
    console.log('made ' + name + ' ' + fs.statSync(out).size + ' bytes');
  } catch (e) {
    console.log('FAILED ' + name + ': ' + String(e.stderr || e.message).slice(0, 300));
  }
}
console.log('dir: ' + dir);