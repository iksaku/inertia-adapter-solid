---
"inertia-adapter-solid": patch
---

Fix page updates through transparent layouts and ensure non-preserving visits
reset page state even when multiple visits occur within the same clock tick,
without resetting shared layouts.

Persistent component layouts and nested layout arrays retain shared state and
reactive page props across visits. Changed layout subtrees are disposed without
remounting unchanged parents, and nested children retain their provider context
during client rendering and SSR.

The adapter no longer adds a `key` to page props. A `key` supplied in page data
remains a normal reactive prop and does not control remounts.

Render-function layouts remain deferred; the supported layout API continues to
accept components and arrays of components.
