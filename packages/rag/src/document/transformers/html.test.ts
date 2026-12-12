import { describe, expect, it } from 'vitest';
import { MDocument } from '../document';

const chunkBoth = async (html: string) => ({
  headers: (await MDocument.fromHTML(html).chunk({ strategy: 'html', headers: [['h1', 'Header 1']] })).map(c => c.text),
  sections: (await MDocument.fromHTML(html).chunk({ strategy: 'html', sections: [['h1', 'Header 1']] })).map(
    c => c.text,
  ),
});

describe('HTML transformers text extraction', () => {
  it.each([
    ['<h1>Intro</h1><p>Hello <b>world</b></p><ul><li>One</li><li>Two</li></ul>', 'Hello world One Two'],
    ['<h1>Intro</h1><p>Plain paragraph</p>', 'Plain paragraph'],
    ['<h1>Intro</h1><div><div><p>x</p></div></div>', 'x'],
    ['<h1>Intro</h1><p>Hel<b>lo</b></p>', 'Hello'],
    ['<h1>Intro</h1><fieldset><legend>Name</legend>Bob</fieldset>', 'Name Bob'],
    [
      '<h1>Intro</h1><div><details><summary>First</summary></details><details><summary>Second</summary></details></div>',
      'First Second',
    ],
  ])('extracts each piece of text once: %s', async (html, expected) => {
    const { headers, sections } = await chunkBoth(html);
    expect(headers).toEqual([expected]);
    expect(sections).toEqual([expected]);
  });
});

const headings: [string, string][] = [
  ['h1', 'title'],
  ['h2', 'section'],
];

// A heading's content can extend beyond its parent or end inside a later sibling (#32835).
describe.each(['headers', 'sections'] as const)('HTML %s in document order', mode => {
  const options = mode === 'headers' ? { headers: headings } : { sections: headings };

  async function chunk(html: string, metadata?: Record<string, string>) {
    const chunks = await MDocument.fromHTML(html, metadata).chunk({ strategy: 'html', ...options });
    return chunks.map(({ text, metadata }) => ({ text, metadata }));
  }

  it('keeps sibling headings and their paragraphs separate', async () => {
    expect(await chunk('<h1>Guide</h1><p>alpha</p><h2>Setup</h2><p>bravo</p>')).toEqual([
      { text: 'alpha', metadata: { title: 'Guide', xpath: '/h1[1]' } },
      { text: 'bravo', metadata: { section: 'Setup', xpath: '/h2[1]' } },
    ]);
  });

  it('keeps the article body under its wrapped heading', async () => {
    const html = '<article><header><h1>Guide</h1></header><p>alpha</p><h2>Setup</h2><p>bravo</p></article>';
    expect(await chunk(html)).toEqual([
      { text: 'alpha', metadata: { title: 'Guide', xpath: '/article[1]/header[1]/h1[1]' } },
      { text: 'bravo', metadata: { section: 'Setup', xpath: '/article[1]/h2[1]' } },
    ]);
  });

  it('keeps inline words intact and separates blocks in a sibling container', async () => {
    const html = '<div class="title"><h1>Guide</h1></div><div class="content"><p>al<b>pha</b></p><p>bravo</p></div>';
    expect(await chunk(html)).toEqual([{ text: 'alpha bravo', metadata: { title: 'Guide', xpath: '/div[1]/h1[1]' } }]);
  });

  it('keeps content in a sibling section until the next heading', async () => {
    const html = '<section><h2>Setup</h2></section><section><p>alpha</p></section><h2>Usage</h2><p>bravo</p>';
    expect(await chunk(html)).toEqual([
      { text: 'alpha', metadata: { section: 'Setup', xpath: '/section[1]/h2[1]' } },
      { text: 'bravo', metadata: { section: 'Usage', xpath: '/h2[1]' } },
    ]);
  });

  it('preserves introductory text with only the source metadata', async () => {
    const html = `<!DOCTYPE html><html><head><title>Page</title></head>
      <body><p>alpha</p><script>hidden()</script><h1>Guide</h1><style>p { color: red }</style><p>bravo</p></body></html>`;
    expect(await chunk(html, { source: 'guide.html' })).toEqual([
      { text: 'alpha', metadata: { source: 'guide.html' } },
      { text: 'bravo', metadata: { source: 'guide.html', title: 'Guide', xpath: '/html[1]/body[1]/h1[1]' } },
    ]);
  });

  it('does not create a chunk for the document declaration when the body tag is omitted', async () => {
    const html = '<!DOCTYPE html><html><head><title>Page</title></head><h1>Guide</h1><p>alpha</p></html>';
    expect(await chunk(html)).toEqual([{ text: 'alpha', metadata: { title: 'Guide', xpath: '/html[1]/h1[1]' } }]);
  });

  it('keeps introductory text containing an escaped declaration without a body tag', async () => {
    const html = '\n<!doctype html><html><p>&lt;!DOCTYPE html&gt; is optional</p><h1>Guide</h1><p>alpha</p></html>';
    expect(await chunk(html)).toEqual([
      { text: '<!DOCTYPE html> is optional', metadata: {} },
      { text: 'alpha', metadata: { title: 'Guide', xpath: '/html[1]/h1[1]' } },
    ]);
  });

  it('assigns text only once across nested headings and after their containers close', async () => {
    const html = '<h1>Guide</h1><section>alpha<h2>Setup</h2><p>bravo</p></section>charlie<h1>Usage</h1>delta';
    expect(await chunk(html)).toEqual([
      { text: 'alpha', metadata: { title: 'Guide', xpath: '/h1[1]' } },
      { text: 'bravo charlie', metadata: { section: 'Setup', xpath: '/section[1]/h2[1]' } },
      { text: 'delta', metadata: { title: 'Usage', xpath: '/h1[2]' } },
    ]);
  });

  it('returns no chunks when no configured heading matches', async () => {
    expect(await chunk('<h3>Other</h3><p>alpha</p>')).toEqual([]);
  });
});

it('aggregates repeated headers unless returnEachLine is set', async () => {
  const html = '<h1>Guide</h1><p>alpha</p><h1>Guide</h1><p>bravo</p>';
  const options = { strategy: 'html', headers: headings } as const;
  const merged = await MDocument.fromHTML(html).chunk(options);
  expect(merged.map(c => c.text)).toEqual(['alpha  \nbravo']);

  const separate = await MDocument.fromHTML(html).chunk({ ...options, returnEachLine: true });
  expect(separate.map(c => [c.text, c.metadata?.xpath])).toEqual([
    ['alpha', '/h1[1]'],
    ['bravo', '/h1[2]'],
  ]);
});
