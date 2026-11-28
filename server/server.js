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

// Phase 4: Payload validation helpers (also prevents invalid data from being broadcast in Phase 5)
const VALID_ORIENTATIONS = new Set(['portrait', 'landscape']);

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value, maxLen = 128) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function validateDrawSegment(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const { pageId, x0, y0, x1, y1, color, size, isEraser } = payload;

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
    x0,
    y0,
    x1,
    y1,
    color,
    size,
    isEraser: Boolean(isEraser)
  };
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

// Phase 3 & 4: Persistent WebSocket lifecycle, validation, and telemetry logging
io.on('connection', (socket) => {
  const clientOrigin = socket.handshake.headers.origin || 'direct/unknown';
  const transport = socket.conn.transport.name;

  console.log(
    `[Socket.io] Connected: ${socket.id} | origin=${clientOrigin} | transport=${transport} | active=${io.engine.clientsCount}`
  );

  // Confirm connection to the newly joined client and share current active count
  socket.emit('server:welcome', {
    socketId: socket.id,
    phase: 5,
    connectedClients: io.engine.clientsCount,
    timestamp: new Date().toISOString()
  });

  // Keep all connected clients updated on active connection count
  io.emit('server:clients', {
    count: io.engine.clientsCount
  });

  // Log transport upgrades (e.g. HTTP long-polling -> WebSocket)
  socket.conn.on('upgrade', (newTransport) => {
    console.log(`[Socket.io] Transport upgraded for ${socket.id}: ${newTransport.name}`);
  });

  // Phase 4 & 5: Receive, validate, and broadcast drawing segments to all other clients
  socket.on('draw:segment', (payload) => {
    const segment = validateDrawSegment(payload);
    if (!segment) {
      console.warn(`[Socket.io] Ignored invalid draw:segment from ${socket.id}`);
      return;
    }

    socket.broadcast.emit('draw:segment', segment);
    console.log(
      `[Socket.io] draw:segment from ${socket.id} | page=${segment.pageId} ` +
      `(${segment.x0.toFixed(1)},${segment.y0.toFixed(1)})->(${segment.x1.toFixed(1)},${segment.y1.toFixed(1)}) ` +
      `size=${segment.size} color=${segment.color} eraser=${segment.isEraser}`
    );
  });

  // Phase 4 & 5: Receive, validate, and broadcast multi-page lifecycle events
  socket.on('page:add', (payload) => {
    const data = validatePageAdd(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:add from ${socket.id}`);
      return;
    }

    socket.broadcast.emit('page:add', data);
    console.log(
      `[Socket.io] page:add from ${socket.id} | page=${data.pageId} orientation=${data.orientation}` +
      (data.index !== undefined ? ` index=${data.index}` : '')
    );
  });

  socket.on('page:delete', (payload) => {
    const data = validatePageDelete(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:delete from ${socket.id}`);
      return;
    }

    socket.broadcast.emit('page:delete', data);
    console.log(`[Socket.io] page:delete from ${socket.id} | page=${data.pageId}`);
  });

  socket.on('page:orientation', (payload) => {
    const data = validatePageOrientationPayload(payload);
    if (!data) {
      console.warn(`[Socket.io] Ignored invalid page:orientation from ${socket.id}`);
      return;
    }

    socket.broadcast.emit('page:orientation', data);
    console.log(
      `[Socket.io] page:orientation from ${socket.id} | page=${data.pageId} orientation=${data.orientation}`
    );
  });

  socket.on('disconnect', (reason) => {
    console.log(
      `[Socket.io] Disconnected: ${socket.id} | reason=${reason} | active=${io.engine.clientsCount}`
    );
    io.emit('server:clients', {
      count: io.engine.clientsCount
    });
  });
});

// Root baseline route to verify deployment is live
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'collaborative-whiteboard-server',
    phase: 5,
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
