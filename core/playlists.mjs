/* 歌单：把一个链接或一个 LX 导出的 .lxmc 变成歌曲列表。
 *
 * 面板只管「粘贴、点、看列表」，解析和平台接口都在这边。能做的三件事：
 *   1. 歌单链接：网易云、QQ（含手机上那种 i2.y.qq.com/...playlist.html?id=）、酷狗
 *   2. LX 导出的歌单文件（.lxmc = gzip 过的 JSON；也认没压缩的 .json）
 *   3. 存下来 + 「我的喜欢」（都进 sqlite，下次启动还在）
 *
 * 平台接口全是「不需要 key、不需要登录」的那种；酷我的歌单改版后要浏览器 cookie，
 * 这里直接告诉用户「在 LX 里导出成 .lxmc 再导入」，不假装能取。
 */

import zlib from 'node:zlib';
import { getJson } from './http.mjs';

const UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                + '(KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

/** 一个歌单最多收这么多首：再多面板也列不完，而且接口都是分页的。 */
const MaxTracks = 1000;

export function createPlaylists({ store, lookup, log }) {
  return {
    resolveLink: (link) => resolveLink(link, lookup).then(remember),
    importFile: (name, base64) => remember(decodeFile(name, base64)),
    saved: () => store.savedPlaylists(),
    tracks: (id) => store.savedPlaylist(id),
    remove: (id) => store.removePlaylist(id),
    rename: (id, name) => store.renamePlaylist(id, name),
  };

  /** 解析出来的东西一律存一份，返回给调用方的也是存下来的那份。 */
  function remember(playlist) {
    const id = playlist.id || (playlist.source + ':' + (playlist.sourceId || Date.now()));
    const row = {
      id,
      name: playlist.name || id,
      source: playlist.source || '',
      sourceId: playlist.sourceId || '',
      tracks: playlist.tracks || [],
      addedAt: Date.now(),
    };
    store.putPlaylist(row);
    log('playlist: saved "' + row.name + '" (' + row.tracks.length + ' track(s), ' + id + ')');
    return { ...row, count: row.tracks.length };
  }
}

// ---------------------------------------------------------------- 链接

/**
 * 一个粘贴进来的地址 -> { platform, id }。
 * 也认 `wy:24381616` 这种短写（和在 ini 里写音源是同一个习惯）。
 */
export function parseLink(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('把歌单链接粘进来');

  const short = /^(wy|tx|kg|kw)[:_](\w+)$/i.exec(raw);
  if (short) return { platform: short[1].toLowerCase(), id: short[2] };

  if (/music\.163\.com/i.test(raw)) {
    const id = param(raw, 'id');
    if (id) return { platform: 'wy', id };
  }
  if (/(?:y\.qq\.com|qq\.com\/n3)/i.test(raw)) {
    const inPath = /\/(?:ryqq\/)?playlist\/(\d+)/i.exec(raw);
    const id = param(raw, 'id') || param(raw, 'disstid') || (inPath ? inPath[1] : '');
    if (id) return { platform: 'tx', id };
  }
  if (/kugou\.com/i.test(raw)) {
    const mobile = /plist\/list\/(\d+)/i.exec(raw);
    if (mobile) return { platform: 'kg', id: mobile[1] };
    const single = /special\/single\/(\d+)/i.exec(raw);
    if (single) return { platform: 'kg', id: single[1] };
  }
  if (/kuwo\.cn/i.test(raw)) {
    const id = /playlist_detail\/(\d+)/i.exec(raw);
    if (id) return { platform: 'kw', id: id[1] };
  }

  throw new Error('认不出这个链接：支持网易云、QQ 音乐、酷狗的歌单；酷我请用 LX 导出 .lxmc 再导入');
}

function param(url, name) {
  const match = new RegExp('[?&#]' + name + '=(\\d+)', 'i').exec(url);
  return match ? match[1] : '';
}

async function resolveLink(link, lookup) {
  const parsed = parseLink(link);
  if (parsed.platform === 'wy') return loadNetease(parsed.id, lookup);
  if (parsed.platform === 'tx') return loadQQ(parsed.id, lookup);
  if (parsed.platform === 'kg') return loadKugou(parsed.id, lookup);
  throw new Error('酷我歌单改版后要浏览器 cookie 才认，这里取不了；在 LX 里把它导出成 .lxmc 再导入就行');
}

// ---------------------------------------------------------------- 平台

/** 网易云的榜单就是一张歌单，charts.mjs 也走这里。 */
export async function loadNetease(id, lookup) {
  const body = await getJson('https://music.163.com/api/v6/playlist/detail?id=' + encodeURIComponent(id)
    + '&n=1000&s=0', { referer: 'https://music.163.com/', lookup });
  const playlist = body && body.playlist;
  if (!playlist) throw new Error('网易云没有返回这个歌单（id=' + id + '）');

  // 这个接口只给前 10 首（/api/playlist/track/all 现在回「信息已下线」）：
  // 拿 trackIds 再按 id 分批查 song/detail，整份歌单才完整。
  const ids = (playlist.trackIds || []).map((row) => row.id).filter(Boolean);
  let songs = playlist.tracks || [];
  if (ids.length > songs.length) {
    const all = [];
    for (let i = 0; i < ids.length && all.length < MaxTracks; i += 100) {
      const part = await getJson('https://music.163.com/api/song/detail?ids='
        + encodeURIComponent(JSON.stringify(ids.slice(i, i + 100))),
        { referer: 'https://music.163.com/', lookup });
      for (const song of (part && part.songs) || []) all.push(song);
    }
    if (all.length > songs.length) songs = all;
  }

  const tracks = songs.slice(0, MaxTracks).map((song) => ({
    source: 'wy',
    id: String(song.id),
    songmid: String(song.id),
    name: String(song.name || ''),
    singer: (song.ar || song.artists || []).map((artist) => artist.name).filter(Boolean).join(' / '),
    album: (song.al && song.al.name) || (song.album && song.album.name) || '',
    durationMs: Number(song.dt || (song.duration || 0)) || 0,
  }));
  return {
    id: 'wy:' + id,
    source: 'wy',
    sourceId: String(id),
    name: String(playlist.name || ('网易云歌单 ' + id)),
    tracks,
    truncated: (playlist.trackCount || 0) > tracks.length,
  };
}

async function loadQQ(id, lookup) {
  const url = 'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0'
    + '&disstid=' + encodeURIComponent(id)
    + '&format=json&g_tk=5381&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0'
    + '&platform=yqq.json&needNewCode=0';
  const body = await getJson(url, { referer: 'https://y.qq.com/', lookup });
  const cd = body && body.cdlist && body.cdlist[0];
  if (!cd) throw new Error('QQ 音乐没有返回这个歌单（id=' + id + '），链接要是「歌单」而不是单曲或主页');
  const tracks = (cd.songlist || []).slice(0, MaxTracks).map((song) => ({
    source: 'tx',
    id: String(song.songmid || song.mid || ''),
    songmid: String(song.songmid || song.mid || ''),
    mediaMid: String(song.strMediaMid || ''),
    name: String(song.songname || song.name || ''),
    singer: (song.singer || []).map((artist) => artist.name).filter(Boolean).join(' / '),
    album: String(song.albumname || (song.album && song.album.name) || ''),
    durationMs: (Number(song.interval) || 0) * 1000,
  })).filter((track) => track.id);
  return {
    id: 'tx:' + id,
    source: 'tx',
    sourceId: String(id),
    name: String(cd.dissname || ('QQ 歌单 ' + id)),
    tracks,
    truncated: (cd.songcount || 0) > tracks.length,
  };
}

async function loadKugou(id, lookup) {
  const base = 'http://mobilecdn.kugou.com/api/v3';   // https 在这台机器上连不上
  const info = await getJson(base + '/special/info?specialid=' + encodeURIComponent(id) + '&version=8000',
    { lookup }).catch(() => null);
  const name = (info && info.data && info.data.specialname) || ('酷狗歌单 ' + id);

  const tracks = [];
  for (let page = 1; page <= 20 && tracks.length < MaxTracks; page++) {
    const body = await getJson(base + '/special/song?specialid=' + encodeURIComponent(id)
      + '&page=' + page + '&pagesize=100&version=8000&area_code=1&plat=0', { lookup });
    const rows = (body && body.data && body.data.info) || [];
    if (!rows.length) break;
    for (const row of rows) {
      const split = String(row.filename || '').split(' - ');
      tracks.push({
        source: 'kg',
        id: String(row.hash || '').toUpperCase(),
        hash: String(row.hash || '').toUpperCase(),
        name: String(row.songname || (split.length > 1 ? split.slice(1).join(' - ') : row.filename || '')).trim(),
        singer: String(row.singername || (split.length > 1 ? split[0] : '')).trim(),
        album: String(row.album_name || ''),
        durationMs: (Number(row.duration) || 0) * 1000,
      });
    }
    const total = (body.data && body.data.total) || 0;
    if (rows.length < 100 || tracks.length >= total) break;
  }
  return {
    id: 'kg:' + id,
    source: 'kg',
    sourceId: String(id),
    name,
    tracks: tracks.filter((track) => track.id).slice(0, MaxTracks),
    truncated: false,
  };
}

// ---------------------------------------------------------------- LX 文件

/**
 * LX 导出的歌单文件：`.lxmc` 是 gzip 过的 JSON，解出来形如
 *   {"type":"playListPart_v2","data":{"id":"love","name":"…","list":[{id:"tx_xxx",name,singer,source,interval,meta}]}}
 * 也认 .json（同样的结构）和一份裸数组（只有歌）。
 */
export function decodeFile(name, base64) {
  const buffer = Buffer.from(String(base64 || ''), 'base64');
  if (!buffer.length) throw new Error('这个文件是空的');
  let json = null;
  const text = tryGunzip(buffer) || buffer.toString('utf8');
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try { json = JSON.parse(trimmed); } catch { json = null; }
  }
  if (json === null) {
    // 有些导出是 base64 套 gzip 的文本。
    const inner = /^[A-Za-z0-9+/=\s]+$/.test(trimmed) ? tryGunzip(Buffer.from(trimmed.replace(/\s/g, ''), 'base64')) : null;
    if (inner) { try { json = JSON.parse(inner); } catch { json = null; } }
  }
  if (json === null) throw new Error('不是 LX 的歌单文件（.lxmc 是 gzip 过的 JSON）');

  const data = json.data || json;
  const list = Array.isArray(data) ? data : (data.list || []);
  if (!Array.isArray(list) || !list.length) throw new Error('这个歌单里没有歌');
  const tracks = list.map(toTrack).filter((track) => track && track.id).slice(0, MaxTracks);
  if (!tracks.length) throw new Error('这个歌单里没有能认出来的歌');

  const fallback = String(name || 'LX 歌单').replace(/\.(lxmc|json)$/i, '');
  return {
    id: 'lx:' + (data.id || fallback) + ':' + Date.now(),
    source: 'lx',
    sourceId: String(data.id || ''),
    name: String(data.name || fallback),
    tracks,
    truncated: list.length > tracks.length,
  };
}

/** LX 的一条歌 -> 我们播放用的那条（source + id 就是 --music-lx 认的写法）。 */
function toTrack(row) {
  if (!row || typeof row !== 'object') return null;
  const meta = row.meta || {};
  const rawId = String(row.id || meta.songId || meta.hash || meta.rid || meta.id || '');
  const prefixed = /^([a-z]{2})_(.+)$/.exec(rawId);
  const source = String(row.source || (prefixed ? prefixed[1] : '')).toLowerCase();
  const id = prefixed ? prefixed[2] : rawId;
  if (!id) return null;

  const track = {
    source,
    id,
    name: String(row.name || meta.name || id),
    singer: String(row.singer || meta.singer || ''),
    album: String(meta.albumName || ''),
    durationMs: parseInterval(row.interval),
  };
  // 播放时三个字段各给一份，脚本按 hash ?? songmid ?? id 取（酷狗只认 hash）。
  track.songmid = id;
  track.hash = String(meta.hash || id);
  if (meta.strMediaMid) track.mediaMid = String(meta.strMediaMid);
  return track;
}

/** LX 里时长写成 "04:17"。 */
function parseInterval(value) {
  const text = String(value || '').trim();
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(text);
  if (clock) {
    const first = Number(clock[1]) * 60 + Number(clock[2]);
    return (clock[3] === undefined ? first : first * 60 + Number(clock[3])) * 1000;
  }
  const seconds = Number(text);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
}

function tryGunzip(buffer) {
  try {
    const out = zlib.gunzipSync(buffer);
    return out.length ? out.toString('utf8') : null;
  } catch {
    return null;
  }
}
