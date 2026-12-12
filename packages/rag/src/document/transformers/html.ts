import type { HTMLElement } from 'node-html-better-parser';
import { NodeType, parse } from 'node-html-better-parser';
import { Document } from '../schema';
import type { HTMLChunkOptions } from '../types';

import { RecursiveCharacterTransformer } from './character';

interface ElementType {
  xpath?: string;
  content: string;
  metadata: Record<string, string>;
}

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'br',
  'caption',
  'center',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'legend',
  'li',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'search',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);

function splitHtmlByHeaders(
  text: string,
  headerMapping: Record<string, string>,
  mode: 'headers' | 'sections',
): ElementType[] {
  // The parser treats a doctype as text. Remove it before entities in visible text are decoded.
  const root = parse(text.replace(/^\s*<!doctype\s+html\b[^>]*>/i, ''));
  const headers = new Set(root.querySelectorAll(Object.keys(headerMapping).join(',')));
  if (!headers.size) return [];

  const elements: ElementType[] = [];
  let current: ElementType = { content: '', metadata: {} };

  function flush() {
    current.content = current.content.replace(/\s+/g, ' ').trim();
    // Keep empty headings, but don't create a chunk for whitespace before the first one.
    if (current.xpath || current.content) elements.push(current);
  }

  // The active heading survives the end of its container. Count siblings locally
  // so each heading gets its XPath without scanning its ancestors' children again.
  function visit(parent: HTMLElement, parentPath: string) {
    const indices = new Map<string, number>();
    for (const node of parent.childNodes) {
      if (node.nodeType === NodeType.TEXT_NODE) {
        current.content += node.text;
        continue;
      }
      if (node.nodeType !== NodeType.ELEMENT_NODE) continue;

      const tag = node.tagName.toLowerCase();
      if (tag === 'head' || tag === 'script' || tag === 'style') continue;

      const index = (indices.get(tag) ?? 0) + 1;
      indices.set(tag, index);
      const xpath = `${parentPath}/${tag}[${index}]`;
      if (headers.has(node)) {
        flush();
        current = {
          content: '',
          metadata: { [headerMapping[tag]!]: mode === 'sections' ? node.text.trim() : node.text },
          xpath,
        };
        continue;
      }

      const block = BLOCK_TAGS.has(tag);
      if (block) current.content += ' ';
      visit(node, xpath);
      if (block) current.content += ' ';
    }
  }

  visit(root, '');
  if (current.xpath) flush();
  return elements;
}

function toDocument({ content, metadata, xpath }: ElementType): Document {
  return new Document({ text: content, metadata: xpath ? { ...metadata, xpath } : metadata });
}

export class HTMLHeaderTransformer {
  private headersToSplitOn: [string, string][];
  private returnEachElement: boolean;

  constructor(options: HTMLChunkOptions & { headers: [string, string][] }) {
    this.returnEachElement = options.returnEachLine ?? false;
    this.headersToSplitOn = [...options.headers].sort();
  }

  splitText({ text }: { text: string }): Document[] {
    const elements = splitHtmlByHeaders(text, Object.fromEntries(this.headersToSplitOn), 'headers');
    return this.returnEachElement ? elements.map(toDocument) : this.aggregateElementsToChunks(elements);
  }

  private aggregateElementsToChunks(elements: ElementType[]): Document[] {
    const aggregatedChunks: ElementType[] = [];

    for (const element of elements) {
      if (
        aggregatedChunks.length > 0 &&
        JSON.stringify(aggregatedChunks[aggregatedChunks.length - 1]!.metadata) === JSON.stringify(element.metadata)
      ) {
        // If the last element has the same metadata, append content
        aggregatedChunks[aggregatedChunks.length - 1]!.content += '  \n' + element.content;
      } else {
        // Otherwise, add as new element
        aggregatedChunks.push({ ...element });
      }
    }

    return aggregatedChunks.map(toDocument);
  }

  createDocuments(texts: string[], metadatas?: Record<string, any>[]): Document[] {
    const _metadatas = metadatas || Array(texts.length).fill({});
    const documents: Document[] = [];

    for (let i = 0; i < texts.length; i++) {
      const chunks = this.splitText({ text: texts[i]! });
      for (const chunk of chunks) {
        const metadata = { ...(_metadatas[i] || {}) };
        const chunkMetadata = chunk.metadata;

        if (chunkMetadata) {
          for (const [key, value] of Object.entries(chunkMetadata || {})) {
            if (value === '#TITLE#') {
              chunkMetadata[key] = metadata['Title'];
            }
          }
        }

        documents.push(
          new Document({
            text: chunk.text!,
            metadata: { ...metadata, ...chunkMetadata },
          }),
        );
      }
    }

    return documents;
  }

  transformDocuments(documents: Document[]): Document[] {
    const texts: string[] = [];
    const metadatas: Record<string, any>[] = [];

    for (const doc of documents) {
      texts.push(doc.text);
      metadatas.push(doc.metadata);
    }

    return this.createDocuments(texts, metadatas);
  }
}

export class HTMLSectionTransformer {
  private headersToSplitOn: Record<string, string>;
  private textSplitter: RecursiveCharacterTransformer;

  constructor(options: HTMLChunkOptions & { sections: [string, string][] }) {
    this.headersToSplitOn = Object.fromEntries(options.sections.map(([tag, name]) => [tag.toLowerCase(), name]));
    this.textSplitter = new RecursiveCharacterTransformer(options);
  }

  splitText(text: string): Document[] {
    return splitHtmlByHeaders(text, this.headersToSplitOn, 'sections').map(toDocument);
  }

  async splitDocuments(documents: Document[]): Promise<Document[]> {
    const texts: string[] = [];
    const metadatas: Record<string, any>[] = [];

    for (const doc of documents) {
      texts.push(doc.text);
      metadatas.push(doc.metadata);
    }
    const results = await this.createDocuments(texts, metadatas);

    return this.textSplitter.splitDocuments(results);
  }

  createDocuments(texts: string[], metadatas?: Record<string, any>[]): Document[] {
    const _metadatas = metadatas || Array(texts.length).fill({});
    const documents: Document[] = [];

    for (let i = 0; i < texts.length; i++) {
      const chunks = this.splitText(texts[i]!);
      for (const chunk of chunks) {
        const metadata = { ...(_metadatas[i] || {}) };

        const chunkMetadata = chunk.metadata;

        if (chunkMetadata) {
          for (const [key, value] of Object.entries(chunkMetadata || {})) {
            if (value === '#TITLE#') {
              chunkMetadata[key] = metadata['Title'];
            }
          }
        }

        documents.push(
          new Document({
            text: chunk.text!,
            metadata: { ...metadata, ...chunkMetadata },
          }),
        );
      }
    }

    return documents;
  }

  transformDocuments(documents: Document[]): Document[] {
    const texts: string[] = [];
    const metadatas: Record<string, any>[] = [];

    for (const doc of documents) {
      texts.push(doc.text);
      metadatas.push(doc.metadata);
    }

    return this.createDocuments(texts, metadatas);
  }
}
