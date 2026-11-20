// m14 那条断言写死了 ref=layer-template.js：这台机器的 ini 里 lyric_layer 指着用户自己的
// 生成脚本，所以参考脚本是那个文件（行为是对的，断言太窄）。把 ini 里的 lyric_layer 临时清空
// 再跑一遍，确认「没有自定义渲染器时参考的是模板」仍然成立。
// 用法：node tests/m14/run.mjs （内部调 llm-animation.mjs；需要部署 lx\ 有音源脚本 + 网络）
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { iniPath as INI, nodeExe, suiteDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const saved = fs.readFileSync(INI);
const text = saved.toString('utf8').split(/\r?\n/)
  .map((one) => (/^lyric_layer=/.test(one) ? 'lyric_layer=' : one))
  .join('\r\n');
fs.writeFileSync(INI, text, 'utf8');
console.log('lyric_layer cleared for this run');

const child = spawn(nodeExe, ['llm-animation.mjs'], { cwd: root, stdio: 'inherit' });
child.on('exit', (code) => {
  fs.writeFileSync(INI, saved);
  console.log('\nini restored (exit ' + code + ')');
  process.exit(code === null ? 1 : code);
});