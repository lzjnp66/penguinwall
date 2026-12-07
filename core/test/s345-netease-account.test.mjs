import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { encodeQrMatrix, renderQrSvg } from '../qr.mjs';
import { createNeteaseAccount, weapiEncrypt, eapiEncrypt, normalizeCookie } from '../netease-account.mjs';
import { createLx } from '../lx.mjs';
import { createApi } from '../api.mjs';

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, hdrs) {
      this.statusCode = status;
      if (hdrs) Object.assign(this.headers, hdrs);
    },
    end(chunk) {
      if (chunk) this.body += chunk.toString();
    },
    json() {
      return this.body ? JSON.parse(this.body) : null;
    },
  };
}

function makeMockReq(method, url, headers = {}, bodyObj = null) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = Object.assign({}, headers);
  req.destroy = () => {};
  process.nextTick(() => {
    if (bodyObj !== null) {
      req.emit('data', Buffer.from(JSON.stringify(bodyObj), 'utf8'));
    }
    req.emit('end');
  });
  return req;
}

function fakeStore(lyricDoc = null) {
  return {
    file: ':memory:',
    getLyric() { return lyricDoc; },
    putLyric() {},
    getManualLyric() { return null; },
    getState(_k, def) { return def; },
    countTracks() { return 0; },
    tracks() { return []; },
    favorites() { return []; },
  };
}

test('core/qr.mjs encodes matrix with 3 finders and renders white-padded SVG', () => {
  const url = 'https://music.163.com/login?codekey=test-1234567890abcdef';
  const qr = encodeQrMatrix(url);
  assert.ok(qr.version >= 1 && qr.version <= 10);
  assert.equal(qr.size, 21 + 4 * (qr.version - 1));
  assert.equal(qr.modules.length, qr.size);

  // Check top-left 7x7 finder corners & center
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[0][6], true);
  assert.equal(qr.modules[6][0], true);
  assert.equal(qr.modules[1][1], false);
  assert.equal(qr.modules[3][3], true);

  // Check top-right & bottom-left finder centers
  assert.equal(qr.modules[3][qr.size - 4], true);
  assert.equal(qr.modules[qr.size - 4][3], true);

  const svg = renderQrSvg(url, { quiet: 4 });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('fill="#ffffff"'));
  assert.ok(svg.includes('<path fill="#000000" stroke="none" d="M'));

  assert.throws(() => encodeQrMatrix('a'.repeat(300)), /too long/i);
});

test('weapiEncrypt and eapiEncrypt produce expected ciphertext formats without OpenSSL RSA_NO_PADDING', () => {
  const we = weapiEncrypt({ ids: '[123]', level: 'exhigh' });
  assert.equal(typeof we.params, 'string');
  assert.ok(we.params.length > 20);
  assert.match(we.encSecKey, /^[0-9a-f]{256}$/);

  const ea = eapiEncrypt('/api/song/enhance/player/url/v1', { ids: '[123]', level: 'exhigh' });
  assert.match(ea.params, /^[0-9A-F]+$/);
  assert.equal(ea.params.length % 2, 0);

  const norm = normalizeCookie('Path=/; MUSIC_U=secret_token_123; __csrf=csrf_456; HttpOnly');
  assert.equal(norm.cookie, 'MUSIC_U=secret_token_123; __csrf=csrf_456');
  assert.equal(norm.csrf, 'csrf_456');
});

test('QR login lifecycle (weapi fallback: create -> 801 -> 802 -> 803, plus 800 expiry) and cookie secrecy', async () => {
  let checkSeq = 0;
  const wy = createNeteaseAccount({
    transport: async (url) => {
      if (url.includes('/weapi/login/qrcode/unikey')) {
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 200, unikey: 'uk_abc_999' }) };
      }
      if (url.includes('/weapi/login/qrcode/client/login')) {
        checkSeq++;
        if (checkSeq === 1) return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 801 }) };
        if (checkSeq === 2) {
          return {
            statusCode: 200,
            headers: {},
            body: JSON.stringify({ code: 802, nickname: '企鹅测试号', avatarUrl: 'https://img/a.jpg' }),
          };
        }
        if (checkSeq === 3) {
          return {
            statusCode: 200,
            headers: {
              'set-cookie': [
                'MUSIC_U=TOP_SECRET_MUSIC_U_VALUE; Path=/; HttpOnly',
                '__csrf=CSRF_XYZ_111; Path=/',
              ],
            },
            body: JSON.stringify({ code: 803 }),
          };
        }
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 800 }) };
      }
      if (url.includes('/weapi/nuser/account/get')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            profile: { userId: 424242, nickname: '企鹅黑胶用户', avatarUrl: 'https://img/u.jpg', vipType: 11 },
          }),
        };
      }
      throw new Error('unexpected url: ' + url);
    },
  });

  const qr = await wy.createQr();
  assert.equal(qr.ok, true);
  assert.equal(qr.key, 'uk_abc_999');
  assert.ok(qr.svg.includes('<svg '));

  const s1 = await wy.checkQr(qr.key);
  assert.equal(s1.code, 801);
  assert.equal(s1.status, 'waiting');

  const s2 = await wy.checkQr(qr.key);
  assert.equal(s2.code, 802);
  assert.equal(s2.nickname, '企鹅测试号');

  const s3 = await wy.checkQr(qr.key);
  assert.equal(s3.ok, true);
  assert.equal(s3.code, 803);
  assert.equal(s3.status, 'authorized');
  assert.match(s3.cookie, /MUSIC_U=TOP_SECRET_MUSIC_U_VALUE/);
  assert.equal(s3.profile.uid, '424242');
  assert.equal(s3.profile.vipLabel, '黑胶VIP');

  // Repeat check after 803 returns cached authorized state instead of 800
  const sRepeat = await wy.checkQr(qr.key);
  assert.equal(sRepeat.ok, true);
  assert.equal(sRepeat.code, 803);

  // Separate unikey hitting 800 returns expired
  const qrExp = await wy.createQr();
  const sExp = await wy.checkQr(qrExp.key);
  assert.equal(sExp.code, 800);
  assert.equal(sExp.status, 'expired');

  const pub = wy.getPublicStatus();
  assert.equal(pub.loggedIn, true);
  assert.equal(pub.profile.nickname, '企鹅黑胶用户');
  assert.equal('cookie' in pub, false);
  assert.equal(JSON.stringify(pub).includes('TOP_SECRET_MUSIC_U_VALUE'), false);
});

test('eapi type=3 QR login forwards NMTID/os=pc, survives transient verifyAccount failure, and dedupes concurrent checks', async () => {
  let checkCalls = 0;
  let releaseVerify;
  const verifyGate = new Promise((resolve) => { releaseVerify = resolve; });

  const wy = createNeteaseAccount({
    transport: async (url, opts) => {
      const ck = String((opts && opts.headers && opts.headers.cookie) || '');
      assert.ok(ck.includes('os=pc'));
      assert.ok(ck.includes('appver='));

      if (url.includes('/eapi/login/qrcode/unikey')) {
        return {
          statusCode: 200,
          headers: { 'set-cookie': ['NMTID=TEST_NMTID_123; Path=/; Domain=.music.163.com'] },
          body: JSON.stringify({ code: 200, unikey: 'eapi_uk_1' }),
        };
      }
      if (url.includes('/eapi/login/qrcode/client/login')) {
        checkCalls++;
        assert.ok(ck.includes('NMTID=TEST_NMTID_123'));
        if (checkCalls === 1) {
          return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 802, nickname: '网易测试', avatarUrl: 'https://img/n.jpg' }) };
        }
        return {
          statusCode: 200,
          headers: { 'set-cookie': ['MUSIC_U=EAPI_SECRET_U; Path=/; HttpOnly', '__csrf=EAPI_CSRF'] },
          body: JSON.stringify({ code: 803 }),
        };
      }
      if (url.includes('/nuser/account/get')) {
        await verifyGate;
        // Simulate transient -460 risk response after 803
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: -460, message: 'risk' }) };
      }
      throw new Error('unexpected url: ' + url);
    },
  });

  const qr = await wy.createQr();
  assert.equal(qr.ok, true);
  assert.equal(qr.key, 'eapi_uk_1');

  const s802 = await wy.checkQr(qr.key);
  assert.equal(s802.code, 802);

  // Fire two concurrent checkQr calls while verifyAccount is still pending
  const p1 = wy.checkQr(qr.key);
  const p2 = wy.checkQr(qr.key);
  releaseVerify();
  const [r1, r2] = await Promise.all([p1, p2]);

  assert.equal(checkCalls, 2);
  assert.equal(r1.ok, true);
  assert.equal(r1.code, 803);
  assert.match(r1.cookie, /MUSIC_U=EAPI_SECRET_U/);
  assert.equal(r1.profile.nickname, '网易测试');
  assert.equal(r2.code, 803);
  assert.equal(wy.getPublicStatus().loggedIn, true);
});

test('playlists put liked first, truncate to 1000 tracks with chunked backfill, cache & refresh', async () => {
  let playlistCalls = 0;
  let detailCalls = 0;
  let backfillCalls = 0;
  let dailyCalls = 0;

  const wy = createNeteaseAccount({
    transport: async (url) => {
      if (url.includes('/weapi/user/playlist')) {
        playlistCalls++;
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            playlist: [
              { id: 1001, name: '我的普通歌单', trackCount: 15, coverImgUrl: 'c1', specialType: 0, creator: { nickname: 'me' } },
              { id: 1000, name: '我喜欢的音乐', trackCount: 1200, coverImgUrl: 'c0', specialType: 5, creator: { nickname: 'me' } },
            ],
          }),
        };
      }
      if (url.includes('/weapi/v6/playlist/detail')) {
        detailCalls++;
        const tracks = Array.from({ length: 10 }, (_, i) => ({
          id: 5000 + i,
          name: 'Song ' + i,
          ar: [{ name: 'Artist ' + i }],
          al: { name: 'Album ' + i },
          dt: 200000,
        }));
        const trackIds = Array.from({ length: 1200 }, (_, i) => ({ id: 5000 + i }));
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            playlist: { id: 1000, name: '我喜欢的音乐', trackCount: 1200, tracks, trackIds },
          }),
        };
      }
      if (url.includes('/weapi/v3/song/detail')) {
        backfillCalls++;
        const batchIdx = (backfillCalls - 1) % 5;
        const offset = 10 + batchIdx * 200;
        const count = Math.min(200, 1000 - offset);
        const songs = Array.from({ length: count }, (_, i) => ({
          id: 5000 + offset + i,
          name: 'Song ' + (offset + i),
          ar: [{ name: 'Artist ' + (offset + i) }],
          al: { name: 'Album ' + (offset + i) },
          dt: 210000,
        }));
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 200, songs }) };
      }
      if (url.includes('/weapi/v3/discovery/recommend/songs')) {
        dailyCalls++;
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            data: {
              dailySongs: [
                { id: 9001, name: 'Daily One', ar: [{ name: 'Singer A' }], al: { name: 'Alb A' }, dt: 180000 },
              ],
            },
          }),
        };
      }
      throw new Error('unexpected url: ' + url);
    },
  });

  wy.setSession({
    cookie: 'MUSIC_U=VALID_SECRET',
    profile: { uid: '42', nickname: 'User', vipType: 0 },
  });

  const lists1 = await wy.getUserPlaylists();
  assert.equal(lists1.ok, true);
  assert.equal(lists1.cached, false);
  assert.equal(lists1.playlists[0].id, '1000');
  assert.equal(lists1.playlists[0].isLiked, true);

  const lists2 = await wy.getUserPlaylists();
  assert.equal(lists2.cached, true);
  assert.equal(playlistCalls, 1);

  const pl1 = await wy.getPlaylistTracks('1000', { limit: 1500 }); // clamped to 1000
  assert.equal(pl1.ok, true);
  assert.equal(pl1.tracks.length, 1000);
  assert.equal(pl1.tracks[0].id, '5000');
  assert.equal(pl1.tracks[999].id, '5999');
  assert.equal(pl1.playlist.totalCount, 1200);
  assert.equal(pl1.playlist.truncated, true);
  assert.equal(detailCalls, 1);
  assert.equal(backfillCalls, 5);

  const pl2 = await wy.getPlaylistTracks('1000');
  assert.equal(pl2.cached, true);
  assert.equal(detailCalls, 1);

  const plRefresh = await wy.getPlaylistTracks('1000', { refresh: true });
  assert.equal(plRefresh.cached, false);
  assert.equal(detailCalls, 2);

  const daily1 = await wy.getDailyRecommend();
  assert.equal(daily1.ok, true);
  assert.equal(daily1.tracks.length, 1);
  assert.equal(daily1.tracks[0].source, 'wy');
  const daily2 = await wy.getDailyRecommend();
  assert.equal(daily2.cached, true);
  assert.equal(dailyCalls, 1);
});

test('getSongUrl handles eapi primary, weapi fallback, trial clip, and 301 expiry', async () => {
  let mode = 'eapi_ok';
  const wy = createNeteaseAccount({
    transport: async (url) => {
      if (mode === 'eapi_ok' && url.includes('/eapi/song/enhance/player/url/v1')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 200,
            data: [{ id: 1, url: 'https://cdn.example/full.flac', level: 'lossless', br: 999000, type: 'flac' }],
          }),
        };
      }
      if (mode === 'weapi_trial') {
        if (url.includes('/eapi/')) throw new Error('eapi blocked');
        if (url.includes('/weapi/song/enhance/player/url/v1')) {
          return {
            statusCode: 200,
            headers: {},
            body: JSON.stringify({
              code: 200,
              data: [{ id: 2, url: 'https://cdn.example/trial.mp3', level: 'standard', freeTrialInfo: { start: 0, end: 30 } }],
            }),
          };
        }
      }
      if (mode === 'expired') {
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 301 }) };
      }
      throw new Error('unexpected url: ' + url);
    },
  });

  wy.setSession({ cookie: 'MUSIC_U=VALID_SECRET', profile: { uid: '42', nickname: 'User' } });

  const u1 = await wy.getSongUrl('1', 'lossless');
  assert.equal(u1.ok, true);
  assert.equal(u1.isTrial, false);
  assert.equal(u1.url, 'https://cdn.example/full.flac');

  mode = 'weapi_trial';
  const u2 = await wy.getSongUrl('2', 'exhigh');
  assert.equal(u2.ok, true);
  assert.equal(u2.isTrial, true);
  assert.equal(u2.url, 'https://cdn.example/trial.mp3');

  mode = 'expired';
  const u3 = await wy.getSongUrl('3', 'exhigh');
  assert.equal(u3.ok, false);
  assert.equal(u3.expired, true);
  assert.equal(wy.getPublicStatus().loggedIn, false);
});

test('createApi protects wy account routes with token and never leaks cookie on status route', async () => {
  const wy = createNeteaseAccount({ transport: async () => ({ statusCode: 200, headers: {}, body: '{}' }) });
  wy.setSession({
    cookie: 'MUSIC_U=NEVER_LEAK_COOKIE_999',
    profile: { uid: '77', nickname: 'SecUser', vipType: 1 },
  });

  const handle = createApi({
    store: fakeStore(),
    token: 'test-token-123',
    startedAt: Date.now(),
    version: 'test',
    proxy: async () => {},
    fallback: async () => {},
    lx: null,
    wyAccount: wy,
  });

  // Unauthorized
  const res401 = makeMockRes();
  await handle(makeMockReq('GET', '/v1/account/wy/status'), res401);
  assert.equal(res401.statusCode, 401);

  // Authorized status never leaks cookie
  const res200 = makeMockRes();
  await handle(makeMockReq('GET', '/v1/account/wy/status', { 'x-penguin-token': 'test-token-123' }), res200);
  assert.equal(res200.statusCode, 200);
  const body = res200.json();
  assert.equal(body.ok, true);
  assert.equal(body.loggedIn, true);
  assert.equal(res200.body.includes('NEVER_LEAK_COOKIE_999'), false);
});

test('zero-LX mode: createLx fails immediately without pending=true, and /v1/lyric fetches official yrc directly', async () => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-empty-lx-'));
  try {
    const lx = createLx({ folder: emptyDir, log: () => {} });
    lx.start();
    await assert.rejects(
      lx.ask('wy', 'musicUrl', { type: '320k', musicInfo: { id: '123' } }),
      (err) => err && err.pending === false && err.noScripts === true
    );

    let lyricApiCalled = 0;
    const handle = createApi({
      store: fakeStore(),
      token: 'tok',
      startedAt: Date.now(),
      version: 'test',
      proxy: async () => {},
      fallback: async () => {},
      lx,
      lyricApi: {
        async fetchLyric(source, info) {
          lyricApiCalled++;
          assert.equal(source, 'wy');
          assert.equal(info.id, '12345');
          return { yrc: '[1000,2000](1000,500,0)你(1500,500,0)好' };
        },
      },
      wyAccount: null,
    });

    const res = makeMockRes();
    await handle(makeMockReq('GET', '/v1/lyric?source=wy&id=12345&name=%E4%BD%A0%E5%A5%BD', { 'x-penguin-token': 'tok' }), res);
    assert.equal(res.statusCode, 200);
    const data = res.json();
    assert.equal(data.ok, true);
    assert.equal(lyricApiCalled, 1);
    assert.equal(data.doc.source.wordSync, 'yrc');
    assert.equal(data.doc.source.wordByWord, true);
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test('QR SVG disables inherited stroke and ui/style.css explicitly zeroes .ma-qr-box svg stroke', () => {
  const svg = renderQrSvg('https://example.com/qr?x=1', { label: 'QQ 登录二维码' });
  assert.ok(svg.includes('stroke="none"'));
  assert.ok(svg.includes('aria-label="QQ 登录二维码"'));
  assert.ok(svg.includes('<rect width="'));
  assert.ok(svg.includes('fill="#ffffff" stroke="none"/>'));
  assert.ok(svg.includes('<path fill="#000000" stroke="none" d="M'));

  const css = fs.readFileSync(new URL('../../ui/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.ma-qr-box svg\s*\{[^}]*stroke:\s*none;[^}]*stroke-width:\s*0;/);
  assert.match(css, /\.ma-qr-box svg rect,\s*\.ma-qr-box svg path\s*\{[^}]*stroke:\s*none;[^}]*stroke-width:\s*0;/);
});
