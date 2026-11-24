// M29 收尾第三步 · 真请求预算闸（2026-11-23，李先生已批：本轮真请求总计 ≤6 发）。
//
// 口径：1 发定性（pass2-diag，含产品质量重试——截断脚本会逼出 M24 质量重试，最多 2 发）
//       + 最多 4 发验证（run-real，悲/燃 × Pass1+Pass2）+ 质量重试余量。
// 🚨 计数将超 6 立刻停（gate 拒跑/拒发下一首），如实报告，不许静默扩大。
//    每发都计数并记录（含重试发）：账本 out/step3-budget.json，请求发出后立即落盘。
// 计数口径：一次 generate() 的上游请求数 = 1 + quality retry 次数 + 换模型 retry 次数
//           （每次 generateOnce 要么首发、要么 preceded by 一条 retry 日志——
//           超时/无响应的请求没有 diag 日志，按 retry 日志计数才不会漏）。
// 跨进程共享：pass2-diag.mjs 与 run-real.mjs 都读同一份账；--reset-budget 显式销账。
import fs from 'node:fs';
import path from 'node:path';
import { outDir } from '../lib/env.mjs';

export const STEP3_ROUND = 'm29-step3-20261123';
export const STEP3_CAP = 6;
const budgetFile = path.join(outDir(import.meta.url), 'step3-budget.json');

export function readBudget() {
  try {
    const b = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
    if (b && b.round === STEP3_ROUND) return b;
  } catch (e) { /* 没有账 = 新轮 */ }
  return { round: STEP3_ROUND, cap: STEP3_CAP, used: 0, shots: [] };
}
export function writeBudget(b) {
  fs.mkdirSync(path.dirname(budgetFile), { recursive: true });
  fs.writeFileSync(budgetFile, JSON.stringify(b, null, 2), 'utf8');
}
export function resetBudget() {
  writeBudget({ round: STEP3_ROUND, cap: STEP3_CAP, used: 0, shots: [] });
}
/** 发前闸：再发 n 发会超上限就抛（调用方停下如实报告，不许静默扩大）。 */
export function gate(n, what) {
  const b = readBudget();
  if (b.used + n > STEP3_CAP) {
    throw new Error('预算闸：已用 ' + b.used + '/' + STEP3_CAP + '，' + what + ' 再发 ' + n
      + ' 会超——停。（本轮口径：定性 ≤2 + 验证 ≤4，合计 ≤6；超了就停下报告，不许静默扩量）');
  }
  return b;
}
/** 记账：请求已发出（或已确认发生）后立即落盘，被杀也不丢账。 */
export function record(n, meta) {
  const b = readBudget();
  b.used += n;
  b.shots.push(Object.assign({ at: new Date().toISOString(), requests: n }, meta));
  writeBudget(b);
  return b;
}