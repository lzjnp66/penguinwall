import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { hash33, calcGtk, normalizeQqCookie, createQqAccount } from '../qq-account.mjs';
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

function fakeStore() {
  return {
    file: ':memory:',
    getLyric() { return null; },
    putLyric() {},
    getManualLyric() { return null; },
    getState(_k, def) { return def; },
    countTracks() { return 0; },
    tracks() { return []; },
    favorites() { return []; },
  };
}

test('hash33, calcGtk and normalizeQqCookie sanitize credentials accurately', () => {
  assert.equal(hash33('test_qrsig'), hash33('test_qrsig'));
  assert.ok(hash33('test_qrsig') > 0);
  assert.equal(calcGtk('Q_H_L_token'), calcGtk('Q_H_L_token'));
  assert.ok(calcGtk('Q_H_L_token') > 0);

  const qq = normalizeQqCookie('Path=/; uin=o0123456789; qm_keyst=Q_H_L_6abcdef; HttpOnly; Domain=.qq.com');
  assert.equal(qq.uin, '123456789');
  assert.equal(qq.qmKeyst, 'Q_H_L_6abcdef');
  assert.equal(qq.loginType, 'qq');
  assert.equal(qq.cookie, 'uin=123456789; qm_keyst=Q_H_L_6abcdef; qqmusic_key=Q_H_L_6abcdef');

  const wx = normalizeQqCookie(JSON.stringify({ musicid: '987654321', musickey: 'W_X_9secret' }));
  assert.equal(wx.uin, '987654321');
  assert.equal(wx.qmKeyst, 'W_X_9secret');
  assert.equal(wx.loginType, 'wx');
  assert.ok(wx.cookie.includes('wxuin=987654321'));
});

test('QQ QR login lifecycle (801 -> 802 -> 803 + OAuth2 exchange) and expired (800)', async () => {
  const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const checks = [
    "ptuiCB('66','0','','0','二维码未失效','');",
    "ptuiCB('67','0','','0','二维码认证中','企鹅用户');",
    "ptuiCB('0','0','https://ssl.ptlogin2.graph.qq.com/check_sig?sig=ok','0','登录成功！','企鹅用户');",
  ];

  let releaseExchange;
  const exchangeGate = new Promise((resolve) => { releaseExchange = resolve; });
  let ptqrloginCalls = 0;

  const tx = createQqAccount({
    transport: async (urlStr, opts) => {
      if (urlStr.includes('/ptqrshow')) {
        assert.equal(opts.binary, true);
        return {
          statusCode: 200,
          headers: { 'set-cookie': ['qrsig=SECRET_QRSIG_VALUE; Path=/; HttpOnly'] },
          body: pngBytes,
        };
      }
      if (urlStr.includes('/ptqrlogin')) {
        ptqrloginCalls++;
        assert.ok(String(opts.headers.cookie || '').includes('qrsig=SECRET_QRSIG_VALUE'));
        const next = checks.shift();
        if (next && next.includes('check_sig')) {
          return {
            statusCode: 200,
            headers: { 'set-cookie': ['pt_login_cookie=FROM_PTQRLOGIN; Path=/'] },
            body: next,
          };
        }
        return { statusCode: 200, headers: {}, body: next };
      }
      if (urlStr.includes('check_sig')) {
        assert.ok(String(opts.headers.cookie || '').includes('pt_login_cookie=FROM_PTQRLOGIN'));
        return {
          statusCode: 302,
          headers: { 'set-cookie': ['p_skey=PSK_123; Path=/', 'uin=o55667788; Path=/'] },
          body: '',
        };
      }
      if (urlStr.includes('oauth2.0/authorize')) {
        const params = new URLSearchParams(opts.body);
        assert.equal(params.get('from_ptlogin'), '1');
        assert.equal(params.get('src'), '1');
        assert.equal(params.get('update_auth'), '1');
        assert.equal(params.get('openapi'), '1010');
        assert.ok(params.get('g_tk'));
        await exchangeGate;
        return {
          statusCode: 302,
          headers: { location: 'https://y.qq.com/portal/wx_redirect.html?login_type=1&code=QQ_OAUTH_CODE_1' },
          body: '',
        };
      }
      if (urlStr.includes('musicu.fcg')) {
        const body = JSON.parse(opts.body);
        assert.equal(body.comm.platform, 'yqq');
        assert.equal(body.req_0.module, 'QQConnectLogin.LoginServer');
        assert.equal(body.req_0.param.code, 'QQ_OAUTH_CODE_1');
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: { code: 0, data: { musicid: '55667788', musickey: 'Q_H_L_6REALKEY', nick: '企鹅用户' } },
          }),
        };
      }
      if (urlStr.includes('fcg_get_profile_homepage')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            data: {
              creator: { uin: 55667788, nick: '企鹅VIP用户', headpic: 'https://q.qlogo.cn/av.jpg', isVip: 1, lvinfo: '绿钻豪华版' },
              mymusic: [{ id: '99887766' }],
            },
          }),
        };
      }
      throw new Error('unexpected url: ' + urlStr);
    },
  });

  const created = await tx.createQr({ type: 'qq' });
  assert.equal(created.ok, true);
  assert.equal(created.loginType, 'qq');
  assert.ok(created.imageDataUrl.startsWith('data:image/png;base64,'));
  assert.equal(JSON.stringify(created).includes('SECRET_QRSIG_VALUE'), false);

  const s801 = await tx.checkQr(created.key);
  assert.equal(s801.code, 801);

  const s802 = await tx.checkQr(created.key);
  assert.equal(s802.code, 802);
  assert.equal(s802.nickname, '企鹅用户');

  // Overlapping checkQr calls while OAuth2 exchange is in-flight must dedupe and never return 800
  const pA = tx.checkQr(created.key);
  const pB = tx.checkQr(created.key);
  releaseExchange();
  const [s803, s803Dup] = await Promise.all([pA, pB]);
  assert.equal(ptqrloginCalls, 3);
  assert.equal(s803.code, 803);
  assert.equal(s803Dup.code, 803);
  assert.ok(s803.cookie.includes('qm_keyst=Q_H_L_6REALKEY'));
  assert.equal(s803.profile.uid, '55667788');
  assert.equal(s803.profile.vipType, 11);
  assert.equal(s803.profile.vipLabel, '绿钻豪华版');
  assert.equal((await tx.checkQr(created.key)).code, 803);
  assert.equal(tx.getPublicStatus().loggedIn, true);
});

test('WeChat QR login lifecycle sends tmeLoginType=1, last=404, and Set-Cookie fallback works', async () => {
  const lpResponses = [
    "window.wx_errcode=408;window.wx_code='';",
    "window.wx_errcode=404;window.wx_code='';",
    "window.wx_errcode=405;window.wx_code='WX_AUTH_CODE_99';",
  ];
  const pollUrls = [];
  const tx = createQqAccount({
    transport: async (urlStr, opts) => {
      if (urlStr.includes('/connect/qrconnect')) {
        return {
          statusCode: 200,
          headers: {},
          body: '<img class="qrcode" src="/connect/qrcode/071abcDEF" />',
        };
      }
      if (urlStr.includes('/connect/qrcode/071abcDEF')) {
        return { statusCode: 200, headers: {}, body: Buffer.from('fake-png-bytes') };
      }
      if (urlStr.includes('lp.open.weixin.qq.com')) {
        pollUrls.push(urlStr);
        return { statusCode: 200, headers: {}, body: lpResponses.shift() };
      }
      if (urlStr.includes('musicu.fcg')) {
        const body = JSON.parse(opts.body);
        assert.equal(body.comm.tmeLoginType, '1');
        assert.equal(body.comm.tmeAppID, 'qqmusic');
        assert.equal(body.comm.platform, 'yqq');
        assert.equal(body.req_0.module, 'music.login.LoginServer');
        assert.equal(body.req_0.param.code, 'WX_AUTH_CODE_99');
        return {
          statusCode: 200,
          headers: { 'set-cookie': ['uin=334455; Path=/', 'qm_keyst=W_X_SECRETKEY; Path=/'] },
          body: JSON.stringify({
            code: 0,
            req_0: { code: 0, data: { musicid: '334455', musickey: '' } },
          }),
        };
      }
      if (urlStr.includes('fcg_get_profile_homepage')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({ code: 0, data: { creator: { uin: 334455, nick: '微信用户', isSvip: 1 }, mymusic: [] } }),
        };
      }
      throw new Error('unexpected url: ' + urlStr);
    },
  });

  const created = await tx.createQr({ type: 'wx' });
  assert.equal(created.ok, true);
  assert.equal(created.loginType, 'wx');
  assert.ok(created.svg.includes('stroke="none"'));
  assert.equal(JSON.stringify(created).includes('071abcDEF'), false);

  assert.equal((await tx.checkQr(created.key)).code, 801);
  assert.equal((await tx.checkQr(created.key)).code, 802);
  const done = await tx.checkQr(created.key);
  assert.equal(pollUrls[0].includes('last=404'), false);
  assert.equal(pollUrls[1].includes('last=404'), false);
  assert.equal(pollUrls[2].includes('last=404'), true);
  assert.equal(done.code, 803);
  assert.ok(done.cookie.includes('qm_keyst=W_X_SECRETKEY'));
  assert.equal(done.profile.vipLabel, '超级会员');
});

test('WeChat QR handles 403 cancel and 402 expiry distinctly', async () => {
  const codes = [403, 402];
  const tx = createQqAccount({
    transport: async (urlStr) => {
      if (urlStr.includes('/connect/qrconnect')) {
        return { statusCode: 200, headers: {}, body: '<img src="/connect/qrcode/wx_id_' + codes.length + '" />' };
      }
      if (urlStr.includes('/connect/qrcode/')) {
        return { statusCode: 200, headers: {}, body: Buffer.from('png') };
      }
      if (urlStr.includes('lp.open.weixin.qq.com')) {
        return { statusCode: 200, headers: {}, body: 'window.wx_errcode=' + codes.shift() + ";window.wx_code='';" };
      }
      throw new Error('unexpected url: ' + urlStr);
    },
  });

  const qCancel = await tx.createQr({ type: 'wx' });
  const rCancel = await tx.checkQr(qCancel.key);
  assert.equal(rCancel.ok, false);
  assert.equal(rCancel.code, 403);
  assert.match(rCancel.error, /取消/);

  const qExp = await tx.createQr({ type: 'wx' });
  const rExp = await tx.checkQr(qExp.key);
  assert.equal(rExp.ok, true);
  assert.equal(rExp.code, 800);
  assert.equal(rExp.status, 'expired');
});

test('playlists dedup with liked first, 1000-track default & cache key isolation, 8-min memory cache & daily recommend', async () => {
  let plDetailCalls = 0;
  let listCalls = 0;
  const tx = createQqAccount({
    transport: async (urlStr) => {
      if (urlStr.includes('fcg_get_profile_homepage')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({ code: 0, data: { creator: { uin: 1001, nick: 'QQ测试' }, mymusic: [{ id: '111' }] } }),
        };
      }
      if (urlStr.includes('fcg_user_created_diss')) {
        listCalls++;
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            data: {
              disslist: [
                { tid: 222, diss_name: '自建歌单', song_cnt: 45 },
                { tid: 111, diss_name: '我喜欢', song_cnt: 80, dirid: 201 },
                { tid: 0, diss_name: '忽略零ID', song_cnt: 0 },
              ],
            },
          }),
        };
      }
      if (urlStr.includes('fcg_get_profile_order_asset')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            data: {
              cdlist: [
                { dissid: '222', dissname: '重复歌单应去重', songnum: 45 },
                { dissid: '333', dissname: '收藏歌单', songnum: 12 },
              ],
            },
          }),
        };
      }
      if (urlStr.includes('fcg_ucc_getcdinfo_byids_cp')) {
        plDetailCalls++;
        const u = new URL(urlStr);
        const begin = Number(u.searchParams.get('song_begin') || 0);
        const num = Number(u.searchParams.get('song_num') || 1000);
        const songs = Array.from({ length: 45 }, (_, i) => ({
          songmid: 'mid_' + (i + 1),
          strMediaMid: 'media_' + (i + 1),
          songname: '歌曲 ' + (i + 1),
          singer: [{ name: '歌手' }],
          albumname: '专辑',
          interval: 210,
        })).slice(begin, begin + num);
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            cdlist: [{ dissname: '我喜欢', songcount: 45, songlist: songs }],
          }),
        };
      }
      if (urlStr.includes('musicu.fcg')) {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: {
              code: 0,
              data: {
                songlist: [{ songmid: 'daily_1', strMediaMid: 'dm_1', songname: '日推歌', singer: [{ name: '日推歌手' }], interval: 180 }],
              },
            },
          }),
        };
      }
      throw new Error('unexpected url: ' + urlStr);
    },
  });

  tx.setSession({ cookie: 'uin=1001; qm_keyst=Q_H_L_abc' });

  const plRes = await tx.getUserPlaylists();
  assert.equal(plRes.ok, true);
  assert.equal(plRes.cached, false);
  assert.equal(plRes.playlists.length, 3);
  assert.equal(plRes.playlists[0].id, '111');
  assert.equal(plRes.playlists[0].isLiked, true);
  assert.equal(plRes.playlists[0].trackCount, 80);

  const plCached = await tx.getUserPlaylists();
  assert.equal(plCached.cached, true);
  assert.equal(listCalls, 1);

  const trSmall = await tx.getPlaylistTracks('111', { limit: 30 });
  assert.equal(trSmall.ok, true);
  assert.equal(trSmall.tracks.length, 30);
  assert.equal(trSmall.playlist.truncated, true);
  assert.equal(plDetailCalls, 1);

  const trRes = await tx.getPlaylistTracks('111');
  assert.equal(trRes.ok, true);
  assert.equal(trRes.cached, false);
  assert.equal(trRes.tracks.length, 45);
  assert.equal(trRes.playlist.truncated, false);
  assert.equal(trRes.tracks[0].source, 'tx');
  assert.equal(trRes.tracks[0].mediaMid, 'media_1');
  assert.equal(plDetailCalls, 2);

  const trCached = await tx.getPlaylistTracks('111');
  assert.equal(trCached.cached, true);
  assert.equal(plDetailCalls, 2);

  await tx.getPlaylistTracks('111', { refresh: true });
  assert.equal(plDetailCalls, 3);

  const daily = await tx.getDailyRecommend();
  assert.equal(daily.ok, true);
  assert.equal(daily.tracks.length, 1);
  assert.equal(daily.tracks[0].id, 'daily_1');
});

test('QQ playlist pagination reaches 1000-track cap and stops cleanly if upstream repeats page 0', async () => {
  const seenOffsets = [];
  let dupCalls = 0;

  const tx = createQqAccount({
    transport: async (urlStr) => {
      if (!urlStr.includes('fcg_ucc_getcdinfo_byids_cp')) {
        throw new Error('unexpected url: ' + urlStr);
      }
      const u = new URL(urlStr);
      const disstid = u.searchParams.get('disstid');
      const begin = Number(u.searchParams.get('song_begin') || 0);
      const num = Number(u.searchParams.get('song_num') || 1000);

      if (disstid === '999') {
        seenOffsets.push({ begin, num });
        const pageLen = Math.min(300, num, Math.max(0, 1200 - begin));
        const songs = Array.from({ length: pageLen }, (_, i) => ({
          songmid: 'mid_' + (begin + i + 1),
          strMediaMid: 'media_' + (begin + i + 1),
          songname: '歌曲 ' + (begin + i + 1),
          singer: [{ name: '歌手' }],
          interval: 200,
        }));
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            cdlist: [{ dissname: '千曲歌单', songcount: 1200, songlist: songs }],
          }),
        };
      }

      if (disstid === '998') {
        dupCalls++;
        const songs = Array.from({ length: 300 }, (_, i) => ({
          songmid: 'dup_' + (i + 1),
          strMediaMid: 'dmedia_' + (i + 1),
          songname: '重复页 ' + (i + 1),
          singer: [{ name: '歌手' }],
          interval: 200,
        }));
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            cdlist: [{ dissname: '不分页服务端', songcount: 1200, songlist: songs }],
          }),
        };
      }

      throw new Error('unexpected disstid: ' + disstid);
    },
  });

  tx.setSession({ cookie: 'uin=1001; qm_keyst=Q_H_L_abc' });

  const full = await tx.getPlaylistTracks('999', { limit: 1500 });
  assert.equal(full.ok, true);
  assert.deepEqual(seenOffsets, [
    { begin: 0, num: 1000 },
    { begin: 300, num: 700 },
    { begin: 600, num: 400 },
    { begin: 900, num: 100 },
  ]);
  assert.equal(full.tracks.length, 1000);
  assert.equal(full.tracks[0].id, 'mid_1');
  assert.equal(full.tracks[999].id, 'mid_1000');
  assert.equal(full.playlist.totalCount, 1200);
  assert.equal(full.playlist.truncated, true);

  const dup = await tx.getPlaylistTracks('998');
  assert.equal(dup.ok, true);
  assert.equal(dupCalls, 2);
  assert.equal(dup.tracks.length, 300);
  assert.equal(dup.playlist.totalCount, 1200);
  assert.equal(dup.playlist.truncated, true);
});

test('getSongUrl sends auth comm fields, queries single songmid sequentially, handles trial & failure diagnostics', async () => {
  let scenario = 'trial';
  const vkeyCalls = [];
  const logs = [];
  const tx = createQqAccount({
    log: (msg) => logs.push(String(msg)),
    transport: async (urlStr, opts) => {
      assert.ok(urlStr.includes('musicu.fcg'));
      const payload = JSON.parse(String((opts && opts.body) || '{}'));
      vkeyCalls.push(payload);
      const param = (payload.req_0 && payload.req_0.param) || {};
      assert.equal(Array.isArray(param.songmid), true);
      assert.equal(param.songmid.length, 1);

      if (scenario === 'expired') {
        return { statusCode: 200, headers: {}, body: JSON.stringify({ code: 1000 }) };
      }
      if (scenario === 'trial') {
        // Explicit quality filenames fail with 104003; final default call (no filename) returns 30s preview
        if (Array.isArray(param.filename)) {
          return {
            statusCode: 200,
            headers: {},
            body: JSON.stringify({
              code: 0,
              req_0: { code: 0, data: { midurlinfo: [{ purl: '', result: 104003 }] } },
            }),
          };
        }
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: {
              code: 0,
              data: {
                sip: ['https://ws.stream.qqmusic.qq.com/'],
                midurlinfo: [{ purl: 'C200001trial.m4a?vkey=123', filename: 'C200001trial.m4a', if_trial: 1 }],
              },
            },
          }),
        };
      }
      if (scenario === 'full') {
        const fn = Array.isArray(param.filename) ? param.filename[0] : '';
        if (fn.startsWith('F000')) {
          return {
            statusCode: 200,
            headers: {},
            body: JSON.stringify({
              code: 0,
              req_0: { code: 0, data: { midurlinfo: [{ purl: '', filename: fn, result: 104003 }] } },
            }),
          };
        }
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: {
              code: 0,
              data: {
                sip: ['https://isure.stream.qqmusic.qq.com/'],
                midurlinfo: [{ purl: 'M800001ok.mp3?vkey=full', filename: 'M800001ok.mp3' }],
              },
            },
          }),
        };
      }
      if (scenario === 'vip_miss') {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: { code: 0, data: { midurlinfo: [{ purl: '', result: 104003 }] } },
          }),
        };
      }
      if (scenario === 'norights_miss') {
        return {
          statusCode: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            req_0: { code: 0, data: { midurlinfo: [{ purl: '', result: 104001 }] } },
          }),
        };
      }
      throw new Error('unknown scenario');
    },
  });

  // 1) QQ cookie -> tmeLoginType === 2 + authst/qq/tmeAppID
  tx.setSession({ cookie: 'uin=1001; qm_keyst=Q_H_L_ok' });
  const trial = await tx.getSongUrl('001mid', 'exhigh', '001media');
  assert.equal(trial.ok, true);
  assert.equal(trial.isTrial, true);
  assert.ok(trial.url.includes('C200001trial.m4a'));
  assert.equal(vkeyCalls.length, 4); // M800, M500, C400, default (no filename)
  assert.equal(vkeyCalls[0].comm.qq, '1001');
  assert.equal(vkeyCalls[0].comm.authst, 'Q_H_L_ok');
  assert.equal(vkeyCalls[0].comm.tmeAppID, 'qqmusic');
  assert.equal(vkeyCalls[0].comm.tmeLoginType, 2);
  assert.equal(vkeyCalls[3].req_0.param.filename, undefined);

  // 2) Full quality fallback: F000 fails 104003 -> M800 succeeds and stops early
  scenario = 'full';
  vkeyCalls.length = 0;
  const full = await tx.getSongUrl('001mid', 'lossless', '001media');
  assert.equal(full.ok, true);
  assert.equal(full.isTrial, false);
  assert.equal(full.level, 'exhigh');
  assert.equal(full.url, 'https://isure.stream.qqmusic.qq.com/M800001ok.mp3?vkey=full');
  assert.equal(vkeyCalls.length, 2);

  // 3) WeChat cookie -> tmeLoginType === 1 & diagnostic 104003 / 104001 messages without secret leakage
  tx.setSession({ cookie: 'uin=2002; wxuin=2002; qm_keyst=W_X_SECRET_KEY' });
  scenario = 'vip_miss';
  vkeyCalls.length = 0;
  const vipMiss = await tx.getSongUrl('002mid', 'exhigh', '002media');
  assert.equal(vipMiss.ok, false);
  assert.match(vipMiss.error, /104003/);
  assert.deepEqual(vipMiss.vkeyResults, [104003]);
  assert.equal(vkeyCalls[0].comm.tmeLoginType, 1);
  assert.equal(vkeyCalls[0].comm.authst, 'W_X_SECRET_KEY');

  scenario = 'norights_miss';
  const noRights = await tx.getSongUrl('003mid', 'standard', '003media');
  assert.equal(noRights.ok, false);
  assert.match(noRights.error, /104001/);

  // 4) Expired session check
  scenario = 'expired';
  const exp = await tx.getSongUrl('001mid', 'exhigh', '001media');
  assert.equal(exp.ok, false);
  assert.equal(exp.expired, true);

  // Ensure authst / qm_keyst never leaked to logs
  const joinedLogs = logs.join('\n');
  assert.equal(joinedLogs.includes('Q_H_L_ok'), false);
  assert.equal(joinedLogs.includes('W_X_SECRET_KEY'), false);
});

test('API router protects /v1/account/tx/* with token and allows /v1/lyric for tx in zero-LX mode', async () => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-empty-lx-tx-'));
  try {
    const lx = createLx({ folder: emptyDir, log: () => {} });
    lx.start();

    const tx = createQqAccount({ transport: async () => ({ statusCode: 200, headers: {}, body: '{}' }) });
    tx.setSession({ cookie: 'uin=8899; qm_keyst=Q_H_L_SECRET_QQ_COOKIE', profile: { uid: '8899', nick: 'QQTester' } });

    const handle = createApi({
      store: fakeStore(),
      token: 'tx-tok-123',
      startedAt: Date.now(),
      version: 'test',
      proxy: async () => {},
      fallback: async () => {},
      lx,
      lyricApi: {
        async fetchLyric(source, info) {
          assert.equal(source, 'tx');
          assert.equal(info.id, '001mid');
          return { lyric: '[00:01.00]QQ 歌词', tlyric: '' };
        },
      },
      txAccount: tx,
    });

    const res401 = makeMockRes();
    await handle(makeMockReq('GET', '/v1/account/tx/status'), res401);
    assert.equal(res401.statusCode, 401);

    const res200 = makeMockRes();
    await handle(makeMockReq('GET', '/v1/account/tx/status', { 'x-penguin-token': 'tx-tok-123' }), res200);
    assert.equal(res200.statusCode, 200);
    assert.equal(res200.json().loggedIn, true);
    assert.equal(res200.body.includes('Q_H_L_SECRET_QQ_COOKIE'), false);

    const lyricRes = makeMockRes();
    await handle(makeMockReq('GET', '/v1/lyric?source=tx&id=001mid&name=Song', { 'x-penguin-token': 'tx-tok-123' }), lyricRes);
    assert.equal(lyricRes.statusCode, 200);
    assert.equal(lyricRes.json().ok, true);
    assert.ok(lyricRes.json().doc.lines.length >= 1);
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});
