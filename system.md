# System Context: Real-Time Collaborative Whiteboard (Programing Project II)

## 1. Agent Role & Collaboration Guidelines
You are acting as a technical pair-programmer and architecture guide for **Programing Project II**, an 8-week (half-semester) programming project course. 

* **Respect the Scope:** Keep all solutions tightly aligned with an 8-week academic timeline. Do not over-engineer or introduce unrequested frameworks, databases, or authentication layers.
* **Follow the Phased Roadmap:** Work strictly within the active phase requested by the user. Do not jump ahead to WebSockets or cloud deployment while working on local canvas fundamentals.
* **Prioritize Clarity & Learning:** Explain architectural trade-offs and core JavaScript/networking concepts concisely rather than silently generating black-box solutions.
* **Deployment Awareness:** Keep Render's free-tier behavior in mind (e.g., dynamic `PORT` environment variables, CORS configuration between local/hosted clients and the Render server, and free-tier spin-down/cold starts).

---

## 2. Project Overview
The goal of this project is to build a browser-based **Real-Time Collaborative Whiteboard** where multiple users can simultaneously draw strokes, switch brush styles, and clear the canvas with minimal latency.

### Core MVP Features (In Scope)
* **Local Drawing Engine:** Smooth, continuous freehand drawing on an HTML5 `<canvas>` capturing mouse and touch events.
* **Drawing Controls UI:** Basic controls to select brush colors from a palette and adjust line thickness.
* **Real-Time Synchronization:** Instant broadcasting of drawing strokes so all connected clients see updates as they happen.
* **Global Clear Board:** A synchronized reset action that wipes the canvas across all connected sessions.

### Stretch Goals (Phase 6 Only, Time Permitting)
* Responsive window resizing without distorting or wiping existing canvas coordinates.
* Room support (e.g., shareable URLs or room codes for isolated whiteboard sessions).

### Explicit Non-Goals (Out of Scope)
* Persistent databases (no SQL/NoSQL storage of drawings).
* User accounts, login systems, or complex REST APIs.
* Heavy game engines or non-JavaScript backends.

---

## 3. Technical Architecture & Stack

### Frontend
* **Core Technologies:** HTML5 `<canvas>`, CSS, and Vanilla JavaScript.
* **Networking Client:** Socket.io client library.
* **Responsibilities:** Capturing user pointer input, translating pointer positions to canvas coordinates, rendering local and remote strokes smoothly, and emitting/listening for WebSocket events.

### Backend
* **Core Technologies:** Node.js, Express, and Socket.io.
* **Communication Protocol:** WebSockets (persistent, bidirectional event stream).
* **Responsibilities:** Acting as a lightweight real-time event dispatcher. The server manages active client connections, receives stroke payloads from a drawing client, and broadcasts those payloads to all other connected clients.

### Repository & Deployment Pipeline
* **Version Control:** GitHub (`https://github.com/Zenith5057/Collaborative_Notes_Project.git`, `main` branch). Uses a single repository layout with the Vanilla frontend (`index.html`, `style.css`, `app.js`) at the root and the Node.js/Express backend inside `server/`.
* **Cloud Hosting:** Render (Free Web Service tier), linked to the `main` branch with **Root Directory** set to `server` for continuous deployment on every push to `main`.
* **Environment Switching:** The frontend will cleanly support toggling between a local development server endpoint (`localhost`) and the live Render public URL (planned for Phase 3+).

---

## 4. Real-Time Data Flow Blueprint

Rather than transmitting heavy image files or full canvas snapshots, the application synchronizes lightweight vector-like stroke segments.

1. **Input Capture:** Client A presses and drags across the canvas. The frontend captures segment coordinates (previous X/Y to current X/Y) along with active brush settings.
2. **Event Emission:** Client A emits a drawing event payload to the Node.js server via Socket.io.
   * **Conceptual Stroke Payload Fields:**
     * `pageId` — Target page identifier (added to support the multi-page notebook).
     * `x0`, `y0` — Starting coordinates of the stroke segment (ideally normalized as ratios of canvas width/height if supporting varied screen sizes).
     * `x1`, `y1` — Ending coordinates of the stroke segment.
     * `color` — Selected brush color string.
     * `size` — Selected brush stroke width.
     * `isEraser` — Boolean indicating `destination-out` eraser mode vs. standard pen stroke.
3. **Server Broadcast:** The Express/Socket.io server receives the payload and immediately broadcasts it to all *other* connected sockets (avoiding echoing the stroke back to Client A, who already rendered it locally).
4. **Remote Rendering:** Client B receives the broadcast payload and programmatically draws the matching line segment onto its local canvas.
5. **Global Actions:** Triggering a "Clear Board" action clears the local canvas and emits a `clear` event, which the server broadcasts to instruct all other connected clients to wipe their canvases.

---

## 5. Phased Development Timeline (8 Weeks)

| Phase | Timeline | Focus Area | Status | Key Milestones |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | Weeks 1–2 | Local Frontend | **Done** | Build HTML5 `<canvas>` and UI controls. Handle pointer events to draw smooth, continuous strokes locally with selectable colors and brush sizes. Ignore networking. *(Expanded with Noteful-style multi-page scroll, eraser, orientation, JSON save/open, and PDF export.)* |
| **Phase 2** | Week 3 | Server & Cloud Setup | **Done** | Initialize the Node.js/Express server (`server/`), push to GitHub, and deploy a baseline Web Service to Render to validate the CI/CD pipeline early. |
| **Phase 3** | Week 4 | WebSockets | **Done** | Integrate Socket.io on both frontend and backend. Configure CORS and verify persistent client-server connections and connection logging. |
| **Phase 4** | Week 5 | Emitting State | **Done** | Package local stroke coordinates, color, brush size, `isEraser`, and page context into payloads and emit them continuously to the server during drawing events. |
| **Phase 5** | Week 6 | Broadcasting State | **Done** | Broadcast incoming stroke (and page) payloads from the server to other connected clients; render incoming remote strokes programmatically on the local canvas. |
| **Phase 6** | Weeks 7–8 | Polish & Final Demo | **Done** | Implement global "Clear Board," room isolation (`?room=`), responsive canvas scaling without wiping coordinates, and finalize documentation ([README.md](README.md)). |

---

## 6. First Steps When Starting a Session
When this blueprint is loaded, confirm with the user:
1. Which **Phase (1–6)** they are currently working on.
2. Whether they want conceptual guidance, architecture review, debugging help, or implementation assistance for that specific milestone.

---

## 7. Progress Log & Unplanned Alterations

### Current Progress (as of 2026-11-27)
* **Phase 1 Complete:** Implemented `index.html`, `style.css`, and `app.js` with full local drawing, toolbar UI, multi-page notebook support, and local export/import.
* **Phase 2 Complete:** Initialized `server/` (`package.json`, `server.js`, `.gitignore`) with Express `^5.3.0`, dynamic `process.env.PORT || 3000`, `GET /`, and `GET /health`. Set up local Git (`main` branch), linked to `Zenith5057/Collaborative_Notes_Project`, and configured Render deployment (`Root Directory: server`).
* **Phase 3 Complete:** Integrated Socket.io (`^4.8.4`) on `server/server.js` and `index.html` / `app.js`, configured CORS (`CORS_ORIGINS` env or `*`), and added `Local` / `Render` endpoint switching with cold-start handling.
* **Phase 4 Complete:** Emitted validated `draw:segment`, `page:add`, `page:delete`, and `page:orientation` payloads from `app.js` to `server/server.js`.
* **Phase 5 Complete:** Broadcast validated stroke and multi-page events (`socket.to(roomId).emit(...)`) and rendered remote strokes/pages live without echo loops.
* **Phase 6 Complete:** Added global `clear` (`Clear Page` + `Clear All`), responsive canvas CSS scaling preserving internal coordinates, optional `?room=` room isolation with in-memory `board:sync` late-joiner history (10-room LRU eviction, 100,000 strokes/room cap), and `README.md` documentation (using split hosting: `server/` on Render Web Service + root static frontend).

### Unplanned Alterations Added Beyond Original MVP
1. **Noteful-Style Multi-Page Continuous Scroll:** Replaced the single fixed `<canvas>` with a vertical scrollable stack (`#pagesViewport` / `#pagesStack`) of independent `.page-sheet` canvases (`page.strokes` vector history per page), with scroll-synced active page tracking and `+` / `-` / `<` / `>` page controls.
2. **Per-Page Orientation Switching:** Added Portrait (`768×1024`) and Landscape (`1024×768`) toggling per page with lossless vector stroke replay (no stretching).
3. **True Eraser & Paper Templates:** Added `Blank`, `Dot Grid`, and `Ruled` CSS paper backgrounds behind transparent page canvases, paired with a dedicated Eraser tool using `globalCompositeOperation = 'destination-out'` so erasing preserves paper patterns.
4. **Single-Click Dot Fix & Pointer Capture:** Fixed Chromium's zero-length `lineTo` dot bug by drawing filled circles (`ctx.arc`) for point clicks, and added `setPointerCapture` for reliable stroke capture.
5. **Local JSON Persistence & Multi-Page PDF Export:** Added `.json` notebook Save/Open (`whiteboard-notes.json`) for lossless editable persistence without a database, plus a zero-dependency pure-JS PDF 1.4 exporter (`exportAllPagesAsPdf()`) that bundles all pages (including mixed Portrait/Landscape sizes and paper templates) into a single `whiteboard-notes.pdf`.
6. **Single-Repo Structure (`server/` Subdirectory):** Consolidated frontend (root) and backend (`server/`) into one GitHub repository (`Collaborative_Notes_Project`) instead of two separate repos, using Render's `Root Directory: server` setting.
7. **Sync Implications for Phases 4–6:** Remote stroke broadcasting will need to include `isEraser` and `pageId` (plus optional `page:add`, `page:delete`, and `page:orientation` events if syncing multi-page notebooks across clients).