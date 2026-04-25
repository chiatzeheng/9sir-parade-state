'use strict';

const express = require('express');
const cors    = require('cors');
const path    = require('path');

const exercisesRouter  = require('./routes/exercises');
const personnelRouter  = require('./routes/personnel');
const dailyStateRouter = require('./routes/dailyState');
const pendingRouter    = require('./routes/pending');
const paradeRouter     = require('./routes/parade');
const opsRouter        = require('./routes/ops');

function createServer() {
  const app = express();

  // ── Middleware ────────────────────────────────────────────────────────────
  app.use(cors());
  app.use(express.json());

  // Serve the web dashboard from /public
  app.use(express.static(path.join(__dirname, '../../public')));

  // ── API Routes ────────────────────────────────────────────────────────────
  app.use('/api/exercises',   exercisesRouter);
  app.use('/api/personnel',   personnelRouter);
  app.use('/api/daily-state', dailyStateRouter);
  app.use('/api/pending',     pendingRouter);
  app.use('/api/parade',      paradeRouter);
  app.use('/api/ops',         opsRouter);

  // Health check
  app.get('/api/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

  // SPA fallback — serve index.html for all non-API routes
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../../public/index.html'));
  });

  return app;
}

module.exports = { createServer };
