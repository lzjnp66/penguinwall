/* 歌词导出（四格式）与手工歌词校验/归一化（P1）
 * Run with: node --test "core/test/*.test.mjs"
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLyric,
  formatLrcClock,
  serializeLrc,
  serializeEnhancedLrc,
  serializeYrc,
  serializeJson,
  exportLyric,
  normalizeTitleKey,
  normalizeManualDoc,
  SCHEMA,
} from '../lyric.mjs';

const SAMPLE_DOC = {
  schema: SCHEMA,
  offsetMs: 250,
  lines: [
    {
      text: '你好世界',
      start: 10.2,
      end: 13.5,
      words: [
        { text: '你', start: 10.2, end: 10.8 },
        { text: '好', start: 10.8, end: 11.5 },
        { text: '世', start: 11.5, end: 12.4 },
        { text: '界', start: 12.4, end: 13.5 },
      ],
      translation: 'Hello world',
    },
    {
      text: '再见',
      start: 15.0,
      end: 18.0,
      words: [
        { text: '再', start: 15.0, end: 16.4 },
        { text: '见', start: 16.4, end: 18.0 },
      ],
      translation: '',
    },
  ],
  source: { providerId: 'lx:wy', format: 'yrc', wordByWord: true },
};

const META = { name: '测试曲', singer: '企鹅', album: '实验专辑' };

test('formatLrcClock: 避免 59.996s 进位出 00:60.00', () => {
  assert.equal(formatLrcClock(0), '00:00.00');
  assert.equal(formatLrcClock(59.996), '01:00.00');
  assert.equal(formatLrcClock(125.432), '02:05.43');
});

test('exportLyric: 标准 LRC 含元信息、offset 与翻译行且可往返解析', () => {
  const out = exportLyric(SAMPLE_DOC, 'lrc', META);
  assert.equal(out.ext, '.lrc');
  assert.match(out.content, /\[ti:测试曲\]/);
  assert.match(out.content, /\[ar:企鹅\]/);
  assert.match(out.content, /\[al:实验专辑\]/);
  assert.match(out.content, /\[offset:\+250\]/);
  assert.match(out.content, /\[00:10\.20\]你好世界/);
  assert.match(out.content, /\[00:10\.20\]Hello world/);

  const reparsed = parseLyric(out.content);
  assert.equal(reparsed.offsetMs, 250);
  assert.equal(reparsed.lines.length, 3); // 原文2行 + 翻译同戳1行
});

test('exportLyric: 增强逐字 LRC 含 <mm:ss.xx> 字标签且可往返还原逐字时间', () => {
  const out = exportLyric(SAMPLE_DOC, 'elrc', META);
  assert.equal(out.ext, '.lrc');
  assert.match(out.content, /\[00:10\.20\]<00:10\.20>你<00:10\.80>好<00:11\.50>世<00:12\.40>界/);

  // 去掉翻译行验证逐字往返
  const noTrans = Object.assign({}, SAMPLE_DOC, {
    lines: SAMPLE_DOC.lines.map((l) => Object.assign({}, l, { translation: '' })),
  });
  const round = parseLyric(serializeEnhancedLrc(noTrans, META));
  assert.equal(round.source.wordByWord, true);
  assert.deepEqual(round.lines[0].words.map((w) => w.start), [10.2, 10.8, 11.5, 12.4]);
});

test('exportLyric: 网易云 YRC 输出绝对毫秒格式且可往返还原', () => {
  const out = exportLyric(SAMPLE_DOC, 'yrc', META);
  assert.equal(out.ext, '.yrc');
  assert.match(out.content, /^\[ti:测试曲\]/m);
  assert.match(out.content, /\[10200,3300\]\(10200,600,0\)你\(10800,700,0\)好\(11500,900,0\)世\(12400,1100,0\)界/);

  const reparsed = parseLyric(out.content);
  assert.equal(reparsed.source.format, 'yrc');
  assert.equal(reparsed.source.wordByWord, true);
  assert.equal(reparsed.lines[0].text, '你好世界');
  assert.deepEqual(reparsed.lines[0].words.map((w) => w.start), [10.2, 10.8, 11.5, 12.4]);
  assert.deepEqual(reparsed.lines[0].words.map((w) => w.end), [10.8, 11.5, 12.4, 13.5]);
});

test('exportLyric: 原始 JSON 导出无损保留完整结构并支持重新导入', () => {
  const out = exportLyric(SAMPLE_DOC, 'json', META);
  assert.equal(out.ext, '.json');
  const parsed = JSON.parse(out.content);
  assert.equal(parsed.schema, SCHEMA);
  assert.equal(parsed.meta.title, '测试曲');
  assert.equal(parsed.lines[0].translation, 'Hello world');

  const reimported = normalizeManualDoc(out.content);
  assert.equal(reimported.source.wordSync, 'manual');
  assert.equal(reimported.source.wordByWord, true);
  assert.equal(reimported.lines[0].translation, 'Hello world');
});

test('exportLyric: 非法格式或空歌词抛出中文错误', () => {
  assert.throws(() => exportLyric(SAMPLE_DOC, 'srt'), /不支持的导出格式/);
  assert.throws(() => exportLyric({ schema: SCHEMA, lines: [] }, 'lrc'), /没有可导出的歌词内容/);
  assert.throws(() => serializeLrc(null), /没有可导出的歌词内容/);
  assert.throws(() => serializeYrc({ lines: [] }), /没有可导出的歌词内容/);
  assert.throws(() => serializeJson({ lines: [] }), /没有可导出的歌词内容/);
});

test('normalizeManualDoc: 支持外部 .yrc / 增强 .lrc / 明文 .krc 导入并强标 manual + wordByWord=true', () => {
  const yrcDoc = normalizeManualDoc('[1000,2000](1000,500,0)你(1500,500,0)好');
  assert.equal(yrcDoc.source.wordSync, 'manual');
  assert.equal(yrcDoc.source.wordByWord, true);
  assert.equal(yrcDoc.source.manualFormat, 'yrc');
  assert.equal(yrcDoc.lines[0].text, '你好');

  const elrcDoc = normalizeManualDoc('[00:01.00]<00:01.00>风<00:01.40>起');
  assert.equal(elrcDoc.source.wordSync, 'manual');
  assert.equal(elrcDoc.source.wordByWord, true);
  assert.equal(elrcDoc.source.manualFormat, 'elrc');

  const krcDoc = normalizeManualDoc('[1000,2000]<0,500,0>今<500,500,0>天');
  assert.equal(krcDoc.source.wordSync, 'manual');
  assert.equal(krcDoc.source.wordByWord, true);
  assert.equal(krcDoc.source.manualFormat, 'krc');
  assert.equal(krcDoc.lines[0].text, '今天');
  assert.equal(krcDoc.lines[0].words[1].start, 1.5);
});

test('normalizeManualDoc: 严格拒绝非单调时间与 line.text !== words.join', () => {
  // 行时间倒退
  assert.throws(() => normalizeManualDoc({
    schema: SCHEMA,
    offsetMs: 0,
    lines: [
      { text: '甲', start: 5, end: 6, words: [{ text: '甲', start: 5, end: 6 }] },
      { text: '乙', start: 4, end: 5, words: [{ text: '乙', start: 4, end: 5 }] },
    ],
  }), /单调递增/);

  // 字时间倒退
  assert.throws(() => normalizeManualDoc({
    schema: SCHEMA,
    offsetMs: 0,
    lines: [
      {
        text: '甲乙',
        start: 1,
        end: 3,
        words: [
          { text: '甲', start: 2.0, end: 2.5 },
          { text: '乙', start: 1.5, end: 2.8 },
        ],
      },
    ],
  }), /单调递增/);

  // 字早于行起点
  assert.throws(() => normalizeManualDoc({
    schema: SCHEMA,
    offsetMs: 0,
    lines: [
      { text: '甲', start: 2, end: 3, words: [{ text: '甲', start: 1.5, end: 2.5 }] },
    ],
  }), /早于行起点/);

  // line.text !== words.map(w => w.text).join('')
  assert.throws(() => normalizeManualDoc({
    schema: SCHEMA,
    offsetMs: 0,
    lines: [
      { text: '你好吗', start: 1, end: 3, words: [{ text: '你', start: 1, end: 2 }, { text: '好', start: 2, end: 3 }] },
    ],
  }), /不一致/);
});

test('normalizeTitleKey: 与 C# SongKey.TitleKey 对齐去括号与标点', () => {
  assert.equal(normalizeTitleKey('海阔天空 (Live版)'), '海阔天空');
  assert.equal(normalizeTitleKey('Love Story 【Remastered】'), 'lovestory');
});
