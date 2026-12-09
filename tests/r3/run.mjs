/* §3.6 R3 自动化验收脚本（供氢模型出货阶段编译后运行）。
 * Run: node e:\workspace\penguin-wall2\tests\r3\run.mjs
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function main() {
  const exePath = path.join(ROOT, 'bin', 'penguin-wall.exe');
  assert.ok(fs.existsSync(exePath), 'missing compiled binary: ' + exePath);

  const selfOut = execFileSync(exePath, ['--reader-r3-selftest'], { encoding: 'utf8', timeout: 15000 });
  assert.ok(selfOut.includes('READER_R3_SELFTEST PASS'), 'unexpected --reader-r3-selftest output: ' + selfOut);
  console.log('1/2 --reader-r3-selftest PASS');

  const tests = [
    'core/test/reader-r3.test.mjs',
    'core/test/reader-r2.test.mjs',
    'core/test/phase-d-refactor.test.mjs',
    'core/test/s34b-dynamic-island.test.mjs',
    'core/test/s34c-desktop-widgets.test.mjs',
    'core/test/bugs-007-010.test.mjs',
    'core/test/bug-011.test.mjs',
  ];
  const r = spawnSync(process.execPath, ['--test', '--test-timeout=15000', ...tests], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  assert.equal(r.status, 0, 'node --test failed with exit code ' + r.status);
  console.log('2/2 R3_INTEGRATION_ALL_PASS');
}

main();
