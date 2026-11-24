// M29 收尾第七步：**零 token 产物复核**。读 out/products/ 里留档的真生成产物 + library.json，
// 离线重跑「// MOOD: 头 + palette 真被用上 + sections 强度真被用上」这三条判据。
//
// 为什么要有它：第七步真套件 36/37，唯一 FAIL 是 G-ran-e——查明是判据只认 hex 字符串、
// 认不出等价的 rgb() 写法（产品其实三个色全用上了）。修完判据后**不必再烧 4 发重生成**，
// 拿留档产物离线复核即可。这就是第五步加留档的意义。
//
// 跑法：node tests/m29/product-check.mjs
// 口径：与 run-real 的 G-*-e 完全一致（共用 palette-match.mjs），**判据未放宽**。
import fs from 'node:fs';
import path from 'node:path';
import { outDir } from '../lib/env.mjs';
import { paletteHits } from './palette-match.mjs';

const out = outDir(import.meta.url);
const prod = path.join(out, 'products');
let pass = 0, fail = 0;
function check(ok, name, detail) {
  if (ok) { pass++; console.log('PASS ' + name + (detail ? '   [' + detail + ']' : '')); }
  else { fail++; console.log('FAIL ' + name + '   [' + (detail || '') + ']'); }
}

if (!fs.existsSync(prod)) {
  console.log('SKIP 没有留档产物目录 ' + prod + '（先跑一次 run-real 生成并留档）');
  process.exit(0);
}

const indexes = fs.readdirSync(prod).filter((f) => /-library\.json$/.test(f));
check(indexes.length > 0, 'P0 有留档索引', indexes.join(','));

for (const idxFile of indexes) {
  const tag = idxFile.replace(/-library\.json$/, '');
  let lib;
  try { lib = JSON.parse(fs.readFileSync(path.join(prod, idxFile), 'utf8')); }
  catch (e) { check(false, tag + ' 索引可解析', String(e.message || e)); continue; }
  const entries = Array.isArray(lib) ? lib : (lib.entries || lib.items || []);
  check(entries.length > 0, tag + ' P1 索引有条目', 'n=' + entries.length);

  for (const entry of entries) {
    const file = entry.file || entry.name || '';
    const jsPath = path.join(prod, tag + '-' + path.basename(String(file)));
    if (!fs.existsSync(jsPath)) { check(false, tag + ' P2 产物文件在', jsPath); continue; }
    const script = fs.readFileSync(jsPath, 'utf8');
    const mood = entry.mood || {};
    const hits = paletteHits(mood.palette, script);
    const intensityHit = (mood.sections || []).filter((s) => {
      const v = String(s.intensity);
      return script.includes(v) || script.includes(v.replace(/^0/, ''));
    });
    const moodLine = (script.match(/\/\/ MOOD:.*/) || [''])[0];
    check(/\/\/ MOOD:/.test(script) && hits.length >= 1 && intensityHit.length >= 1,
      tag + '/' + path.basename(jsPath) + ' P3 MOOD 头 + palette 真用上 + 强度真用上',
      moodLine.slice(0, 60) + ' | palette命中=' + hits.join(',')
      + ' | intensity命中=' + intensityHit.map((s) => s.intensity).join(','));
    check(script.length > 2000, tag + '/' + path.basename(jsPath) + ' P4 产物非空壳',
      script.length + ' chars');
  }
}

console.log('');
if (fail === 0) console.log('ALL PASS  (' + pass + '/' + (pass + fail) + ' assertions)');
else console.log(fail + ' FAILURE(S)  (' + pass + '/' + (pass + fail) + ' assertions)');
process.exit(fail === 0 ? 0 : 1);
