import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type { VisionHistoryEntry } from '../shared/types.ts';

export class VisionStore {
  private readonly db: DatabaseSync;

  constructor(dbPath?: string) {
    const resolved = dbPath ?? path.resolve(process.cwd(), 'data', 'ultron_vision.db');
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    this.db = new DatabaseSync(resolved);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS vision_history (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        label TEXT NOT NULL,
        question TEXT,
        summary TEXT NOT NULL,
        text_preview TEXT,
        object_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_vision_history_created
        ON vision_history(created_at DESC);
    `);
  }

  public recordHistory(entry: {
    kind: VisionHistoryEntry['kind'];
    label: string;
    question?: string | null;
    summary: string;
    textPreview?: string | null;
    objectCount?: number;
    createdAt?: number;
  }): VisionHistoryEntry {
    const id = `vh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const createdAt = entry.createdAt ?? Date.now();
    // Privacy rule: never store raw images/documents on disk—only redacted metadata & short summary preview
    const safeLabel = entry.label.slice(0, 140);
    const safeQuestion = entry.question ? entry.question.slice(0, 300) : null;
    const safeSummary = entry.summary.slice(0, 600);
    const safePreview = entry.textPreview ? entry.textPreview.slice(0, 260) : null;
    const objectCount = Math.max(0, Math.round(entry.objectCount ?? 0));

    this.db
      .prepare(
        `INSERT INTO vision_history (id, kind, label, question, summary, text_preview, object_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.kind,
        safeLabel,
        safeQuestion,
        safeSummary,
        safePreview,
        objectCount,
        createdAt,
      );

    this.db.exec(`
      DELETE FROM vision_history
      WHERE id NOT IN (
        SELECT id FROM vision_history ORDER BY created_at DESC LIMIT 120
      );
    `);

    return {
      id,
      kind: entry.kind,
      label: safeLabel,
      question: safeQuestion,
      summary: safeSummary,
      textPreview: safePreview,
      objectCount,
      createdAt,
    };
  }

  public listHistory(limit = 40): VisionHistoryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, kind, label, question, summary, text_preview, object_count, created_at
         FROM vision_history
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(Math.max(1, Math.min(120, limit))) as Array<{
      id: string;
      kind: VisionHistoryEntry['kind'];
      label: string;
      question: string | null;
      summary: string;
      text_preview: string | null;
      object_count: number;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      question: r.question,
      summary: r.summary,
      textPreview: r.text_preview,
      objectCount: r.object_count,
      createdAt: r.created_at,
    }));
  }

  public deleteHistoryEntry(id: string): boolean {
    const res = this.db
      .prepare('DELETE FROM vision_history WHERE id = ?')
      .run(id);
    return res.changes > 0;
  }

  public clearHistory(): void {
    this.db.exec('DELETE FROM vision_history');
  }

  public close(): void {
    this.db.close();
  }
}
