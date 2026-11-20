// 单个用例：调试 probe 输出。用法：node tests/m28/one.mjs [视频路径]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { shieldIni } from '../lib/ini.mjs';
import { exe, suiteDir, outDir } from '../lib/env.mjs';

const out = outDir(import.meta.url);
const fixtures = path.join(out, 'fixtures');
const file = process.argv[2] || path.join(fixtures, 'a-h264.mp4');
const log = path.join(out, 'debug.log');
fs.rmSync(log, { force: true });
const shield = shieldIni();
try {
  shield.ensure('folders', fixtures);
  await new Promise((r) => {
    const c = spawn(exe, ['--file', file, '--no-core', '--tray', '--no-dialog', '--no-lyrics',
      '--seconds', '8', '--log', log], { stdio: 'ignore' });
    c.on('exit', r); setTimeout(r, 30000);
  });
} finally { shield.restore(); }
console.log(fs.readFileSync(log, 'utf8').split(/\r?\n/).filter((l) => /video:|DEBUG/.test(l)).join('\n'));