import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { normalizeMathDelimiters } from '../src/utils/normalizeMathDelimiters.mjs';

function render(content) {
  return renderToStaticMarkup(React.createElement(ReactMarkdown, {
    skipHtml: true,
    remarkPlugins: [remarkGfm, remarkMath],
    rehypePlugins: [[rehypeKatex, { strict: false, throwOnError: false, trust: false }]],
  }, normalizeMathDelimiters(content)));
}

test('renders GFM tables with alignment and math inside a cell', () => {
  const html = render('| 项目 | 数值 |\n| --- | ---: |\n| 积分 | $x^2$ |');
  assert.match(html, /<table>/);
  assert.match(html, /<th style="text-align:right">/);
  assert.match(html, /class="katex"/);
});

test('supports dollar and TeX math delimiters, including display matrices', () => {
  for (const source of [String.raw`行内 $x^2$`, String.raw`行内 \(x^2\)`]) {
    assert.match(render(source), /class="katex"/);
  }
  for (const source of ['$$\nx^2\n$$', String.raw`\[\begin{pmatrix}1 & 2 \\ 3 & 4\end{pmatrix}\]`]) {
    assert.match(render(source), /class="katex-display"/);
  }
});

test('preserves literal delimiters in code and escaped backslashes', () => {
  for (const source of [
    '`\\(x\\)`', '``\\[x\\]``',
    '```tex\n\\[x\\]\n```', '~~~tex\n\\(x\\)\n~~~',
    '```tex\n\\(x\\)', '    \\(x\\)\n',
    String.raw`\\(x\\)`,
  ]) assert.equal(normalizeMathDelimiters(source), source);
});

test('streamed partial formulas and invalid LaTeX do not crash rendering', () => {
  const source = String.raw`答案：\[\frac{1}{2}\]`;
  for (let i = 0; i <= source.length; i++) assert.doesNotThrow(() => render(source.slice(0, i)));
  assert.equal(normalizeMathDelimiters(String.raw`\[\frac{1}`), String.raw`\[\frac{1}`);
  assert.doesNotThrow(() => render(String.raw`$\unknowncommand{x}$`));
  assert.match(render(source), /class="katex-display"/);
});

test('keeps raw HTML and untrusted math links inactive', () => {
  const html = render('<script>alert(1)</script>\n\n' + String.raw`$\href{javascript:alert(1)}{click}$`);
  assert.doesNotMatch(html, /<script|href="javascript:/);
});
