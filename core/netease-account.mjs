/* NetEase Cloud Music official account service:
 * - Zero-npm weapi (AES-128-CBC + BigInt RSA modPow) and eapi (MD5 + AES-128-ECB) encryption
 * - Local SVG QR login state machine (800/801/802/803)
 * - In-memory cookie/profile session (never written to disk, never logged, never exposed to UI DOM)
 * - Read-only user playlists (first 30 tracks per playlist) & daily recommendations with 8-min memory cache
 * - Direct playback URL resolution with trial detection & session expiry detection
 */

import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { renderQrSvg } from './qr.mjs';

const WEAPI_PRESET_KEY = Buffer.from('0CoJUm6Qyw8W8jud', 'utf8');
const WEAPI_IV = Buffer.from('0102030405060708', 'utf8');
const EAPI_KEY = Buffer.from('e82ckenh8dichen8', 'utf8');
const BASE62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const RSA_MODULUS = BigInt(
  '0x' +
  '00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7' +
  'b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280' +
  '104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932' +
  '575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b' +
  '3ece0462db0a22b8e7'
);
const RSA_EXP = 0x10001n;

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const CACHE_TTL_MS = 8 * 60 * 1000;
const MAX_PLAYLIST_CACHE = 24;
const ALLOWED_LEVELS = new Set(['standard', 'exhigh', 'lossless', 'hires']);

function modPow(base, exp, mod) {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

function aesEncrypt(plainBuf, mode, key, iv) {
  const cipher = crypto.createCipheriv(mode, key, iv);
  return Buffer.concat([cipher.update(plainBuf), cipher.final()]);
}

function randomSecretKey() {
  const bytes = crypto.randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i++) {
    out += BASE62[bytes[i] % BASE62.length];
  }
  return out;
}

export function weapiEncrypt(dataObj) {
  const text = JSON.stringify(dataObj || {});
  const secretKey = randomSecretKey();
  const first = aesEncrypt(Buffer.from(text, 'utf8'), 'aes-128-cbc', WEAPI_PRESET_KEY, WEAPI_IV).toString('base64');
  const params = aesEncrypt(Buffer.from(first, 'utf8'), 'aes-128-cbc', Buffer.from(secretKey, 'utf8'), WEAPI_IV).toString('base64');

  const reversed = Buffer.from(secretKey.split('').reverse().join(''), 'utf8');
  const msgInt = BigInt('0x' + reversed.toString('hex'));
  const encInt = modPow(msgInt, RSA_EXP, RSA_MODULUS);
  const encSecKey = encInt.toString(16).padStart(256, '0');
  return { params, encSecKey };
}

export function eapiEncrypt(apiPath, dataObj) {
  const text = JSON.stringify(dataObj || {});
  const message = 'nobody' + apiPath + 'use' + text + 'md5forencrypt';
  const digest = crypto.createHash('md5').update(message, 'utf8').digest('hex');
  const data = apiPath + '-36cd479b6b5-' + text + '-36cd479b6b5-' + digest;
  const encrypted = aesEncrypt(Buffer.from(data, 'utf8'), 'aes-128-ecb', EAPI_KEY, null);
  return { params: encrypted.toString('hex').toUpperCase() };
}

function parseCookiePairs(rawCookie) {
  const map = new Map();
  const list = Array.isArray(rawCookie) ? rawCookie : [rawCookie];
  for (const item of list) {
    if (!item || typeof item !== 'string') continue;
    // Handle both Set-Cookie header ("MUSIC_U=abc; Path=/; ...") and Cookie header ("a=1; b=2")
    const segments = item.split(/;\s*/);
    for (const seg of segments) {
      const idx = seg.indexOf('=');
      if (idx <= 0) continue;
      const name = seg.slice(0, idx).trim();
      const low = name.toLowerCase();
      if (low === 'path' || low === 'domain' || low === 'expires' || low === 'max-age' || low === 'samesite' || low === 'priority') {
        continue;
      }
      const val = seg.slice(idx + 1).trim();
      if (name && val) map.set(name, val);
    }
  }
  return map;
}

export function normalizeCookie(rawCookie) {
  const raw = String(rawCookie || '').trim();
  if (!raw) return { cookie: '', csrf: '' };

  if (!raw.includes('=')) {
    return { cookie: 'MUSIC_U=' + raw, csrf: '' };
  }
  const map = parseCookiePairs(raw);
  const musicU = map.get('MUSIC_U') || '';
  const csrf = map.get('__csrf') || '';
  if (!musicU) {
    // Allow full cookie string if caller supplied another valid session shape, or reject?
    // Keep minimal sanitized k=v pairs excluding empty values.
    const pairs = [];
    for (const [k, v] of map.entries()) pairs.push(k + '=' + v);
    return { cookie: pairs.join('; '), csrf };
  }
  const parts = ['MUSIC_U=' + musicU];
  if (csrf) parts.push('__csrf=' + csrf);
  const os = map.get('os');
  if (os) parts.push('os=' + os);
  return { cookie: parts.join('; '), csrf };
}

function defaultTransport(urlStr, options = {}, lookup) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const client = url.protocol === 'https:' ? https : http;
    const reqOpts = {
      method: options.method || 'POST',
      headers: Object.assign({
        'user-agent': DEFAULT_UA,
        'accept-encoding': 'gzip, deflate',
      }, options.headers || {}),
    };
    if (lookup) reqOpts.lookup = lookup;

    const req = client.request(url, reqOpts, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > 8 * 1024 * 1024) {
          res.destroy(new Error('response too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '').toLowerCase();
        try {
          if (enc.includes('gzip')) buf = zlib.gunzipSync(buf);
          else if (enc.includes('deflate')) buf = zlib.inflateSync(buf);
        } catch {
          // fallback raw buffer
        }
        resolve({
          statusCode: res.statusCode || 0,
          headers: res.headers || {},
          body: buf.toString('utf8'),
        });
      });
      res.on('error', reject);
    });

    req.setTimeout(options.timeout || 15000, () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function normalizeTrack(song) {
  if (!song || !song.id) return null;
  const artists = Array.isArray(song.ar) ? song.ar : (Array.isArray(song.artists) ? song.artists : []);
  const singer = artists.map((a) => (a && a.name ? String(a.name).trim() : '')).filter(Boolean).join(' / ');
  const al = song.al || song.album || {};
  const id = String(song.id);
  return {
    source: 'wy',
    id,
    songmid: id,
    hash: id,
    name: String(song.name || id),
    singer,
    album: String(al.name || ''),
    durationMs: Number(song.dt || song.duration || 0) || 0,
    picUrl: al.picUrl ? String(al.picUrl) : '',
  };
}

function normalizeProfile(raw) {
  if (!raw) return null;
  const profile = raw.profile || raw;
  const uid = String(profile.userId || profile.uid || '');
  if (!uid) return null;
  const vipType = Number(profile.vipType || 0) || 0;
  let vipLabel = '普通';
  if (vipType === 11) vipLabel = '黑胶VIP';
  else if (vipType > 0) vipLabel = 'VIP';
  return {
    uid,
    nickname: String(profile.nickname || uid),
    avatarUrl: String(profile.avatarUrl || ''),
    vipType,
    vipLabel,
  };
}

export function createNeteaseAccount({ lookup, log = () => {}, transport } = {}) {
  const sendHttp = transport || ((urlStr, opts) => defaultTransport(urlStr, opts, lookup));

  const session = {
    cookie: '',
    csrf: '',
    profile: null,
    verifiedAt: 0,
  };

  let playlistsCache = null; // { at, playlists }
  let dailyCache = null; // { at, tracks }
  const playlistTracksCache = new Map(); // id -> { at, playlist, tracks }

  function clearCache() {
    playlistsCache = null;
    dailyCache = null;
    playlistTracksCache.clear();
  }

  function publicProfile() {
    return session.profile ? { ...session.profile } : null;
  }

  function getPublicStatus() {
    return {
      loggedIn: !!session.cookie,
      verified: session.verifiedAt > 0,
      verifiedAt: session.verifiedAt,
      profile: publicProfile(),
    };
  }

  function setSession({ cookie, profile } = {}) {
    const norm = normalizeCookie(cookie);
    session.cookie = norm.cookie;
    session.csrf = norm.csrf;
    session.profile = profile ? normalizeProfile(profile) : null;
    session.verifiedAt = profile ? Date.now() : 0;
    clearCache();
    return { ok: true, hasCookie: !!session.cookie, profile: publicProfile() };
  }

  function clearSession() {
    session.cookie = '';
    session.csrf = '';
    session.profile = null;
    session.verifiedAt = 0;
    clearCache();
    return { ok: true };
  }

  async function postWeapi(urlStr, dataObj, overrideCookie) {
    const useCookie = overrideCookie !== undefined ? overrideCookie : session.cookie;
    const norm = overrideCookie !== undefined ? normalizeCookie(overrideCookie) : session;
    const payload = Object.assign({}, dataObj || {});
    if (norm.csrf && payload.csrf_token === undefined) payload.csrf_token = norm.csrf;

    const form = new URLSearchParams(weapiEncrypt(payload)).toString();
    const fullUrl = norm.csrf
      ? (urlStr + (urlStr.includes('?') ? '&' : '?') + 'csrf_token=' + encodeURIComponent(norm.csrf))
      : urlStr;

    const headers = {
      'content-type': 'application/x-www-form-urlencoded',
      'referer': 'https://music.163.com/',
      'origin': 'https://music.163.com',
    };
    if (useCookie) headers.cookie = useCookie;

    const resp = await sendHttp(fullUrl, { method: 'POST', headers, body: form, timeout: 15000 });
    let json = null;
    try {
      json = JSON.parse(resp.body || '{}');
    } catch {
      throw new Error('网易云接口返回非 JSON（HTTP ' + resp.statusCode + '）');
    }
    return { statusCode: resp.statusCode, headers: resp.headers || {}, json };
  }

  async function postEapi(urlStr, apiPath, dataObj, overrideCookie) {
    const useCookie = overrideCookie !== undefined ? overrideCookie : session.cookie;
    const form = new URLSearchParams(eapiEncrypt(apiPath, dataObj)).toString();
    const headers = {
      'content-type': 'application/x-www-form-urlencoded',
      'referer': 'https://music.163.com/',
    };
    if (useCookie) headers.cookie = useCookie;

    const resp = await sendHttp(urlStr, { method: 'POST', headers, body: form, timeout: 15000 });
    let json = null;
    try {
      json = JSON.parse(resp.body || '{}');
    } catch {
      throw new Error('网易云 eapi 返回非 JSON（HTTP ' + resp.statusCode + '）');
    }
    return { statusCode: resp.statusCode, headers: resp.headers || {}, json };
  }

  function isExpiredCode(json) {
    return !json || json.code === 301 || json.code === -460 || (json.code === 200 && json.account === null && json.profile === null);
  }

  async function createQr() {
    const { json } = await postWeapi('https://music.163.com/weapi/login/qrcode/unikey', { type: 1 }, '');
    if (!json || json.code !== 200 || !json.unikey) {
      return { ok: false, error: (json && json.message) || '获取二维码 key 失败' };
    }
    const key = String(json.unikey);
    const qrUrl = 'https://music.163.com/login?codekey=' + encodeURIComponent(key);
    const svg = renderQrSvg(qrUrl, { quiet: 4 });
    return { ok: true, key, qrUrl, svg };
  }

  async function verifyAccount(overrideCookie) {
    const useCookie = overrideCookie !== undefined ? overrideCookie : session.cookie;
    if (!useCookie) {
      return { ok: false, expired: false, error: '尚未登录网易云账号' };
    }
    const { json } = await postWeapi('https://music.163.com/weapi/nuser/account/get', {}, useCookie);
    if (isExpiredCode(json)) {
      if (overrideCookie === undefined) clearSession();
      return { ok: false, expired: true, error: '网易云登录已过期，请重新扫码' };
    }
    if (json.code !== 200 || !json.profile) {
      return { ok: false, expired: false, error: json.message || ('账号校验失败（code=' + json.code + '）') };
    }
    const profile = normalizeProfile(json.profile);
    if (!profile) {
      return { ok: false, expired: true, error: '未能读取到账号信息，请重新扫码' };
    }
    if (overrideCookie === undefined || overrideCookie === session.cookie) {
      session.profile = profile;
      session.verifiedAt = Date.now();
    }
    return { ok: true, profile };
  }

  async function checkQr(key) {
    const cleanKey = String(key || '').trim();
    if (!cleanKey) return { ok: false, error: '缺少二维码 key' };
    const { headers, json } = await postWeapi('https://music.163.com/weapi/login/qrcode/client/login', {
      type: 1,
      key: cleanKey,
    }, '');
    const code = Number(json && json.code);
    if (code === 800) return { ok: true, code: 800, status: 'expired', message: '二维码已过期，请刷新' };
    if (code === 801) return { ok: true, code: 801, status: 'waiting', message: '等待扫码' };
    if (code === 802) {
      return {
        ok: true,
        code: 802,
        status: 'confirming',
        nickname: String(json.nickname || ''),
        avatarUrl: String(json.avatarUrl || ''),
        message: '已扫码，请在手机端确认登录',
      };
    }
    if (code === 803) {
      const setCookies = headers['set-cookie'] || headers['Set-Cookie'] || json.cookie || '';
      const pairs = parseCookiePairs(setCookies);
      const raw = [];
      if (pairs.get('MUSIC_U')) raw.push('MUSIC_U=' + pairs.get('MUSIC_U'));
      if (pairs.get('__csrf')) raw.push('__csrf=' + pairs.get('__csrf'));
      const cookie = raw.length ? raw.join('; ') : normalizeCookie(typeof setCookies === 'string' ? setCookies : '').cookie;
      if (!cookie) {
        return { ok: false, error: '扫码已确认但未收到有效登录凭证' };
      }
      setSession({ cookie });
      const verified = await verifyAccount();
      return {
        ok: true,
        code: 803,
        status: 'authorized',
        cookie: session.cookie,
        profile: verified.ok ? verified.profile : null,
      };
    }
    return { ok: false, code: code || 0, error: (json && json.message) || ('扫码状态异常（' + code + '）') };
  }

  async function ensureLoggedInUid() {
    if (!session.cookie) return { ok: false, expired: false, error: '尚未登录网易云账号' };
    if (session.profile && session.profile.uid) return { ok: true, uid: session.profile.uid };
    const verified = await verifyAccount();
    if (!verified.ok) return verified;
    return { ok: true, uid: verified.profile.uid };
  }

  async function getUserPlaylists({ refresh = false } = {}) {
    const auth = await ensureLoggedInUid();
    if (!auth.ok) return auth;

    const now = Date.now();
    if (!refresh && playlistsCache && now - playlistsCache.at < CACHE_TTL_MS) {
      return { ok: true, cached: true, playlists: playlistsCache.playlists };
    }

    const { json } = await postWeapi('https://music.163.com/weapi/user/playlist', {
      uid: auth.uid,
      limit: 100,
      offset: 0,
      includeVideo: true,
    });
    if (json && json.code === 301) {
      clearSession();
      return { ok: false, expired: true, error: '网易云登录已过期，请重新扫码' };
    }
    if (!json || json.code !== 200 || !Array.isArray(json.playlist)) {
      return { ok: false, error: (json && json.message) || '获取用户歌单失败' };
    }

    const playlists = json.playlist.map((pl) => ({
      id: String(pl.id),
      name: String(pl.name || ''),
      trackCount: Number(pl.trackCount || 0) || 0,
      coverUrl: String(pl.coverImgUrl || ''),
      isLiked: Number(pl.specialType) === 5,
      creator: pl.creator ? String(pl.creator.nickname || '') : '',
    }));
    playlists.sort((a, b) => (a.isLiked === b.isLiked ? 0 : (a.isLiked ? -1 : 1)));

    playlistsCache = { at: now, playlists };
    return { ok: true, cached: false, playlists };
  }

  async function getPlaylistTracks(playlistId, { limit = 30, refresh = false } = {}) {
    const id = String(playlistId || '').trim();
    if (!id) return { ok: false, error: '缺少歌单 id' };
    if (!session.cookie) return { ok: false, error: '尚未登录网易云账号' };

    const cap = Math.max(1, Math.min(30, Number(limit) || 30));
    const cacheKey = id + ':' + cap;
    const now = Date.now();
    const cached = playlistTracksCache.get(cacheKey);
    if (!refresh && cached && now - cached.at < CACHE_TTL_MS) {
      return { ok: true, cached: true, playlist: cached.playlist, tracks: cached.tracks };
    }

    const { json } = await postWeapi('https://music.163.com/weapi/v6/playlist/detail', {
      id,
      n: cap,
      s: 0,
    });
    if (json && json.code === 301) {
      clearSession();
      return { ok: false, expired: true, error: '网易云登录已过期，请重新扫码' };
    }
    if (!json || json.code !== 200 || !json.playlist) {
      return { ok: false, error: (json && json.message) || '读取歌单详情失败' };
    }

    const pl = json.playlist;
    const rawTracks = Array.isArray(pl.tracks) ? pl.tracks : [];
    const trackIds = Array.isArray(pl.trackIds) ? pl.trackIds.slice(0, cap) : [];

    const byId = new Map();
    for (const s of rawTracks) {
      const t = normalizeTrack(s);
      if (t) byId.set(t.id, t);
    }

    const targetIds = trackIds.length
      ? trackIds.map((entry) => String((entry && entry.id) || entry || '')).filter(Boolean).slice(0, cap)
      : Array.from(byId.keys()).slice(0, cap);

    const missingIds = targetIds.filter((tid) => !byId.has(tid));
    if (missingIds.length > 0) {
      try {
        const detailResp = await postWeapi('https://music.163.com/weapi/v3/song/detail', {
          c: JSON.stringify(missingIds.map((tid) => ({ id: Number(tid) || tid }))),
        });
        const songs = detailResp && detailResp.json && Array.isArray(detailResp.json.songs) ? detailResp.json.songs : [];
        for (const s of songs) {
          const t = normalizeTrack(s);
          if (t) byId.set(t.id, t);
        }
      } catch (err) {
        log('wy: song detail backfill failed: ' + ((err && err.message) || err));
      }
    }

    const tracks = [];
    for (const tid of targetIds) {
      const t = byId.get(tid);
      if (t) tracks.push(t);
      if (tracks.length >= cap) break;
    }

    const totalCount = Number(pl.trackCount || (Array.isArray(pl.trackIds) ? pl.trackIds.length : tracks.length)) || tracks.length;
    const playlist = {
      id: String(pl.id || id),
      name: String(pl.name || ''),
      totalCount,
      fetchedCount: tracks.length,
      truncated: totalCount > tracks.length,
    };

    if (playlistTracksCache.size >= MAX_PLAYLIST_CACHE) {
      const oldestKey = playlistTracksCache.keys().next().value;
      playlistTracksCache.delete(oldestKey);
    }
    playlistTracksCache.set(cacheKey, { at: now, playlist, tracks });

    return { ok: true, cached: false, playlist, tracks };
  }

  async function getDailyRecommend({ refresh = false } = {}) {
    if (!session.cookie) return { ok: false, error: '尚未登录网易云账号' };

    const now = Date.now();
    if (!refresh && dailyCache && now - dailyCache.at < CACHE_TTL_MS) {
      return { ok: true, cached: true, tracks: dailyCache.tracks };
    }

    const { json } = await postWeapi('https://music.163.com/weapi/v3/discovery/recommend/songs', {});
    if (json && json.code === 301) {
      clearSession();
      return { ok: false, expired: true, error: '网易云登录已过期，请重新扫码' };
    }
    if (!json || json.code !== 200) {
      return { ok: false, error: (json && json.message) || '获取每日推荐失败' };
    }

    const rawList = (json.data && Array.isArray(json.data.dailySongs) && json.data.dailySongs)
      || (Array.isArray(json.recommend) && json.recommend)
      || [];
    const tracks = rawList.map(normalizeTrack).filter(Boolean);
    dailyCache = { at: now, tracks };
    return { ok: true, cached: false, tracks };
  }

  async function getSongUrl(songId, level = 'exhigh') {
    const id = String(songId || '').trim();
    if (!id) return { ok: false, error: '缺少歌曲 id' };
    if (!session.cookie) return { ok: false, error: '尚未登录网易云账号' };

    const useLevel = ALLOWED_LEVELS.has(level) ? level : 'exhigh';
    let json = null;
    try {
      const eapiResp = await postEapi(
        'https://interface3.music.163.com/eapi/song/enhance/player/url/v1',
        '/api/song/enhance/player/url/v1',
        {
          ids: '[' + id + ']',
          level: useLevel,
          encodeType: 'flac',
          header: JSON.stringify({ os: 'pc', appver: '2.10.13' }),
        }
      );
      json = eapiResp.json;
    } catch (err) {
      log('wy: eapi url fallback to weapi (' + ((err && err.message) || err) + ')');
    }

    if (!json || (json.code !== 200 && json.code !== 301) || !Array.isArray(json.data) || !json.data.length) {
      try {
        const weapiResp = await postWeapi('https://music.163.com/weapi/song/enhance/player/url/v1', {
          ids: [Number(id) || id],
          level: useLevel,
          encodeType: 'flac',
        });
        json = weapiResp.json;
      } catch (err) {
        return { ok: false, error: '网易云直链请求失败：' + ((err && err.message) || err) };
      }
    }

    if (json && json.code === 301) {
      clearSession();
      return { ok: false, expired: true, error: '网易云登录已过期，请重新扫码' };
    }
    if (!json || json.code !== 200 || !Array.isArray(json.data) || !json.data[0]) {
      return { ok: false, noRights: true, error: (json && json.message) || '账号未返回播放地址' };
    }

    const item = json.data[0];
    if (!item.url) {
      return { ok: false, noRights: true, error: '当前账号无该曲目完整播放权限' };
    }

    const trial = !!(item.freeTrialInfo && Number(item.freeTrialInfo.end) > Number(item.freeTrialInfo.start));
    return {
      ok: true,
      url: String(item.url),
      level: String(item.level || useLevel),
      br: Number(item.br || 0) || 0,
      type: String(item.type || ''),
      size: Number(item.size || 0) || 0,
      isTrial: trial,
      freeTrialInfo: item.freeTrialInfo || null,
    };
  }

  return {
    setSession,
    clearSession,
    getPublicStatus,
    createQr,
    checkQr,
    verifyAccount,
    getUserPlaylists,
    getPlaylistTracks,
    getDailyRecommend,
    getSongUrl,
  };
}
