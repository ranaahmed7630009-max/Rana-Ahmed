import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ResearchHistoryEntry } from '../shared/types';

export class ResearchStore {
  private db: DatabaseSync;

  constructor(dbPath = path.resolve(process.cwd(), 'data', 'ultron_research.db')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS research_cache (
        cache_key TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_research_cache_expires
        ON research_cache(expires_at);

      CREATE TABLE IF NOT EXISTS research_history (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        query TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        citations_count INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_research_history_created
        ON research_history(created_at DESC);
    `);
  }

  public getCached<T>(cacheKey: string, now = Date.now()): T | null {
    const row = this.db
      .prepare(
        `SELECT payload_json, expires_at
         FROM research_cache
         WHERE cache_key = ?`,
      )
      .get(cacheKey) as { payload_json: string; expires_at: number } | undefined;

    if (!row) return null;
    if (row.expires_at <= now) {
      this.db.prepare('DELETE FROM research_cache WHERE cache_key = ?').run(cacheKey);
      return null;
    }

    try {
      return JSON.parse(row.payload_json) as T;
    } catch {
      return null;
    }
  }

  public setCached(
    cacheKey: string,
    kind: string,
    payload: unknown,
    ttlMs: number,
    now = Date.now(),
  ): void {
    const serialized = JSON.stringify(payload);
    this.db
      .prepare(
        `INSERT INTO research_cache (cache_key, kind, payload_json, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           kind = excluded.kind,
           payload_json = excluded.payload_json,
           expires_at = excluded.expires_at,
           created_at = excluded.created_at`,
      )
      .run(cacheKey, kind, serialized, now + Math.max(1000, ttlMs), now);

    // Light periodic cleanup of expired cache entries
    this.db
      .prepare('DELETE FROM research_cache WHERE expires_at <= ?')
      .run(now);
  }

  public saveHistory(entry: {
    kind: ResearchHistoryEntry['kind'];
    query: string;
    title: string;
    summary: string;
    citationsCount: number;
    payload: unknown;
    createdAt?: number;
  }): ResearchHistoryEntry {
    const now = entry.createdAt ?? Date.now();
    const id = `rhist-${now}-${crypto.randomBytes(3).toString('hex')}`;
    const payloadJson = JSON.stringify(entry.payload);

    this.db
      .prepare(
        `INSERT INTO research_history (
          id, kind, query, title, summary, citations_count, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.kind,
        entry.query.slice(0, 500),
        entry.title.slice(0, 300),
        entry.summary.slice(0, 1000),
        Math.max(0, entry.citationsCount),
        payloadJson,
        now,
      );

    // Keep latest 150 history entries to keep DB compact
    this.db
      .prepare(
        `DELETE FROM research_history
         WHERE id NOT IN (
           SELECT id FROM research_history ORDER BY created_at DESC LIMIT 150
         )`,
      )
      .run();

    return {
      id,
      kind: entry.kind,
      query: entry.query,
      title: entry.title,
      summary: entry.summary,
      citationsCount: entry.citationsCount,
      payloadJson,
      createdAt: now,
    };
  }

  public listHistory(limit = 40): ResearchHistoryEntry[] {
    const safeLimit = Math.max(1, Math.min(150, Math.round(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, kind, query, title, summary, citations_count, payload_json, created_at
         FROM research_history
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(safeLimit) as Array<{
      id: string;
      kind: ResearchHistoryEntry['kind'];
      query: string;
      title: string;
      summary: string;
      citations_count: number;
      payload_json: string;
      created_at: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      query: row.query,
      title: row.title,
      summary: row.summary,
      citationsCount: row.citations_count,
      payloadJson: row.payload_json,
      createdAt: row.created_at,
    }));
  }

  public deleteHistoryEntry(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM research_history WHERE id = ?')
      .run(id);
    return Number(res.changes ?? 0) > 0;
  }

  public clearHistory(): void {
    this.db.exec('DELETE FROM research_history;');
  }

  public close(): void {
    this.db.close();
  }
}
