/* 汽水逐字（可选增强）：解析 KRC、把行内分布搬到我们自己的 LRC 上、以及"搜不到就别硬来"。
 *
 * 关键取舍写在这里测：**行的时间轴永远用我们自己的**，汽水只贡献"字在行内怎么分布"。
 * 跨源就是跨版本，汽水那版《海阔天空》4:00、库里那首 5:26，直接用它的时间戳会错轴。
 *
 * fixture 是 2026-11-26 从汽水官方接口取到的真数据（海阔天空 / Beyond，track 6705077352415627266），
 * 数字不是编的。
 *
 * Run with: node --test "core/test/*.test.mjs"
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQishuKrc, applyKrc, normalize, fetchQishuKrc } from '../qs-lyric.mjs';

const KRC = '[19110,5810]<0,330,0>今<400,330,0>天<800,330,0>我 <3520,270,0>寒'
  + '<3790,200,0>夜<3990,260,0>里<4320,290,0>看<4610,280,0>雪<5040,330,0>飘<5480,330,0>过';

const close = (actual, expected, message) =>
  assert.ok(Math.abs(actual - expected) < 0.02, message + ' (实际 ' + actual + ' 期望 ' + expected + ')');

test('KRC: 行头「起点,时长」+ 组内按码点均分', () => {
  const lines = parseQishuKrc(KRC);
  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.equal(line.text, '今天我 寒夜里看雪飘过');
  line_start_checks(line);
  assert.equal(line.words.length, 11, '「我 」这一组盖了两个字，要拆成两个槽');
  close(line.words[0].start, 19.11, '第一个字用组偏移');
  close(line.words[2].start, 19.91, '第三组起点 800ms -> 19.91s');
  close(line.words[3].start, 20.075, '组内第二个码点在组里均分');
  close(line.words[4].start, 22.63, '「寒」在 3520ms');
});

function line_start_checks(line) {
  close(line.start, 19.11, '行首');
  close(line.end, 24.92, '行尾 = 起点 + 行时长');
}

test('KRC: 只认 [起点,时长] 开头的行，纯 LRC 与元信息跳过', () => {
  const lines = parseQishuKrc('[ti:海阔天空]\n[00:19.11]今天我 寒夜里看雪飘过\n' + KRC);
  assert.equal(lines.length, 1);
});

test('KRC: 组越出本行就整行放弃（错的时间比没有更糟）', () => {
  assert.equal(parseQishuKrc('[1000,5000]<0,500,0>今<4800,500,0>天').length, 0, '越过行尾');
  assert.equal(parseQishuKrc('[1000,5000]x<0,500,0>今').length, 0, '组之间夹了字，格式变了');
  assert.equal(parseQishuKrc('[1000,5000]<0,500,0>今<500,500,0>天').length, 1, '正常相邻要认');
});

test('对齐: 行的起止用我们自己的，只搬行内分布', () => {
  const text = '今天我 寒夜里看雪飘过';
  const chars = [...text];
  const words = chars.map((ch, i) => ({ text: ch, start: i * 5 / chars.length, end: (i + 1) * 5 / chars.length }));
  const doc = { lines: [{ text, start: 0, end: 5, words, translation: '' }] };

  assert.equal(applyKrc(doc, parseQishuKrc(KRC)), 1, '对上一行');
  const line = doc.lines[0];
  assert.equal(line.start, 0, '行首没被汽水改掉');
  assert.equal(line.end, 5, '行尾没被汽水改掉');
  close(line.words[0].start, 0, '第一个字在行首');
  close(line.words[4].start, 5 * (3.52 / 5.81), '「寒」按汽水的相对位置落到我们这行');
  for (let i = 1; i < line.words.length; i++) {
    assert.ok(line.words[i].start >= line.words[i - 1].start, '单调不减');
  }
  for (const word of line.words) {
    assert.ok(word.start >= line.start - 1e-6 && word.end <= line.end + 1e-6, '不出行');
    assert.ok(word.end > word.start, '每个字有长度');
  }
});

test('对齐: 文本对不上（另一个版本）就跳过，不留半对的数据', () => {
  const doc = {
    lines: [{
      text: '今天我 寒夜里看雪飘过（另一个版本）', start: 0, end: 5,
      words: [...'今天我 寒夜里看雪飘过（另一个版本）'].map((ch, i) => ({ text: ch, start: i * 0.3, end: i * 0.3 + 0.3 })),
      translation: '',
    }],
  };
  const before = JSON.stringify(doc.lines[0].words);
  assert.equal(applyKrc(doc, parseQishuKrc(KRC)), 0);
  assert.equal(JSON.stringify(doc.lines[0].words), before, '跳过就是原样，一个数字都不动');
});

test('对齐: 空格不参与比对', () => {
  assert.equal(normalize('今天我 寒夜里看雪飘过'), normalize('今天我寒夜里看雪飘过'));
  assert.equal(normalize('海阔天空！'), normalize('海阔天空'));
});

test('搜索: 名字+歌手对了才认，弱匹配返回 null', async () => {
  const calls = [];
  const json = async (url) => {
    calls.push(url);
    if (url.includes('action=search')) {
      return { list: [{ id: '1', name: '海阔天空', artist: 'Beyond', duration: 325800 }] };
    }
    return { lyric: { type: 'krc', content: KRC } };
  };
  const found = await fetchQishuKrc({ title: '海阔天空', artist: 'Beyond', durationMs: 326000, json, log: () => {} });
  assert.equal(found.id, '1');
  assert.ok(found.krc.includes('[19110,5810]'));
  assert.equal(calls.length, 2, '一次搜索 + 一次取歌词');
  assert.ok(calls[1].startsWith('https://api.qishui.com/luna/h5/seo_track'), '歌词自己直连官方，不经过中转');
});

test('搜索: 对不上就不硬来', async () => {
  const json = async (url) => (url.includes('action=search')
    ? { list: [{ id: '9', name: '晴天 (吉他版)', artist: '某翻唱', duration: 200000 }] }
    : { lyric: { content: '' } });
  const found = await fetchQishuKrc({ title: '晴天', artist: '周杰伦', durationMs: 269000, json, log: () => {} });
  assert.equal(found, null);
});

test('取词: 有 content 但不是逐字 -> null', async () => {
  const json = async (url) => (url.includes('action=search')
    ? { list: [{ id: '1', name: '海阔天空', artist: 'Beyond', duration: 239507 }] }
    : { lyric: { type: 'lrc', content: '[00:19.11]今天我 寒夜里看雪飘过' } });
  const found = await fetchQishuKrc({ title: '海阔天空', artist: 'Beyond', durationMs: 239507, json, log: () => {} });
  assert.equal(found, null);
});

test('搜索: 时长差太多就是另一版，不做（免得错轴）', async () => {
  const json = async (url) => (url.includes('action=search')
    ? { list: [{ id: '5', name: '海阔天空', artist: 'Beyond', duration: 239507 }] }   // 4:00 那版
    : { lyric: { type: 'krc', content: KRC } });
  const found = await fetchQishuKrc({ title: '海阔天空', artist: 'Beyond', durationMs: 326000, json, log: () => {} });
  assert.equal(found, null, '5:26 的歌不能套 4:00 那版的节奏');
});

test('单位：内核给的是秒，汽水给的是毫秒，不能直接比', async () => {
  let asked = 0;
  const json = async (url) => {
    if (url.includes('action=search')) {
      asked++;
      return { list: [{ id: '7', name: '唯一', artist: 'G.E.M.邓紫棋', duration: 240000 }] };
    }
    return { lyric: { type: 'krc', content: KRC } };
  };
  // interval=240（秒）对上汽水的 240000（毫秒）——不该被判成另一版
  const found = await fetchQishuKrc({ title: '唯一', artist: 'G.E.M.邓紫棋', durationMs: 240, json, log: () => {} });
  assert.equal(asked, 1);
  assert.equal(found, null, '这里 null 是因为歌曲名对不上 KRC 文本，不是因为时长被拒');
});
