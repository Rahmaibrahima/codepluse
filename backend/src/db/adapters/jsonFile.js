'use strict';
/**
 * JSON-file database adapter (zero setup, good for development / demos).
 *
 * Every adapter must implement the same small async interface:
 *   init()
 *   insert(collection, doc)            -> doc (with generated `id` if missing)
 *   findById(collection, id)           -> doc | null
 *   find(collection, filter, opts)     -> doc[]      filter = { field: value } (equality only)
 *                                                    opts   = { sort: { field: 1|-1 }, limit, skip }
 *   count(collection, filter)          -> number
 *   update(collection, id, patch)      -> doc | null (shallow merge)
 *   delete(collection, id)             -> boolean
 *   deleteWhere(collection, filter)    -> number of deleted docs
 *
 * To plug in MongoDB / PostgreSQL / MySQL later, create a new file in this folder that
 * implements these methods and register it in ../index.js. Nothing else changes.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class JsonFileAdapter {
  constructor(file) {
    this.file = file;
    this.data = {};
    this._timer = null;
    this._writing = Promise.resolve();
  }

  async init() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8') || '{}');
      } catch (e) {
        const backup = `${this.file}.corrupt-${Date.now()}`;
        fs.copyFileSync(this.file, backup);
        console.error(`[db] ${this.file} was unreadable, backed up to ${backup} and starting empty.`);
        this.data = {};
      }
    }
    const flush = () => { try { this._flushSync(); } catch (_) { /* ignore */ } };
    process.on('exit', flush);
    process.on('SIGINT', () => { flush(); process.exit(0); });
    process.on('SIGTERM', () => { flush(); process.exit(0); });
  }

  _col(name) { return (this.data[name] ||= {}); }
  _clone(v) { return v == null ? v : structuredClone(v); }
  _match(doc, filter) { return Object.entries(filter || {}).every(([k, v]) => doc[k] === v); }

  _schedule() {
    if (this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this._flushAsync(); }, 150);
  }
  _flushAsync() {
    const json = JSON.stringify(this.data);
    const tmp = `${this.file}.tmp`;
    this._writing = this._writing
      .then(() => fs.promises.writeFile(tmp, json).then(() => fs.promises.rename(tmp, this.file)))
      .catch((e) => console.error('[db] write failed:', e.message));
  }
  _flushSync() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  async insert(collection, doc) {
    const stored = { ...this._clone(doc) };
    stored.id = stored.id || crypto.randomUUID();
    this._col(collection)[stored.id] = stored;
    this._schedule();
    return this._clone(stored);
  }
  async findById(collection, id) { return this._clone(this._col(collection)[id] || null); }
  async find(collection, filter = {}, { sort, limit, skip = 0 } = {}) {
    let rows = Object.values(this._col(collection)).filter((d) => this._match(d, filter));
    if (sort) {
      const [[field, dir]] = Object.entries(sort);
      rows.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * dir);
    }
    rows = rows.slice(skip, limit ? skip + limit : undefined);
    return rows.map((r) => this._clone(r));
  }
  async count(collection, filter = {}) {
    return Object.values(this._col(collection)).filter((d) => this._match(d, filter)).length;
  }
  async update(collection, id, patch) {
    const cur = this._col(collection)[id];
    if (!cur) return null;
    Object.assign(cur, this._clone(patch));
    this._schedule();
    return this._clone(cur);
  }
  async delete(collection, id) {
    const had = !!this._col(collection)[id];
    delete this._col(collection)[id];
    if (had) this._schedule();
    return had;
  }
  async deleteWhere(collection, filter) {
    const col = this._col(collection);
    let n = 0;
    for (const [id, d] of Object.entries(col)) if (this._match(d, filter)) { delete col[id]; n++; }
    if (n) this._schedule();
    return n;
  }
}

module.exports = JsonFileAdapter;
