import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from '../api.mjs';
import { createLyricApi } from '../lyric-api.mjs';
import { parseLyric } from '../lyric.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOKEN = 'phase-a-test-token';

function readAllMainCs() {
  return fs.readdirSync(path.join(ROOT, 'src'))
    .filter((f) => /^MainWindow.*\.cs$/i.test(f))
    .sort()
    .map((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'))
    .join('\n');
}

function readAllUiJs() {
  const jsDir = path.join(ROOT, 'ui', 'js');
  const parts = fs.existsSync(jsDir)
    ? fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    : [];
  parts.push(fs.readFileSync(path.join(ROOT, 'ui', 'app.js'), 'utf8'));
  return parts.join('\n');
}

const SAMPLE_LRC = [
  '[00:12.00]我不难过 这不算什么',
  '[00:16.50]只是为什么眼泪会流',
].join('\n');

function makeStore(seed) {
  const rows = new Map(seed ? [seed] : []);
  return {
    rows,
    getLyric(key) { const v = rows.get(key); return v === undefined ? null : JSON.parse(v); },
    putLyric(key, doc) { rows.set(key, JSON.stringify(doc)); },
  };
}

async function serve(services) {
  const api = createApi(Object.assign({
    store: makeStore(),
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
  }, services));
  const server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: async (query) => {
      const response = await fetch(base + '/v1/lyric?' + query);
      return { status: response.status, body: await response.json() };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('A5: lx.ask 报错且无缓存时自动降级走官方平台接口取词', async () => {
  const wire = await serve({
    lx: {
      ask() { return Promise.reject(new Error('lx script threw')); },
    },
    lyricApi: {
      fetchLyric(source, info) {
        assert.equal(source, 'tx');
        assert.equal(info.id, '001234');
        return Promise.resolve({ lyric: SAMPLE_LRC, tlyric: '' });
      },
    },
  });
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=tx&id=001234');
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.from, 'platform');
    assert.equal(body.doc.lines.length, 2);
  } finally {
    await wire.close();
  }
});

test('A5: lx.ask 报错且已有缓存时保持返回 stale:true', async () => {
  const legacy = JSON.stringify({
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: [{ text: '旧缓存', start: 1, end: 2, words: [{ text: '旧', start: 1, end: 2 }], translation: '' }],
    source: { providerId: 'lx:tx', format: 'lrc', wordByWord: false },
  });
  const wire = await serve({
    store: makeStore(['lx:tx:001234', legacy]),
    lx: { ask() { return Promise.reject(new Error('boom')); } },
    lyricApi: { fetchLyric() { throw new Error('should not be called when cache hit stale'); } },
  });
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=tx&id=001234');
    assert.equal(status, 200);
    assert.equal(body.stale, true);
    assert.equal(body.doc.lines[0].text, '旧缓存');
  } finally {
    await wire.close();
  }
});

test('A5: 换源到 kw 后优先尝试原平台 origSource=tx&origId 捞回歌词', async () => {
  const asked = [];
  const wire = await serve({
    lx: { ask() { return Promise.resolve(''); } },
    lyricApi: {
      fetchLyric(source, info) {
        asked.push(source + ':' + info.id);
        if (source === 'tx' && info.id === 'QQMID_WBN') {
          return Promise.resolve({ lyric: SAMPLE_LRC, tlyric: '' });
        }
        return Promise.resolve(null);
      },
    },
  });
  try {
    const { status, body } = await wire.get(
      'token=' + TOKEN + '&source=kw&id=KW999&origSource=tx&origId=QQMID_WBN&name=' + encodeURIComponent('我不难过')
    );
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.doc.lines.length, 2);
    assert.deepEqual(asked, ['kw:KW999', 'tx:QQMID_WBN']);
  } finally {
    await wire.close();
  }
});

test('A5: 主源与原源均无歌词时按归一化歌名跨平台搜索兜底', async () => {
  const wire = await serve({
    lx: { ask() { return Promise.resolve(''); } },
    search: {
      async search(plat) {
        if (plat === 'wy') {
          return {
            tracks: [
              { source: 'wy', id: 'OTHER1', name: '别的歌', singer: '别人' },
              { source: 'wy', id: 'WY_MATCH', name: '我不难过 (Live)', singer: '孙燕姿' },
            ],
          };
        }
        return { tracks: [] };
      },
    },
    lyricApi: {
      fetchLyric(source, info) {
        if (source === 'wy' && info.id === 'WY_MATCH') {
          return Promise.resolve({ lyric: SAMPLE_LRC, tlyric: '' });
        }
        return Promise.resolve(null);
      },
    },
  });
  try {
    const { status, body } = await wire.get(
      'token=' + TOKEN + '&source=kw&id=KW000&name=' + encodeURIComponent('我不难过') + '&singer=' + encodeURIComponent('孙燕姿')
    );
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.doc.lines.length, 2);
    assert.equal(body.doc.lines[0].text, '我不难过 这不算什么');
  } finally {
    await wire.close();
  }
});

test('A5: lyric-api 支持 QQ base64 解码与酷我 lrclist 转标准 LRC', async () => {
  const b64Lrc = Buffer.from('[00:01.50]QQ&apos;s Test\n[00:05.00]第二句', 'utf8').toString('base64');
  const api = createLyricApi({
    async fetchJson(url) {
      if (url.includes('fcg_query_lyric_new.fcg')) {
        return { lyric: b64Lrc, trans: '' };
      }
      if (url.includes('songinfoandlrc')) {
        return {
          data: {
            lrclist: [
              { time: '1.5', lineLyric: '酷我第一句' },
              { time: '6.25', lineLyric: '酷我第二句' },
            ],
          },
        };
      }
      return null;
    },
  });

  const txRes = await api.fetchLyric('tx', { id: '001' });
  assert.ok(txRes && txRes.lyric.includes("QQ's Test"));
  assert.equal(parseLyric(txRes.lyric).lines.length, 2);

  const kwRes = await api.fetchLyric('kw', { id: '888' });
  assert.ok(kwRes && kwRes.lyric.includes('[00:01.50]酷我第一句'));
  const kwDoc = parseLyric(kwRes.lyric);
  assert.equal(kwDoc.lines.length, 2);
  assert.equal(kwDoc.lines[1].text, '酷我第二句');
});

test('A1-A4 静态契约：UI data-cmd 全接通、切歌归零、拖放与在线导入接线完整', () => {
  const appJs = readAllUiJs();
  const indexHtml = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');

  const usedCmds = new Set();
  for (const src of [appJs, indexHtml]) {
    for (const m of src.matchAll(/data-cmd=["']([a-zA-Z0-9_-]+)["']/g)) {
      usedCmds.add(m[1]);
    }
  }
  assert.ok(usedCmds.has('lyricMoodTemplate'));

  const simpleBlockMatch = appJs.match(/var SIMPLE_CMDS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(simpleBlockMatch, 'SIMPLE_CMDS table must exist');
  const simpleSet = new Set(Array.from(simpleBlockMatch[1].matchAll(/([a-zA-Z0-9_-]+)\s*:/g)).map((m) => m[1]));

  for (const cmd of usedCmds) {
    const hasBranch = appJs.includes('cmd === "' + cmd + '"') || simpleSet.has(cmd);
    assert.ok(hasBranch, 'missing click handler for data-cmd="' + cmd + '"');
  }

  const openPlayerMatch = appJs.match(/function openPlayer\([\s\S]*?\n  \}/);
  assert.ok(openPlayerMatch && openPlayerMatch[0].includes('setTickBase(0, false)'), 'openPlayer must reset tickBase');
  assert.ok(appJs.includes('message.type === "dropOverlay"'), 'app.js must handle dropOverlay message');
  assert.ok(appJs.includes('action: "addUrl"'), 'app.js must support addUrl LX import');
});

test('A1-A5 C# 源码契约与 C# 5 语法红线校验', () => {
  const mainCs = fs.readFileSync(path.join(ROOT, 'src/MainWindow.cs'), 'utf8');
  const allMainCs = readAllMainCs();
  const usabilityCs = fs.readFileSync(path.join(ROOT, 'src/MainWindow.Usability.cs'), 'utf8');
  const musicCs = fs.readFileSync(path.join(ROOT, 'src/Music.cs'), 'utf8');
  const lxCs = fs.readFileSync(path.join(ROOT, 'src/LxScripts.cs'), 'utf8');
  const coreCs = fs.readFileSync(path.join(ROOT, 'src/Core.cs'), 'utf8');
  const probeCs = fs.readFileSync(path.join(ROOT, 'src/MediaProbe.cs'), 'utf8');

  assert.ok(mainCs.includes('AllowDrop = true;') && mainCs.includes('PreviewDrop += OnWindowDrop;'));
  assert.ok(allMainCs.includes('private int _playGen;') && allMainCs.includes('StopForSwitch()'));
  assert.ok(allMainCs.includes('case "addUrl":'));
  assert.ok(usabilityCs.includes('lx_url_import') && usabilityCs.includes('HandleDropImport'));
  assert.ok(musicCs.includes('StopForSwitch()') && musicCs.includes('TimeSpan.Zero'));
  assert.ok(musicCs.includes('return _opened ? _player.Position.TotalMilliseconds : 0;'));
  assert.ok(lxCs.includes('FetchScriptText') && lxCs.includes('AddFromText'));
  assert.ok(coreCs.includes('OriginQuery(track)'));
  assert.ok(!probeCs.includes('找不到 ffprobe'));

  for (const [name, src] of [
    ['MainWindow.cs', mainCs],
    ['MainWindow.Usability.cs', usabilityCs],
    ['Music.cs', musicCs],
    ['LxScripts.cs', lxCs],
    ['Core.cs', coreCs],
    ['MediaProbe.cs', probeCs],
  ]) {
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), name + ' must not use C# 6 string interpolation');
    assert.ok(!/\?\./.test(stripped), name + ' must not use C# 6 null-conditional operator');
    assert.ok(!/\?\?=/.test(stripped), name + ' must not use C# 8 null-coalescing assignment');
    assert.ok(!/\bout\s+var\b/.test(stripped), name + ' must not use C# 7 out var');
  }
});
