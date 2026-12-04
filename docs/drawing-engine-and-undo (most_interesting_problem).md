# Collaborative Drawing Engine & Non-Interfering Local Undo

> How [`app.js`](../app.js) and [`server/server.js`](../server/server.js) combine real-time multi-user drawing with per-client undo that never erases another user's marks.

---

## 1. The Core Problem

In a naive `<canvas>` app, strokes are painted directly onto a single pixel grid and discarded. That breaks down in a collaborative whiteboard for two reasons:

1. **Interleaved Ink:** If User A draws a circle, User B draws a line across it, and User A presses **Undo (`Ctrl+Z`)**, you cannot simply restore an earlier pixel snapshot of the canvas—doing so would wipe out User B's line.
2. **Coordinate Mismatch:** Users join from phones, laptops, and large monitors. Raw CSS mouse coordinates do not line up across differently sized viewports.

---

## 2. Architecture: Retained Vector Segment Log + Live Raster Cache

Instead of storing only pixels, each page maintains **two synchronized layers**:

* **Logical Source of Truth (`pages[i].strokes`):** An ordered array of tiny, immutable line-segment records:
  ```js
  { strokeId, x0, y0, x1, y1, color, size, isEraser }
  ```
* **Visual Raster Cache (`pageCanvases[i].ctx`):** An HTML5 2D `<canvas>` (`768×1024` portrait or `1024×768` landscape) that draws incoming segments immediately at 60+ fps.

### Coordinate Normalization (`getCanvasCoordinates`, `app.js:119-128`)
CSS scales `.page-canvas` to fit any screen (`max-width: 100%; height: auto`), so its rendered CSS size (`rect.width × rect.height`) often differs from its internal pixel buffer (`canvas.width × canvas.height`). Every pointer event is mapped into the fixed internal coordinate grid:

```js
const rect = targetCanvas.getBoundingClientRect();
const x = (event.clientX - rect.left) * (targetCanvas.width / rect.width);
const y = (event.clientY - rect.top) * (targetCanvas.height / rect.height);
```

Because every client normalizes input into the same `768×1024` / `1024×768` grid before drawing or broadcasting, strokes align identically on every device.

---

## 3. Smooth Rendering & Paper-Preserving Eraser (`drawLine`, `app.js:132-160`)

Local drawing, remote stroke rendering, and undo replay all call the exact same `drawLine(...)` function:

* **State Isolation (`save()` / `restore()`):** Wraps every segment so eraser compositing never leaks into subsequent pen strokes.
* **Round Caps (`lineCap = 'round'`, `lineJoin = 'round'`):** Set on every call because resizing a `<canvas>` resets context properties to browser defaults; keeps consecutive straight segments smooth.
* **True Eraser (`globalCompositeOperation = 'destination-out'`):** Instead of painting white `#ffffff` over ink (which would paint over dot-grid or ruled paper), `destination-out` punches transparent holes (`alpha = 0`) in the canvas ink layer, revealing the CSS paper template behind it.
* **Single-Click Dot Fix (`Math.hypot(x1 - x0, y1 - y0) < 0.01`):** Chromium browsers render nothing for zero-length `moveTo` → `lineTo` calls; short clicks fall back to a filled `ctx.arc(x0, y0, size / 2, 0, Math.PI * 2)` dot.

---

## 4. Pointer Capture & Live Segment Streaming (`app.js:582-655`)

1. **`pointerdown` (`startDrawing`):**
   * Ignores non-primary mouse buttons (`e.pointerType === 'mouse' && e.button !== 0`).
   * Calls `pageCanvas.setPointerCapture(e.pointerId)` so fast drags off the edge of the sheet still deliver `pointerup`.
   * Generates a unique `activeStrokeId` (UUID via `crypto.randomUUID()`).
   * Records `{ pageId, strokeId: activeStrokeId }` once onto the local `undoStack` (capped at `MAX_UNDO_HISTORY = 100`).
2. **`pointermove` (`draw`):**
   * Filters out other pointers/pages (`e.pointerId !== activePointerId || pageIndex !== drawingPageIndex`) so palm touches cannot hijack an active stroke.
   * Calls `recordAndDrawSegment(...)`, which draws locally, appends the segment to `page.strokes`, and immediately emits `draw:segment` over Socket.io.
3. **`pointerup` / `pointercancel` (`stopDrawing`):**
   * Releases pointer capture and clears `activePointerId` / `activeStrokeId`.

---

## 5. How Individual Non-Interfering Undo Works

Because every segment created during a single `pointerdown → pointerup` gesture shares the same `strokeId`, undoing a stroke does **not** depend on canvas pixel snapshots or array-tail popping:

1. **Local Undo (`undoLastLocalAction`, `app.js:225-237`):**
   * Pops `{ pageId, strokeId }` from **this client's** `undoStack` (which only ever contains strokes drawn on this machine).
   * Calls `removeStrokeSegments(pageId, strokeId)` (`app.js:212-223`), which filters `page.strokes = page.strokes.filter((s) => s.strokeId !== strokeId)` and calls `replayPageStrokes(pageIndex)`.
   * Emits `draw:undo` with `{ pageId, strokeId }` to the server.
2. **Server Validation & Broadcast (`server/server.js:130-141`, `329-338`):**
   * Validates `{ pageId, strokeId }`, removes matching segments from the room's in-memory `roomBoards` history (so late joiners don't receive undone strokes), and broadcasts `socket.to(roomId).emit('draw:undo', data)` to everyone else in the room (excluding the sender to avoid an echo loop).
3. **Remote Replay (`applyRemoteDrawUndo`, `app.js:1197-1200`):**
   * Other clients run `removeStrokeSegments(data.pageId, data.strokeId)`, clearing and replaying the remaining `page.strokes` in order.

**Result:** User B's strokes (and even overlapping strokes drawn *after* User A's stroke) remain completely intact, while User A's exact stroke disappears cleanly across all connected clients.

---

## References

| Topic / Concept | Reference | Relevance |
| :--- | :--- | :--- |
| Paper-Preserving Eraser | [MDN: `CanvasRenderingContext2D.globalCompositeOperation`](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation) | `destination-out` clears ink alpha without painting over CSS paper |
| Pointer Capture & Multi-Touch | [MDN: Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) | Unified mouse, stylus, and touch tracking via `pointerId` |
| Coordinate Normalization | [MDN: `Element.getBoundingClientRect()`](https://developer.mozilla.org/en-US/docs/Web/API/Element/getBoundingClientRect) | Maps responsive CSS dimensions back to the logical canvas grid |
| Stroke ID Generation | [MDN: `Crypto.randomUUID()`](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) | Assigns collision-free IDs to group segments for selective undo |
| Echo-Free Room Broadcast | [Socket.io: `socket.to(room).emit()`](https://socket.io/docs/v4/broadcasting-events/#to-rooms) | Relays `draw:segment` and `draw:undo` to peers without echoing to sender |
