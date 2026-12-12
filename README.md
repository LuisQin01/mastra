# Missing lines in Mastra Markdown chunks

With Markdown header splitting and `returnEachLine: true`, some non-empty lines disappear before they can be indexed. The tests use the public `MDocument.chunk()` API. They need no model, API key, or build step.

## Run

```sh
git clone --depth 1 --single-branch --branch codex/repro-rag-markdown-lines https://github.com/LuisQin01/mastra.git mastra-rag-repro
cd mastra-rag-repro
npm ci --ignore-scripts
npm test
```

## Results

Each non-empty body line should come back once, in order, with `section: 'Pricing'`. On `@mastra/rag` 2.8.3, `npm test` fails all three assertions on the returned text.

| Input | Expected chunks | Actual chunks |
| --- | --- | --- |
| Three table rows, a blank line and a note | All three rows and the note | Only the note |
| A fenced JavaScript example | Opening fence, code and closing fence | Only the closing fence |
| A line containing a pipe followed by plain text | Both lines | Only the second line |

Setting `returnEachLine` to `false` keeps the content in a single section chunk.

Tested on macOS 27.2.1 arm64 with Node.js 24.21.0, npm 11.19.0, `@mastra/core` 1.89.0 and Zod 4.6.7.
