/* 排行榜：每个平台几个「点一下就换掉当前队列」的榜单。
 *
 * 三个平台都不用 key / cookie：
 *   - 网易云的榜单本身就是一张歌单，直接走 playlists.mjs 的 loadNetease（还顺手补全了 trackIds）；
 *   - QQ 是 v8 的 toplist 接口，字段与歌单不同（songlist[].data）；
 *   - 酷狗是 mobilecdn 的 rank/song，分页和榜单一样。
 *
 * 榜单 id 是写死的常量：这些 id 十年没变过，比多请求一次「榜单列表」可靠。
 * 名字优先用接口回的（网易云的热歌榜、QQ 的 topinfo.ListName），拿不到就用表里这个。
 */

import { getJson } from './http.mjs';
import { loadNetease } from './playlists.mjs';

const UA_REFERER = { wy: 'https://music.163.com/', tx: 'https://y.qq.com/', kg: 'http://m.kugou.com/' };

export const CHARTS = [
  { source: 'wy', id: '3778678', name: '网易云热歌榜' },
  { source: 'wy', id: '3779629', name: '网易云新歌榜' },
  { source: 'wy', id: '19723756', name: '网易云飙升榜' },
  { source: 'wy', id: '2884035', name: '网易云原创榜' },
  { source: 'tx', id: '26', name: 'QQ 巅峰榜·热歌' },
  { source: 'tx', id: '4', name: 'QQ 巅峰榜·流行指数' },
  { source: 'tx', id: '62', name: 'QQ 飙升榜' },
  { source: 'kg', id: '8888', name: '酷狗 TOP500' },
  { source: 'kg', id: '6666', name: '酷狗飙升榜' },
  { source: 'kg', id: '74534', name: '酷狗新歌榜' },
];

/** 面板上那排榜单按钮：{source,id,name}，按平台分好序。 */
export function chartList() {
  return CHARTS.map((chart) => ({ source: chart.source, id: chart.id, name: chart.name }));
}

/** 表里那个名字；不在表里就回空串，让调用方用接口给的名字。 */
export function chartName(source, id) {
  const hit = CHARTS.find((chart) => chart.source === source && String(chart.id) === String(id));
  return hit ? hit.name : '';
}

/** 一个榜单 -> 播放形状的曲子（和歌单同一套字段，点一行就能放）。 */
export async function loadChart({ source, id, lookup, limit = 200 }) {
  if (!id) return null;
  const platform = String(source || '').toLowerCase();
  if (platform === 'wy') {
    const playlist = await loadNetease(id, lookup);      // 榜单 = 歌单，曲子直接从歌单接口拿
    if (playlist && chartName('wy', id)) playlist.name = chartName('wy', id);
    return finish(playlist, 'wy', id, limit);
  }
  if (platform === 'tx') return loadQQChart(id, lookup, limit);
  if (platform === 'kg') return loadKugouChart(id, lookup, limit);
  throw new Error('这个平台的排行榜这里取不了：现在有网易云、QQ 音乐、酷狗');
}

function finish(playlist, source, id, limit) {
  if (!playlist) return null;
  const tracks = (playlist.tracks || []).slice(0, limit);
  return {
    id: source + ':chart:' + id,
    name: playlist.name || chartName(source, id) || (String(source) + ' 榜单 ' + id),
    source,
    sourceId: String(id),
    tracks,
    count: tracks.length,
  };
}

async function loadQQChart(id, lookup, limit) {
  const url = 'https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=' + encodeURIComponent(id)
    + '&format=json&page=detail&type=top&song_begin=0&song_num=100'
    + '&g_tk=5381&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0'
    + '&platform=yqq.json&needNewCode=0';
  const body = await getJson(url, { referer: UA_REFERER.tx, lookup });
  const rows = (body && body.songlist) || [];
  if (!rows.length) throw new Error('QQ 没有返回这个榜单（topid=' + id + '）');
  const tracks = rows.map((row) => {
    const song = row.data || row;          // v8 的榜单把每首裹在 data 里
    const mid = String(song.songmid || song.mid || '');
    return {
      source: 'tx',
      id: mid,
      songmid: mid,
      mediaMid: String(song.strMediaMid || ''),
      name: String(song.songname || song.name || ''),
      singer: (song.singer || []).map((singer) => singer.name).filter(Boolean).join(' / '),
      album: String(song.albumname || (song.album && song.album.name) || ''),
      durationMs: (Number(song.interval) || 0) * 1000,
    };
  }).filter((track) => track.id).slice(0, limit);
  return {
    id: 'tx:chart:' + id,
    name: String((body.topinfo && body.topinfo.ListName) || chartName('tx', id) || ('QQ 榜单 ' + id)),
    source: 'tx',
    sourceId: String(id),
    tracks,
    count: tracks.length,
  };
}

async function loadKugouChart(id, lookup, limit) {
  const base = 'http://mobilecdn.kugou.com/api/v3/rank';   // https 在这台机器上连不上
  const tracks = [];
  for (let page = 1; page <= 10 && tracks.length < limit; page++) {
    const body = await getJson(base + '/song?rankid=' + encodeURIComponent(id)
      + '&page=' + page + '&pagesize=100&version=8000', { referer: UA_REFERER.kg, lookup });
    const rows = (body && body.data && body.data.info) || [];
    if (!rows.length) break;
    for (const row of rows) {
      const split = String(row.filename || '').split(' - ');
      tracks.push({
        source: 'kg',
        id: String(row.hash || '').toUpperCase(),
        hash: String(row.hash || '').toUpperCase(),
        name: String(row.songname || (split.length > 1 ? split.slice(1).join(' - ') : row.filename || '')).trim(),
        singer: String(row.singername
          || (row.authors && row.authors[0] && row.authors[0].author_name)
          || (split.length > 1 ? split[0] : '')).trim(),
        album: String(row.album_name || ''),
        durationMs: (Number(row.duration) || 0) * 1000,
      });
    }
    const total = (body.data && body.data.total) || 0;
    if (rows.length < 100 || tracks.length >= total) break;
  }
  if (!tracks.length) throw new Error('酷狗没有返回这个榜单（rankid=' + id + '）');
  const named = await rankName(id, lookup);
  return {
    id: 'kg:chart:' + id,
    name: named || chartName('kg', id) || ('酷狗榜单 ' + id),
    source: 'kg',
    sourceId: String(id),
    tracks: tracks.filter((track) => track.id).slice(0, limit),
    count: Math.min(tracks.length, limit),
  };
}

/** 酷狗 rank/song 不给榜单名，去 rank/list 里找一次（找不到就用表里那个）。 */
async function rankName(id, lookup) {
  try {
    const body = await getJson('http://mobilecdn.kugou.com/api/v3/rank/list?version=8000', { lookup });
    const rows = (body && body.data && body.data.info) || [];
    const hit = rows.find((row) => String(row.rankid) === String(id));
    return hit && hit.rankname ? '酷狗 ' + hit.rankname : '';
  } catch {
    return '';
  }
}
