/* 没有逐字轨就不做字级扫光（2026-11-26 用户拍板）。
 * 纯静态断言：零 token、不起 exe、不接管桌面。
 * Run: node tests/m41/sweep.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..', '..');
const renderer = fs.readFileSync(path.join(root, 'assets/lyric/lyric-layer.js'), 'utf8');
const prompt = fs.readFileSync(path.join(root, 'assets/prompts/lyric-animation.md'), 'utf8');
const guide = fs.readFileSync(path.join(root, 'docs/lyric-renderer-guide.md'), 'utf8');

let pass = 0, fail = 0;
const check = (ok, what) => { if (ok) { pass++; console.log('  PASS  ' + what); } else { fail++; console.log('  FAIL  ' + what); } };

check(/var wordSweep = true;/.test(renderer), '渲染器声明了 wordSweep');
check(/wordSweep = !\(next\.source && next\.source\.wordByWord === false\)/.test(renderer),
  '文档进来时按 source.wordByWord 决定扫不扫');
check(/if \(!wordSweep\) \{[\s\S]{0,120}measureText\(full\)\.width/.test(renderer),
  '没有逐字轨时整行点亮（取整行宽度），不逐字累加');
check(/wordByWord/.test(prompt) && /禁止做字级扫光/.test(prompt), 'AI 提示词里写死了这条');
check(/5\.10 逐字精度/.test(guide), '渲染器教程里有这一节');

console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILED'} ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
