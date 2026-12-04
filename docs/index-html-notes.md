# Architecture & Implementation Notes: `index.html`

> Succinct guide to [`index.html`](../index.html) — the semantic UI shell, toolbar controls, popovers, and script loading order.

---

## Design Decisions

* **Zero Build Step & Zero Icon Dependencies:** All toolbar icons are inline `<svg>` elements (`stroke="currentColor"`, `aria-hidden="true"`), eliminating external icon fonts or bundler requirements while inheriting button hover/active colors automatically.
* **Progressive Accessibility:** Uses `role="toolbar"`, `role="group"`, `aria-label`, `aria-pressed` (for Pen/Eraser toggle state), `aria-expanded` / `aria-controls` (for the server popover), and `aria-live="polite"` on `#pageIndicator` and `#connectionStatusBadge`.

---

## Structure Breakdown

### 1. Floating Toolbar Shell (`index.html:11-216`)
Organized into six logical `.toolbar-group` clusters separated by `.toolbar-divider` bars:
* **Drawing Tools (`14-38`):** Segmented `#penToolBtn` / `#eraserToolBtn` toggle plus `#undoBtn` (initially `disabled` until a local stroke exists).
* **Colors (`42-52`):** Native `<input type="color" id="colorPicker">` paired with quick-select `.color-btn` swatches carrying `data-color` attributes.
* **Brush Size (`57-63`):** `#sizePreviewDot` live dot preview, `<input type="range" id="brushSize">` (`1–50`), and `#brushSizeLabel`.
* **Paper & Orientation (`68-87`):** `#paperStyleSelect` (`blank`, `dots`, `ruled`) and `#orientationBtn` (`Portrait` / `Landscape`).
* **Page Controls (`92-123`):** `#prevPageBtn`, `#pageIndicator`, `#nextPageBtn`, `#addPageBtn`, and `#deletePageBtn`.
* **File & Clear Actions (`128-167`):** `#openBtn` wired to a `hidden` `<input type="file" id="openFileInput" accept=".json,application/json">` (so the button can be styled freely), `#saveBtn`, `#exportPdfBtn`, `#clearBtn` (page), and `#clearBoardBtn` (all pages).
* **Network & Room Controls (`172-215`):** `#connectionStatusBadge`, `#serverTargetSelect` (`Local` / `Render`), `#serverSettingsBtn`, and the collapsible `#serverPopover` containing `#renderUrlForm` and `#roomForm` (`#roomCodeInput`, `#copyRoomLinkBtn`).

### 2. Notebook Viewport & Eraser Ring (`index.html:218-221`)
* **`#pagesViewport` (`<main>`):** Scrollable desk area containing `#pagesStack`, where `app.js` dynamically mounts `.page-sheet` canvases.
* **`#eraserCursorRing`:** Fixed-position overlay element toggled and positioned by `app.js` when hovering with the eraser tool.

### 3. Script Loading (`index.html:224-225`)
* Loads the Socket.io `4.8.4` client from CDN **before** `app.js`. If the CDN is unreachable, `app.js` checks `typeof io !== 'function'` and degrades gracefully to offline local drawing.

---

## References

| Topic / Concept | Reference | Relevance |
| :--- | :--- | :--- |
| Accessible Toolbar Pattern | [WAI-ARIA: `toolbar` Role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/toolbar_role) | Structures grouped controls with `role="toolbar"`, `aria-pressed`, and `aria-expanded` |
| Live Status Announcements | [MDN: `aria-live`](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-live) | Announces page indicator and connection status updates politely |
| Custom File Open Trigger | [MDN: `<input type="file">`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input/file) | Uses a `hidden` file input triggered programmatically by `#openBtn` |
| Inline SVG Icons | [MDN: `<svg>` Element](https://developer.mozilla.org/en-US/docs/Web/SVG/Element/svg) | Zero-dependency vector icons inheriting `currentColor` from buttons |
| Socket.io CDN Client | [Socket.io Client Installation](https://socket.io/docs/v4/client-installation/#from-a-cdn) | Loads `io()` globally before `app.js` executes |
