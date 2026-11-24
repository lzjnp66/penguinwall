// M29 收尾第四步 · 真请求预算闸（2026-11-24，李先生已批：本轮真请求总计 ≤5 发）。
//
// 口径：4 发验证（run-real，悲/燃 × Pass1+Pass2）+ 1 发质量重试余量。
// 🚨 计数将超 5 立刻停（gate 拒跑/拒发下一首），如实报告，不许静默扩大。
//    每发都计数并记录（含重试发）：账本 out/step4-budget.json，请求发出后立即落盘。
// 计数口径与第三步完全一致（step3-budget.mjs 那套）：一次 generate() 的上游请求数
//           = 1 + quality retry 次数 + 换模型 retry 次数（每次 generateOnce 要么首发、
//           要么 preceded by 一条 retry 日志——超时/无响应的请求没有 diag 日志，
//           按 retry 日志计数才不会漏）。
// 换模型：本轮沙箱档案模型 = bailian-token-plan/deepseek-v4.1-flash-1017（GET /models
//           核对过的真实 id；裸 id deepseek-v4.1-flash-1017 不在网关列表里）。
// 跨进程共享：run-real.mjs 读这份账；--reset-budget 显式销账（pass2-diag 的第三步账
//           在 step3-budget.json，两本账互不混用）。
import fs from 'node:fs';
import path from 'node:path';
import { outDir } from '../lib/env.mjs';

// 2026-11-24 晚（第五步复跑）：轮次/上限/账本文件可用环境变量指定，**开新账而不是销旧账**——
// 第四步那本 step4-budget.json（cap5 used5）是审计痕迹，必须原样留档。
// 用法：PENGUIN_BUDGET_ROUND=m29-step5-20261124 PENGUIN_BUDGET_CAP=5 \
//       PENGUIN_BUDGET_FILE=step5-budget.json node tests/m29/run-real.mjs
export const STEP4_ROUND = process.env.PENGUIN_BUDGET_ROUND || 'm29-step4-20261124';
export const STEP4_CAP = Number(process.env.PENGUIN_BUDGET_CAP || 5);
const budgetFile = path.join(outDir(import.meta.url), process.env.PENGUIN_BUDGET_FILE || 'step4-budget.json');

export function readBudget() {
  try {
    const b = JSON.parse(fs.readFileSync(budgetFile, 'utf8'));
    if (b && b.round === STEP4_ROUND) return b;
  } catch (e) { /* 没有账 = 新轮 */ }
  return { round: STEP4_ROUND, cap: STEP4_CAP, used: 0, shots: [] };
}
export function writeBudget(b) {
  fs.mkdirSync(path.dirname(budgetFile), { recursive: true });
  fs.writeFileSync(budgetFile, JSON.stringify(b, null, 2), 'utf8');
}
export function resetBudget() {
  writeBudget({ round: STEP4_ROUND, cap: STEP4_CAP, used: 0, shots: [] });
}
/** 发前闸：再发 n 发会超上限就抛（调用方停下如实报告，不许静默扩大）。 */
export function gate(n, what) {
  const b = readBudget();
  if (b.used + n > STEP4_CAP) {
    throw new Error('预算闸：已用 ' + b.used + '/' + STEP4_CAP + '，' + what + ' 再发 ' + n
      + ' 会超——停。（本轮口径：验证 4 + 质量重试余量 1，合计 ≤5；超了就停下报告，不许静默扩量）');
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