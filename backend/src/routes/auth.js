'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const config = require('../config');
const { httpError } = require('../middleware/errors');
const { sign, publicUser, requireAuth } = require('../middleware/auth');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.authRateLimit, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again in a few minutes.' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

router.post('/register', limiter, async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || String(name).trim().length < 2 || String(name).length > 60) throw httpError(400, 'Please enter your name (2–60 characters).');
  if (!EMAIL.test(String(email || ''))) throw httpError(400, 'Please enter a valid email address.');
  if (typeof password !== 'string' || password.length < 8) throw httpError(400, 'Password must be at least 8 characters.');
  const mail = String(email).trim().toLowerCase();
  if ((await db.find('users', { email: mail })).length) throw httpError(409, 'An account with this email already exists.');
  const user = await db.insert('users', { name: String(name).trim(), email: mail, passwordHash: await bcrypt.hash(password, 11), createdAt: new Date().toISOString() });
  res.status(201).json({ token: sign(user), user: publicUser(user) });
});

router.post('/login', limiter, async (req, res) => {
  const { email, password } = req.body || {};
  const [user] = await db.find('users', { email: String(email || '').trim().toLowerCase() });
  const ok = user && typeof password === 'string' && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) throw httpError(401, 'Incorrect email or password.');
  res.json({ token: sign(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
