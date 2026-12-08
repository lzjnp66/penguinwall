/* §3.5 V4 写源工作台自动化验收入口：
 *   node tests/v4/run.mjs
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = [
  'core/test/video-v4.test.mjs',
  'core/test/phase-d-refactor.test.mjs',
  'core/test/llm.test.mjs',
  'core/test/video-v1.test.mjs',
  'core/test/video-v2.test.mjs',
  'core/test/video-v3.test.mjs',
];

console.log('Running §3.5 V4 test suite...');
const r = spawnSync(process.execPath, ['--test', '--test-timeout=15000', ...files], {
  cwd: root,
  stdio: 'inherit',
  encoding: 'utf8',
});

if (r.error) {
  console.error('V4 runner error:', r.error);
  process.exit(1);
}
if (r.status !== 0) {
  console.error('V4 suite FAILED (exit=' + r.status + ')');
  process.exit(r.status || 1);
}
console.log('V4 automated suite PASS');
