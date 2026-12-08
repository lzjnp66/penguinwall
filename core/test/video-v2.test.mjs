/* §3.5 V2 离线单测：
 *   - 字幕解析（SRT -> VTT、BOM、时间戳、标签清洗）
 *   - 四种弹幕格式解析（B 站 XML / DPlayer JSON / DanDanPlay JSON / 通用 JSON）
 *   - 双通道弹幕（源优先、第三方关闭时零出网、第三方开启严格单域白名单与 302 越界拦截）
 *   - 字幕代理白名单拦截、片头片尾跳过 CRUD、video_sniff=0 禁用、/v1/video/external-info
 *   - C# 5 语法红线、BUG-001 Dialogs 与 BUG-011 零 UseShellExecute=true 静态校验
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openStore } from '../store.mjs';
import { createVideo } from '../video.mjs';
import {
  buildExternalPlayerSpec,
  buildThirdPartyDanmakuUrl,
  parseDanmakuPayload,
  parseSubtitleCues,
  srtToVtt,
} from '../video-v2.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pw-v2-unit-'));
}

test('V2: srtToVtt 与 parseSubtitleCues 正确清洗 BOM、序号与 HTML 标签', () => {
  const srt = '\uFEFF1\r\n00:00:01,250 --> 00:00:04,500\r\n<i>第一行字幕</i>\r\n第二行\r\n\r\n2\r\n00:01:02,000 --> 00:01:05,100\r\n结束台词\r\n';
  const vtt = srtToVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:00:01.250 --> 00:00:04.500'));
  const cues = parseSubtitleCues(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1.25);
  assert.equal(cues[0].end, 4.5);
  assert.equal(cues[0].text, '第一行字幕\n第二行');
  assert.equal(cues[1].start, 62);
});

test('V2: parseDanmakuPayload 支持 B 站 XML / DPlayer / DanDanPlay / 通用 JSON', () => {
  const xml = '<?xml version="1.0"?><i><d p="12.5,5,25,16711680,0,0,0,0">顶部红字 &amp; 测试</d><d p="3.2,4,25,65280,0,0,0,0">底部绿字</d></i>';
  const rXml = parseDanmakuPayload(xml);
  assert.equal(rXml.format, 'bilibili-xml');
  assert.equal(rXml.items.length, 2);
  assert.equal(rXml.items[0].time, 3.2);
  assert.equal(rXml.items[0].mode, 'bottom');
  assert.equal(rXml.items[0].color, '#00ff00');
  assert.equal(rXml.items[1].mode, 'top');
  assert.equal(rXml.items[1].color, '#ff0000');
  assert.equal(rXml.items[1].text, '顶部红字 & 测试');

  const dp = parseDanmakuPayload(JSON.stringify({
    code: 0,
    data: [[8.1, 1, 16777215, 'u1', 'DPlayer 顶部'], [2.0, 0, '#38bdf8', 'u2', '滚动']],
  }));
  assert.equal(dp.format, 'dplayer-json');
  assert.equal(dp.items[0].text, '滚动');
  assert.equal(dp.items[0].color, '#38bdf8');
  assert.equal(dp.items[1].mode, 'top');

  const dandan = parseDanmakuPayload(JSON.stringify({
    comments: [{ p: '5.5,4,16776960', m: '弹弹底部' }],
  }));
  assert.equal(dandan.format, 'dandanplay-json');
  assert.equal(dandan.items[0].mode, 'bottom');
  assert.equal(dandan.items[0].color, '#ffff00');

  const generic = parseDanmakuPayload([{ t: 1.5, text: '通用弹幕', mode: 'scroll', color: '#abc' }]);
  assert.equal(generic.format, 'generic-json');
  assert.equal(generic.items[0].color, '#aabbcc');
});

test('V2: 第三方弹幕 URL 构造与外部播放器命令行规格', () => {
  const built = buildThirdPartyDanmakuUrl('https://dm.example.com/api', {
    title: '测试片',
    episodeName: '第1集',
    episodeUrl: 'https://video.example.com/ep1.m3u8',
  });
  assert.deepEqual(built.allowedHosts, ['dm.example.com']);
  assert.ok(built.requestUrl.includes('ac=dm'));
  assert.ok(built.requestUrl.includes('title='));

  const mpv = buildExternalPlayerSpec('C:\\Program Files\\mpv\\mpv.exe', 'https://cdn.example.com/a.m3u8', {
    referer: 'https://www.example.com/',
    'user-agent': 'UA-Test',
  });
  assert.equal(mpv.player, 'mpv');
  assert.ok(mpv.args.includes('--referrer=https://www.example.com/'));

  const pot = buildExternalPlayerSpec('C:\\PotPlayer\\PotPlayerMini64.exe', 'https://cdn.example.com/a.m3u8', {
    referer: 'https://www.example.com/',
  });
  assert.equal(pot.player, 'potplayer');
  assert.ok(pot.args.some((a) => a.startsWith('/headers=Referer:')));
});

test('V2: 双通道弹幕、字幕白名单、嗅探回滚开关、片头片尾跳过与 external-info', async () => {
  const dir = makeTempDir();
  const dbPath = path.join(dir, 'core.db');
  const sourcesDir = path.join(dir, 'sources');
  const store = openStore(dbPath);

  const calls = [];
  const transport = async (url) => {
    calls.push(url);
    if (url.startsWith('https://src.example.com/dm')) {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/xml' },
        body: '<i><d p="1.0,1,25,16777215">源自带弹幕</d></i>',
      };
    }
    if (url.startsWith('https://dm-api.example.com/')) {
      if (url.includes('jump302=1')) {
        return {
          statusCode: 302,
          headers: { location: 'https://evil.invalid/steal' },
          body: '',
        };
      }
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: [[2.5, 0, '#ffffff', 'u', '第三方接口弹幕']] }),
      };
    }
    if (url === 'https://src.example.com/sub/1.srt') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/plain' },
        body: '1\n00:00:01,000 --> 00:00:03,000\n外挂字幕你好\n',
      };
    }
    if (url === 'https://src.example.com/detail?id=9') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: '嗅探剧',
          subs: [{ label: '简中', url: '/sub/1.srt', lang: 'zh' }],
          eps: ['第1集$https://src.example.com/watch/9-1'],
        }),
      };
    }
    return { statusCode: 404, headers: {}, body: '' };
  };

  try {
    const video = createVideo({
      store,
      sourcesDir,
      enabled: true,
      sniffEnabled: true,
      danmakuApi: '',
      transport,
    });

    video.importSources([
      {
        schema: 'penguin.video.source/1',
        id: 'src-dm',
        name: '带弹幕源',
        baseUrl: 'https://src.example.com',
        allowedHosts: ['src.example.com'],
        headers: { Referer: 'https://src.example.com/ref' },
        detail: {
          url: '{{baseUrl}}/detail?id={{detailId}}',
          name: '$.name',
          episodes: '$.eps[*]',
          subtitles: { list: '$.subs[*]', label: '$.label', url: '$.url', lang: '$.lang' },
        },
        play: { mode: 'sniff', match: '\\.m3u8', timeoutMs: 8000 },
        danmaku: '{{baseUrl}}/dm?id={{detailId}}',
      },
      {
        schema: 'penguin.video.source/1',
        id: 'src-nodm',
        name: '无弹幕源',
        baseUrl: 'https://src.example.com',
        allowedHosts: ['src.example.com'],
        play: { mode: 'direct' },
      },
    ]);

    // 1. 详情带字幕与 skip；未写 skip 前保持零建表
    const detailRes = await video.detail({ sourceId: 'src-dm', detailId: '9' });
    assert.equal(detailRes.subtitles.length, 1);
    assert.equal(detailRes.subtitles[0].url, 'https://src.example.com/sub/1.srt');
    assert.equal(detailRes.skip, null);

    // 2. 字幕代理与白名单拦截
    const subOk = await video.fetchSubtitle({ sourceId: 'src-dm', url: '/sub/1.srt' });
    assert.equal(subOk.format, 'srt');
    assert.equal(subOk.cues[0].text, '外挂字幕你好');
    await assert.rejects(
      () => video.fetchSubtitle({ sourceId: 'src-dm', url: 'https://evil.invalid/sub.srt' }),
      (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'evil.invalid'
    );

    // 3. 通道 1 源自带弹幕优先
    const dm1 = await video.fetchDanmaku({ sourceId: 'src-dm', detailId: '9' });
    assert.equal(dm1.channel, 'source');
    assert.equal(dm1.items[0].text, '源自带弹幕');

    // 4. 第三方弹幕接口为空时零出网
    const beforeEmptyCalls = calls.length;
    const dmOff = await video.fetchDanmaku({ sourceId: 'src-nodm', title: '测试' });
    assert.equal(dmOff.channel, 'off');
    assert.equal(dmOff.count, 0);
    assert.equal(calls.length, beforeEmptyCalls);

    // 5. 开启第三方弹幕接口走单域白名单，且 302 越界拦截
    video.setRuntimeOptions({ danmakuApi: 'https://dm-api.example.com/dm' });
    const dm3 = await video.fetchDanmaku({ sourceId: 'src-nodm', title: '测试', episodeName: '第1集' });
    assert.equal(dm3.channel, 'third_party');
    assert.equal(dm3.items[0].text, '第三方接口弹幕');

    await assert.rejects(
      () => video.fetchDanmaku({
        sourceId: 'src-nodm',
        title: '测试',
        danmakuApiOverride: 'https://dm-api.example.com/dm?jump302=1',
      }),
      (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'evil.invalid'
    );

    // 6. 嗅探配置返回与 video_sniff=0 回滚
    const sniffPlay = await video.play({ sourceId: 'src-dm', detailId: '9', lineIndex: 0, epIndex: 0 });
    assert.equal(sniffPlay.mode, 'sniff');
    assert.equal(sniffPlay.timeoutMs, 8000);
    assert.deepEqual(sniffPlay.allowedHosts, ['src.example.com']);

    video.setRuntimeOptions({ sniffEnabled: false });
    await assert.rejects(
      () => video.play({ sourceId: 'src-dm', detailId: '9', lineIndex: 0, epIndex: 0 }),
      (err) => err.code === 'SNIFF_DISABLED'
    );

    // 7. 片头片尾跳过持久化
    const savedSkip = video.setSkip('src-dm:9', 95, 110);
    assert.equal(savedSkip.introSec, 95);
    assert.equal(savedSkip.outroSec, 110);
    const loadedSkip = video.getSkip('src-dm:9');
    assert.equal(loadedSkip.introSec, 95);
    assert.equal(loadedSkip.outroSec, 110);

    // 8. external-info 从内存会话读取真实流与头
    const sess = video.proxy.createSession({
      sourceId: 'src-dm',
      url: 'https://src.example.com/live/ep1.m3u8',
      headers: { Referer: 'https://src.example.com/ref' },
      allowedHosts: ['src.example.com'],
    });
    const extInfo = video.getExternalInfo(sess.sessionId);
    assert.equal(extInfo.url, 'https://src.example.com/live/ep1.m3u8');
    assert.equal(extInfo.headers.referer, 'https://src.example.com/ref');
    assert.throws(() => video.getExternalInfo('missing-sid'), (err) => err.status === 404);

    video.close();
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('V2: VideoSniffer.cs 与 MainWindow.Video.cs 遵守 C# 5 红线、BUG-001 与 BUG-011', () => {
  for (const rel of ['src/VideoSniffer.cs', 'src/MainWindow.Video.cs', 'src/Core.cs', 'src/Engine.cs']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' 严禁 C# 6 字符串插值');
    assert.ok(!/\?\./.test(stripped), rel + ' 严禁 C# 6 ?. 运算符');
    assert.ok(!/\?\?=/.test(stripped), rel + ' 严禁 C# 8 ??= 运算符');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' 严禁 C# 7 out var');
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(src), rel + ' 严禁 UseShellExecute=true (BUG-011)');
  }

  const snifferCs = fs.readFileSync(path.join(ROOT, 'src/VideoSniffer.cs'), 'utf8');
  assert.ok(snifferCs.includes('IsPrivateOrLoopbackHost'));
  assert.ok(snifferCs.includes('NavigationStarting'));
  assert.ok(snifferCs.includes('WebResourceRequested'));
  assert.ok(snifferCs.includes('DisposeWindowAndWebView'));

  const mainVideoCs = fs.readFileSync(path.join(ROOT, 'src/MainWindow.Video.cs'), 'utf8');
  assert.ok(mainVideoCs.includes('Dialogs.ShowCommonDialog'));
  assert.ok(mainVideoCs.includes('UseShellExecute = false'));
});
