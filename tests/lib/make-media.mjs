// M32 · 通用音视频 fixture 现造器（大二进制不入仓库，按需现造）。
// 用法：node tests/lib/make-media.mjs [输出目录]    （默认 tests/out/media，gitignored）
// 造：tone.mp3（1kHz 正弦 3s）、tone.ogg（同）、bars.mp4（testsrc2 彩条 3s）。
// 需要 ffmpeg（PENGUIN_FFMPEG 指向含 bin/ 的目录）。m28 的编码矩阵另由 tests/m28/make-fixtures.mjs 造。
// M22 追加：export makeClickTrack(dir)——30s 440Hz + 每 0.5s 一个衰减脉冲的合成点击轨（v1 §5.8），
// PCM 在 JS 里算、ffmpeg 包成 WAV；被 m22 边车真跑套件 import，CLI 行为不变。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ffmpeg, testsRoot } from './env.mjs';

/** M22 · 合成点击轨：30 s 440 Hz 正弦 + 每 0.5 s 一个宽带衰减脉冲，ffmpeg 现造 WAV（8 kHz 单声道）。 */
export function makeClickTrack(dir, seconds = 30) {
  fs.mkdirSync(dir, { recursive: true });
  const sr = 8000;
  const n = sr * seconds;
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = 0.15 * Math.sin(2 * Math.PI * 440 * t);
    const sinceClickMs = (t * 1000) % 500;
    if (t >= 0.5 && sinceClickMs < 25 / sr * 1000) {
      const j = Math.round(sinceClickMs / 1000 * sr);
      v += 0.9 * Math.exp(-j / 8);
    }
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  const raw = path.join(dir, 'click.pcm');
  const wav = path.join(dir, 'click.wav');
  fs.writeFileSync(raw, pcm);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 's16le', '-ar', String(sr), '-ac', '1', '-i', raw, wav], { stdio: 'pipe' });
  return wav;
}

/**
 * M22 C3 · 能量起伏轨：16s 响段 / 16s 轻段交替（默认 64s = 响-轻-响-轻）。
 * 响段 = 180/700/1500 Hz 三个正弦叠加（宽带、RMS≈0.45，energy≈225）；
 * 轻段 = 440 Hz 单音 0.008 幅度（RMS≈0.006，energy≈64）。确定性合成（无随机），
 * 给「像素随能量变化」判据用：同一份音轨，响段与轻段的画面必须可测量地不同。
 * 与 makeClickTrack 一样 PCM 在 JS 算、ffmpeg 包 WAV（8 kHz 单声道），现造不入库。
 */
export function makeEnergyTrack(dir, seconds = 64) {
  fs.mkdirSync(dir, { recursive: true });
  const sr = 8000;
  const n = sr * seconds;
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const loud = Math.floor(t / 16) % 2 === 0;   // 0–16 响、16–32 轻、32–48 响、48–64 轻
    const v = loud
      ? 0.55 * Math.sin(2 * Math.PI * 180 * t)
        + 0.30 * Math.sin(2 * Math.PI * 700 * t)
        + 0.20 * Math.sin(2 * Math.PI * 1500 * t)
      : 0.008 * Math.sin(2 * Math.PI * 440 * t);
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  const raw = path.join(dir, 'energy.pcm');
  const wav = path.join(dir, 'energy.wav');
  fs.writeFileSync(raw, pcm);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 's16le', '-ar', String(sr), '-ac', '1', '-i', raw, wav], { stdio: 'pipe' });
  return wav;
}

// CLI 入口只在直接运行时生效；被 import 时只导出函数。
if (import.meta.url !== pathToFileURL(process.argv[1] || '').href) {
  // imported as a library - do nothing
} else {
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
}