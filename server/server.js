const express = require('express');

const app = express();

// Render injects process.env.PORT dynamically; fall back to 3000 for local development.
const PORT = process.env.PORT || 3000;

// Basic CORS headers so a locally opened frontend can verify server reachability in Phase 2.
// (Socket.io WebSocket CORS will be configured separately in Phase 3.)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Root baseline route to verify deployment is live
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'collaborative-whiteboard-server',
    phase: 2,
    timestamp: new Date().toISOString()
  });
});

// Health check endpoint (useful for Render's Health Check Path)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    uptime: process.uptime()
  });
});

app.listen(PORT, () => {
  console.log(`Whiteboard server listening on port ${PORT}`);
});
