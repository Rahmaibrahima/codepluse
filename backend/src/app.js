'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const ai = require('./services/ai');
const { notFound, errorHandler } = require('./middleware/errors');

const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(express.json({ limit: '200kb' }));

app.get('/api/health', (req, res) => res.json({ status: 'ok', ai: ai.enabled(), maxUploadMb: config.maxUploadMb, time: new Date().toISOString() }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/projects', require('./routes/projects'));
app.use('/api/analyses', require('./routes/analyses'));
const pipeline = require('./routes/pipeline');
app.use('/api/ci', pipeline.webhook);                  // public:  POST /api/ci/webhook/:token (secret project token)
app.use('/api', pipeline.router);                      // authenticated pipeline routes
app.use('/api', require('./routes/stats'));
app.use('/api', notFound);

app.use(express.static(config.frontendDir));
app.use(errorHandler);

module.exports = app;
