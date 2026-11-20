// M28 快速冒烟：三条路各跑一遍，看日志与出图（真程序、真文件）。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shieldIni } from '../lib/ini.mjs';
import { exe, suiteDir, outDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const fixtures = path.join(out, 'fixtures');
const shots = path.join(out, 'shots');
fs.mkdirSync(shots, { recursive: true });
if (!fs.existsSync(path.join(fixtures, 'a-h264.mp4'))) {
  console.log('fixtures missing — run: node tests/m28/make-fixtures.mjs');
  process.exit(0);
}

const cases = [
  ['d-vp9.webm', 'vp9-webm-nolyr', ['--no-lyrics'], 'lyric'],
  ['g-broken.mp4', 'broken-nolyr', ['--no-lyrics'], 'snap'],
  ['f-vp9.mkv', 'vp9-mkv-nolyr', ['--no-lyrics'], 'snap'],
  ['a-h264.mp4', 'h264-nolyr', ['--no-lyrics'], 'lyric'],
];

const shield = shieldIni();
try {
  shield.ensure('folders', fixtures);
  for (const [name, tag, flags, shotKind] of cases) {
    const log = path.join(out, 'smoke-' + tag + '.log');
    const shot = path.join(shots, 'smoke-' + tag + '.png');
    fs.rmSync(log, { force: true });
    fs.rmSync(shot, { force: true });
    const args = ['--file', path.join(fixtures, name), '--no-core', '--tray', '--no-dialog',
      ...flags, '--seconds', '14', '--log', log];
    args.push(shotKind === 'lyric' ? '--lyric-shot' : '--snapshot', shot);
    await new Promise((r) => {
      const c = spawn(exe, args, { stdio: 'ignore' });
      c.on('exit', r); setTimeout(r, 40000);
    });
    const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
    console.log('\n=== ' + tag + ' (' + name + ')');
    for (const line of text.split(/\r?\n/)) {
      if (/video:|lyric: mode|web: file|engine: started/.test(line)) console.log('  ' + line.trim());
    }
    console.log('  shot: ' + (fs.existsSync(shot) ? fs.statSync(shot).size + ' bytes' : 'MISSING'));
  }
} finally {
  shield.restore();
}
