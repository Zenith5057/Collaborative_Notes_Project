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

// Phase 3: Persistent WebSocket connection lifecycle & logging
io.on('connection', (socket) => {
  const clientOrigin = socket.handshake.headers.origin || 'direct/unknown';
  const transport = socket.conn.transport.name;

  console.log(
    `[Socket.io] Connected: ${socket.id} | origin=${clientOrigin} | transport=${transport} | active=${io.engine.clientsCount}`
  );

  // Confirm connection to the newly joined client and share current active count
  socket.emit('server:welcome', {
    socketId: socket.id,
    phase: 3,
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
    phase: 3,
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
