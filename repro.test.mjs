import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MDocument } from '@mastra/rag';

const cases = [
  ['table before a blank line', ['| Tier | Price |', '| --- | --- |', '| Pro | $20 |', '', 'Billed monthly.']],
  ['fenced code', ['~~~js', 'const price = 20;', '~~~']],
  ['pipe in prose', ['Choose A | B', 'Then confirm.']],
];

for (const [name, lines] of cases) {
  test(name, async () => {
    const doc = MDocument.fromMarkdown(['# Pricing', ...lines].join('\n'));
    const chunks = await doc.chunk({
      strategy: 'markdown',
      headers: [['#', 'section']],
      returnEachLine: true,
      stripHeaders: true,
    });

    assert.deepEqual(chunks.map(chunk => chunk.text), lines.filter(Boolean));
    for (const chunk of chunks) assert.equal(chunk.metadata.section, 'Pricing');
  });
}
