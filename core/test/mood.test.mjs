/* M29 C1 · Pass 1 情绪画像的纯逻辑测试：校验/归一化、JSON 收口、启发式（有/无音频）、
 * 提示词组装，以及一次真的回环请求（假 OpenAI 接口，零 token）。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  MOOD_MAX_TOKENS, LABEL_PALETTES, normalizeHexColor, validateMood, parseMoodJson,
  labelOf, sectionsFromLyrics, featuresFromAnalysis, heuristicMood, buildMoodMessages, createMood,
} from '../mood.mjs';

const KEY = 'm29-unit-test-key-0123456789';   // 纯 ASCII 测试密钥（脱敏机制会把非 ASCII 改坏）

/** 一份合格画像（形状照任务口径：sections[{name,start,end,intensity}]）。 */
function canonical(overrides = {}) {
  return Object.assign({
    label: '燃', labelEn: 'driving', valence: 0.62, arousal: 0.88, bpm: 132,
    palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
    sections: [
      { name: '主歌', start: 0, end: 42, intensity: 0.35 },
      { name: '副歌', start: 42, end: 128, intensity: 0.95 },
    ],
    motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
    avoid: ['满屏随机粒子'],
    basis: '测试依据',
  }, overrides);
}

function doc(lines) {
  return {
    schema: 'lyra.lyric.v1', offsetMs: 0,
    lines: lines.map((text, i) => ({
      text, start: i * 3, end: i * 3 + 2.8,
      words: [{ text, start: i * 3, end: i * 3 + 2.8 }],
    })),
  };
}

/** 合成 M22 分析行（每帧 10 字节 [8 bands, energy, beat]），不碰真 ffmpeg。 */
function makeAnalysis({ bpm, energy, bands, beatEvery, seconds = 30, fps = 30 }) {
  const frames = seconds * fps;
  const bytes = Buffer.alloc(frames * 10);
  for (let j = 0; j < frames; j++) {
    for (let b = 0; b < 8; b++) bytes[j * 10 + b] = bands[b];
    bytes[j * 10 + 8] = energy;
    bytes[j * 10 + 9] = beatEvery > 0 && j % beatEvery === 0 ? 1 : 0;
  }
  return { ready: true, fps, frames, bpm, data: bytes.toString('base64') };
}
const LIVELY = makeAnalysis({ bpm: 140, energy: 210, bands: [20, 25, 30, 40, 60, 90, 110, 120], beatEvery: 13 });
const CALM = makeAnalysis({ bpm: 60, energy: 40, bands: [80, 70, 60, 50, 30, 20, 15, 10], beatEvery: 30 });

/** 假 OpenAI 接口：记录请求，按 reply 回话。 */
function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({ url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      const answer = reply(seen.length, JSON.parse(body || '{}'));
      if (answer.hang) return;   // 超时用例：不回话
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(answer.raw !== undefined ? answer.raw : JSON.stringify(answer.json));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({
        url: 'http://127.0.0.1:' + server.address().port,
        seen,
        close: () => new Promise((done) => {
          if (server.closeAllConnections) server.closeAllConnections();
          server.close(done);
        }),
      });
    });
  });
}
const chatAnswer = (content) => ({
  json: {
    model: 'm29-fake-model',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 300, completion_tokens: 120 },
  },
});
function moodRequest(fake, overrides = {}) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY, model: 'm29-fake-model',
    song: { name: '测试歌', singer: '测试歌手' },
    lyrics: doc(['第一句测试歌词', '第二句测试歌词']),
    timeoutMs: 8000,
  }, overrides);
}

// ---------------------------------------------------------------- 校验与归一化

test('validateMood：合格画像原样收口（字段齐全、取值保留）', () => {
  const mood = validateMood(canonical());
  assert.ok(mood);
  assert.equal(mood.label, '燃');
  assert.equal(mood.valence, 0.62);
  assert.equal(mood.arousal, 0.88);
  assert.deepEqual(mood.palette, ['#0b1d3a', '#3fa9f5', '#ffd166']);
  assert.equal(mood.sections.length, 2);
  assert.equal(mood.motifs[0].keyword, '海阔天空');
  assert.equal(mood.labelEn, 'driving');
  assert.equal(mood.bpm, 132);
  assert.deepEqual(mood.avoid, ['满屏随机粒子']);
  assert.equal(mood.basis, '测试依据');
});

test('validateMood：v1 原文别名 sections[].from/to/label 归一化成 start/end/name', () => {
  const raw = canonical({ sections: [{ label: '主歌', from: 0, to: 42, intensity: 0.35 }] });
  const mood = validateMood(raw);
  assert.ok(mood);
  assert.deepEqual(mood.sections[0], { name: '主歌', start: 0, end: 42, intensity: 0.35 });
});

test('validateMood：motifs 收字符串，归一化成 {keyword,visual}', () => {
  const mood = validateMood(canonical({ motifs: ['雨', { keyword: '奔跑', visual: '横向速度线' }] }));
  assert.ok(mood);
  assert.deepEqual(mood.motifs, [
    { keyword: '雨', visual: '' },
    { keyword: '奔跑', visual: '横向速度线' },
  ]);
});

test('validateMood：palette 恰好三色、#rgb 展开、大写归一；两色/坏色值拒收', () => {
  const mood = validateMood(canonical({ palette: ['#ABC', '#3FA9F5', '#ffd166'] }));
  assert.ok(mood);
  assert.deepEqual(mood.palette, ['#aabbcc', '#3fa9f5', '#ffd166']);
  assert.equal(validateMood(canonical({ palette: ['#0b1d3a', '#3fa9f5'] })), null);
  assert.equal(validateMood(canonical({ palette: ['#0b1d3a', '#3fa9f5', 'red'] })), null);
  assert.equal(validateMood(canonical({ palette: ['#0b1d3a', '#3fa9f5', '#gggggg'] })), null);
});

test('validateMood：valence/arousal 必须在 0–1（越界/NaN 拒收，不钳制）', () => {
  assert.equal(validateMood(canonical({ valence: 1.2 })), null);
  assert.equal(validateMood(canonical({ valence: -0.1 })), null);
  assert.equal(validateMood(canonical({ arousal: 'abc' })), null);
  assert.ok(validateMood(canonical({ valence: 0, arousal: 1 })));
});

test('validateMood：sections 时间单调（start<end、排序后不重叠、相接可以）', () => {
  assert.equal(validateMood(canonical({ sections: [] })), null);
  assert.equal(validateMood(canonical({ sections: [{ name: 'x', start: 10, end: 10, intensity: 0.5 }] })), null);
  assert.equal(validateMood(canonical({ sections: [{ name: 'x', start: 10, end: 5, intensity: 0.5 }] })), null);
  // 重叠拒收
  assert.equal(validateMood(canonical({
    sections: [{ name: 'a', start: 0, end: 50, intensity: 0.5 }, { name: 'b', start: 40, end: 90, intensity: 0.5 }],
  })), null);
  // 乱序但可排成不重叠 -> 收，且排好序
  const mood = validateMood(canonical({
    sections: [{ name: '副歌', start: 42, end: 128, intensity: 0.95 }, { name: '主歌', start: 0, end: 42, intensity: 0.35 }],
  }));
  assert.ok(mood);
  assert.equal(mood.sections[0].name, '主歌');
  assert.equal(mood.sections[1].start, 42);
});

test('validateMood：intensity 有界 0–1；motifs 非空；label 非空', () => {
  assert.equal(validateMood(canonical({ sections: [{ name: 'x', start: 0, end: 10, intensity: 1.5 }] })), null);
  assert.equal(validateMood(canonical({ sections: [{ name: 'x', start: 0, end: 10, intensity: -0.2 }] })), null);
  assert.equal(validateMood(canonical({ motifs: [] })), null);
  assert.equal(validateMood(canonical({ motifs: [{ keyword: '  ', visual: 'x' }] })), null);
  assert.equal(validateMood(canonical({ label: '   ' })), null);
  assert.equal(validateMood(null), null);
  assert.equal(validateMood([1, 2]), null);
});

test('normalizeHexColor：#rgb/#rrggbb 认，别的不认', () => {
  assert.equal(normalizeHexColor('#ABC'), '#aabbcc');
  assert.equal(normalizeHexColor('#0B1D3A'), '#0b1d3a');
  assert.equal(normalizeHexColor('0b1d3a'), null);
  assert.equal(normalizeHexColor('#12345'), null);
  assert.equal(normalizeHexColor(null), null);
});

test('parseMoodJson：裸 JSON / 围栏 / 前后废话 / 字符串里的大括号都收；坏的回 null', () => {
  const obj = canonical();
  assert.deepEqual(parseMoodJson(JSON.stringify(obj)), obj);
  assert.deepEqual(parseMoodJson('```json\n' + JSON.stringify(obj) + '\n```'), obj);
  assert.deepEqual(parseMoodJson('好的，这是画像：\n' + JSON.stringify(obj) + '\n希望喜欢'), obj);
  assert.deepEqual(parseMoodJson('{"label":"x","basis":"里有 {大括号} 和 \\"引号\\""}').label, 'x');
  assert.equal(parseMoodJson('完全不是 JSON'), null);
  assert.equal(parseMoodJson('{"label": 截断了'), null);
  assert.equal(parseMoodJson(''), null);
});

test('labelOf：六档映射（高唤醒燃/躁、低唤醒甜/悲、中间静/怅）', () => {
  assert.equal(labelOf(0.6, 0.9), '燃');
  assert.equal(labelOf(0.3, 0.9), '躁');
  assert.equal(labelOf(0.6, 0.2), '甜');
  assert.equal(labelOf(0.3, 0.2), '悲');
  assert.equal(labelOf(0.6, 0.5), '静');
  assert.equal(labelOf(0.3, 0.5), '怅');
});

// ---------------------------------------------------------------- 启发式

test('sectionsFromLyrics：行间隔 >2.5s 切段；强度有界；没词回全曲一段', () => {
  const lyrics = { lines: [
    { text: 'a', start: 0, end: 2 }, { text: 'b', start: 2.5, end: 4 },
    { text: 'c', start: 10, end: 12 }, { text: 'd', start: 12.5, end: 14 },
  ] };
  const sections = sectionsFromLyrics(lyrics, 0);
  assert.equal(sections.length, 2);
  assert.equal(sections[0].start, 0);
  assert.equal(sections[1].start, 10);
  for (const s of sections) {
    assert.ok(s.start < s.end);
    assert.ok(s.intensity >= 0 && s.intensity <= 1);
  }
  const empty = sectionsFromLyrics(null, 200);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].end, 200);
});

test('heuristicMood：没音频按歌词估，basis 写明依据，形状合格、母题非空', () => {
  const mood = heuristicMood({ song: { name: '测试歌' }, lyrics: doc(['阳光下的微笑', '梦想在飞翔']) });
  assert.ok(validateMood(mood), '启发式产物必须过同一道校验');
  assert.equal(mood.source, 'heuristic');
  assert.ok(mood.basis.includes('没有音频数据'));
  assert.ok(mood.basis.includes('按歌词估'));
  assert.ok(mood.motifs.length >= 1);
  assert.deepEqual(mood.palette, LABEL_PALETTES[mood.label]);
  assert.equal(mood.bpm, undefined, '没音频不许编 BPM');
});

test('heuristicMood：暖词/冷词与高唤醒/低唤醒词真影响坐标（同输入确定性）', () => {
  const warm = heuristicMood({ lyrics: doc(['阳光 微笑 花开 希望 梦想']) });
  const cold = heuristicMood({ lyrics: doc(['泪 心碎 孤独 冷夜 离别']) });
  assert.ok(warm.valence > cold.valence, '暖词 valence 应更高');
  const high = heuristicMood({ lyrics: doc(['奔跑 燃烧 呐喊 爆发']) });
  const low = heuristicMood({ lyrics: doc(['安静 呼吸 缓缓 沉睡']) });
  assert.ok(high.arousal > low.arousal, '高唤醒词 arousal 应更高');
  const again = heuristicMood({ lyrics: doc(['阳光 微笑 花开 希望 梦想']) });
  assert.deepEqual(again, warm, '同输入必须确定性');
});

test('heuristicMood：有真分析用真数字——燃/悲两档 arousal 差 >0.4、色相差 >60°', () => {
  const lively = heuristicMood({ song: { name: '燃歌' }, lyrics: doc(['奔跑吧']), analysis: LIVELY });
  const calm = heuristicMood({ song: { name: '悲歌' }, lyrics: doc(['泪光里']), analysis: CALM });
  assert.ok(validateMood(lively) && validateMood(calm));
  assert.ok(lively.arousal - calm.arousal > 0.4,
    'arousal 差应 >0.4，实际 ' + (lively.arousal - calm.arousal).toFixed(2));
  assert.equal(lively.bpm, 140);
  assert.equal(calm.bpm, 60);
  assert.ok(lively.basis.includes('BPM≈140'), '依据里要有真 BPM');
  assert.ok(calm.basis.includes('BPM≈60'));
  assert.ok(!lively.basis.includes('没有音频数据'));
  // 色相差（取强调色 palette[1]）> 60°
  const hue = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d === 0) return 0;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const diff = Math.abs(hue(lively.palette[1]) - hue(calm.palette[1]));
  const hueDiff = Math.min(diff, 360 - diff);
  assert.ok(hueDiff > 60, '色相差应 >60°，实际 ' + hueDiff.toFixed(0));
});

test('heuristicMood：母题从歌词关键词来（雨→下落粒子）；没词落到歌名', () => {
  const mood = heuristicMood({ lyrics: doc(['雨一直下', '雨还在下']) });
  assert.ok(mood.motifs.some((m) => m.keyword === '雨' && m.visual.includes('下落')));
  const titled = heuristicMood({ song: { name: '无名之歌' }, lyrics: doc(['啦啦啦']) });
  assert.ok(titled.motifs.some((m) => m.keyword === '无名之歌'));
});

test('featuresFromAnalysis：亮度=高频 3 段占比；没就绪回 null（不编数字）', () => {
  const f = featuresFromAnalysis(LIVELY);
  assert.ok(f);
  const total = [20, 25, 30, 40, 60, 90, 110, 120].reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(f.brightness - (90 + 110 + 120) / total) < 1e-9);
  assert.equal(f.bpm, 140);
  assert.equal(featuresFromAnalysis(null), null);
  assert.equal(featuresFromAnalysis({ ready: false }), null);
  assert.equal(featuresFromAnalysis({ ready: true, fps: 30, frames: 0, data: '' }), null);
});

// ---------------------------------------------------------------- 提示词

test('buildMoodMessages：没音频整段降级说明 + 要求写明依据；不编 BPM', () => {
  const messages = buildMoodMessages({ song: { name: '测试歌' }, lyrics: doc(['一句歌词']), hasAudio: false });
  assert.equal(messages.length, 2);
  assert.ok(messages[0].content.includes('basis'));
  assert.ok(messages[0].content.includes('写明依据'));
  assert.ok(messages[0].content.includes('0–1'));
  assert.ok(messages[1].content.includes('这次没有音频数据'));
  assert.ok(!messages[1].content.includes('BPM≈'));
});

test('buildMoodMessages：有音频喂真摘要；歌名/专辑/时长进 user', () => {
  const summary = 'BPM≈138（0 表示没测出）\n能量包络：1,2,3';
  const messages = buildMoodMessages({
    song: { name: '测试歌', singer: '歌手', album: '测试专辑' },
    lyrics: doc(['一句歌词']), summary, hasAudio: true, durationMs: 200000,
  });
  assert.ok(messages[1].content.includes(summary));
  assert.ok(messages[1].content.includes('测试专辑'));
  assert.ok(messages[1].content.includes('时长≈200s'));
  assert.ok(!messages[1].content.includes('这次没有音频数据'));
});

test('buildMoodMessages：配色分离硬约束进 system（M29 收尾第二步：主色按情绪落色相区，判据 ≥60° 不动）', () => {
  const messages = buildMoodMessages({ song: { name: '测试歌' }, lyrics: doc(['一句歌词']), hasAudio: false });
  const system = messages[0].content;
  // 可执行的分区规则（不是空泛形容词）：高唤起暖区 / 低唤起冷区 / 中间按 valence 分
  assert.ok(system.includes('配色分离'));
  assert.ok(system.includes('arousal≥0.6 → 暖区 H∈[0,60]'));
  assert.ok(system.includes('arousal≤0.4 → 冷区 H∈[180,270]'));
  assert.ok(system.includes('valence≥0.5 用暖粉区 H∈[300,360]'));
  assert.ok(system.includes('valence<0.5 用灰绿区 H∈[90,180]'));
  // 强调色与主色环形差 ≥90°；点名禁掉「深蓝底+暖金」万能模板；basis 要写主色色相
  assert.ok(system.includes('≥90°'));
  assert.ok(system.includes('深蓝底 + 暖金强调'));
  assert.ok(system.includes('主色色相度数'));
  // 示例 JSON 自身合规：arousal 0.72 的样例主色必须是暖色（H∈[0,60]），别再示范深蓝主色
  const example = system.match(/"palette":\["(#[0-9a-f]{6})"/);
  assert.ok(example, '示例 palette 可解析');
  const hex = example[1];
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  assert.ok(h >= 0 && h <= 60, '示例主色应在暖区，实际 H=' + h.toFixed(1));
});

// ---------------------------------------------------------------- 回环请求（假接口）

test('analyse：合格 JSON -> source=pass1；线上 max_tokens=8000、恰好一次请求、带 Authorization', async () => {
  const fake = await fakeServer(() => chatAnswer(JSON.stringify(canonical())));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.ok, true);
  assert.equal(result.source, 'pass1');
  assert.equal(result.fallback, false);
  assert.ok(validateMood(result.mood));
  assert.ok(result.moodAt > 0);
  assert.equal(fake.seen.length, 1);
  assert.equal(fake.seen[0].body.max_tokens, MOOD_MAX_TOKENS);
  // 2026-11-23：600 -> 2000（qwen 上游按正文计，两首 finish=length 正文 602 token 截断）。
  // 2026-11-24 第四步：2000 -> 8000（flash 上游按 reasoning+正文合计计，2000 被思考吃光；见 mood.mjs 注释与 §4.5 第 17 条）。
  assert.equal(fake.seen[0].body.max_tokens, 8000);
  assert.equal(fake.seen[0].auth, 'Bearer ' + KEY);
  assert.ok(logs.some((l) => /^mood: pass1 m29-fake-model -> 燃/.test(l)));
  assert.ok(!logs.join('\n').includes(KEY), '日志无 key');
  await fake.close();
});

test('analyse：坏 JSON（缺 sections）-> 启发式，日志原文 mood: fallback heuristic，只发一次不重试', async () => {
  const bad = canonical();
  delete bad.sections;
  const fake = await fakeServer(() => chatAnswer(JSON.stringify(bad)));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.ok, true);
  assert.equal(result.source, 'heuristic');
  assert.equal(result.fallback, true);
  assert.ok(validateMood(result.mood));
  assert.equal(fake.seen.length, 1, 'Pass 1 失败不重试烧 token');
  assert.ok(logs.includes('mood: fallback heuristic'), '日志必须有原文 mood: fallback heuristic');
  await fake.close();
});

test('analyse：完全不是 JSON / 空内容 / 200 包错误 / HTTP 500 都退启发式且只发一次', async () => {
  for (const reply of [
    () => chatAnswer('我觉得这首歌很燃，但是我不想输出 JSON'),
    () => chatAnswer(''),
    () => ({ json: { error: { message: 'upstream exploded', code: 'upstream_error' } } }),
    () => ({ status: 500, json: { error: { message: 'boom' } } }),
  ]) {
    const fake = await fakeServer(reply);
    const logs = [];
    const mood = createMood({ log: (m) => logs.push(m) });
    const result = await mood.analyse(moodRequest(fake));
    assert.equal(result.source, 'heuristic');
    assert.ok(validateMood(result.mood));
    assert.equal(fake.seen.length, 1);
    assert.ok(logs.includes('mood: fallback heuristic'));
    await fake.close();
  }
});

test('analyse：没 key（keyRequired 默认）直接抛错、零请求；keyRequired:false 免 key 且不带头', async () => {
  const fake = await fakeServer(() => chatAnswer(JSON.stringify(canonical())));
  const mood = createMood({ log: () => { } });
  await assert.rejects(() => mood.analyse(moodRequest(fake, { key: '' })), /没有 API Key/);
  assert.equal(fake.seen.length, 0);
  const result = await mood.analyse(moodRequest(fake, { key: '', keyRequired: false }));
  assert.equal(result.ok, true);
  assert.equal(fake.seen.length, 1);
  assert.equal(fake.seen[0].auth, undefined);
  await fake.close();
});

test('analyse：没模型名抛错；没地址抛错（人话）', async () => {
  const mood = createMood({ log: () => { } });
  await assert.rejects(() => mood.analyse({ base: 'http://127.0.0.1:1/v1', key: KEY, model: '' }), /没有填模型名/);
  await assert.rejects(() => mood.analyse({ base: '', key: KEY, model: 'x' }), /接口地址/);
});

test('analyse：有音频时 user 喂真摘要；回落启发式也用真 BPM（不编数字）', async () => {
  const fake = await fakeServer(() => chatAnswer('坏 JSON'));
  const mood = createMood({
    log: () => { },
    audio: { analysis: (track) => (track === 'file:known' ? LIVELY : { ready: false }) },
  });
  const result = await mood.analyse(moodRequest(fake, { trackKey: 'file:known' }));
  const user = fake.seen[0].body.messages[1].content;
  assert.ok(user.includes('BPM≈140'), '真摘要进 user message');
  assert.ok(user.includes('能量包络'));
  assert.equal(result.source, 'heuristic');
  assert.ok(result.mood.basis.includes('BPM≈140'), '启发式依据也用真值');
  assert.equal(result.mood.bpm, 140);
  // 没就绪：不编数字
  const fake2 = await fakeServer(() => chatAnswer('坏 JSON'));
  const result2 = await mood.analyse(moodRequest(fake2, { trackKey: 'file:unknown' }));
  const user2 = fake2.seen[0].body.messages[1].content;
  assert.ok(user2.includes('这次没有音频数据'));
  assert.ok(!user2.includes('BPM≈'));
  assert.ok(result2.mood.basis.includes('没有音频数据'));
  assert.equal(result2.mood.bpm, undefined);
  await fake.close();
  await fake2.close();
});

test('analyse：超时退启发式（只发一次），日志无 key', async () => {
  const fake = await fakeServer(() => ({ hang: true }));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake, { timeoutMs: 5000 }));
  assert.equal(result.source, 'heuristic');
  assert.ok(result.reason.includes('超时'));
  assert.equal(fake.seen.length, 1);
  assert.ok(logs.includes('mood: fallback heuristic'));
  assert.ok(!logs.join('\n').includes(KEY));
  await fake.close();
});

// ---------------------------------------------------------------- 诊断日志（2026-11-23 前置缺陷修复）

test('analyse 诊断：截断 JSON（finish=length）-> diag/raw 落日志，失败原因定性为解析不出配平 JSON', async () => {
  const truncated = JSON.stringify(canonical()).slice(0, 180);   // 戛然而止，没有配平的 }
  const fake = await fakeServer(() => ({
    json: {
      model: 'm29-fake-model',
      choices: [{ message: { role: 'assistant', content: truncated }, finish_reason: 'length' }],
      usage: { prompt_tokens: 900, completion_tokens: 600, completion_tokens_details: { reasoning_tokens: 480 } },
    },
  }));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.source, 'heuristic');
  assert.ok(result.reason.includes('解析不出配平 JSON'), '截断要定性成解析失败，不是笼统的缺字段');
  const diag = logs.find((l) => l.startsWith('mood: pass1 diag'));
  assert.ok(diag && diag.includes('finish=length') && diag.includes('contentChars=' + truncated.length));
  assert.ok(diag.includes('"reasoning_tokens":480'), 'usage 明细（reasoning token）原样落日志');
  const raw = logs.find((l) => l.startsWith('mood: pass1 raw('));
  assert.ok(raw && raw.includes(truncated.slice(0, 60)), '原始输出头部可见（能看出截断）');
  assert.equal(fake.seen.length, 1, '诊断不改变只发一次的纪律');
  await fake.close();
});

test('analyse 诊断：reasoning 文本混入 content（带花括号例子）-> 定性缺字段，raw 原文可见混入', async () => {
  const mixed = '让我先想想格式，比如 {"label":"燃"} 这样……然后再补全其他字段。';
  const fake = await fakeServer(() => chatAnswer(mixed));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.source, 'heuristic');
  assert.ok(result.reason.includes('缺字段或取值越界'), '第一个配平对象是残缺例子 -> 校验失败');
  const raw = logs.find((l) => l.startsWith('mood: pass1 raw('));
  assert.ok(raw && raw.includes('让我先想想格式'), 'raw 日志能看出 reasoning 混入');
  await fake.close();
});

test('analyse 诊断：raw 日志脱敏（key 出现在响应体也换成 [redacted]）+ 超长截断保头尾', async () => {
  const long = '前缀' + KEY + '中缀' + 'x'.repeat(3000) + '尾部标记';
  const fake = await fakeServer(() => chatAnswer(long));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  await mood.analyse(moodRequest(fake));
  const raw = logs.find((l) => l.startsWith('mood: pass1 raw('));
  assert.ok(raw, 'raw 日志在');
  assert.ok(!raw.includes(KEY) && raw.includes('[redacted]'), 'key 绝不进日志');
  assert.ok(raw.includes('中段省略') && raw.includes('尾部标记'), '保头 700 + 尾 500');
  assert.ok(raw.length < 1400, '单行有界（头700+尾500+标记）');
  assert.ok(!logs.join('\n').includes(KEY));
  await fake.close();
});

test('analyse 诊断：空内容（reasoning 吃光 token）-> finish_reason 进失败原因；reasoning_content 只记长度', async () => {
  const fake = await fakeServer(() => ({
    json: {
      model: 'm29-fake-model',
      choices: [{ message: { role: 'assistant', content: '', reasoning_content: 'y'.repeat(500) }, finish_reason: 'length' }],
      usage: { prompt_tokens: 900, completion_tokens: 600 },
    },
  }));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.source, 'heuristic');
  assert.ok(result.reason.includes('finish_reason=length'), '空内容也要能看出是 length 截断');
  const diag = logs.find((l) => l.startsWith('mood: pass1 diag'));
  assert.ok(diag && diag.includes('contentChars=0') && diag.includes('reasoningChars=500'));
  assert.ok(!logs.join('\n').includes('y'.repeat(100)), 'reasoning 原文不落日志（只记长度）');
  await fake.close();
});

test('analyse 诊断：成功路径也落 diag/raw，成功行带 finish=stop', async () => {
  const fake = await fakeServer(() => chatAnswer(JSON.stringify(canonical())));
  const logs = [];
  const mood = createMood({ log: (m) => logs.push(m) });
  const result = await mood.analyse(moodRequest(fake));
  assert.equal(result.source, 'pass1');
  assert.ok(logs.some((l) => l.startsWith('mood: pass1 diag finish=stop')));
  assert.ok(logs.some((l) => l.startsWith('mood: pass1 raw(') && l.includes('"label"')));
  assert.ok(logs.some((l) => /^mood: pass1 m29-fake-model -> 燃 tokens=300\/120 finish=stop$/.test(l)));
  await fake.close();
});