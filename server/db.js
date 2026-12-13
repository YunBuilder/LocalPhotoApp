const path = require('path')
const fs = require('fs')

const DATA_DIR = process.env.ALBUM_DATA_DIR || path.join(__dirname, '..', 'data')
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
const DB_PATH = process.env.ALBUM_DB || path.join(DATA_DIR, 'album.db')

let Database
try {
  // 优先使用生态成熟的 better-sqlite3（同步 API，零回调）
  Database = require('better-sqlite3')
} catch (e) {
  // 回退到 Node 22 内置 sqlite（实验性，需 --experimental-sqlite）
  const { DatabaseSync } = require('node:sqlite')
  Database = DatabaseSync
}

const db = new Database(DB_PATH)

if (typeof db.pragma === 'function') {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
} else {
  db.exec('PRAGMA foreign_keys = ON')
}

db.exec(`
  CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    last_scan INTEGER
  );

  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    folder_id INTEGER NOT NULL,
    path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    mtime INTEGER NOT NULL,
    size INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    added_at INTEGER NOT NULL,
    FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#6366f1',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS photo_tags (
    photo_id INTEGER NOT NULL,
    tag_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (photo_id, tag_id),
    FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_photos_folder ON photos(folder_id);
  CREATE INDEX IF NOT EXISTS idx_photo_tags_tag ON photo_tags(tag_id);
`)

// better-sqlite3 提供 db.transaction(fn)，内置 node:sqlite 没有 —— 补一个兼容实现
if (typeof db.transaction !== 'function') {
  db.transaction = function (fn) {
    return function (...args) {
      db.exec('BEGIN')
      try {
        const result = fn(...args)
        db.exec('COMMIT')
        return result
      } catch (e) {
        try { db.exec('ROLLBACK') } catch (_) {}
        throw e
      }
    }
  }
}

module.exports = { db, DB_PATH }
