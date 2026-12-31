import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { renderSafeMarkdown, sanitizeUrl } from '../shared/markdown.js';

describe('Safe Markdown Renderer (XSS prevention & formatting)', () => {
  it('renders Persian markdown formatting cleanly', () => {
    const input = [
      '## عنوان اصلی',
      'این یک **متن پررنگ** و *مورب* با `inline()` است.',
      '- مورد اول',
      '- مورد دوم',
      '',
      '```js',
      'const x = "سلام <script>";',
      '```',
      '',
      '[مستندات](https://example.com/docs)',
    ].join('\n');

    const html = renderSafeMarkdown(input);
    assert.match(html, /<h2 dir="auto">عنوان اصلی<\/h2>/);
    assert.match(html, /<strong>متن پررنگ<\/strong>/);
    assert.match(html, /<em>مورب<\/em>/);
    assert.match(html, /<code class="inline-code" dir="ltr">inline\(\)<\/code>/);
    assert.match(html, /<ul><li dir="auto">مورد اول<\/li><li dir="auto">مورد دوم<\/li><\/ul>/);
    assert.match(html, /<div class="code-block" dir="ltr">/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(
      html,
      /<a href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer nofollow">مستندات<\/a>/
    );
  });

  it('neutralizes raw HTML and XSS script/event-handler payloads', () => {
    const payloads = [
      '<script>alert("xss")</script>',
      '<img src=x onerror="alert(1)">',
      '<svg/onload=alert(1)>',
      '<iframe src="https://evil.test"></iframe>',
      '"><body onload=alert(1)>',
    ];

    for (const payload of payloads) {
      const html = renderSafeMarkdown(payload);
      assert.doesNotMatch(html, /<script/i);
      assert.doesNotMatch(html, /<img/i);
      assert.doesNotMatch(html, /<svg/i);
      assert.doesNotMatch(html, /<iframe/i);
      assert.doesNotMatch(html, /<body/i);
      assert.doesNotMatch(html, /<[^>]*\bon[a-z]+\s*=/i);
    }
  });

  it('blocks javascript:, vbscript:, data:, and obfuscated URL protocols', () => {
    assert.equal(sanitizeUrl('https://adaptionlabs.ai/docs'), 'https://adaptionlabs.ai/docs');
    assert.equal(sanitizeUrl('mailto:test@example.com'), 'mailto:test@example.com');
    assert.equal(sanitizeUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeUrl('JAVASCRIPT:alert(1)'), null);
    assert.equal(sanitizeUrl('java\tscript:alert(1)'), null);
    assert.equal(sanitizeUrl('vbscript:msgbox(1)'), null);
    assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeUrl('&#x6a;avascript:alert(1)'), null);

    const rendered = renderSafeMarkdown(
      '[کلیک کن](javascript:alert(1)) و [دیتا](data:text/html,evil) و [امن](https://example.org)'
    );
    assert.doesNotMatch(rendered, /href="javascript:/i);
    assert.doesNotMatch(rendered, /href="data:/i);
    assert.match(rendered, /کلیک کن/);
    assert.match(rendered, /href="https:\/\/example\.org\/"/);
  });

  it('renders markdown tables safely', () => {
    const md = ['| نام | امتیاز |', '| --- | --- |', '| علی | **۱۰** |'].join('\n');
    const html = renderSafeMarkdown(md);
    assert.match(html, /<table><thead><tr><th dir="auto">نام<\/th><th dir="auto">امتیاز<\/th><\/tr><\/thead>/);
    assert.match(html, /<td>|<td dir="auto"><strong>۱۰<\/strong><\/td>/);
  });

  it('renders task lists, safe LaTeX math, and artifact preview buttons without XSS', () => {
    const md = [
      '- [x] کار اول',
      '- [ ] کار دوم',
      'فرمول $E = mc^2$ و قیمت $100 تومان',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '```html',
      '<h1>Hello</h1>',
      '```',
    ].join('\n');

    const html = renderSafeMarkdown(md);
    assert.match(html, /class="task-list"/);
    assert.match(html, /type="checkbox" disabled checked/);
    assert.match(html, /<span class="math-inline" dir="ltr">E = mc\^2<\/span>/);
    assert.match(html, /<div class="math-block" dir="ltr">a\^2 \+ b\^2 = c\^2<\/div>/);
    assert.match(html, /data-artifact-kind="mermaid"/);
    assert.match(html, /data-artifact-kind="html"/);
    assert.match(html, /class="preview-artifact-btn"/);

    const xssMath = renderSafeMarkdown('$<script>alert(1)</script>$');
    assert.doesNotMatch(xssMath, /<script/i);
  });
});
