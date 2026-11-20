// 一次性收尾：清掉记事本会话里「名字含 e2ln 的自己的标签」。用户标签绝不碰。
// 流程：自起记事本认领 → 点自己的标签切过去 → 点编辑区拿焦点 → Ctrl+A/Delete →
// UIA 读回 len=0 核验 → Ctrl+W 关空标签 → 复查标签列表 → WM_CLOSE 自起进程。
import { Win } from './win.mjs';
import { execFileSync } from 'node:child_process';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const win = new Win();
win.start();
let owned = null;
try {
  const r = await win.call('notepad', {}, 25000);
  if (!r.owned) { console.log('认领不到新进程——不碰用户窗口，退出'); process.exit(0); }
  owned = r;
  await wait(1200);
  const f = await win.call('front', { hwnd: r.hwnd });
  await wait(500);
  console.log('front ok=' + f.ok);
  const tr = await win.call('tabrect', { hwnd: r.hwnd, name: 'e2ln' });
  console.log('myTab=' + JSON.stringify(tr));
  if (!tr.rect) { console.log('会话里没有 e2ln 标签（已干净）'); }
  else {
    const [x, y, w, h] = tr.rect.split(',').map(Number);
    await win.call('clickat', { x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
    await wait(400);
    const fg2 = await win.call('fg');
    if (!/e2ln/.test(fg2.title)) throw new Error('切标签后前台标题不含 e2ln：' + fg2.title.slice(0, 40));
    // 点编辑区拿焦点（front/切标签后焦点可能在标签条上，Ctrl+A 会落空）。
    const ed = await win.call('editors', { hwnd: r.hwnd });
    console.log('editors=' + JSON.stringify(ed.editors));
    const m = (ed.editors[0] || '').match(/rect=(-?\d+),(-?\d+),(\d+),(\d+)/);
    if (m) {
      const ex = +m[1] + Math.round(+m[3] / 2), ey = +m[2] + Math.round(+m[4] / 2);
      await win.call('clickat', { x: ex, y: ey });
    }
    await win.call('key', { vk: 0x41, ctrl: true }); // Ctrl+A
    await win.call('key', { vk: 0x2E });             // Delete
    await wait(400);
    const all = await win.call('edittext', { hwnd: r.hwnd, mode: 'all' }, 30000);
    console.log('after clear len=' + all.text.length);
    if (all.text.length !== 0) throw new Error('清空失败 len=' + all.text.length + '——不关标签，人工核对');
    const tc = await win.call('tabs', { hwnd: r.hwnd });
    if (tc.count > 1) { await win.call('key', { vk: 0x57, ctrl: true }); await wait(600); }
    const tc2 = await win.call('tabs', { hwnd: r.hwnd });
    console.log('tabs ' + tc.count + ' -> ' + tc2.count + ' residue=' + tc2.names.some((n) => n.includes('e2ln')));
  }
  const c = await win.call('close', { hwnd: r.hwnd, pid: r.pid }, 15000);
  console.log('close exited=' + c.exited);
  if (!c.exited) { try { execFileSync('taskkill', ['/PID', String(r.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { } }
} catch (e) {
  console.log('CLEANUP ERROR ' + (e && e.stack || e));
  if (owned) {
    // 出错也把自己认领的进程关掉（内容若没清干净，会话里会留痕——报告里如实说）。
    try { await win.call('close', { hwnd: owned.hwnd, pid: owned.pid }, 8000); } catch { }
  }
} finally {
  win.stop();
  await wait(500);
}
console.log('done');