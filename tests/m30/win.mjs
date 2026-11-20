// win-server.ps1 的 node 客户端：一个长驻 PowerShell 子进程，JSON 行请求/响应。
// 只用于验收：起自己的记事本并最大化、置前、命中测试、点开始按钮。自己起的自己关。
import { spawn, execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export class Win {
  constructor() {
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = '';
    this.stderr = '';
    this.dead = false;
  }

  start() {
    // MTA：UIA 客户端官方建议的套间。STA 无消息泵时跨进程 FindAll 会间歇性空手而归
    // （probe-taskbar/probe-startpane 实测：任务栏按钮 0 个；probe-e2type4 忙过一阵后又正常）。
    this.child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-MTA', '-ExecutionPolicy', 'Bypass',
        '-File', path.join(here, 'win-server.ps1')],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.#onData(chunk));
    this.child.stderr.on('data', (chunk) => { this.stderr += chunk; });
    this.child.on('exit', () => {
      this.dead = true;
      for (const [, p] of this.pending) p.reject(new Error('win-server exited: ' + this.stderr.slice(-400)));
      this.pending.clear();
    });
  }

  #onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; } // 非 JSON 的杂音忽略
      const p = this.pending.get(msg.id);
      if (!p) continue;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.data);
      else p.reject(new Error(String(msg.error)));
    }
  }

  call(op, args = {}, timeoutMs = 20000) {
    if (this.dead) return Promise.reject(new Error('win-server is dead'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('win op timeout: ' + op));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, op, args }) + '\n');
    });
  }

  stop() {
    try { this.child.stdin.end(); } catch { }
    try { this.child.kill(); } catch { }
  }
}

/**
 * 认领一个「这次测试自己起的」白底窗口。首选记事本（任务书指定）；
 * 如果 Notepad 是单实例复用、新进程没出现（用户自己开着记事本），不碰用户的窗口，
 * 退回自己起一个白底 WinForms 窗（whitewin.ps1），并在 note 里如实说明。
 */
export async function ownWhiteWindow(win, root) {
  const r = await win.call('notepad', {}, 25000);
  if (r.owned) {
    return {
      kind: 'notepad', hwnd: r.hwnd, pid: r.pid, note: 'notepad.exe（本次新起的进程）',
      close: async () => {
        const c = await win.call('close', { hwnd: r.hwnd, pid: r.pid }, 10000);
        if (!c.exited) {
          // 自己起的进程，WM_CLOSE 不走就强杀（只杀认领的这个 pid）。
          try { execFileSync('taskkill', ['/PID', String(r.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
        }
      },
    };
  }
  // 退路：自己的 PowerShell 白底窗。标题唯一，按标题找 hwnd；结束=杀自己的 PS 子进程。
  const title = 'm30-acceptance-white-' + process.pid;
  const ps = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(root, 'whitewin.ps1'), '-Title', title, '-Seconds', '900'],
    { stdio: 'ignore', windowsHide: true });
  let hwnd = 0;
  for (let i = 0; i < 30 && !hwnd; i++) {
    await new Promise((res) => setTimeout(res, 400));
    hwnd = (await win.call('find', { title })).hwnd;
  }
  if (!hwnd) { try { ps.kill(); } catch { } throw new Error('白底备用窗也没起来'); }
  await win.call('maximize', { hwnd });
  return {
    kind: 'whitewin', hwnd, pid: ps.pid,
    note: '用户自己开着 Notepad（单实例复用，认领不到新进程）→ 用自起的白底 WinForms 窗代替，判据不变',
    close: async () => { try { ps.kill(); } catch { } },
  };
}