'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');
const db = require('../db');
const { httpError } = require('./errors');

const sign = (user) => jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt });

async function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) throw httpError(401, 'Please sign in to continue.');
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); }
  catch (_) { throw httpError(401, 'Your session has expired. Please sign in again.'); }
  const user = await db.findById('users', payload.sub);
  if (!user) throw httpError(401, 'Account not found. Please sign in again.');
  req.user = user;
  next();
}

module.exports = { sign, publicUser, requireAuth };
