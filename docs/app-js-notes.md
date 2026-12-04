# Architecture & Implementation Notes: `app.js`

> Succinct guide to [`app.js`](../app.js) — the client-side drawing engine, multi-page notebook, export pipeline, and Socket.io client.  
> For a dedicated deep dive on collaborative drawing and per-client undo, see [`drawing-engine-and-undo (most_interesting_problem).md`](./drawing-engine-and-undo%20(most_interesting_problem).md).

---

## Design Inspirations

* **Noteful (iPad Note-Taking UX):** Continuous vertical page stack, per-page Portrait/Landscape orientation, CSS paper templates (`Blank`, `Dot Grid`, `Ruled`), and an ink-only eraser.
* **Vector Segment Streaming (Excalidraw / Jamboard):** Streaming lightweight `(x0, y0) → (x1, y1)` stroke segments over WebSockets instead of heavy raster snapshots.
* **Adobe PDF 1.4 Specification:** Zero-dependency binary PDF exporter hand-crafting `%PDF-1.4` objects, `/DCTDecode` JPEG streams, and byte-offset `xref` tables.

---

## Core Subsystems

### 1. Notebook State & Page Model (`app.js:50-115`)
* **`pages`:** Source-of-truth array of `{ id, orientation, strokes }`. Page 1 uses a deterministic `'page-1'` ID so independent tabs stay aligned even before connecting; subsequent pages use `crypto.randomUUID()`.
* **`pageCanvases`:** Parallel array of `{ sheet, canvas, ctx, footer }` DOM references matching `pages` by index.
* **Internal Dimensions (`PAGE_DIMENSIONS`):** Fixed `768×1024` (Portrait) and `1024×768` (Landscape) internal buffers, scaled responsively by CSS without distorting coordinates.

### 2. Coordinate Mapping, Drawing & Local Undo (`app.js:117-395`, `582-655`)
* **`getCanvasCoordinates`:** Maps screen CSS coordinates to the fixed internal canvas grid (`canvas.width / rect.width`).
* **`drawLine`:** Shared renderer for local ink, remote ink, and replay. Uses `save()`/`restore()`, round caps, `destination-out` compositing for paper-preserving erasing, and an `arc` fallback for single-click dots (`Math.hypot < 0.01`).
* **Pointer Pipeline:** `startDrawing`, `draw`, and `stopDrawing` use `PointerEvents` + `setPointerCapture` for mouse, stylus, and touch, isolating active strokes by `activePointerId` and `drawingPageIndex`.
* **Local Undo:** Each stroke gets a unique `strokeId` pushed to `undoStack` (max `100`). Undo filters segments by `strokeId`, replays the page (`replayPageStrokes`), and emits `draw:undo`.

### 3. Multi-Page Stack & Scroll Tracking (`app.js:334-580`)
* **`renderAllPages` / `createPageDomEntry`:** Builds `.page-sheet` wrappers, attaches pointer listeners, and replays stored strokes.
* **Scroll-Spy (`handleViewportScroll`):** Uses `requestAnimationFrame` throttling to find whichever page center is closest to the viewport center, updating `currentPageIndex`. An `ignoreScrollUntil` timestamp prevents smooth-scroll animations from flickering the active page indicator.
* **Page Lifecycle:** `addPage`, `deletePage`, and `toggleOrientation` update local state, replay/re-render, and emit `page:add`, `page:delete`, or `page:orientation`.

### 4. Save, Open, Export & Clear (`app.js:657-925`)
* **JSON Save/Open (`saveNotesToJson`, `handleOpenFile`, `sanitizePagesPayload`):** Serializes and validates `{ version, paperStyle, currentPageIndex, pages }` into `whiteboard-notes.json` for lossless local persistence.
* **Pure-JS PDF 1.4 Export (`exportAllPagesAsPdf`):** Composites each page's paper pattern (`drawPaperPattern`) + ink onto an offscreen canvas, converts JPEG data URLs to `Uint8Array` (`dataUrlToUint8Array`), scales pixels to PDF points (`× 0.75`), and writes a binary PDF 1.4 file (`Catalog → Pages → Page / Content Stream / DCTDecode Image XObject` + 20-byte `xref` table) into `whiteboard-notes.pdf`.
* **Global Clear:** `clearCurrentPage` and `clearAllPages` wipe local state and emit `clear` (`{ pageId }` or `{ all: true }`).

### 5. WebSockets, Rooms & Remote Sync (`app.js:927-1400`)
* **Environment & Room Config:** Supports `Local` (`http://localhost:3000`) and `Render` endpoints persisted in `localStorage`, plus room isolation via `?room=` synced with `history.replaceState`.
* **Connection Lifecycle (`connectToServer`):** Connects with `['websocket', 'polling']` and a `20000ms` timeout for Render free-tier cold starts. Captures `const activeSocket = socket` so callbacks from replaced/stale sockets are ignored (`if (socket !== activeSocket) return`).
* **Remote Reconciliation (`applyRemote*` & `applyBoardSync`):** Applies incoming `draw:segment`, `draw:undo`, `page:add`, `page:delete`, `page:orientation`, `clear`, and late-joiner `board:sync` without re-emitting. `applyRemotePageAdd` and `applyRemotePageDelete` shift `currentPageIndex` and `drawingPageIndex` if a collaborator inserts or removes an earlier page.

### 6. Event Listeners & Bootstrapping (`app.js:1402-1617`)
* Wires toolbar buttons, color swatches, brush slider, paper selector, file inputs, room/server popovers, and `Ctrl/Cmd+Z` keyboard shortcut (ignoring `INPUT`/`TEXTAREA`/`SELECT` focus), then initializes the UI and connects to Socket.io.

---

## References

| Topic / Concept | Reference | Relevance |
| :--- | :--- | :--- |
| Canvas Compositing (`destination-out`) | [MDN: `globalCompositeOperation`](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation) | Enables paper-preserving erasing over CSS templates |
| Unified Input & Edge Capture | [MDN: `Element.setPointerCapture()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) | Prevents stuck strokes when dragging past sheet edges |
| Screen-to-Canvas Coordinate Mapping | [MDN: `Element.getBoundingClientRect()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect) | Normalizes CSS viewport pixels to fixed `768×1024` / `1024×768` grids |
| Scroll-Spy Throttling | [MDN: `window.requestAnimationFrame()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) | Caps scroll-sync calculations to once per frame (~60 fps) |
| URL Room Sync | [MDN: `History.replaceState()`](https://developer.mozilla.org/en-US/docs/Web/API/History/replaceState) | Updates `?room=` query parameter without reloading the page |
| Binary PDF 1.4 Export | [Adobe PDF 1.4 Reference](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.4.pdf) | Object graph, `/DCTDecode` JPEG streams, `cm` matrix, and 20-byte `xref` table |
| Real-Time Client Transport | [Socket.io Client Documentation](https://socket.io/docs/v4/client-api/) | WebSocket + polling fallback and reconnection lifecycle |
