# Architecture & Implementation Notes: `server/server.js`

> Succinct guide to [`server/server.js`](../server/server.js) — the lightweight Node.js, Express, and Socket.io real-time relay and room state cache.

---

## Design Decisions

* **Shared HTTP + WebSocket Server (`server.js:5-43`):** Express (`app`) and Socket.io (`io`) share one `http.createServer(app)` instance listening on `process.env.PORT || 3000`. This satisfies Render's single-port Web Service model while serving both REST health checks and persistent WebSockets.
* **No Database (Bounded In-Memory Cache):** Per [`system.md`](../system.md), persistent databases are out of scope. Instead, `roomBoards` (`Map`) stores recent room histories in memory so late joiners receive `board:sync` immediately without external infrastructure.
* **Zero-Trust Payload Validation:** Every incoming socket event is validated and sanitized before mutating server state or broadcasting, preventing malformed numbers, oversized brushes (`size > 100`), or invalid page IDs from crashing other clients.

---

## Core Subsystems

### 1. CORS & Deployment Configuration (`server.js:8-43`)
* **`CORS_ORIGINS` env var:** Parses a comma-separated allowlist if set, defaulting to `'*'` so local `file://`, `localhost`, and static frontend hosts can connect without friction.
* **Dual CORS setup:** Applied both as Express HTTP middleware (handling `OPTIONS` preflight `204` responses) and inside `new Server(httpServer, { cors: ... })` for Socket.io handshakes.

### 2. Room Isolation & Bounded Memory (`server.js:46-99`)
* **`sanitizeRoomId`:** Normalizes `?room=` query strings to lowercase `[a-z0-9_-]` (max 32 chars, fallback `'main'`).
* **LRU Room Eviction (`MAX_ROOMS = 10`):** `getOrCreateRoomBoard` refreshes a room's insertion order in `roomBoards` (`delete` + `set`) on every access. When full, `evictOldestRoomIfNeeded` prioritizes evicting rooms with `0` active clients before falling back to the oldest room.
* **Stroke Cap (`MAX_STROKES_PER_ROOM = 100000`):** `recordRoomDrawSegment` drops the oldest stroke (`shift()`) once a room hits 100k segments, preventing unbounded RAM growth on free-tier hosting.

### 3. Room State Mutations & Validation (`server.js:101-274`)
* **State Mutators (`recordRoom*`):** Mirror the client's page and stroke model (`recordRoomDrawSegment`, `recordRoomDrawUndo`, `recordRoomPageAdd`, `recordRoomPageDelete`, `recordRoomPageOrientation`, `recordRoomClear`) so `roomBoards` stays consistent with connected clients.
* **Validators (`validate*`):** Enforce finite numbers (`Number.isFinite`), bounded string lengths (`isNonEmptyString`), valid orientations (`VALID_ORIENTATIONS`), and explicit field whitelisting (returning clean sanitized objects instead of forwarding raw client payloads).

### 4. WebSocket Lifecycle & Echo-Free Broadcast (`server.js:277-408`)
* **On `connection`:** Joins `socket.join(roomId)`, emits `server:welcome` (connection metadata), emits `board:sync` (full `roomBoard.pages` snapshot for late joiners), and broadcasts `server:clients` to the room via `io.to(roomId)`.
* **Event Relay:** For `draw:segment`, `draw:undo`, `page:add`, `page:delete`, `page:orientation`, and `clear`, the server validates the payload, updates `roomBoards`, and calls `socket.to(roomId).emit(...)`—sending to everyone in the room **except the sender** to prevent echo loops.
* **On `disconnect`:** Logs the reason and updates the room's active client count via `io.to(roomId).emit('server:clients', ...)`.

### 5. HTTP Health & Status Endpoints (`server.js:411-433`)
* `GET /`: Returns JSON service metadata and total `connectedClients`.
* `GET /health`: Returns `200 OK` with `status: 'healthy'` and `process.uptime()` for Render health checks.

---

## References

| Topic / Concept | Reference | Relevance |
| :--- | :--- | :--- |
| HTTP + WebSocket Server | [Express 5 Documentation](https://expressjs.com/) | Serves `/` and `/health` alongside Socket.io on a single port |
| Rooms & Broadcasting | [Socket.io Rooms Guide](https://socket.io/docs/v4/rooms/) | Isolates sessions by `roomId` and broadcasts via `socket.to(roomId)` |
| Socket.io CORS Setup | [Socket.io CORS Configuration](https://socket.io/docs/v4/handling-cors/) | Enables cross-origin connections from static frontends and `localhost` |
| LRU Cache Ordering | [MDN: `Map` Insertion Order](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map) | `delete` + `set` refreshes room recency for `MAX_ROOMS = 10` eviction |
| Cloud Port & Health Checks | [Render Web Services Docs](https://render.com/docs/web-services) | Explains dynamic `process.env.PORT` binding and `/health` readiness checks |
