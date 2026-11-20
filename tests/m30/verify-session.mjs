// 核验记事本会话干净：自起一次记事本，枚举标签名（应只有用户原来的 3 个，无 e2ln），原样关掉。
import { Win } from './win.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const win = new Win();
win.start();
let owned = null;
try {
  const r = await win.call('notepad', {}, 25000);
  console.log('notepad owned=' + r.owned + ' pid=' + r.pid
    + ' titleHasE2ln=' + /e2ln/.test(r.title || ''));
  if (!r.owned) { console.log('认领不到新进程（用户开着记事本？）——不碰，退出'); process.exit(0); }
  owned = r;
  await wait(1200); // 等会话标签恢复完
  const tabs = await win.call('tabs', { hwnd: r.hwnd });
  // 用户标签名可能是其文档内容摘要：不打印原文，只标 e2ln 残留与长度。
  console.log('session tabs n=' + tabs.count + ': '
    + tabs.names.map((n) => n.includes('e2ln') ? '[E2LN RESIDUE] ' + n : '(len=' + n.length + ')').join(' | '));
  console.log('e2ln residue=' + tabs.names.some((l) => l.includes('e2ln')));
} catch (e) {
  console.log('VERIFY ERROR ' + (e && e.stack || e));
} finally {
  if (owned) {
    try {
      const c = await win.call('close', { hwnd: owned.hwnd, pid: owned.pid }, 15000);
      console.log('close exited=' + c.exited);
      if (!c.exited) {
        const { execFileSync } = await import('node:child_process');
        try { execFileSync('taskkill', ['/PID', String(owned.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
      }
    } catch (e) { console.log('close err ' + e); }
  }
  win.stop();
  await wait(500);
}
console.log('done');