/* 排行榜与歌单改名：目录对不对、名字从哪来、认不出的平台怎么回；改名只动名字。
 * 网络接口不在这里打（见 media-test/m16）。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CHARTS, chartList, chartName, loadChart } from '../charts.mjs';
import { openStore } from '../store.mjs';

test('charts: 十份榜单，三个平台都点得动', () => {
  const list = chartList();
  assert.equal(list.length, 10);
  const bySource = {};
  for (const chart of list) bySource[chart.source] = (bySource[chart.source] || 0) + 1;
  assert.deepEqual(bySource, { wy: 4, tx: 3, kg: 3 });
  for (const chart of list) {
    assert.ok(chart.id && chart.name && chart.source, 'every row is a button: ' + JSON.stringify(chart));
  }
  assert.equal(new Set(list.map((chart) => chart.source + ':' + chart.id)).size, 10, 'no duplicate chart');
});

test('charts: 名字表里查得到，查不到就回空串（让调用方用接口的）', () => {
  assert.equal(chartName('wy', '3778678'), '网易云热歌榜');
  assert.equal(chartName('tx', 26), 'QQ 巅峰榜·热歌', 'id 传数字也认');
  assert.equal(chartName('kg', '8888'), '酷狗 TOP500');
  assert.equal(chartName('wy', 'nope'), '');
  assert.equal(chartName('kw', '1'), '');
  assert.equal(CHARTS.length, chartList().length);
});

test('charts: 没 id 就 null，认不出的平台给一句人话（都不发请求）', async () => {
  assert.equal(await loadChart({ source: 'wy', id: '' }), null);
  await assert.rejects(() => loadChart({ source: 'kw', id: '1' }), /网易云、QQ 音乐、酷狗/);
  await assert.rejects(() => loadChart({ source: 'nope', id: '1' }), /取不了/);
});

test('store: renamePlaylist 只改名字，id 和歌一首不动', () => {
  const file = path.join(os.tmpdir(), 'penguin-rename-' + process.pid + '.db');
  fs.rmSync(file, { force: true });
  const store = openStore(file);
  try {
    store.putPlaylist({
      id: 'lx:love:1', name: '老名字', source: 'lx', sourceId: 'love', addedAt: 1,
      tracks: [
        { source: 'tx', id: 'a', name: 'A' },
        { source: 'tx', id: 'b', name: 'B' },
      ],
    });
    assert.equal(store.renamePlaylist('lx:love:1', '新名字'), true, 'one row changed');
    const row = store.savedPlaylist('lx:love:1');
    assert.equal(row.name, '新名字');
    assert.equal(row.id, 'lx:love:1', 'the id is still the one the panel plays from');
    assert.equal(row.tracks.length, 2, 'the songs are untouched');
    assert.equal(store.renamePlaylist('nope', 'x'), false, 'a missing playlist is not a success');
  } finally {
    store.close();
    fs.rmSync(file, { force: true });
  }
});
