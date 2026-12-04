# Architecture & Implementation Notes: `style.css`

> Succinct guide to [`style.css`](../style.css) — the desk-and-paper visual system, responsive canvas scaling, CSS paper templates, and mobile breakpoints.

---

## Design Decisions

* **CSS Custom Properties (`style.css:10-24`):** Centralizes colors (`--desk-bg`, `--toolbar-bg`, `--accent`, `--danger`, `--paper-rule`, `--paper-dot`) in `:root` for consistent theming.
* **CSS-Only Paper Templates (`style.css:572-591`):** Paper backgrounds (`paper-blank`, `paper-dots`, `paper-ruled`) are rendered via CSS `background-image` gradients *behind* transparent `<canvas>` elements. This lets `destination-out` erasing remove ink without ever erasing the grid or ruled lines.
* **Responsive Scaling Without Coordinate Distortion (`style.css:523-534`):** `.page-canvas` uses `max-width: 100%; height: auto;` so sheets shrink proportionally to fit narrow screens while keeping their internal `768×1024` / `1024×768` pixel buffer untouched.

---

## Key Sections

### 1. App Shell & Frosted-Glass Toolbar (`style.css:38-178`)
* `.app-container` uses a full-viewport column flex layout (`height: 100vh; overflow: hidden`) so the toolbar stays pinned at the top while `#pagesViewport` scrolls independently.
* `.toolbar` uses `backdrop-filter: blur(10px)` and `flex-wrap: wrap` to remain legible and adapt cleanly on smaller viewports.
* `.segmented-group` styles unified pill toggles (`Pen`/`Eraser` and `< 1 / 1 >` page nav).

### 2. Tool Controls, Status Badge & Popover (`style.css:180-484`)
* Custom-styled `#colorPicker` (circular swatch via `::-webkit-color-swatch`), `#sizePreviewDot` live thickness indicator, and pill-shaped `.connection-badge` states (`status-connected`, `status-connecting` with `@keyframes pulseDot`, and `status-disconnected`).
* `.server-popover` is anchored `position: absolute; top: calc(100% + 4px); right: 16px` below `.toolbar-shell`, capped at `min(360px, calc(100vw - 24px))` so it never overflows mobile screens.

### 3. Continuous Scroll Desk & Sheet Styling (`style.css:498-570`)
* **`.canvas-container` & `.pages-stack`:** Vertically centers stacked `.page-sheet` cards with `gap: 28px` and soft drop shadows; `.active-page` adds a `2px` `--accent` ring and highlights the page footer.
* **Touch Capture (`touch-action: none`, `style.css:532`):** Disables browser pinch-zoom and two-finger pan on `.page-canvas` so stylus and touch pointer events stream cleanly into `app.js`.
* **`.eraser-cursor-ring` (`style.css:557-570`):** `position: fixed; pointer-events: none; transform: translate(-50%, -50%)` centers a non-blocking visual ring on the cursor while `.eraser-cursor` hides the default OS cursor.

### 4. Responsive Breakpoints (`style.css:593-616`)
* `@media (max-width: 1220px)`: Hides `.toolbar-divider` bars to save horizontal space.
* `@media (max-width: 768px)`: Hides `.btn-text` labels on `Pen`/`Eraser`/`Undo` (icon-only mode) and reduces `.canvas-container` padding.

---

## References

| Topic / Concept | Reference | Relevance |
| :--- | :--- | :--- |
| Touch & Stylus Stroke Capture | [MDN: `touch-action`](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) | `touch-action: none` disables browser pan/zoom so pointer strokes aren't interrupted |
| CSS-Only Paper Patterns | [MDN: `radial-gradient()`](https://developer.mozilla.org/en-US/docs/Web/CSS/gradient/radial-gradient) & [`linear-gradient()`](https://developer.mozilla.org/en-US/docs/Web/CSS/gradient/linear-gradient) | Draws Dot Grid and Ruled templates behind transparent `<canvas>` ink |
| Frosted-Glass Toolbar | [MDN: `backdrop-filter`](https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter) | Creates the translucent blur behind `.toolbar` |
| Design Tokens | [MDN: CSS Custom Properties](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties) | Centralizes desk, accent, danger, and paper colors in `:root` |
| Responsive Canvas Scaling | [MDN: Replaced Elements (`max-width: 100%`)](https://developer.mozilla.org/en-US/docs/Web/CSS/max-width) | Scales `.page-canvas` proportionally (`height: auto`) without altering internal pixels |
