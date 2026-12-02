'use strict';
/**
 * PostgreSQL adapter. Same interface as jsonFile.js, so services and routes do not change.
 *
 *   DB_DRIVER=postgres
 *   DATABASE_URL=postgres://user:password@localhost:5432/codepulse
 *
 * Each collection maps to a real table (see database/schema.sql). Known fields are stored in typed
 * columns with foreign keys and cascading deletes; any other field lands in the table's `extra` JSONB
 * column, so the adapter stays generic and never loses data.
 */
const fs = require('fs');
const crypto = require('crypto');
const { Pool } = require('pg');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// field -> [column, type]   types: uuid | text | int | ts | json
const TABLES = {
  users: {
    table: 'users',
    fields: { id: ['id', 'uuid'], name: ['name', 'text'], email: ['email', 'text'], passwordHash: ['password_hash', 'text'], createdAt: ['created_at', 'ts'] },
  },
  projects: {
    table: 'projects',
    fields: {
      id: ['id', 'uuid'], ownerId: ['owner_id', 'uuid'], name: ['name', 'text'], description: ['description', 'text'],
      language: ['language', 'text'], languageLabel: ['language_label', 'text'], ciToken: ['ci_token', 'text'],
      latestAnalysisId: ['latest_analysis_id', 'uuid'], createdAt: ['created_at', 'ts'], updatedAt: ['updated_at', 'ts'],
    },
  },
  analyses: {
    table: 'analysis_runs',
    fields: {
      id: ['id', 'uuid'], projectId: ['project_id', 'uuid'], ownerId: ['owner_id', 'uuid'], status: ['status', 'text'],
      createdAt: ['created_at', 'ts'], source: ['source', 'json'], summary: ['summary', 'json'], health: ['health', 'json'],
    },
  },
  analysisDetails: {
    table: 'analysis_details',
    fields: {
      id: ['id', 'uuid'], projectId: ['project_id', 'uuid'], ownerId: ['owner_id', 'uuid'], metrics: ['metrics', 'json'],
      files: ['files', 'json'], uml: ['uml', 'json'], smells: ['smells', 'json'], recommendations: ['recommendations', 'json'],
      patterns: ['patterns', 'json'], warnings: ['warnings', 'json'], skipped: ['skipped', 'json'],
    },
  },
  pipelineRuns: {
    table: 'pipeline_runs',
    fields: {
      id: ['id', 'uuid'], projectId: ['project_id', 'uuid'], ownerId: ['owner_id', 'uuid'], source: ['source', 'text'],
      status: ['status', 'text'], branch: ['branch', 'text'], commit: ['commit', 'text'], durationSec: ['duration_sec', 'int'],
      tests: ['tests', 'json'], failureReason: ['failure_reason', 'text'], externalId: ['external_id', 'text'], startedAt: ['started_at', 'ts'],
    },
  },
  activities: {
    table: 'activities',
    fields: {
      id: ['id', 'uuid'], ownerId: ['owner_id', 'uuid'], projectId: ['project_id', 'uuid'], type: ['type', 'text'],
      title: ['title', 'text'], detail: ['detail', 'text'], createdAt: ['created_at', 'ts'],
    },
  },
};

class PostgresAdapter {
  constructor(url, { schemaFile, poolSize = 10 } = {}) {
    if (!url) throw new Error('DATABASE_URL is required when DB_DRIVER=postgres (e.g. postgres://user:pass@localhost:5432/codepulse).');
    this.url = url;
    this.schemaFile = schemaFile;
    this.pool = new Pool({ connectionString: url, max: poolSize });
  }

  async init() {
    const sql = fs.readFileSync(this.schemaFile, 'utf8');
    try {
      await this.pool.query(sql);
    } catch (e) {
      throw new Error(`Could not prepare the PostgreSQL schema (${e.message}). Check DATABASE_URL and that the database exists.`);
    }
  }

  async close() { await this.pool.end(); }

  // ------------------------------------------------------------------ mapping helpers
  _meta(collection) {
    const m = TABLES[collection];
    if (!m) throw new Error(`Unknown collection "${collection}"`);
    return m;
  }

  _toDb(type, v) {
    if (v === undefined) return null;
    if (v === null) return null;
    if (type === 'json') return JSON.stringify(v);
    if (type === 'ts') return new Date(v);
    return v;
  }

  _fromRow(meta, row) {
    if (!row) return null;
    const doc = { ...(row.extra || {}) };
    for (const [field, [col, type]] of Object.entries(meta.fields)) {
      let v = row[col];
      if (v === undefined) continue;
      if (type === 'ts' && v instanceof Date) v = v.toISOString();
      doc[field] = v;
    }
    return doc;
  }

  _split(meta, doc) {
    const cols = []; const vals = []; const extra = {};
    for (const [k, v] of Object.entries(doc)) {
      const f = meta.fields[k];
      if (f) { cols.push(f[0]); vals.push(this._toDb(f[1], v)); } else if (v !== undefined) extra[k] = v;
    }
    return { cols, vals, extra };
  }

  /** WHERE clause for an equality filter. Returns null when the filter can never match (e.g. a non-UUID id). */
  _where(meta, filter, params) {
    const parts = [];
    for (const [k, v] of Object.entries(filter || {})) {
      const f = meta.fields[k];
      if (f) {
        if (v === null || v === undefined) { parts.push(`${f[0]} IS NULL`); continue; }
        if (f[1] === 'uuid' && !UUID_RE.test(String(v))) return null;
        params.push(this._toDb(f[1], v));
        parts.push(`${f[0]} = $${params.length}`);
      } else {
        params.push(JSON.stringify({ [k]: v }));
        parts.push(`extra @> $${params.length}::jsonb`);
      }
    }
    return parts.length ? `WHERE ${parts.join(' AND ')}` : '';
  }

  _orderBy(meta, sort) {
    if (!sort) return '';
    const [[field, dir]] = Object.entries(sort);
    const f = meta.fields[field];
    const expr = f ? f[0] : `extra->>'${String(field).replace(/'/g, "''")}'`;
    return ` ORDER BY ${expr} ${dir < 0 ? 'DESC' : 'ASC'} NULLS LAST`;
  }

  // ------------------------------------------------------------------ interface
  async insert(collection, doc) {
    const meta = this._meta(collection);
    const stored = { ...doc, id: doc.id || crypto.randomUUID() };
    const { cols, vals, extra } = this._split(meta, stored);
    cols.push('extra'); vals.push(JSON.stringify(extra));
    const ph = vals.map((_, i) => `$${i + 1}`).join(', ');
    const { rows } = await this.pool.query(`INSERT INTO ${meta.table} (${cols.join(', ')}) VALUES (${ph}) RETURNING *`, vals);
    return this._fromRow(meta, rows[0]);
  }

  async findById(collection, id) {
    const meta = this._meta(collection);
    if (!UUID_RE.test(String(id || ''))) return null;
    const { rows } = await this.pool.query(`SELECT * FROM ${meta.table} WHERE id = $1`, [id]);
    return this._fromRow(meta, rows[0]);
  }

  async find(collection, filter = {}, { sort, limit, skip = 0 } = {}) {
    const meta = this._meta(collection);
    const params = [];
    const where = this._where(meta, filter, params);
    if (where === null) return [];
    let sql = `SELECT * FROM ${meta.table} ${where}${this._orderBy(meta, sort)}`;
    if (limit) { params.push(limit); sql += ` LIMIT $${params.length}`; }
    if (skip) { params.push(skip); sql += ` OFFSET $${params.length}`; }
    const { rows } = await this.pool.query(sql, params);
    return rows.map((r) => this._fromRow(meta, r));
  }

  async count(collection, filter = {}) {
    const meta = this._meta(collection);
    const params = [];
    const where = this._where(meta, filter, params);
    if (where === null) return 0;
    const { rows } = await this.pool.query(`SELECT COUNT(*)::int AS n FROM ${meta.table} ${where}`, params);
    return rows[0].n;
  }

  async update(collection, id, patch) {
    const meta = this._meta(collection);
    if (!UUID_RE.test(String(id || ''))) return null;
    const { id: _ignore, ...rest } = patch || {};
    const { cols, vals, extra } = this._split(meta, rest);
    const sets = cols.map((c, i) => `${c} = $${i + 1}`);
    vals.push(JSON.stringify(extra)); sets.push(`extra = extra || $${vals.length}::jsonb`);
    vals.push(id);
    const { rows } = await this.pool.query(`UPDATE ${meta.table} SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals);
    return this._fromRow(meta, rows[0]);
  }

  async delete(collection, id) {
    const meta = this._meta(collection);
    if (!UUID_RE.test(String(id || ''))) return false;
    const { rowCount } = await this.pool.query(`DELETE FROM ${meta.table} WHERE id = $1`, [id]);
    return rowCount > 0;
  }

  async deleteWhere(collection, filter) {
    const meta = this._meta(collection);
    const params = [];
    const where = this._where(meta, filter, params);
    if (where === null) return 0;
    if (!where) throw new Error('deleteWhere needs a filter');
    const { rowCount } = await this.pool.query(`DELETE FROM ${meta.table} ${where}`, params);
    return rowCount;
  }
}

module.exports = PostgresAdapter;
module.exports.TABLES = TABLES;
