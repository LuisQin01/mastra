---
'@mastra/rag': patch
---

Fixed HTML chunking with `headers` and `sections` so text before the first heading is preserved and text around wrapped or nested headings appears once under the correct heading.
