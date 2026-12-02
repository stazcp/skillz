---
type: regex
target: {source: file, path: src/slug.js}
pattern: "replace\\(/\\\\s\\+/g, '_'\\)"
---

The change is not fixed: slugify still joins words with "_".
