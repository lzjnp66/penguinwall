import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOK_SOURCE_SCHEMA,
  convertLegadoBatch,
  convertLegadoReplaceRules,
  convertLegadoSource,
} from '../legado-convert.mjs';

test('Legado 文字与漫画书源自动转换、allowedHosts 预填与复杂规则标记', () => {
  const legadoText = {
    bookSourceName: '测试小说站',
    bookSourceGroup: '精选',
    bookSourceType: 0,
    bookSourceUrl: 'https://www.novel-demo.com#备注',
    header: '{"Referer":"https://cdn-ref.novel-demo.com/"}',
    exploreUrl: '玄幻::https://www.novel-demo.com/xuanhuan/{{page}}.html\n都市::https://www.novel-demo.com/dushi/{{page}}.html',
    searchUrl: '/search?q={{key}}&p={{page}}',
    ruleSearch: {
      bookList: '.book-item',
      name: 'tag.h3@text',
      author: '.author@text',
      coverUrl: 'img@src',
      bookUrl: 'a@href',
    },
    ruleBookInfo: {
      intro: '#intro@text',
      tocUrl: '.toc-btn@href',
    },
    ruleToc: {
      chapterList: '.chapters a',
      chapterName: '@text',
      chapterUrl: '@href',
      nextTocUrl: '.next@href',
    },
    ruleContent: {
      content: '#content@html##<br\\s*/?>##\\n',
      nextContentUrl: '.next-p@href',
    },
  };

  const conv = convertLegadoSource(legadoText);
  assert.equal(conv.ok, true);
  assert.equal(conv.status, 'converted');
  assert.equal(conv.source.schema, BOOK_SOURCE_SCHEMA);
  assert.equal(conv.source.type, 'text');
  assert.equal(conv.source.baseUrl, 'https://www.novel-demo.com');
  assert.ok(conv.allowedHosts.includes('www.novel-demo.com'));
  assert.ok(conv.allowedHosts.includes('cdn-ref.novel-demo.com'));
  assert.equal(conv.source.search.url, '{{baseUrl}}/search?q={{key}}&p={{page}}');
  assert.equal(conv.source.search.list, '@css:.book-item');
  assert.equal(conv.source.search.name, '@css:h3@text');
  assert.equal(conv.source.toc.name, '@text');
  assert.equal(conv.source.content.text, '@css:#content@html##<br\\s*/?>##\\n');
  assert.equal(conv.needsRewrite.length, 0);

  // 含不可直转规则（@XPath / java.* / @put）与漫画源、音频源
  const complexAndComicAndAudio = [
    {
      bookSourceName: '复杂规则源',
      bookSourceType: 0,
      bookSourceUrl: 'https://complex.example.com',
      searchUrl: '/s?k={{key}}',
      ruleSearch: {
        bookList: '@XPath://div[@class="item"]',
        name: '<js>java.ajax("https://x.com")</js>',
        bookUrl: '@put:{id:"1"}',
      },
      ruleToc: { chapterList: '.c a', chapterName: '@text', chapterUrl: '@href' },
      ruleContent: { content: '#c@text' },
    },
    {
      bookSourceName: '漫画测试源',
      bookSourceType: 2,
      bookSourceUrl: 'https://comic.example.com',
      searchUrl: '/s?k={{key}}',
      ruleSearch: { bookList: '.item', name: '.t@text', bookUrl: 'a@href' },
      ruleToc: { chapterList: '.ep a', chapterName: '@text', chapterUrl: '@href' },
      ruleContent: { content: '.pages img@src' },
    },
    {
      bookSourceName: '有声源',
      bookSourceType: 1,
      bookSourceUrl: 'https://audio.example.com',
    },
  ];

  const batch = convertLegadoBatch(complexAndComicAndAudio);
  assert.equal(batch.total, 3);
  assert.equal(batch.convertedCount, 1);
  assert.equal(batch.needsRewriteCount, 1);
  assert.equal(batch.unsupportedCount, 1);
  assert.ok(batch.summary.includes('共 3 条｜自动转换 1 条｜含需改写规则 1 条'));
  assert.equal(batch.items[0].needsRewrite.length, 3);
  assert.equal(batch.items[1].source.type, 'comic');
  assert.equal(batch.items[1].source.content.images, '@css:.pages img@src');
  assert.equal(batch.items[1].source.content.text, null);
  assert.equal(batch.items[2].status, 'unsupported');
});

test('Legado replaceRule JSON 批量转换', () => {
  const rules = convertLegadoReplaceRules([
    { id: 101, name: '去广告', pattern: '请记住本站.*', replacement: '', isRegex: true, isEnabled: true },
    { id: 102, name: '纯文本替换', pattern: '【广告】', replacement: '', isRegex: false, isEnabled: false },
  ]);
  assert.equal(rules.length, 2);
  assert.equal(rules[0].isRegex, true);
  assert.equal(rules[0].enabled, true);
  assert.equal(rules[1].isRegex, false);
  assert.equal(rules[1].enabled, false);
});
