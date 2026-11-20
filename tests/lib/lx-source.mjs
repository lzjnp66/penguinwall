// 使用者自备的音源脚本：绝不入库（脚本里常带卡密，HANDOFF D5）。
// 需要音源脚本的套件（m10/m26/m30）运行时调 findLxSource() 找一份可用的；找不到就如实 SKIP。
//
// 查找顺序：
//   1. PENGUIN_LX_SOURCE 环境变量（显式指定一个 .js 文件）；
//   2. 历史资产根 PENGUIN_MEDIA_TEST/m30/fixture/ 里的 *music-source*.js（回退底牌）；
//   3. 部署目录 lx\ 里已启用的 *.js。
// 命中第 3 种时先复制到套件 out/（gitignored）再返回，并给一个 cleanup()：
// 因为 m10 等套件会先把整个 lx\ 挪走隔离，源文件若还在 lx\ 里会被一起挪走。复制件用完即删。
import fs from 'node:fs';
import path from 'node:path';
import { mediaTestRoot, lxRoot } from './env.mjs';

export const LX_PREP = '需要使用者自备音源脚本（验收断言按「星海音乐源 v2.3.19」编写）：'
  + '设 PENGUIN_LX_SOURCE=<脚本.js 路径>，或在部署目录 lx\\ 放一个可用的 .js，'
  + '或保留历史资产根 PENGUIN_MEDIA_TEST/m30/fixture/ 里的音源脚本。'
  + '脚本常带卡密，一律不入仓库；换别的脚本时名称/版本/平台断言可能不适用。';

export function findLxSource(out) {
  const explicit = process.env.PENGUIN_LX_SOURCE;
  if (explicit) {
    const f = explicit.replace(/\\/g, '/');
    if (fs.existsSync(f)) return { file: f, origin: 'PENGUIN_LX_SOURCE', cleanup() { } };
    return null;   // 显式指定却不存在：按缺前置处理，调用方 SKIP 并打印这个路径
  }
  const legacyDir = path.join(mediaTestRoot, 'm30', 'fixture');
  if (fs.existsSync(legacyDir)) {
    const hit = fs.readdirSync(legacyDir).filter((n) => /music-source.*\.js$/i.test(n)).sort();
    if (hit.length) {
      return { file: path.join(legacyDir, hit[0]), origin: '历史资产根 ' + legacyDir, cleanup() { } };
    }
  }
  if (fs.existsSync(lxRoot)) {
    const hit = fs.readdirSync(lxRoot).filter((n) => /\.js$/i.test(n)).sort();
    if (hit.length) {
      fs.mkdirSync(out, { recursive: true });
      const copy = path.join(out, 'lx-source-fixture.js');
      fs.copyFileSync(path.join(lxRoot, hit[0]), copy);
      return {
        file: copy,
        origin: '部署 lx\\' + hit[0] + '（已复制到 out/，收尾删除）',
        cleanup() { try { fs.rmSync(copy, { force: true }); } catch (e) { /* already gone */ } },
      };
    }
  }
  return null;
}