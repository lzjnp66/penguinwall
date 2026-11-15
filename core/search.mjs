/* Finding a song by name - the one thing an LX source cannot do.
 *
 * LX user scripts only answer "this id -> an address"; searching is the LX client's own job.
 * So the panel's search box asks a platform directly. NetEase's old web endpoint is the one
 * that answers without a key, without a cookie and without signing, and the ids it returns are
 * exactly what the 星海 `wy` source expects - search here, then play `wy:<id>` through the
 * normal LX path. Results are cached for a few minutes so typing does not hammer the platform.
 */

import { getJson } from './http.mjs';

const SearchUrl = 'https://music.163.com/api/search/get/web';
const Referer = 'https://music.163.com/';
const CacheTtlMs = 300000;
const CacheMax = 40;
const MaxLimit = 50;

export function createSearch({ lookup, log }) {
  const cache = new Map();   // 'wy|query|limit' -> { at, tracks }

  return { search, supports };

  /** Only `wy` so far: its ids are what the connected source plays. */
  function supports(source) {
    return source === 'wy';
  }

  async function search(source, query, limit) {
    const q = String(query || '').trim();
    if (!q) throw new Error('搜索词是空的');
    if (!supports(source)) throw new Error('这个音源还不支持搜索：' + source);

    const size = Math.max(1, Math.min(MaxLimit, Number(limit) || 20));
    const key = source + '|' + q + '|' + size;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CacheTtlMs) return { tracks: hit.tracks, cached: true };

    const url = SearchUrl + '?s=' + encodeURIComponent(q) + '&type=1&limit=' + size + '&offset=0';
    const body = await getJson(url, { referer: Referer, lookup });
    const songs = body && body.result && body.result.songs;
    const tracks = (Array.isArray(songs) ? songs : []).map(toTrack).filter((track) => track && track.id);

    if (cache.size >= CacheMax) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), tracks });
    log('search: "' + q + '" -> ' + tracks.length + ' track(s) via ' + source);
    return { tracks, cached: false };
  }
}

/** NetEase song -> the flat shape the panel draws and `--music-lx` takes. */
function toTrack(song) {
  if (!song) return null;
  const artists = Array.isArray(song.artists) ? song.artists
    : Array.isArray(song.ar) ? song.ar : [];
  const album = song.album || song.al || {};
  return {
    source: 'wy',
    id: String(song.id == null ? '' : song.id),
    name: String(song.name || ''),
    singer: artists.map((artist) => artist && artist.name).filter(Boolean).join(' / '),
    album: String(album.name || ''),
    durationMs: Number(song.duration || song.dt || 0),
    // Not every answer has a cover; the panel falls back to a coloured placeholder.
    pic: album.picUrl || null,
  };
}
