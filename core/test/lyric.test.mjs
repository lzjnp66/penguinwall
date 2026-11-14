/* Lyric parsing: one document shape out of four dialects.
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyric, mergeTranslation, detectFormat, SCHEMA } from '../lyric.mjs';

function invariants(doc, label) {
  assert.equal(doc.schema, SCHEMA, label + ': schema');
  for (const line of doc.lines) {
    assert.ok(line.end > line.start, label + ': line end after start (' + line.text + ')');
    assert.ok(line.words.length > 0, label + ': every line has a word timeline');
    for (const word of line.words) {
      assert.ok(word.start >= line.start - 1e-6, label + ': word inside line (' + word.text + ')');
      assert.ok(word.end > word.start, label + ': word end after start (' + word.text + ')');
    }
    assert.equal(typeof line.translation, 'string', label + ': translation is a string');
  }
  // The page reads these as numbers; a string sneaking in would silently break the clock.
  JSON.stringify(doc);
  return doc;
}

const LRC = [
  '[ti:夜色]',
  '[ar:企鹅]',
  '[offset:+200]',
  '[00:01.00]第一句',
  '[00:03.50][00:07.00]重复的一句',
  '[00:05.00]',
  '[00:09.00]最后一句',
].join('\n');

test('lrc: metadata, offset, multiple stamps, empty line dropped', () => {
  assert.equal(detectFormat(LRC), 'lrc');
  const doc = invariants(parseLyric(LRC, { providerId: 'test' }), 'lrc');
  assert.equal(doc.offsetMs, 200);
  assert.equal(doc.lines.length, 4);
  assert.deepEqual(doc.lines.map((line) => line.text),
    ['第一句', '重复的一句', '重复的一句', '最后一句']);
  assert.deepEqual(doc.lines.map((line) => line.start), [1, 3.5, 7, 9]);
  assert.equal(doc.lines[0].words.length, 3);            // 第一句 = three characters
  assert.equal(doc.source.wordByWord, false);
  assert.equal(doc.lines[0].end, 3.5);                    // the next line starts here
  assert.equal(doc.lines[3].end, 12);                     // last line: a default three seconds
});

test('lrc: centiseconds and milliseconds both mean the same instant', () => {
  const doc = invariants(parseLyric('[00:12.5]a\n[00:12.500]b\n[0:12.50]c', {}), 'stamp');
  assert.deepEqual(doc.lines.map((line) => line.start), [12.5, 12.5, 12.5]);
});

test('enhanced lrc: <mm:ss.xx> word tags become the word timeline', () => {
  const text = '[00:10.00]<00:10.00>你<00:10.40>好<00:11.00>世界\n[00:14.00]<00:14.00>再<00:14.50>见';
  const doc = invariants(parseLyric(text, {}), 'elrc');
  assert.equal(doc.source.wordByWord, true);
  assert.equal(doc.lines[0].text, '你好世界');
  assert.deepEqual(doc.lines[0].words.map((word) => word.start), [10, 10.4, 11]);
  assert.deepEqual(doc.lines[0].words.map((word) => word.end), [10.4, 11, 14]);
  assert.equal(doc.lines[1].words[1].end, 17);            // last line: three-second default span
});

test('vtt: header, NOTE, cue settings, tags and entities', () => {
  const text = [
    'WEBVTT',
    '',
    'NOTE 这一块不是字幕',
    '',
    'cue-1',
    '00:00:02.000 --> 00:00:05.000 align:center',
    '第一行 &amp; 半句 <i>斜体</i>',
    '',
    '00:00:06.500 --> 00:00:08.000',
    '第二行',
  ].join('\n');
  assert.equal(detectFormat(text), 'vtt');
  const doc = invariants(parseLyric(text, {}), 'vtt');
  assert.equal(doc.lines.length, 2);
  assert.equal(doc.lines[0].text, '第一行 & 半句 斜体');
  assert.equal(doc.lines[0].start, 2);
  assert.equal(doc.lines[0].end, 5);
  assert.equal(doc.lines[1].start, 6.5);
  assert.equal(doc.source.wordByWord, false);
});

test('vtt: inline timestamps count as word timings', () => {
  const text = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<00:00:01.000>你<00:00:02.000>好';
  const doc = invariants(parseLyric(text, {}), 'vtt-inline');
  assert.equal(doc.source.wordByWord, true);
  assert.deepEqual(doc.lines[0].words.map((word) => word.start), [1, 2]);
});

test('yrc: line stamps relative to the line start', () => {
  const text = '[ti:测试]\n[1000,2000](0,400,0)你(400,400,0)好(800,1200,0)\n[4000,1500](0,500,0)再(500,500,0)见';
  assert.equal(detectFormat(text), 'yrc');
  const doc = invariants(parseLyric(text, {}), 'yrc');
  assert.equal(doc.lines.length, 2);
  assert.equal(doc.lines[0].start, 1);
  assert.equal(doc.lines[0].end, 3);
  assert.equal(doc.lines[0].text, '你好');
  assert.deepEqual(doc.lines[0].words.map((word) => word.start), [1, 1.4]);
  assert.equal(doc.source.wordByWord, true);
});

test('yrc: absolute word stamps are not shifted twice', () => {
  const doc = invariants(parseLyric('[1000,2000](1000,400,0)你(1400,400,0)好', {}), 'yrc-abs');
  assert.deepEqual(doc.lines[0].words.map((word) => word.start), [1, 1.4]);
});

test('translation: matched by time, then by order when the clock is unusable', () => {
  const doc = parseLyric(LRC, {});
  const byTime = mergeTranslation(doc, '[00:01.00]line one\n[00:09.00]line last');
  assert.equal(byTime, 2);
  assert.equal(doc.lines[0].translation, 'line one');
  assert.equal(doc.lines[3].translation, 'line last');

  const two = parseLyric('[00:01.00]甲\n[00:02.00]乙', {});
  const byOrder = mergeTranslation(two, 'one\ntwo');
  assert.equal(byOrder, 2);
  assert.deepEqual(two.lines.map((line) => line.translation), ['one', 'two']);
});

test('empty and junk input produce an empty document, never a throw', () => {
  for (const input of ['', '   ', 'not a lyric at all\nwith [no] stamps', null, undefined]) {
    const doc = parseLyric(input, {});
    assert.equal(doc.lines.length, 0);
    assert.equal(doc.offsetMs, 0);
  }
});
