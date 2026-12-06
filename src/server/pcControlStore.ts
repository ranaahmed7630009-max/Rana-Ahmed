import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type {
  PcActionLogEntry,
  PcConfirmationChallenge,
  PcPermissionsConfig,
  PcRootKey,
} from '../shared/types.ts';

export const DEFAULT_PC_PERMISSIONS: PcPermissionsConfig = {
  allowAppLaunch: true,
  allowAppClose: true,
  allowFileRead: true,
  allowFileWrite: true,
  allowFileDelete: true,
  allowCommandExecution: true,
  allowVolumeAndMedia: true,
  allowScreenshotCapture: true,
  allowPowerActions: true,
  requireConfirmForCloseApp: true,
  requireConfirmForDeleteOrOverwrite: true,
  requireConfirmForShareScreenshot: true,
  requireConfirmForPowerActions: true,
};

interface PendingChallengeRecord {
  confirmToken: string;
  actionType: PcConfirmationChallenge['actionType'];
  target: string;
  question: string;
  expiresAt: number;
}

export class PcControlStore {
  private readonly db: DatabaseSync;
  private readonly challenges = new Map<string, PendingChallengeRecord>();

  constructor(dbPath?: string) {
    const resolvedPath = dbPath
      ? path.resolve(dbPath)
      : process.env.ULTRON_PC_DB_PATH
        ? path.resolve(process.env.ULTRON_PC_DB_PATH)
        : path.resolve(process.cwd(), 'data', 'ultron_pc_control.db');

    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    this.db = new DatabaseSync(resolvedPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pc_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pc_action_logs (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        status TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_pc_logs_created ON pc_action_logs(created_at DESC);
    `);
  }

  public close(): void {
    this.db.close();
  }

  public getPermissions(): PcPermissionsConfig {
    const row = this.db
      .prepare('SELECT value_json FROM pc_settings WHERE key = ?')
      .get('permissions') as { value_json: string } | undefined;

    if (!row) {
      return { ...DEFAULT_PC_PERMISSIONS };
    }
    try {
      const parsed = JSON.parse(row.value_json) as Partial<PcPermissionsConfig>;
      return {
        ...DEFAULT_PC_PERMISSIONS,
        ...parsed,
        // Safety baseline: power actions always require confirmation
        requireConfirmForPowerActions: true,
      };
    } catch {
      return { ...DEFAULT_PC_PERMISSIONS };
    }
  }

  public updatePermissions(
    patch: Partial<PcPermissionsConfig>,
  ): PcPermissionsConfig {
    const current = this.getPermissions();
    const next: PcPermissionsConfig = {
      ...current,
      ...patch,
      // Never allow disabling shutdown/restart confirmation
      requireConfirmForPowerActions: true,
    };
    this.db
      .prepare(
        `INSERT INTO pc_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run('permissions', JSON.stringify(next), Date.now());
    return next;
  }

  public getScreenshotFolderRoot(): PcRootKey {
    const row = this.db
      .prepare('SELECT value_json FROM pc_settings WHERE key = ?')
      .get('screenshot_root') as { value_json: string } | undefined;
    if (!row) return 'screenshots';
    try {
      const val = JSON.parse(row.value_json) as string;
      if (
        val === 'screenshots' ||
        val === 'pictures' ||
        val === 'desktop' ||
        val === 'downloads' ||
        val === 'documents' ||
        val === 'workspace'
      ) {
        return val;
      }
      return 'screenshots';
    } catch {
      return 'screenshots';
    }
  }

  public setScreenshotFolderRoot(rootKey: PcRootKey): PcRootKey {
    this.db
      .prepare(
        `INSERT INTO pc_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run('screenshot_root', JSON.stringify(rootKey), Date.now());
    return rootKey;
  }

  public recordLog(
    entry: Omit<PcActionLogEntry, 'id' | 'createdAt'>,
  ): PcActionLogEntry {
    const full: PcActionLogEntry = {
      ...entry,
      id: `pclog-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: Date.now(),
    };
    this.db
      .prepare(
        `INSERT INTO pc_action_logs (id, category, action, target, status, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        full.id,
        full.category,
        full.action,
        full.target,
        full.status,
        full.detail,
        full.createdAt,
      );
    return full;
  }

  public listLogs(limit = 60): PcActionLogEntry[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, category, action, target, status, detail, created_at
         FROM pc_action_logs
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(safeLimit) as Array<{
      id: string;
      category: PcActionLogEntry['category'];
      action: string;
      target: string;
      status: PcActionLogEntry['status'];
      detail: string;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      category: r.category,
      action: r.action,
      target: r.target,
      status: r.status,
      detail: r.detail,
      createdAt: r.created_at,
    }));
  }

  public createConfirmationChallenge(
    actionType: PcConfirmationChallenge['actionType'],
    target: string,
    question: string,
  ): PcConfirmationChallenge {
    const now = Date.now();
    for (const [k, v] of this.challenges.entries()) {
      if (v.expiresAt < now) {
        this.challenges.delete(k);
      }
    }
    const confirmToken = crypto.randomBytes(16).toString('hex');
    const expiresAt = now + 5 * 60 * 1000;
    this.challenges.set(confirmToken, {
      confirmToken,
      actionType,
      target,
      question,
      expiresAt,
    });
    return {
      requiresConfirmation: true,
      confirmToken,
      actionType,
      question,
      target,
      expiresAt,
    };
  }

  public consumeConfirmationToken(
    confirmToken: string,
    expectedActionType: PcConfirmationChallenge['actionType'],
    expectedTarget?: string,
  ): boolean {
    const rec = this.challenges.get(confirmToken);
    if (!rec) return false;
    this.challenges.delete(confirmToken);
    if (rec.expiresAt < Date.now()) return false;
    if (rec.actionType !== expectedActionType) return false;
    if (expectedTarget !== undefined && rec.target !== expectedTarget) return false;
    return true;
  }
}
