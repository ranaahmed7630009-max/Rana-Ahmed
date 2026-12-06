import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import {
  analyzeErrorLogDeterministic,
  getDevStackTemplate,
  isProtectedSystemWritePath,
  isSensitiveDevPath,
  resolveSafeDevPath,
  validateDevTerminalCommand,
} from '../core/DeveloperLogic.ts';
import type {
  DevErrorAnalysisResult,
  DevStackTemplateId,
  DevTerminalRunResult,
  DevTreeEntry,
  DevWorkspaceBackup,
  ProjectFile,
} from '../shared/types.ts';

const execFileAsync = promisify(execFile);
const CODING_MODEL = 'gemini-4-hydrogen';

const SKIP_WALK_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.playwright-cli',
  'data',
  '__pycache__',
  '.venv',
  'venv',
]);

interface PendingDevConfirm {
  token: string;
  action: 'write_overwrite' | 'rename' | 'delete' | 'run_command' | 'scaffold';
  target: string;
  digest?: string;
  expiresAt: number;
}

export interface DevFileMutationResult {
  ok: boolean;
  requiresConfirmation?: boolean;
  confirmToken?: string;
  question?: string;
  diffSummary?: string;
  backup?: DevWorkspaceBackup;
  relativePath?: string;
  newPath?: string;
  created?: boolean;
  overwritten?: boolean;
  message?: string;
}

export interface DeveloperServiceOptions {
  workspaceRoot?: string;
  dbPath?: string;
  backupDir?: string;
}

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function inferLanguageFromFilename(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
      return 'css';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'ts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'jsx':
      return 'jsx';
    case 'py':
      return 'python';
    case 'json':
      return 'json';
    case 'sql':
      return 'sql';
    case 'md':
      return 'markdown';
    default:
      return 'plaintext';
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class DeveloperService {
  private readonly workspaceRoot: string;
  private readonly backupDir: string;
  private readonly db: DatabaseSync;
  private readonly confirmations = new Map<string, PendingDevConfirm>();

  constructor(options: DeveloperServiceOptions = {}) {
    this.workspaceRoot = path.resolve(options.workspaceRoot ?? process.cwd());
    const dataDir = path.resolve(this.workspaceRoot, 'data');
    const resolvedDbPath = options.dbPath
      ? path.resolve(options.dbPath)
      : process.env.ULTRON_DEV_DB_PATH
        ? path.resolve(process.env.ULTRON_DEV_DB_PATH)
        : path.join(dataDir, 'ultron_dev.db');

    this.backupDir = options.backupDir
      ? path.resolve(options.backupDir)
      : path.join(path.dirname(resolvedDbPath), 'dev_backups');

    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });

    this.db = new DatabaseSync(resolvedDbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS dev_backups (
        id TEXT PRIMARY KEY,
        target_path TEXT NOT NULL,
        backup_file TEXT NOT NULL,
        reason TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_dev_backups_created ON dev_backups(created_at DESC);

      CREATE TABLE IF NOT EXISTS dev_command_logs (
        id TEXT PRIMARY KEY,
        command TEXT NOT NULL,
        executable TEXT NOT NULL,
        exit_code INTEGER,
        stdout_preview TEXT NOT NULL,
        stderr_preview TEXT NOT NULL,
        duration_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_dev_cmd_created ON dev_command_logs(created_at DESC);
    `);
  }

  public close(): void {
    this.db.close();
  }

  private issueConfirmToken(
    action: PendingDevConfirm['action'],
    target: string,
    digest?: string,
  ): string {
    const now = Date.now();
    for (const [k, rec] of this.confirmations.entries()) {
      if (rec.expiresAt < now) this.confirmations.delete(k);
    }
    const token = crypto.randomBytes(16).toString('hex');
    this.confirmations.set(token, {
      token,
      action,
      target,
      digest,
      expiresAt: now + 5 * 60 * 1000,
    });
    return token;
  }

  private consumeConfirmToken(
    token: string | undefined,
    action: PendingDevConfirm['action'],
    target: string,
    digest?: string,
  ): boolean {
    if (!token) return false;
    const rec = this.confirmations.get(token);
    if (!rec) return false;
    if (rec.expiresAt < Date.now()) {
      this.confirmations.delete(token);
      return false;
    }
    if (rec.action !== action || rec.target !== target) return false;
    if (digest !== undefined && rec.digest !== digest) return false;
    this.confirmations.delete(token);
    return true;
  }

  private createFileBackup(fullPath: string, relativePath: string, reason: string): DevWorkspaceBackup {
    const content = fs.readFileSync(fullPath);
    const id = `devbak-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const safeName = relativePath.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80);
    const backupFile = `${id}_${safeName}.bak`;
    const backupFullPath = path.join(this.backupDir, backupFile);
    fs.writeFileSync(backupFullPath, content);

    const createdAt = Date.now();
    const sizeBytes = content.byteLength;
    this.db
      .prepare(
        `INSERT INTO dev_backups (id, target_path, backup_file, reason, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, relativePath, backupFile, reason, sizeBytes, createdAt);

    return {
      id,
      targetPath: relativePath,
      reason,
      createdAt,
      sizeBytes,
    };
  }

  public listBackups(limit = 30): DevWorkspaceBackup[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, target_path, reason, size_bytes, created_at
         FROM dev_backups
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(safeLimit) as Array<{
      id: string;
      target_path: string;
      reason: string;
      size_bytes: number;
      created_at: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      targetPath: r.target_path,
      reason: r.reason,
      sizeBytes: r.size_bytes,
      createdAt: r.created_at,
    }));
  }

  public restoreBackup(backupId: string): {
    ok: boolean;
    restoredPath: string;
    backupOfCurrent?: DevWorkspaceBackup;
  } {
    const row = this.db
      .prepare(
        `SELECT id, target_path, backup_file
         FROM dev_backups
         WHERE id = ?`,
      )
      .get(backupId) as
      | { id: string; target_path: string; backup_file: string }
      | undefined;

    if (!row) {
      throw new Error('Backup record not found.');
    }

    const safe = resolveSafeDevPath(this.workspaceRoot, row.target_path);
    if (!safe.ok) {
      throw new Error(safe.reason);
    }
    if (isProtectedSystemWritePath(safe.relativePath)) {
      throw new Error('Protected target path cannot be overwritten.');
    }

    const backupFullPath = path.join(this.backupDir, row.backup_file);
    if (!fs.existsSync(backupFullPath)) {
      throw new Error('Backup archive file is missing on disk.');
    }

    let backupOfCurrent: DevWorkspaceBackup | undefined;
    if (fs.existsSync(safe.fullPath) && fs.statSync(safe.fullPath).isFile()) {
      backupOfCurrent = this.createFileBackup(
        safe.fullPath,
        safe.relativePath,
        'Pre-restore snapshot',
      );
    }

    fs.mkdirSync(path.dirname(safe.fullPath), { recursive: true });
    fs.writeFileSync(safe.fullPath, fs.readFileSync(backupFullPath));
    return {
      ok: true,
      restoredPath: safe.relativePath,
      backupOfCurrent,
    };
  }

  public inspectProjectTree(maxEntries = 300): DevTreeEntry[] {
    const entries: DevTreeEntry[] = [];

    const walk = (dirFull: string, relPrefix: string) => {
      if (entries.length >= maxEntries) return;
      let dirItems: fs.Dirent[] = [];
      try {
        dirItems = fs.readdirSync(dirFull, { withFileTypes: true });
      } catch {
        return;
      }

      const sorted = [...dirItems].sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) {
          return a.isDirectory() ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });

      for (const item of sorted) {
        if (entries.length >= maxEntries) break;
        if (item.isSymbolicLink()) continue;
        if (item.isDirectory() && SKIP_WALK_DIRS.has(item.name)) continue;

        const relPath = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (isSensitiveDevPath(relPath)) continue;

        if (item.isDirectory()) {
          entries.push({
            path: relPath,
            name: item.name,
            kind: 'folder',
          });
          walk(path.join(dirFull, item.name), relPath);
        } else if (item.isFile()) {
          entries.push({
            path: relPath,
            name: item.name,
            kind: 'file',
            language: inferLanguageFromFilename(item.name),
          });
        }
      }
    };

    walk(this.workspaceRoot, '');
    return entries;
  }

  public readProjectFile(relativePath: string): ProjectFile & { sizeBytes: number } {
    const safe = resolveSafeDevPath(this.workspaceRoot, relativePath);
    if (!safe.ok) {
      throw new Error(safe.reason);
    }
    if (safe.relativePath === '.') {
      throw new Error('Please provide a file path.');
    }
    if (!fs.existsSync(safe.fullPath)) {
      throw new Error(`File not found: ${safe.relativePath}`);
    }
    const stat = fs.statSync(safe.fullPath);
    if (!stat.isFile()) {
      throw new Error('Selected path is a folder, not a file.');
    }
    if (stat.size > 512 * 1024) {
      throw new Error('File exceeds the 512 KB editor read limit.');
    }
    const buf = fs.readFileSync(safe.fullPath);
    if (buf.includes(0)) {
      throw new Error('Binary files cannot be opened in the code editor.');
    }
    return {
      path: safe.relativePath,
      language: inferLanguageFromFilename(safe.relativePath),
      content: buf.toString('utf8'),
      sizeBytes: stat.size,
    };
  }

  public createFolder(relativePath: string): DevFileMutationResult {
    const safe = resolveSafeDevPath(this.workspaceRoot, relativePath);
    if (!safe.ok) {
      throw new Error(safe.reason);
    }
    if (safe.relativePath === '.' || isProtectedSystemWritePath(safe.relativePath)) {
      throw new Error('Cannot create a protected or root directory.');
    }
    fs.mkdirSync(safe.fullPath, { recursive: true });
    return {
      ok: true,
      created: true,
      relativePath: safe.relativePath,
      message: `Folder "${safe.relativePath}" ready.`,
    };
  }

  public writeProjectFile(params: {
    relativePath: string;
    content: string;
    confirmToken?: string;
  }): DevFileMutationResult {
    const safe = resolveSafeDevPath(this.workspaceRoot, params.relativePath);
    if (!safe.ok) {
      throw new Error(safe.reason);
    }
    if (safe.relativePath === '.' || isProtectedSystemWritePath(safe.relativePath)) {
      throw new Error(`Protected file "${safe.relativePath}" cannot be modified here.`);
    }

    const exists = fs.existsSync(safe.fullPath);
    if (exists) {
      const stat = fs.statSync(safe.fullPath);
      if (!stat.isFile()) {
        throw new Error('Target path is an existing directory.');
      }
      const existingContent = fs.readFileSync(safe.fullPath, 'utf8');
      if (existingContent === params.content) {
        return {
          ok: true,
          overwritten: false,
          relativePath: safe.relativePath,
          message: 'No changes detected; file already matches editor content.',
        };
      }

      const contentDigest = crypto
        .createHash('sha256')
        .update(params.content, 'utf8')
        .digest('hex')
        .slice(0, 16);

      const confirmed = this.consumeConfirmToken(
        params.confirmToken,
        'write_overwrite',
        safe.relativePath,
        contentDigest,
      );

      if (!confirmed) {
        const confirmToken = this.issueConfirmToken(
          'write_overwrite',
          safe.relativePath,
          contentDigest,
        );
        const oldLines = existingContent.split('\n').length;
        const newLines = params.content.split('\n').length;
        return {
          ok: false,
          requiresConfirmation: true,
          confirmToken,
          relativePath: safe.relativePath,
          question: `Overwrite existing file "${safe.relativePath}"? (${oldLines} lines -> ${newLines} lines; a backup will be created automatically).`,
          diffSummary: `Existing: ${oldLines} lines (${existingContent.length} chars) -> Updated: ${newLines} lines (${params.content.length} chars).`,
        };
      }

      const backup = this.createFileBackup(
        safe.fullPath,
        safe.relativePath,
        'Pre-overwrite backup',
      );
      fs.writeFileSync(safe.fullPath, params.content, 'utf8');
      return {
        ok: true,
        overwritten: true,
        relativePath: safe.relativePath,
        backup,
        message: `Saved "${safe.relativePath}" (backup ${backup.id} created).`,
      };
    }

    fs.mkdirSync(path.dirname(safe.fullPath), { recursive: true });
    fs.writeFileSync(safe.fullPath, params.content, 'utf8');
    return {
      ok: true,
      created: true,
      relativePath: safe.relativePath,
      message: `Created "${safe.relativePath}".`,
    };
  }

  public renameProjectFile(params: {
    relativePath: string;
    newPath: string;
    confirmToken?: string;
  }): DevFileMutationResult {
    const srcSafe = resolveSafeDevPath(this.workspaceRoot, params.relativePath);
    if (!srcSafe.ok) throw new Error(srcSafe.reason);
    const dstSafe = resolveSafeDevPath(this.workspaceRoot, params.newPath);
    if (!dstSafe.ok) throw new Error(dstSafe.reason);

    if (
      srcSafe.relativePath === '.' ||
      dstSafe.relativePath === '.' ||
      isProtectedSystemWritePath(srcSafe.relativePath) ||
      isProtectedSystemWritePath(dstSafe.relativePath)
    ) {
      throw new Error('Protected path cannot be renamed or overwritten.');
    }

    if (!fs.existsSync(srcSafe.fullPath)) {
      throw new Error(`Source path not found: ${srcSafe.relativePath}`);
    }

    const destExists = fs.existsSync(dstSafe.fullPath);
    const key = `${srcSafe.relativePath}->${dstSafe.relativePath}`;
    const confirmed = this.consumeConfirmToken(params.confirmToken, 'rename', key);
    if (!confirmed) {
      const confirmToken = this.issueConfirmToken('rename', key);
      return {
        ok: false,
        requiresConfirmation: true,
        confirmToken,
        relativePath: srcSafe.relativePath,
        newPath: dstSafe.relativePath,
        question: destExists
          ? `Rename "${srcSafe.relativePath}" to "${dstSafe.relativePath}" and overwrite the existing target file?`
          : `Confirm renaming "${srcSafe.relativePath}" to "${dstSafe.relativePath}"?`,
      };
    }

    let backup: DevWorkspaceBackup | undefined;
    if (fs.statSync(srcSafe.fullPath).isFile()) {
      backup = this.createFileBackup(
        srcSafe.fullPath,
        srcSafe.relativePath,
        `Pre-rename backup (-> ${dstSafe.relativePath})`,
      );
    }
    if (destExists && fs.statSync(dstSafe.fullPath).isFile()) {
      this.createFileBackup(
        dstSafe.fullPath,
        dstSafe.relativePath,
        `Pre-rename target overwrite backup`,
      );
    }

    fs.mkdirSync(path.dirname(dstSafe.fullPath), { recursive: true });
    fs.renameSync(srcSafe.fullPath, dstSafe.fullPath);
    return {
      ok: true,
      relativePath: srcSafe.relativePath,
      newPath: dstSafe.relativePath,
      backup,
      message: `Renamed "${srcSafe.relativePath}" to "${dstSafe.relativePath}".`,
    };
  }

  public deleteProjectFile(params: {
    relativePath: string;
    confirmToken?: string;
  }): DevFileMutationResult {
    const safe = resolveSafeDevPath(this.workspaceRoot, params.relativePath);
    if (!safe.ok) throw new Error(safe.reason);

    if (safe.relativePath === '.' || isProtectedSystemWritePath(safe.relativePath)) {
      throw new Error('Protected or root path cannot be deleted.');
    }
    if (!fs.existsSync(safe.fullPath)) {
      throw new Error(`File not found: ${safe.relativePath}`);
    }
    const stat = fs.statSync(safe.fullPath);
    if (!stat.isFile()) {
      throw new Error('Only individual files may be deleted via Developer Mode.');
    }

    const confirmed = this.consumeConfirmToken(
      params.confirmToken,
      'delete',
      safe.relativePath,
    );
    if (!confirmed) {
      const confirmToken = this.issueConfirmToken('delete', safe.relativePath);
      return {
        ok: false,
        requiresConfirmation: true,
        confirmToken,
        relativePath: safe.relativePath,
        question: `Permanently delete "${safe.relativePath}" from disk? (A recoverable backup will be saved first.)`,
      };
    }

    const backup = this.createFileBackup(
      safe.fullPath,
      safe.relativePath,
      'Pre-delete backup',
    );
    fs.unlinkSync(safe.fullPath);
    return {
      ok: true,
      relativePath: safe.relativePath,
      backup,
      message: `Deleted "${safe.relativePath}" (recoverable backup ${backup.id} saved).`,
    };
  }

  public scaffoldTemplate(params: {
    templateId: DevStackTemplateId;
    projectName?: string;
  }): {
    templateId: DevStackTemplateId;
    summary: string;
    setupInstructions: string[];
    files: ProjectFile[];
  } {
    const bundle = getDevStackTemplate(params.templateId, params.projectName);
    return {
      templateId: params.templateId,
      ...bundle,
    };
  }

  public async analyzeError(params: {
    errorText: string;
    files?: ProjectFile[];
    activeFilePath?: string;
  }): Promise<DevErrorAnalysisResult> {
    const deterministic = analyzeErrorLogDeterministic(params.errorText);
    const apiKey = getConfiguredApiKey();
    if (!apiKey || !params.errorText.trim()) {
      return deterministic;
    }

    const contextFiles = (params.files ?? [])
      .slice(0, 6)
      .map((f) => `--- ${f.path} (${f.language}) ---\n${f.content.slice(0, 4000)}`)
      .join('\n\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await withTimeout(
        ai.models.generateContent({
          model: CODING_MODEL,
          contents: [
            `Terminal / compiler / runtime error log:\n${params.errorText.slice(0, 8000)}`,
            params.activeFilePath ? `Active file: ${params.activeFilePath}` : '',
            contextFiles ? `Workspace files:\n${contextFiles}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          config: {
            systemInstruction:
              'You are ULTRON Error Diagnosis Engine. Analyze the error log and workspace files carefully. Identify rootCause, missingDependencies, affectedFiles, and clear stepByStepFixes. Provide fixedFiles only if you have high confidence based on visible code. Never claim tests ran.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                errorType: { type: Type.STRING },
                rootCause: { type: Type.STRING },
                missingDependencies: { type: Type.ARRAY, items: { type: Type.STRING } },
                stepByStepFixes: { type: Type.ARRAY, items: { type: Type.STRING } },
                suggestedCommand: { type: Type.STRING },
                fixedFiles: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      path: { type: Type.STRING },
                      language: { type: Type.STRING },
                      content: { type: Type.STRING },
                    },
                    required: ['path', 'language', 'content'],
                  },
                },
              },
              required: ['errorType', 'rootCause', 'missingDependencies', 'stepByStepFixes'],
            },
          },
        }),
        16000,
        'Error diagnosis',
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<DevErrorAnalysisResult>;
      return {
        errorType: parsed.errorType || deterministic.errorType,
        rootCause: parsed.rootCause || deterministic.rootCause,
        missingDependencies:
          Array.isArray(parsed.missingDependencies) && parsed.missingDependencies.length > 0
            ? parsed.missingDependencies
            : deterministic.missingDependencies,
        affectedFiles: deterministic.affectedFiles,
        stepByStepFixes:
          Array.isArray(parsed.stepByStepFixes) && parsed.stepByStepFixes.length > 0
            ? parsed.stepByStepFixes
            : deterministic.stepByStepFixes,
        suggestedCommand: parsed.suggestedCommand || deterministic.suggestedCommand,
        fixedFiles: Array.isArray(parsed.fixedFiles) && parsed.fixedFiles.length > 0 ? parsed.fixedFiles : undefined,
        usedAi: true,
      };
    } catch {
      return deterministic;
    }
  }

  public async runControlledCommand(params: {
    command: string;
    confirmToken?: string;
  }): Promise<DevTerminalRunResult> {
    const validation = validateDevTerminalCommand(params.command);

    if (!validation.allowed) {
      return {
        command: validation.normalizedCommand,
        executed: false,
        exitCode: 1,
        stdout: '',
        stderr: validation.reason || 'Blocked by developer safety allowlist.',
        durationMs: 0,
        testedNotice: 'Not executed — blocked by allowlist.',
        explanation: validation.explanation,
      };
    }

    if (validation.requiresConfirmation) {
      const ok = this.consumeConfirmToken(
        params.confirmToken,
        'run_command',
        validation.normalizedCommand,
      );
      if (!ok) {
        const confirmToken = this.issueConfirmToken(
          'run_command',
          validation.normalizedCommand,
        );
        return {
          command: validation.normalizedCommand,
          executed: false,
          requiresConfirmation: true,
          confirmToken,
          question: `Confirm running "${validation.normalizedCommand}" in the project workspace?`,
          exitCode: null,
          stdout: '',
          stderr: '',
          durationMs: 0,
          testedNotice: 'Awaiting explicit user confirmation.',
          explanation: validation.explanation,
        };
      }
    }

    // Extra confinement if py_compile targets a file path
    if (validation.category === 'python_check' && validation.args[0] === '-m') {
      const targetPy = validation.args[2] ?? '';
      const safe = resolveSafeDevPath(this.workspaceRoot, targetPy);
      if (!safe.ok || !fs.existsSync(safe.fullPath)) {
        return {
          command: validation.normalizedCommand,
          executed: false,
          exitCode: 1,
          stdout: '',
          stderr: safe.ok ? `Python file not found: ${targetPy}` : safe.reason,
          durationMs: 0,
          testedNotice: 'Not executed — Python file path unavailable.',
          explanation: validation.explanation,
        };
      }
    }

    const started = Date.now();
    let exitCode = 0;
    let stdout = '';
    let stderr = '';

    try {
      const res = await execFileAsync(validation.executable, validation.args, {
        cwd: this.workspaceRoot,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
      });
      stdout = String(res.stdout ?? '');
      stderr = String(res.stderr ?? '');
    } catch (err) {
      const execErr = err as {
        code?: number | string;
        stdout?: string | Buffer;
        stderr?: string | Buffer;
        message?: string;
      };
      exitCode = typeof execErr.code === 'number' ? execErr.code : 1;
      stdout = execErr.stdout ? String(execErr.stdout) : '';
      stderr = execErr.stderr
        ? String(execErr.stderr)
        : execErr.message || 'Command failed.';
    }

    const durationMs = Date.now() - started;

    this.db
      .prepare(
        `INSERT INTO dev_command_logs (id, command, executable, exit_code, stdout_preview, stderr_preview, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `devcmd-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        validation.normalizedCommand,
        validation.executable,
        exitCode,
        stdout.slice(0, 2000),
        stderr.slice(0, 2000),
        durationMs,
        Date.now(),
      );

    return {
      command: validation.normalizedCommand,
      executed: true,
      exitCode,
      stdout: stdout.slice(0, 12000),
      stderr: stderr.slice(0, 12000),
      durationMs,
      testedNotice:
        exitCode === 0
          ? `Executed cleanly with exit code 0 in ${durationMs}ms.`
          : `Executed and exited with code ${exitCode} in ${durationMs}ms.`,
      explanation: validation.explanation,
    };
  }
}
