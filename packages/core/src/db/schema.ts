import type { SqliteDatabase } from './database.js'

import { initializePageHistory } from '../engine/page-history.js'

export const SCHEMA_VERSION = 4

export function initializeSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_time INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT,
      pages TEXT NOT NULL DEFAULT '[]',
      alive INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_time INTEGER NOT NULL,
      last_edited_time INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS blocks (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      parent_id TEXT NOT NULL,
      parent_table TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '[]',
      properties TEXT NOT NULL DEFAULT '{}',
      format TEXT NOT NULL DEFAULT '{}',
      alive INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_time INTEGER NOT NULL,
      last_edited_time INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS page_visits (
      page_id TEXT PRIMARY KEY REFERENCES blocks(id) ON DELETE CASCADE,
      last_visited_time INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_visits_recent ON page_visits(last_visited_time DESC);
    CREATE INDEX IF NOT EXISTS idx_blocks_parent ON blocks(parent_id, alive);
    CREATE INDEX IF NOT EXISTS idx_blocks_type ON blocks(type, alive);
    CREATE INDEX IF NOT EXISTS idx_blocks_edited ON blocks(last_edited_time DESC);
    CREATE INDEX IF NOT EXISTS idx_blocks_repeating_templates ON blocks(id)
      WHERE alive = 1 AND type = 'page' AND parent_table = 'collection' AND json_type(format, '$.database_template_repeat') = 'object';

    CREATE TABLE IF NOT EXISTS database_template_runs (
      template_id TEXT PRIMARY KEY,
      last_day TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collections (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      description TEXT,
      icon TEXT,
      cover TEXT,
      schema TEXT NOT NULL DEFAULT '{}',
      template_pages TEXT NOT NULL DEFAULT '[]',
      format TEXT NOT NULL DEFAULT '{}',
      alive INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_time INTEGER NOT NULL,
      last_edited_time INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collections_parent ON collections(parent_id, alive);

    CREATE TABLE IF NOT EXISTS collection_views (
      id TEXT PRIMARY KEY,
      collection_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT 'Default view',
      type TEXT NOT NULL DEFAULT 'table',
      query TEXT NOT NULL DEFAULT '{}',
      format TEXT NOT NULL DEFAULT '{}',
      alive INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_time INTEGER NOT NULL,
      last_edited_time INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collection_views_collection ON collection_views(collection_id, alive);
    CREATE INDEX IF NOT EXISTS idx_collection_views_sidebar_pins
      ON collection_views(json_extract(format, '$.sidebar_pin.pinnedAt'), id)
      WHERE alive = 1 AND json_type(format, '$.sidebar_pin.blockId') = 'text';

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      author TEXT NOT NULL DEFAULT 'user',
      label TEXT NOT NULL DEFAULT '',
      operations TEXT NOT NULL,
      inverse_operations TEXT NOT NULL,
      timestamp INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_ts ON transactions(timestamp DESC);

    CREATE TABLE IF NOT EXISTS block_links (
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      PRIMARY KEY (source_id, target_id)
    );

    CREATE INDEX IF NOT EXISTS idx_block_links_target ON block_links(target_id);

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      block_id TEXT NOT NULL,
      parent_comment_id TEXT,
      text TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      alive INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_time INTEGER NOT NULL,
      last_edited_time INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_comments_block ON comments(block_id, alive);

    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      hash TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      author TEXT,
      relative_path TEXT NOT NULL,
      created_time INTEGER NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS blocks_fts USING fts5(
      block_id UNINDEXED,
      page_id UNINDEXED,
      title,
      body
    );
  `)

  db.runInTransaction(() => {
    if (!db.all<{ name: string }>('PRAGMA table_info(assets)').some(column => column.name === 'author')) {
      db.exec('ALTER TABLE assets ADD COLUMN author TEXT')
    }
    initializePageHistory(db)
  })
  const now = Date.now()
  db.run(
    `INSERT INTO kv_state (key, value, updated_time)
     VALUES ('schema_version', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_time = excluded.updated_time`,
    JSON.stringify(SCHEMA_VERSION),
    now
  )
}
