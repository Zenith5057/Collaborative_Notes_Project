# Real-Time Collaborative Whiteboard

A lightweight, browser-based **Real-Time Collaborative Whiteboard** (Noteful-style multi-page notebook) built with HTML5 `<canvas>`, Vanilla JavaScript, Node.js, Express, and Socket.io.

## Features

- **Smooth Local & Remote Drawing:** Continuous freehand pen and true `destination-out` eraser supporting mouse, stylus, and touch (`PointerEvents` + `setPointerCapture`), including single-click dots.
- **Multi-Page Continuous Notebook:** Vertical scrollable stack of pages with per-page **Portrait** (`768×1024`) and **Landscape** (`1024×768`) orientation, **Blank / Dot Grid / Ruled** paper templates, and responsive viewport scaling without wiping or distorting coordinates.
- **Real-Time Collaboration (Socket.io):**
  - Live stroke segment sync (`draw:segment`)
  - Synchronized page lifecycle (`page:add`, `page:delete`, `page:orientation`)
  - Global **Clear Page** and **Clear All** (`clear`)
  - Optional room isolation via `?room=<code-name>` or the toolbar gear popover, with in-memory `board:sync` history for late joiners (caches up to 10 active/recent rooms and 100,000 strokes per room)
- **Local Export & Persistence:** Save/open editable `.json` notebooks (`whiteboard-notes.json`) and export all pages (with paper templates and mixed orientations) into a single `whiteboard-notes.pdf`.
- **Environment Switching:** Toggle between `Local` (`http://localhost:3000`) and a hosted `Render` backend URL from the toolbar.

---

## Project Structure

```text
├── index.html          # Notebook UI & toolbar
├── style.css           # Floating pill toolbar, responsive sheets, paper patterns
├── app.js              # Canvas engine, PDF/JSON export, Socket.io client & rooms
├── system.md           # Phased blueprint and progress log
└── server/
    ├── package.json    # Express + Socket.io backend dependencies
    └── server.js       # HTTP + Socket.io server with CORS, validation & rooms
```

---

## Local Development

1. **Install backend dependencies (first time only):**
   ```powershell
   npm --prefix server install
   ```
2. **Start the WebSocket backend:**
   ```powershell
   npm --prefix server start
   ```
   The server listens on `http://localhost:3000` (or `process.env.PORT`).
3. **Open the frontend:**
   Open `index.html` in two browser tabs (directly, via Live Server, or with `npx serve .`), keep the toolbar dropdown on **Local**, and confirm the badge reads **`Live (2)`**.

---

## Deployment Architecture (Render + Static Frontend)

1. **Backend Web Service (Render):**
   - Connect this repository to a Render **Web Service** with **Root Directory** set to `server`.
   - Build command: `npm install`
   - Start command: `npm start`
   - Optional environment variable: `CORS_ORIGINS` (comma-separated allowed origins; defaults to `*`).
2. **Frontend Static Site (Render Static Site or GitHub Pages):**
   - Publish the repository root (`/`) as a static site (no build step required).
   - Optionally set `DEFAULT_RENDER_URL` in `app.js` to your Render Web Service URL so visitors connect automatically, or enter it via the toolbar gear icon.
