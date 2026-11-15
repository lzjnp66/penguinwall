/* 歌单：链接认得出来、LX 文件解得开、存得下去。网络接口不在这里打（见 media-test/m15）。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseLink, decodeFile, createPlaylists } from '../playlists.mjs';

function fakeStore() {
  const rows = new Map();
  return {
    rows,
    putPlaylist(row) { rows.set(row.id, row); },
    savedPlaylists() { return [...rows.values()].map((row) => ({ id: row.id, name: row.name, count: row.tracks.length })); },
    savedPlaylist(id) { return rows.get(id) || null; },
    removePlaylist(id) { return rows.delete(id); },
  };
}

test('links: 网易云 / QQ（含手机分享）/ 酷狗 / 短写都认得', () => {
  assert.deepEqual(parseLink('https://music.163.com/#/playlist?id=24381616'),
    { platform: 'wy', id: '24381616' });
  assert.deepEqual(parseLink('https://music.163.com/playlist?id=24381616&userid=1'),
    { platform: 'wy', id: '24381616' });
  assert.deepEqual(parseLink('https://y.qq.com/n/ryqq/playlist/7687969803'),
    { platform: 'tx', id: '7687969803' });
  assert.deepEqual(
    parseLink('https://i2.y.qq.com/n3/other/pages/details/playlist.html?platform=11&id=7687969803&ADTAG=qfshare'),
    { platform: 'tx', id: '7687969803' });
  assert.deepEqual(parseLink('https://www.kugou.com/yy/special/single/6409645.html'),
    { platform: 'kg', id: '6409645' });
  assert.deepEqual(parseLink('https://m.kugou.com/plist/list/6409645'),
    { platform: 'kg', id: '6409645' });
  assert.deepEqual(parseLink('wy:24381616'), { platform: 'wy', id: '24381616' });
  assert.throws(() => parseLink('随便一段字'), /认不出这个链接/);
  assert.throws(() => parseLink(''), /粘进来/);
});

test('酷我的链接认得出，但会明确说"取不了、去 LX 导出"', async () => {
  assert.equal(parseLink('https://www.kuwo.cn/playlist_detail/2694668268').platform, 'kw');
  const playlists = createPlaylists({ store: fakeStore(), lookup: null, log: () => {} });
  await assert.rejects(() => playlists.resolveLink('https://www.kuwo.cn/playlist_detail/2694668268'),
    /导出成 \.lxmc/);
});

test('lxmc: gzip 过的 LX 歌单解成播放用的歌（source + id）', () => {
  const lxmc = gzip(JSON.stringify({
    type: 'playListPart_v2',
    data: {
      id: 'love',
      name: 'list__name_love',
      list: [
        { id: 'tx_000hscqh1l8UlG', name: '三生三世', singer: '张杰', source: 'tx', interval: '04:17',
          meta: { songId: '000hscqh1l8UlG', strMediaMid: '002TI7GJ0iPAIJ', albumName: '三生三世十里桃花' } },
        { id: 'kw_668801544', name: '某首酷我的歌', singer: '某歌手', source: 'kw', interval: '03:05', meta: {} },
      ],
    },
  }));
  const playlist = decodeFile('list__name_love.lxmc', lxmc.toString('base64'));
  assert.equal(playlist.name, 'list__name_love');
  assert.equal(playlist.tracks.length, 2);
  assert.deepEqual(playlist.tracks[0].source, 'tx');
  assert.equal(playlist.tracks[0].id, '000hscqh1l8UlG');
  assert.equal(playlist.tracks[0].songmid, '000hscqh1l8UlG');
  assert.equal(playlist.tracks[0].mediaMid, '002TI7GJ0iPAIJ');
  assert.equal(playlist.tracks[0].name, '三生三世');
  assert.equal(playlist.tracks[0].durationMs, 257000, '04:17 -> 257 s');
  assert.equal(playlist.tracks[1].source, 'kw');
  assert.equal(playlist.tracks[1].id, '668801544');
  assert.equal(playlist.tracks[1].durationMs, 185000);
});

test('lxmc: 没压缩的 .json 和裸数组也认', () => {
  const plain = JSON.stringify({ type: 'playList_v2', data: { name: '我的歌单', list: [
    { id: 'wy_1932', name: 'A', singer: 'B', source: 'wy', interval: '02:00', meta: {} },
  ] } });
  const one = decodeFile('x.json', Buffer.from(plain, 'utf8').toString('base64'));
  assert.equal(one.name, '我的歌单');
  assert.equal(one.tracks[0].source, 'wy');
  assert.equal(one.tracks[0].id, '1932');

  const bare = decodeFile('裸的.json', Buffer.from(JSON.stringify([
    { id: 'tx_abc', name: 'C', singer: 'D', source: 'tx', interval: '01:10' },
  ]), 'utf8').toString('base64'));
  assert.equal(bare.tracks.length, 1);
  assert.equal(bare.tracks[0].durationMs, 70000);
  assert.equal(bare.name, '裸的', 'a bare array still gets a name from the file name');
});

test('lxmc: base64 套 gzip 的文本也认，垃圾文件报清楚', () => {
  const inner = JSON.stringify({ name: '套一层', list: [{ id: 'tx_zzz', name: 'E', singer: 'F', source: 'tx', interval: '00:30' }] });
  const text = gzipText(inner).toString('base64');
  const playlist = decodeFile('套一层.lxmc', Buffer.from(text, 'utf8').toString('base64'));
  assert.equal(playlist.name, '套一层');
  assert.equal(playlist.tracks[0].durationMs, 30000);

  assert.throws(() => decodeFile('x.lxmc', Buffer.from('not a playlist').toString('base64')), /不是 LX 的歌单文件/);
  assert.throws(() => decodeFile('x.lxmc', ''), /是空的/);
  assert.throws(() => decodeFile('x.lxmc', Buffer.from(gzip(JSON.stringify({ list: [] }))).toString('base64')),
    /没有歌/);
});

test('解析出来的歌单会存进 store，返回带 count 的那一份', () => {
  const store = fakeStore();
  const playlists = createPlaylists({ store, lookup: null, log: () => {} });
  const playlist = playlists.importFile('love.lxmc', gzip(JSON.stringify({
    data: { id: 'love', name: '喜欢', list: [{ id: 'tx_a', name: 'A', singer: 'B', source: 'tx', interval: '01:00' }] },
  })).toString('base64'));
  assert.equal(playlist.count, 1);
  assert.ok(store.rows.size === 1, 'one row was written');
  assert.equal(store.savedPlaylists()[0].name, '喜欢');
});

function gzip(text) {
  return zlib.gzipSync(Buffer.from(text, 'utf8'));
}

function gzipText(text) {
  return zlib.gzipSync(Buffer.from(text, 'utf8'));
}
