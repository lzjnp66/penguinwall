/* §3.5 V3 离线单测：
 *   - 独立置顶小窗 / 桌面投放 / 音乐互斥 / 灵动岛·托盘·热键遥控 静态接线校验
 *   - C# 5 语法红线、行上限、BUG-005 / BUG-007 / BUG-011 约束校验
 *   - views-video-player.js vm 沙盒状态机（托盘暂停策略、videoLinkState、videoRemote、小窗/投放切换）
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('V3: C# 5 语法红线、行上限与既有回归不变量校验', () => {
  const csFiles = [
    'src/VideoLinkPolicy.cs',
    'src/VideoSurfacePage.cs',
    'src/VideoCastWallpaper.cs',
    'src/VideoMiniWindow.cs',
    'src/Engine.cs',
    'src/DynamicIsland.cs',
    'src/DynamicIslandWindow.cs',
    'src/TrayIcon.cs',
    'src/Hotkeys.cs',
    'src/MainWindow.cs',
    'src/MainWindow.Video.cs',
    'src/MainWindow.Island.cs',
    'src/MainWindow.Playback.cs',
    'src/MainWindow.State.cs',
    'src/MainWindow.Commands.cs',
    'src/Options.cs',
    'src/Program.cs',
  ];

  for (const rel of csFiles) {
    const src = read(rel);
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' 严禁 C# 6 字符串插值');
    assert.ok(!/\?\./.test(stripped), rel + ' 严禁 C# 6 ?. 运算符');
    assert.ok(!/\?\?=/.test(stripped), rel + ' 严禁 C# 8 ??= 运算符');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' 严禁 C# 7 out var');
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(src), rel + ' 严禁 UseShellExecute=true (BUG-011)');
    assert.ok(!/\bMessageBox\.Show\b/.test(src), rel + ' 严禁裸 MessageBox.Show (BUG-001)');
  }

  const mainLines = read('src/MainWindow.cs').split(/\r?\n/).length;
  assert.ok(mainLines <= 1400, 'src/MainWindow.cs 超出 1400 行上限: ' + mainLines);

  const islandWin = read('src/DynamicIslandWindow.cs');
  assert.ok(!islandWin.includes('常用'), 'DynamicIslandWindow.cs 禁止出现字面量 常用 (BUG-005)');

  const tray = read('src/TrayIcon.cs');
  assert.ok(tray.includes('tray: menu ready (打开控制面板 / 音乐 4 项 / 渲染 4 项 / 文件夹 / 退出)'));
});

test('V3: 内核置顶小窗、桌面投放、音乐互斥与遥控接线完整', () => {
  const policy = read('src/VideoLinkPolicy.cs');
  for (const sym of [
    'enum VideoDetachedMode',
    'class VideoPlaybackSpec',
    'ShouldPausePanelOnTrayHide',
    'ShouldPauseMusicOnVideoPlay',
    'ShouldSuppressDesktopLyrics',
    'ShouldApplyMaximizedCover',
    'ShouldRouteMediaKeysToVideo',
    'ResolveTargetScreenIndex',
    'ClampMiniWindowBounds',
    'class VideoV3SelfTest',
  ]) {
    assert.ok(policy.includes(sym), 'VideoLinkPolicy.cs missing ' + sym);
  }

  const page = read('src/VideoSurfacePage.cs');
  assert.ok(page.includes('hls.min.js') && page.includes('WriteTempPage') && page.includes('prefers-reduced-motion'));

  const cast = read('src/VideoCastWallpaper.cs');
  assert.ok(cast.includes('GetVideoEnvironment') && cast.includes('UpdateSpec') && cast.includes('SendCommand'));

  const mini = read('src/VideoMiniWindow.cs');
  assert.ok(mini.includes('video_mini_left') && mini.includes('ClampMiniWindowBounds') && mini.includes('ForceClose'));

  const engine = read('src/Engine.cs');
  for (const sym of [
    'VideoCastActive',
    'StartVideoCast',
    'UpdateVideoCast',
    'StopVideoCast',
    'SetVideoSuppressLyrics',
    'GetMonitorsPayload',
    'ShouldApplyMaximizedCover(VideoCastActive, PauseOnMaximized)',
  ]) {
    assert.ok(engine.includes(sym), 'Engine.cs missing ' + sym);
  }

  const hotkeys = read('src/Hotkeys.cs');
  assert.ok(hotkeys.includes('IdVideoCastToggle') && hotkeys.includes('IdVideoDanmakuToggle'));

  const mainVideo = read('src/MainWindow.Video.cs');
  for (const sym of [
    'StartMiniVideo',
    'CloseMiniVideo',
    'StartDesktopVideoCast',
    'StopDesktopVideoCast',
    'ApplyVideoMusicExclusion',
    'ToggleVideoPlayback',
    'NextVideoEpisode',
    'ToggleVideoDanmaku',
    'ExitVideoDetachedMode',
    'DispatchHotkey',
    'SyncVideoLinkage',
  ]) {
    assert.ok(mainVideo.includes(sym), 'MainWindow.Video.cs missing ' + sym);
  }

  const settingsJs = read('ui/js/views-settings.js');
  assert.ok(settingsJs.includes('setVideoPauseMusic') && settingsJs.includes('setVideoCastEnabled'));
});

test('V3: views-video-player.js 沙盒状态机（托盘策略、遥控消息与小窗/投放指令）', () => {
  const sent = [];
  let pausedCalls = 0;
  let playCalls = 0;
  let renderCalls = 0;
  let danmakuSynced = null;

  const videoEl = {
    paused: false,
    currentTime: 42.5,
    duration: 180,
    volume: 0.8,
    muted: false,
    playbackRate: 1,
    pause: () => { pausedCalls++; videoEl.paused = true; },
    play: () => { playCalls++; videoEl.paused = false; return Promise.resolve(); },
    removeAttribute: () => {},
    load: () => {},
  };

  const els = new Map([
    ['vidVideo', videoEl],
    ['vidPlayBtn', { textContent: '' }],
    ['vidSeek', { max: '100', value: '0' }],
    ['vidTime', { textContent: '' }],
  ]);

  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent,
    window: null,
    addEventListener: () => {},
    document: {
      activeElement: null,
      fullscreenElement: null,
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      documentElement: { classList: { toggle: () => {} } },
    },
    chrome: { webview: { postMessage: (raw) => sent.push(JSON.parse(raw)) } },
    renderVideo: () => { renderCalls++; },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(read('ui/js/core.js'), sandbox);
  sandbox.PW.$ = (id) => els.get(id) || null;
  sandbox.PW.esc = (s) => String(s || '');
  sandbox.PW.toast = () => {};
  sandbox.PW.renderVideo = () => { renderCalls++; };
  sandbox.PW.videoDanmakuSyncState = (on) => { danmakuSynced = on; };
  vm.runInNewContext(read('ui/js/views-video-player.js'), sandbox);

  const PW = sandbox.PW;
  PW.ui.view = 'video';
  const st = PW.ui.video;
  st.subTab = 'detail';
  st.detail = {
    sourceId: 's1',
    detailId: 'd1',
    name: '测试剧集',
    cover: 'https://img.example.com/1.jpg',
    episodes: [[{ name: '第1集', url: 'https://cdn.example.com/1.m3u8' }, { name: '第2集', url: 'https://cdn.example.com/2.m3u8' }]],
  };
  st.epIndex = 0;
  st.proxyUrl = 'http://127.0.0.1:4680/v1/video/hls?sid=1';
  st.sessionId = 'sess1';

  // 1. 面板态藏托盘：应暂停
  PW.videoOnTrayHide(true, 'none');
  assert.equal(pausedCalls, 1);

  // 2. 小窗/投放态藏托盘：不应暂停
  videoEl.paused = false;
  PW.videoOnTrayHide(true, 'mini');
  PW.videoOnTrayHide(true, 'cast');
  assert.equal(pausedCalls, 1);

  // 3. 点击桌面投放：发出 startCast 指令
  PW.handleVideoPlayerClick({ dataset: { videoPlayer: 'cast' } });
  const castCmd = sent.find((m) => m.cmd === 'video' && m.action === 'startCast');
  assert.ok(castCmd && castCmd.spec.title === '测试剧集' && castCmd.spec.episodeName === '第1集');

  // 4. 接收 videoLinkState 与 detachedProgress 同步
  assert.equal(PW.handleVideoLinkMessage({
    type: 'videoLinkState',
    link: { mode: 'cast', screenDevice: '\\\\.\\DISPLAY2', screens: [{ deviceName: '\\\\.\\DISPLAY1', primary: true }, { deviceName: '\\\\.\\DISPLAY2', primary: false }], paused: false, dmOn: true },
  }), true);
  assert.equal(st.detachedMode, 'cast');
  assert.equal(st.castScreen, '\\\\.\\DISPLAY2');

  PW.handleVideoLinkMessage({
    type: 'videoRemote',
    action: 'detachedProgress',
    currentTime: 95,
    duration: 200,
    paused: true,
    dmOn: false,
  });
  assert.equal(st.currentTime, 95);
  assert.equal(st.paused, true);
  assert.equal(st.dmOn, false);
  assert.equal(els.get('vidPlayBtn').textContent, '播放');

  // 5. 弹幕远程同步与恢复到面板
  PW.handleVideoLinkMessage({ type: 'videoRemote', action: 'setDanmaku', value: true });
  assert.equal(st.dmOn, true);
  assert.equal(danmakuSynced, false);

  PW.handleVideoLinkMessage({ type: 'videoRemote', action: 'restoreFromDetached', currentTime: 98, paused: false });
  assert.equal(st.detachedMode, 'none');
  assert.equal(st.pendingSeekSec, 98);
  assert.ok(renderCalls >= 1);
  assert.equal(playCalls, 0);

  // 6. 播放器控制栏切换线路 (#vidLine) 保留当前进度
  st.detail.lines = ['官采 · youku', '巨量 · 线路1'];
  st.detail.episodes.push([{ name: '第1集', url: 'https://cdn.example.com/line2-1.m3u8' }]);
  const html = PW.videoPlayerStageHtml();
  assert.ok(html.includes('id="vidLine"') && html.includes('巨量 · 线路1'));
  st.currentTime = 42;
  assert.equal(PW.handleVideoPlayerChange({ id: 'vidLine', value: '1' }), true);
  assert.equal(st.lineIndex, 1);
  assert.equal(st.epIndex, 0);
  assert.equal(st.pendingSeekSec, 42);
});
