import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('阶段 B：根目录无一次性交接单/bug报告，docs 无超大旧归档', () => {
  const rootEntries = fs.readdirSync(ROOT);
  const leftoverRoot = rootEntries.filter((name) =>
    /^(交接单|bug-报告).*\.md$/i.test(name)
  );
  assert.deepEqual(leftoverRoot, [], 'root should not contain obsolete handoff/bug reports');

  for (const archived of [
    'docs/upgrade-plan-v3-archived.md',
    'docs/plan-v3-archived.md',
    'docs/M25-plan.md',
  ]) {
    assert.equal(
      fs.existsSync(path.join(ROOT, archived)),
      false,
      archived + ' should be removed from working tree'
    );
  }
});

test('阶段 B：4 份核心活文档内容对齐最新基线且无坏链接', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const manual = fs.readFileSync(path.join(ROOT, '使用说明.md'), 'utf8');
  const plan = fs.readFileSync(path.join(ROOT, 'docs/upgrade-plan.md'), 'utf8');
  const docsMap = fs.readFileSync(path.join(ROOT, 'docs/README.md'), 'utf8');

  assert.ok(!/gitee\.com/i.test(readme), 'README.md must not reference deprecated Gitee link');
  assert.ok(readme.includes('FFmpeg / FFprobe'), 'README.md must clarify optional FFmpeg/FFprobe');

  assert.ok(manual.includes('AI 工作台'), '使用说明.md must cover AI 工作台');
  assert.ok(manual.includes('在线导入'), '使用说明.md must cover online LX source import');
  assert.ok(manual.includes('拖放'), '使用说明.md must cover drag-and-drop import');

  assert.ok(plan.includes('v4.2'), 'docs/upgrade-plan.md must be updated to v4.2');
  assert.ok(!plan.includes('](upgrade-plan-v3-archived.md)'), 'docs/upgrade-plan.md must not link to deleted local archive');
  assert.ok(!plan.includes('](plan-v3-archived.md)'), 'docs/upgrade-plan.md must not link to deleted local archive');

  assert.ok(docsMap.includes('upgrade-plan.md') && docsMap.includes('使用说明.md'));
});

test('阶段 B：build.cmd 同步使用说明且 pack.py 收紧打包边界', () => {
  const buildCmd = fs.readFileSync(path.join(ROOT, 'build.cmd'), 'utf8');
  assert.ok(buildCmd.includes('%ROOT%使用说明.md') && buildCmd.includes('%DEPLOY%\\使用说明.md'));

  const packPath = path.resolve(ROOT, '../pack.py');
  if (fs.existsSync(packPath)) {
    const packPy = fs.readFileSync(packPath, 'utf8');
    assert.ok(packPy.includes("'core/test/'") && packPy.includes("subdirs.remove('test')"), 'pack.py must exclude core/test/');
    assert.ok(packPy.includes('doc_files = [') && packPy.includes('docs/wallpaper-guide.md'), 'pack.py must whitelist user docs');
    assert.ok(packPy.includes("'ui'") && packPy.includes('os.walk(base)'), 'pack.py must recursively walk ui/');
  }
});
