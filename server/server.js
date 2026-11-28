const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const httpServer = http.createServer(app);

// Render injects process.env.PORT dynamically; fall back to 3000 for local development.
const PORT = process.env.PORT || 3000;

// Optional comma-separated list of allowed origins for production hardening (e.g., on Render).
// Defaults to '*' so local file://, localhost, and hosted clients can connect without friction.
const allowedOriginsEnv = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;

const corsOrigin = allowedOriginsEnv && allowedOriginsEnv.length > 0
  ? allowedOriginsEnv
  : '*';

// Express HTTP CORS middleware (used by /, /health, and preflight checks)
app.use((req, res, next) => {
  const requestOrigin = req.headers.origin;
  if (corsOrigin === '*') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (requestOrigin && corsOrigin.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Socket.io server attached to the shared HTTP server
const io = new Server(httpServer, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST']
  }
});

// Phase 4–6: Payload validation & in-memory room state helpers
const VALID_ORIENTATIONS = new Set(['portrait', 'landscape']);
const MAX_ROOMS = 10;
const MAX_STROKES_PER_ROOM = 100000;
const roomBoards = new Map(); // roomId -> { pages: [{ id, orientation, strokes }], totalStrokes }

function sanitizeRoomId(rawRoom) {
  if (typeof rawRoom !== 'string') return 'main';
  const cleaned = rawRoom.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'main';
}

function getRoomClientCount(roomId) {
  return io.sockets.adapter.rooms.get(roomId)?.size || 0;
}

function createInitialRoomBoard() {
  return {
    pages: [{ id: 'page-1', orientation: 'portrait', strokes: [] }],
    totalStrokes: 0
  };
}

function evictOldestRoomIfNeeded() {
  while (roomBoards.size >= MAX_ROOMS) {
    let victimKey = null;
    for (const key of roomBoards.keys()) {
      if (getRoomClientCount(key) === 0) {
        victimKey = key;
        break;
      }
    }
    if (!victimKey) {
      victimKey = roomBoards.keys().next().value;
    }
    if (!victimKey) break;
    roomBoards.delete(victimKey);
    console.log(`[Socket.io] Evicted room=${victimKey} (maxRooms=${MAX_ROOMS})`);
  }
}

function getOrCreateRoomBoard(roomId) {
  if (roomBoards.has(roomId)) {
    const existing = roomBoards.get(roomId);
    // Refresh insertion order for LRU eviction.
    roomBoards.delete(roomId);
    roomBoards.set(roomId, existing);
    return existing;
  }

  evictOldestRoomIfNeeded();
  const created = createInitialRoomBoard();
  roomBoards.set(roomId, created);
  return created;
}

function recordRoomDrawSegment(roomId, segment) {
  const board = getOrCreateRoomBoard(roomId);
  let page = board.pages.find((p) => p.id === segment.pageId);
  if (!page) {
    page = { id: segment.pageId, orientation: 'portrait', strokes: [] };
    board.pages.push(page);
  }

  if (board.totalStrokes >= MAX_STROKES_PER_ROOM) {
    const oldestNonEmptyPage = board.pages.find((p) => p.strokes.length > 0);
    if (oldestNonEmptyPage) {
      oldestNonEmptyPage.strokes.shift();
      board.totalStrokes = Math.max(0, board.totalStrokes - 1);
    }
  }

  page.strokes.push({
    ...(segment.strokeId ? { strokeId: segment.strokeId } : {}),
    x0: segment.x0,
    y0: segment.y0,
    x1: segment.x1,
    y1: segment.y1,
    color: segment.color,
    size: segment.size,
    isEraser: segment.isEraser
  });
  board.totalStrokes += 1;
}

function recordRoomDrawUndo(roomId, data) {
  const board = getOrCreateRoomBoard(roomId);
  const page = board.pages.find((p) => p.id === data.pageId);
  if (!page) return;

  const prevCount = page.strokes.length;
  page.strokes = page.strokes.filter((s) => s.strokeId !== data.strokeId);
  const removedCount = prevCount - page.strokes.length;
  if (removedCount > 0) {
    board.totalStrokes = Math.max(0, board.totalStrokes - removedCount);
  }
}

function recordRoomPageAdd(roomId, data) {
  const board = getOrCreateRoomBoard(roomId);
  if (board.pages.some((p) => p.id === data.pageId)) return;

  const insertIndex = Number.isInteger(data.index)
    ? Math.min(Math.max(data.index, 0), board.pages.length)
    : board.pages.length;

  board.pages.splice(insertIndex, 0, {
    id: data.pageId,
    orientation: data.orientation,
    strokes: []
  });
}

function recordRoomPageDelete(roomId, data) {
  const board = getOrCreateRoomBoard(roomId);
  const idx = board.pages.findIndex((p) => p.id === data.pageId);
  if (idx === -1) return;

  if (board.pages.length <= 1) {
    board.totalStrokes = Math.max(0, board.totalStrokes - board.pages[0].strokes.length);
    board.pages[0].strokes = [];
    return;
  }

  const [removed] = board.pages.splice(idx, 1);
  board.totalStrokes = Math.max(0, board.totalStrokes - removed.strokes.length);
}

function recordRoomPageOrientation(roomId, data) {
  const board = getOrCreateRoomBoard(roomId);
  const page = board.pages.find((p) => p.id === data.pageId);
  if (!page) return;
  page.orientation = data.orientation;
}

function recordRoomClear(roomId, data) {
  const board = getOrCreateRoomBoard(roomId);
  if (data.all) {
    board.pages = [{ id: 'page-1', orientation: 'portrait', strokes: [] }];
    board.totalStrokes = 0;
    return;
  }

  const page = board.pages.find((p) => p.id === data.pageId);
  if (!page) return;
  board.totalStrokes = Math.max(0, board.totalStrokes - page.strokes.length);
  page.strokes = [];
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value, maxLen = 128) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function validateDrawSegment(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const { pageId, strokeId, x0, y0, x1, y1, color, size, isEraser } = payload;

  if (
    !isNonEmptyString(pageId) ||
    !isFiniteNumber(x0) ||
    !isFiniteNumber(y0) ||
    !isFiniteNumber(x1) ||
    !isFiniteNumber(y1) ||
    !isNonEmptyString(color, 32) ||
    !isFiniteNumber(size) ||
    size <= 0 ||
    size > 100
  ) {
    return null;
  }

  return {
    pageId,
    ...(isNonEmptyString(strokeId) ? { strokeId } : {}),
    x0,
    y0,
    x1,
    y1,
    color,
    size,
    isEraser: Boolean(isEraser)
  };
}

function validateDrawUndo(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const { pageId, strokeId } = payload;
  if (!isNonEmptyString(pageId) || !isNonEmptyString(strokeId)) {
    return null;
  }
  return { pageId, strokeId };
}

function validatePageOrientationPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const { pageId, orientation } = payload;
  if (!isNonEmptyString(pageId) || !VALID_ORIENTATIONS.has(orientation)) {
    return null;
  }
  return { pageId, orientation };
}

function validatePageAdd(payload) {
  const base = validatePageOrientationPayload(payload);
  if (!base) return null;
  const index = Number.isInteger(payload.index) && payload.index >= 0 ? payload.index : undefined;
  return index !== undefined ? { ...base, index } : base;
}

function validatePageDelete(payload) {
  if (!payload || typeof payload !== 'object' || !isNonEmptyString(payload.pageId)) {
    return null;
  }
  return { pageId: payload.pageId };
}

function validateClearPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.all === true) {
    return { all: true };
  }
  if (isNonEmptyString(payload.pageId)) {
    return { pageId: payload.pageId };
  }
  return null;
}

// Phase 3–6: Persistent WebSocket lifecycle, room isolation, validation, and broadcasting
io.on('connection', (socket) => {
  const clientOrigin = socket.handshake.headers.origin || 'direct/unknown';
  const transport = socket.conn.transport.name;
  const roomId = sanitizeRoomId(socket.handshake.query?.room);

  socket.join(roomId);
  const roomBoard = getOrCreateRoomBoard(roomId);
  const roomCount = getRoomClientCount(roomId);

  console.log(
    `[Socket.io] Connected: ${socket.id} | room=${roomId} | origin=${clientOrigin} | transport=${transport} | roomActive=${roomCount} | totalActive=${io.engine.clientsCount}`
  );

  // Confirm connection to the newly joined client and share current room client count
  socket.emit('server:welcome', {
    socketId: socket.id,
    phase: 6,
    roomId,
    connectedClients: roomCount,
    timestamp: new Date().toISOString()
  });

  // Sync existing room pages & strokes to late joiners / room switchers
  socket.emit('board:sync', {
    roomId,
    pages: roomBoard.pages
  });

  // Keep all clients in this room updated on active connection count
  io.to(roomId).emit('server:clients', {
    roomId,
    count: roomCount
  });

  // Log transport upgrades (e.g. HTTP long-polling -> WebSocket)
  socket.conn.on('upgrade', (newTransport) => {
    console.log(`[Socket.io] Transport upgraded for ${socket.id}: ${newTransport.name}`);
  });

  // Phase 4 & 5: Receive, validate, cache, and broadcast drawing segments within the room
  socket.on('draw:segment', (payload) => {
    const segment = validateDrawSegment(payload);
    if (!segment) {
      console.warn(`[Socket.io] Ignored invalid draw:segment from ${socket.id}`);
      return;
    }

    recordRoomDrawSegment(roomId, segment);
    socket.to(roomId).emit('draw:segment', segment);
  });

  // Per-machine local undo broadcast: removes only the specified strokeId on other clients
  socket.on('draw:undo', (payload) => {
    const data = validateDrawUndo(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid draw:undo from ${socket.id}`);
      return;
    }

    recordRoomDrawUndo(roomId, data);
    socket.to(roomId).emit('draw:undo', data);
  });

  // Phase 4 & 5: Receive, validate, cache, and broadcast multi-page lifecycle events within the room
  socket.on('page:add', (payload) => {
    const data = validatePageAdd(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:add from ${socket.id}`);
      return;
    }

    recordRoomPageAdd(roomId, data);
    socket.to(roomId).emit('page:add', data);
    console.log(
      `[Socket.io] page:add from ${socket.id} (room=${roomId}) | page=${data.pageId} orientation=${data.orientation}` +
      (data.index !== undefined ? ` index=${data.index}` : '')
    );
  });

  socket.on('page:delete', (payload) => {
    const data = validatePageDelete(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:delete from ${socket.id}`);
      return;
    }

    recordRoomPageDelete(roomId, data);
    socket.to(roomId).emit('page:delete', data);
    console.log(`[Socket.io] page:delete from ${socket.id} (room=${roomId}) | page=${data.pageId}`);
  });

  socket.on('page:orientation', (payload) => {
    const data = validatePageOrientationPayload(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:orientation from ${socket.id}`);
      return;
    }

    recordRoomPageOrientation(roomId, data);
    socket.to(roomId).emit('page:orientation', data);
    console.log(
      `[Socket.io] page:orientation from ${socket.id} (room=${roomId}) | page=${data.pageId} orientation=${data.orientation}`
    );
  });

  // Phase 6: Global clear (single page or entire board) cached and broadcast within the room
  socket.on('clear', (payload) => {
    const data = validateClearPayload(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid clear from ${socket.id}`);
      return;
    }

    recordRoomClear(roomId, data);
    socket.to(roomId).emit('clear', data);
    console.log(
      `[Socket.io] clear from ${socket.id} (room=${roomId}) | ` +
      (data.all ? 'all=true' : `page=${data.pageId}`)
    );
  });

  socket.on('disconnect', (reason) => {
    const remainingInRoom = getRoomClientCount(roomId);
    console.log(
      `[Socket.io] Disconnected: ${socket.id} | room=${roomId} | reason=${reason} | roomActive=${remainingInRoom} | totalActive=${io.engine.clientsCount}`
    );
    io.to(roomId).emit('server:clients', {
      roomId,
      count: remainingInRoom
    });
  });
});

// Root baseline route to verify deployment is live
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'collaborative-whiteboard-server',
    phase: 6,
    websocket: 'socket.io',
    connectedClients: io.engine.clientsCount,
    timestamp: new Date().toISOString()
  });
});

// Health check endpoint (useful for Render's Health Check Path)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    uptime: process.uptime(),
    connectedClients: io.engine.clientsCount
  });
});

httpServer.listen(PORT, () => {
  console.log(`Whiteboard HTTP + Socket.io server listening on port ${PORT}`);
});
