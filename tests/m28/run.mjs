// M28 验收：编码矩阵逐项跑真程序，断言"能播的能播、不能播的有原因、没有黑屏"，
// 外加面板（编码 facts / 预览失败原因 / probe 命令）。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { shieldIni } from '../lib/ini.mjs';
import { exe, bigVideo, ffmpeg, ffprobe, nodeExe, suiteDir, outDir, escapeRx } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const fixtures = path.join(out, 'fixtures');
const shots = path.join(out, 'shots');
fs.mkdirSync(shots, { recursive: true });

// fixture 现造：编码矩阵缺哪份补哪份（make-fixtures.mjs 幂等）。大二进制不入仓库。
const need = ['a-h264.mp4', 'b-hevc8.mp4', 'c-hevc10.mp4', 'd-vp9.webm', 'e-av1.mp4',
  'f-vp9.mkv', 'g-broken.mp4', '中文 空格.mp4'];
if (need.some((n) => !fs.existsSync(path.join(fixtures, n)))) {
  console.log('fixtures missing → make-fixtures.mjs');
  execFileSync(nodeExe, [path.join(root, 'make-fixtures.mjs')], { stdio: 'inherit' });
}

let failures = 0;
let checks = 0;
let skipped = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 200) + ']' : ''));
};
const skip = (label, reason) => {
  skipped++;
  console.log('SKIP(未验证) ' + label + '   [' + reason + ']');
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (text, re) => { const m = text.match(re); return m ? m[0].replace(/\s+/g, ' ').slice(0, 180) : '(none)'; };

function meanColor(png) {
  const ps = 'Add-Type -AssemblyName System.Drawing;' +
    '$b=[System.Drawing.Bitmap]::FromFile("' + png.replace(/\//g, '\\\\') + '");' +
    '$x0=[int]($b.Width*0.3);$x1=[int]($b.Width*0.7);$y0=[int]($b.Height*0.3);$y1=[int]($b.Height*0.7);' +
    '$r=0;$g=0;$bl=0;$n=0;' +
    'for($y=$y0;$y -lt $y1;$y+=16){for($x=$x0;$x -lt $x1;$x+=16){' +
    '$c=$b.GetPixel($x,$y);$r+=$c.R;$g+=$c.G;$bl+=$c.B;$n++}};' +
    'Write-Output ("{0:N1} {1:N1} {2:N1}" -f ($r/$n),($g/$n),($bl/$n)); $b.Dispose()';
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim();
    const p = out.split(/\s+/).map(Number);
    return { r: p[0], g: p[1], b: p[2], sum: p[0] + p[1] + p[2] };
  } catch (e) { return null; }
}

async function run(args, seconds) {
  await new Promise((resolve) => {
    const child = spawn(exe, args, { stdio: 'ignore' });
    child.on('exit', resolve);
    setTimeout(resolve, seconds * 1000 + 25000);
  });
}

// 一轮：真程序 + 真文件，返回日志
async function play(name, tag, flags, shotKind) {
  // --file 要用 Windows 反斜杠形式：引擎按库条目 Id（反斜杠）精确匹配，正斜杠会匹配不上而退回 Items[0]。
  const file = (name === 'Gargantua' ? bigVideo : path.join(fixtures, name)).replace(/\//g, '\\');
  const log = path.join(out, 'accept-' + tag + '.log');
  const shot = path.join(shots, 'accept-' + tag + '.png');
  fs.rmSync(log, { force: true });
  fs.rmSync(shot, { force: true });
  const args = ['--file', file, '--no-core', '--tray', '--no-dialog', '--seconds', '13',
    ...flags, '--log', log];
  if (shotKind) args.push(shotKind === 'snap' ? '--snapshot' : '--lyric-shot', shot);
  await run(args, 13);
  return { text: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', shot };
}

const shield = shieldIni();
try {
  shield.ensure('folders', fixtures);
  shield.ensure('fps', '30');
  // M34 收尾前置补全（测试侧，判据不变）：盾内 ini 是全新的，MediaProbe 找 ffprobe 只看
  // ini ffmpeg_path 旁边与 PATH——本机 PATH 没有 ffmpeg，不写这行 probe 全组「no ffprobe」。
  // 照 m22 writeIni 的做法把 env.mjs 的 ffmpeg 显式写进盾内 ini（用户 ini 有盾，不碰）。
  shield.ensure('ffmpeg_path', ffmpeg.replace(/\//g, '\\'));

  // ---------------------------------------------------------------- 编码矩阵
  // 1. H.264：系统解码器能播，走 WPF，日志有 probe 与 opened
  let r = await play('a-h264.mp4', 'h264', ['--no-lyrics'], 'snap');
  check(/video: probe .*codec=h264 profile=High pix_fmt=yuv420p 320x180 duration=3\.00s audio=none container=mp4/.test(r.text),
    'H.264：日志里有 video: probe … codec=h264 …', pick(r.text, /video: probe .*/));
  check(/video: mode=wpf .*a-h264\.mp4/.test(r.text), 'H.264：走 WPF 解码器（不需要网页引擎）', pick(r.text, /video: mode=wpf .*/));
  check(/video: opened a-h264\.mp4 320x180/.test(r.text), 'H.264：真的解出画面（video: opened 320x180）', pick(r.text, /video: opened .*/));
  check(!/video: failed/.test(r.text), 'H.264：没有失败');
  let pxH = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(pxH && pxH.sum > 100, 'H.264：桌面渲染面截图上真有视频帧（不是黑屏）', pxH ? JSON.stringify(pxH) : 'no shot');

  // 2. HEVC 8-bit：这台机器装了 HEVC 扩展，应该能播
  r = await play('b-hevc8.mp4', 'hevc8', ['--no-lyrics']);
  check(/video: probe .*codec=hevc profile=Main pix_fmt=yuv420p/.test(r.text),
    'HEVC 8-bit：probe 认出 hevc Main', pick(r.text, /video: probe .*/));
  const hevc8 = /video: opened/.test(r.text);
  check(hevc8 || /video: failed .*hresult=0x/.test(r.text),
    'HEVC 8-bit：要么 opened，要么带 hresult 的失败（没有沉默的黑屏）',
    pick(r.text, /video: (opened|failed).*/));
  console.log('     → HEVC 8-bit 结果：' + (hevc8 ? 'opened' : 'failed → 已走兜底'));

  // 3. HEVC 10-bit
  r = await play('c-hevc10.mp4', 'hevc10', ['--no-lyrics'], 'snap');
  check(/video: probe .*codec=hevc profile=Main 10 pix_fmt=yuv420p10le/.test(r.text),
    'HEVC 10-bit：probe 认出 Main 10 / yuv420p10le', pick(r.text, /video: probe .*/));
  let px10 = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(px10 && px10.sum > 100, 'HEVC 10-bit：桌面截图上真有画面（10-bit 也出画）', px10 ? JSON.stringify(px10) : 'no shot');
  check(/video: opened|cannot be retried|video: reason card|both decoders/.test(r.text),
    'HEVC 10-bit：有明确结果（opened 或原因卡）', pick(r.text, /video: (opened|reason card|both decoders).*/));

  // 4. VP9 WebM：系统解码器不行 → 不该再交给它，直接进网页引擎
  r = await play('d-vp9.webm', 'vp9', ['--no-lyrics'], 'lyric');
  check(/video: probe .*codec=vp9 .*container=webm/.test(r.text), 'VP9 WebM：probe 认出 vp9/webm', pick(r.text, /video: probe .*/));
  check(/lyric: mode=media-page video .*d-vp9\.webm \(no lyrics, the page only decodes the video\)/.test(r.text),
    'VP9 WebM：直接交给网页引擎（关着歌词也走页面）', pick(r.text, /lyric: mode=media-page.*/));
  check(!/video: failed/.test(r.text), 'VP9 WebM：一次失败都没有，不用先黑一下再救');
  let px = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(px && px.sum > 120, 'VP9 WebM：桌面页面截图上真有画面（平均色不是黑的）', px ? JSON.stringify(px) : 'no shot');

  // 5. AV1 mp4：系统解码器不支持 → 网页引擎
  r = await play('e-av1.mp4', 'av1', ['--no-lyrics'], 'lyric');
  check(/video: probe .*codec=av1/.test(r.text), 'AV1：probe 认出 av1', pick(r.text, /video: probe .*/));
  check(/lyric: mode=media-page video .*e-av1\.mp4/.test(r.text), 'AV1：走网页引擎', pick(r.text, /lyric: mode=media-page.*/));
  check(!/video: failed/.test(r.text), 'AV1：没有黑屏式的失败');
  px = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(px && px.sum > 120, 'AV1：页面截图上有画面', px ? JSON.stringify(px) : 'no shot');

  // 6. 中文 + 空格路径
  r = await play('中文 空格.mp4', 'cjk', ['--no-lyrics']);
  check(/video: probe .*codec=h264/.test(r.text), '中文+空格路径：probe 正常', pick(r.text, /video: probe .*/));
  check(/video: opened 中文 空格\.mp4 320x180/.test(r.text), '中文+空格路径：能播', pick(r.text, /video: opened .*/));

  // 7. 容器损坏：两个解码器都拒绝 → 原因卡，不黑屏
  r = await play('g-broken.mp4', 'broken', ['--no-lyrics'], 'snap');
  check(/video: probe failed .*g-broken\.mp4: moov atom not found|video: probe failed .*g-broken/.test(r.text),
    '损坏文件：probe 直接说读不出来', pick(r.text, /video: probe failed .*/));
  // 文件大小按现造 fixture 的实际字节断言（不写死）；msg 文案随系统语言变，只认 hresult 与 size。
  const brokenSize = fs.statSync(path.join(fixtures, 'g-broken.mp4')).size;
  check(new RegExp('video: failed .*g-broken\\.mp4 hresult=0x80070002 .*size=' + brokenSize + '\\b').test(r.text),
    '损坏文件：失败日志带 hresult 与文件大小', pick(r.text, /video: failed .*/));
  check(/video: media foundation refused .*retrying the same file in webview2/.test(r.text),
    '损坏文件：自动换网页引擎再试一次', pick(r.text, /retrying the same file.*/));
  check(/video: page failed .*MEDIA_ERR 4/.test(r.text), '损坏文件：网页引擎也失败，原因带 MEDIA_ERR 4', pick(r.text, /video: page failed .*/));
  check(/video: both decoders refused/.test(r.text), '损坏文件：日志明确写两条路都不行');
  check(/video: reason card for .*g-broken\.mp4/.test(r.text), '损坏文件：桌面换成原因卡', pick(r.text, /video: reason card.*/));
  px = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(px && px.sum > 40, '损坏文件：截图不是纯黑（卡片画出来了）', px ? JSON.stringify(px) : 'no shot');

  // 8. 大视频（用户自备，PENGUIN_BIG_VIDEO；不入仓库）。缺了如实 SKIP，不造假。
  if (!fs.existsSync(bigVideo)) {
    skip('208 MB 视频', '用户自备大视频缺失：设 PENGUIN_BIG_VIDEO=<一个 100MB 以上的视频路径>');
  } else {
    // 先用 ffprobe 读出真实事实，再逐项断言日志对得上（不写死某一个文件的参数，换视频也成立）。
    let bf = null;
    try {
      const j = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_entries',
        'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', bigVideo],
        { stdio: 'pipe' }).toString());
      const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
      const a = (j.streams || []).find((s) => s.codec_type === 'audio') || {};
      bf = {
        codec: v.codec_name, w: v.width, h: v.height,
        dur: Number((j.format || {}).duration || 0).toFixed(2),
        audio: a.codec_name || 'none', name: path.basename(bigVideo),
      };
    } catch (e) { bf = null; }
    r = await play('Gargantua', 'big', ['--no-lyrics']);
    if (bf && bf.codec) {
      check(new RegExp('video: probe .*' + escapeRx(bf.name) + ' codec=' + escapeRx(bf.codec)
        + ' .*' + bf.w + 'x' + bf.h + ' duration=' + escapeRx(bf.dur) + 's audio=' + escapeRx(bf.audio)).test(r.text),
        '大视频：probe 读出真实分辨率/时长/音轨', pick(r.text, /video: probe .*/));
      check(new RegExp('video: opened ' + escapeRx(bf.name) + ' ' + bf.w + 'x' + bf.h).test(r.text),
        '大视频：能播', pick(r.text, /video: opened .*/));
    } else {
      check(/video: probe .*codec=/.test(r.text), '大视频：probe 读出编码', pick(r.text, /video: probe .*/));
      check(/video: opened /.test(r.text), '大视频：能播', pick(r.text, /video: opened .*/));
    }
  }

  // 9. mkv（VP9）：Chromium 打不开 mkv，但这台机器的系统解码器能播
  r = await play('f-vp9.mkv', 'mkv', ['--no-lyrics']);
  check(/video: mode=wpf .*f-vp9\.mkv/.test(r.text), 'mkv：不进页面（Chromium 不开 mkv），走系统解码器', pick(r.text, /video: mode=wpf .*/));
  check(/video: opened f-vp9\.mkv|video: failed .*hresult=/.test(r.text), 'mkv：有明确结果', pick(r.text, /video: (opened|failed).*/));

  // 10. 文件缺失：ini 里的 current 已经不在了 → 不能黑屏
  shield.ensure('current', path.join(fixtures, 'gone-away.mp4'));
  const logMissing = path.join(out, 'accept-missing.log');
  fs.rmSync(logMissing, { force: true });
  await run(['--no-core', '--tray', '--no-dialog', '--seconds', '8', '--log', logMissing], 8);
  const missing = fs.existsSync(logMissing) ? fs.readFileSync(logMissing, 'utf8') : '';
  check(/engine: started, wallpaper=(?!.*gone-away)/.test(missing),
    '文件缺失：启动时换成了一个能用的壁纸', pick(missing, /engine: started.*/));
  check(!/video: reason card/.test(missing), '文件缺失：不会拿原因卡顶替（那是给"文件在但解码不了"的）');

  // 11. 关掉歌词也不会把能播的变成不能播：H.264 开歌词走页面，VP9 两种都一样能播
  r = await play('d-vp9.webm', 'vp9-lyrics', ['--lyrics'], 'lyric');
  check(/lyric: mode=media-page video .*d-vp9\.webm/.test(r.text) && !/video: failed/.test(r.text),
    'VP9 WebM（开歌词）：还是这条路，没有失败', pick(r.text, /video: .*/));
  px = fs.existsSync(r.shot) ? meanColor(r.shot) : null;
  check(px && px.sum > 120, 'VP9 WebM（开歌词）：截图上有画面', px ? JSON.stringify(px) : 'no shot');

  // ---------------------------------------------------------------- 面板
  shield.ensure('lyrics', '0');
  const drive = path.join(out, 'panel-drive.js');
  const driveText = (target) => `(async function () {
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function post(text) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + text })); }
  function cardOf(needle) {
    var cards = Array.prototype.slice.call(document.querySelectorAll('[data-card]'));
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].getAttribute('data-card').indexOf(needle) >= 0) return cards[i];
    }
    return null;
  }
  await sleep(2500);
  var card = cardOf(${JSON.stringify(target)});
  if (!card) { post('card missing ' + ${JSON.stringify(target)}); return; }
  card.click();
  await sleep(2000);
  var facts = document.getElementById('pvFacts');
  post('facts ' + (facts ? facts.innerText.replace(/\\s+/g, ' ') : '(no facts)'));
  var res = document.querySelector('#pvFacts');
  var note = document.querySelector('.stage .media-note');
  post('note ' + (note ? (note.hidden ? '(hidden)' : note.textContent) : '(no note)'));
  post('video ' + document.querySelectorAll('.stage video').length
    + ' img ' + document.querySelectorAll('.stage .media img').length);
})();`;
  fs.writeFileSync(drive, driveText('d-vp9.webm'), 'utf8');
  const logPanel = path.join(out, 'accept-panel.log');
  fs.rmSync(logPanel, { force: true });
  await run(['--eval-file', drive, '--no-core', '--tray', '--seconds', '12', '--log', logPanel], 12);
  const panel = fs.existsSync(logPanel) ? fs.readFileSync(logPanel, 'utf8') : '';
  check(/ui: probe d-vp9\.webm -> VP9 Profile 0 \(yuv420p\) 320x180/.test(panel),
    '面板：选视频时问内核要编码，回执里有 VP9 与分辨率', pick(panel, /ui: probe .*/));
  check(/probe: facts .*编码.*VP9 Profile 0 \(yuv420p\) 320x180/.test(panel),
    '面板：facts 直接显示编码', pick(panel, /probe: facts .*/));
  check(/probe: facts .*时长.*3 秒/.test(panel), '面板：facts 显示时长', pick(panel, /probe: facts .*/));
  check(/probe: note \(hidden\)|probe: video 1 img 0/.test(panel),
    '面板：这个视频面板也能预览（没有错误提示）', pick(panel, /probe: (note|video) .*/));

  fs.writeFileSync(drive, driveText('g-broken.mp4'), 'utf8');
  const logBroken = path.join(out, 'accept-panel-broken.log');
  fs.rmSync(logBroken, { force: true });
  await run(['--eval-file', drive, '--no-core', '--tray', '--seconds', '12', '--log', logBroken], 12);
  const broken = fs.existsSync(logBroken) ? fs.readFileSync(logBroken, 'utf8') : '';
  check(/ui: video preview failed for g-broken: 面板预览不了：这个格式面板打不开（MEDIA_ERR 4）/.test(broken),
    '面板：预览失败时说出原因（MEDIA_ERR 4）', pick(broken, /ui: video preview failed.*/));
  check(/probe: note 面板预览不了/.test(broken), '面板：原因卡片留在预览区，不是黑块', pick(broken, /probe: note .*/));
  check(/probe: facts .*探测.*|probe: facts .*编码.*读不出来/.test(broken),
    '面板：facts 里写着读不出来的原因', pick(broken, /probe: facts .*/));
} finally {
  shield.restore();
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILED')
  + '  (' + (checks - failures) + '/' + checks + ' assertions' + (skipped ? ', ' + skipped + ' skipped' : '') + ')');
process.exit(failures === 0 ? 0 : 1);
