/* §3.6 R4 写源工作台自动化验收入口：
 *   node tests/r4/run.mjs
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const files = [
  'core/test/reader-r4.test.mjs',
  'core/test/phase-d-refactor.test.mjs',
  'core/test/reader-legado.test.mjs',
  'core/test/reader.test.mjs',
  'core/test/reader-r2.test.mjs',
  'core/test/reader-r3.test.mjs',
  'core/test/llm.test.mjs',
];

console.log('Running §3.6 R4 test suite...');
const r = spawnSync(process.execPath, ['--test', '--test-timeout=15000', ...files], {
  cwd: root,
  stdio: 'inherit',
  encoding: 'utf8',
});

if (r.error) {
  console.error('R4 runner error:', r.error);
  process.exit(1);
}
if (r.status !== 0) {
  console.error('R4 suite FAILED (exit=' + r.status + ')');
  process.exit(r.status || 1);
}
console.log('R4_INTEGRATION_ALL_PASS');
