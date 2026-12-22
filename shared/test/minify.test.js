import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minifyCode, minifiedName } from '../src/minify.js';

test('minifyCode: CSS and JS, options, errors and file names', async () => {
  const css = await minifyCode('css', '/*! license */\n.a {  color : #ff0000 ; }\n/* note */\n.b { color: red }');
  assert.equal(css.code, '/*! license */\n.a{color:red}.b{color:red}');
  assert.ok(css.stats.after < css.stats.before && css.stats.savedPct > 0);
  assert.equal((await minifyCode('css', '/*! license */ .a{color:red}', { comments: false })).code, '.a{color:red}');

  const js = await minifyCode('js', 'function add(first, second) { console.log(first); return first + second; }\nwindow.add = add;', { dropConsole: true });
  assert.ok(!js.code.includes('console'));
  assert.ok(!js.code.includes('first'));
  const named = await minifyCode('js', 'class Widget { run() { return 1 } }\nexport default Widget;', { keepNames: true });
  assert.ok(named.code.includes('Widget'));
  assert.ok(named.warnings.some((w) => /module/.test(w)));

  await assert.rejects(minifyCode('js', 'function ( {'), /line 1/);
  await assert.rejects(minifyCode('css', '   '), /no code/);
  await assert.rejects(minifyCode('html', 'x'), /css or js/);

  assert.equal(minifiedName('https://x.com/a/style.css?ver=1', 'css'), 'style.min.css');
  assert.equal(minifiedName('https://x.com/app.min.js', 'js'), 'app.min.js');
  assert.equal(minifiedName('https://x.com/loader', 'js'), 'loader.min.js');
});
