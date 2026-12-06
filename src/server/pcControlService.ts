import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import {
  APPROVED_APP_CATALOG,
  buildWebControlUrl,
  extractReadablePdfText,
  getPowerConfirmationQuestion,
  resolveAppDescriptor,
  resolveSafePcPath,
  validatePcCommand,
} from '../core/PcControlLogic.ts';
import type {
  PcActionLogEntry,
  PcAppInfo,
  PcCommandExecutionResult,
  PcCommandShell,
  PcConfirmationChallenge,
  PcDirectoryListing,
  PcFileEntry,
  PcFileReadResult,
  PcMediaAction,
  PcPermissionsConfig,
  PcPowerAction,
  PcRootKey,
  PcRunningProcess,
  PcScreenshotMode,
  PcScreenshotResult,
  PcSystemStatus,
  PcVolumeState,
} from '../shared/types.ts';
import { PcControlStore } from './pcControlStore.ts';

const execFileAsync = promisify(execFile);

const ROOT_LABELS: Record<PcRootKey, string> = {
  workspace: 'ULTRON Workspace',
  downloads: 'Downloads',
  documents: 'Documents',
  desktop: 'Desktop',
  pictures: 'Pictures',
  screenshots: 'Screenshots',
};

const TEXT_READ_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.py',
  '.html',
  '.css',
  '.csv',
  '.log',
  '.yaml',
  '.yml',
  '.xml',
  '.ini',
]);

export interface PcControlServiceOptions {
  store?: PcControlStore;
  workspaceRoot?: string;
  isElectron?: boolean;
  onOpenExternalUrl?: (url: string) => Promise<void>;
  onOpenLocalPath?: (targetPath: string) => Promise<void>;
  onElectronCaptureScreen?: (mode: PcScreenshotMode) => Promise<Buffer | null>;
}

export class PcControlService {
  private readonly store: PcControlStore;
  private readonly roots: Record<PcRootKey, string>;
  private readonly isElectron: boolean;
  private readonly onOpenExternalUrl?: (url: string) => Promise<void>;
  private readonly onOpenLocalPath?: (targetPath: string) => Promise<void>;
  private readonly onElectronCaptureScreen?: (
    mode: PcScreenshotMode,
  ) => Promise<Buffer | null>;
  private pendingPowerTimer: {
    action: 'shutdown' | 'restart';
    scheduledAt: number;
  } | null = null;

  constructor(options?: PcControlServiceOptions) {
    this.store = options?.store ?? new PcControlStore();
    this.isElectron = Boolean(options?.isElectron);
    this.onOpenExternalUrl = options?.onOpenExternalUrl;
    this.onOpenLocalPath = options?.onOpenLocalPath;
    this.onElectronCaptureScreen = options?.onElectronCaptureScreen;

    const homeDir = process.env.USERPROFILE || os.homedir();
    const baseDataDir = options?.workspaceRoot
      ? path.resolve(options.workspaceRoot)
      : path.resolve(process.cwd(), 'data', 'pc_workspace');
    const screenshotsDir = path.resolve(process.cwd(), 'data', 'screenshots');

    fs.mkdirSync(baseDataDir, { recursive: true });
    fs.mkdirSync(screenshotsDir, { recursive: true });

    this.roots = {
      workspace: baseDataDir,
      downloads: path.join(homeDir, 'Downloads'),
      documents: path.join(homeDir, 'Documents'),
      desktop: path.join(homeDir, 'Desktop'),
      pictures: path.join(homeDir, 'Pictures'),
      screenshots: screenshotsDir,
    };
  }

  public getSystemStatus(): PcSystemStatus {
    const platform = process.platform;
    const isWindows = platform === 'win32';
    const userInfo = (() => {
      try {
        return os.userInfo().username;
      } catch {
        return process.env.USERNAME || process.env.USER || 'user';
      }
    })();

    return {
      platform,
      arch: process.arch,
      hostname: os.hostname(),
      username: userInfo,
      uptimeSeconds: Math.floor(os.uptime()),
      totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemoryMb: Math.round(os.freemem() / (1024 * 1024)),
      cpuCount: os.cpus().length,
      isWindows,
      isElectron: this.isElectron,
      runtimeLabel: isWindows
        ? this.isElectron
          ? 'Windows Desktop (Electron IPC)'
          : 'Windows Host (Node Controlled Backend)'
        : this.isElectron
          ? 'Desktop (Electron IPC)'
          : 'Linux Host (Controlled Backend)',
      pendingPowerTimer: this.pendingPowerTimer,
      screenshotFolderRoot: this.store.getScreenshotFolderRoot(),
    };
  }

  public getPermissions(): PcPermissionsConfig {
    return this.store.getPermissions();
  }

  public updatePermissions(
    patch: Partial<PcPermissionsConfig>,
  ): PcPermissionsConfig {
    const next = this.store.updatePermissions(patch);
    this.store.recordLog({
      category: 'permission',
      action: 'update_permissions',
      target: Object.keys(patch).join(', ') || 'settings',
      status: 'success',
      detail: 'Updated PC Control permissions configuration.',
    });
    return next;
  }

  public getLogs(limit = 60): PcActionLogEntry[] {
    return this.store.listLogs(limit);
  }

  // =========================================================================
  // 1. Application Control
  // =========================================================================
  public async listApplicationsAndProcesses(): Promise<{
    apps: PcAppInfo[];
    runningProcesses: PcRunningProcess[];
  }> {
    const runningProcesses = await this.getRunningProcesses();
    const lowerMap = new Map<string, number[]>();
    for (const proc of runningProcesses) {
      const key = proc.name.toLowerCase().replace(/\.exe$/i, '');
      const list = lowerMap.get(key) ?? [];
      list.push(proc.pid);
      lowerMap.set(key, list);
    }

    const apps: PcAppInfo[] = await Promise.all(
      APPROVED_APP_CATALOG.map(async (entry) => {
        const winKey = entry.winProcessName.toLowerCase();
        const matchingPids = new Set<number>(lowerMap.get(winKey) ?? []);
        for (const alias of entry.linuxCommands) {
          for (const pid of lowerMap.get(alias.toLowerCase()) ?? []) {
            matchingPids.add(pid);
          }
        }
        const installedOrAvailable = await this.checkAppAvailability(entry);
        return {
          id: entry.id,
          name: entry.displayName,
          category: entry.category,
          running: matchingPids.size > 0,
          pids: Array.from(matchingPids),
          installedOrAvailable,
        };
      }),
    );

    return {
      apps,
      runningProcesses: runningProcesses.slice(0, 60),
    };
  }

  public async openApplication(appQuery: string): Promise<{
    success: boolean;
    appName: string;
    alreadyRunning?: boolean;
    message: string;
  }> {
    const perms = this.store.getPermissions();
    if (!perms.allowAppLaunch) {
      this.store.recordLog({
        category: 'app',
        action: 'open_app',
        target: appQuery,
        status: 'blocked',
        detail: 'App launch blocked by user permissions.',
      });
      throw new Error('Launching applications is disabled in ULTRON Permissions.');
    }

    const descriptor = resolveAppDescriptor(appQuery);
    if (!descriptor) {
      this.store.recordLog({
        category: 'app',
        action: 'open_app',
        target: appQuery,
        status: 'blocked',
        detail: 'Application not found in approved catalog.',
      });
      throw new Error(
        `Application "${appQuery}" is not in the approved application catalog.`,
      );
    }

    const { apps } = await this.listApplicationsAndProcesses();
    const status = apps.find((a) => a.id === descriptor.id);
    if (status?.running) {
      await this.focusApplication(descriptor.id);
      this.store.recordLog({
        category: 'app',
        action: 'open_app',
        target: descriptor.displayName,
        status: 'success',
        detail: `${descriptor.displayName} was already running; brought to focus.`,
      });
      return {
        success: true,
        appName: descriptor.displayName,
        alreadyRunning: true,
        message: `${descriptor.displayName} is already running.`,
      };
    }

    if (process.platform === 'win32') {
      const psScript = `Start-Process -FilePath '${descriptor.winExecutable}'`;
      await this.runPowerShellEncoded(psScript);
      this.store.recordLog({
        category: 'app',
        action: 'open_app',
        target: descriptor.displayName,
        status: 'success',
        detail: `Launched ${descriptor.winExecutable} on Windows.`,
      });
      return {
        success: true,
        appName: descriptor.displayName,
        alreadyRunning: false,
        message: `Opened ${descriptor.displayName}.`,
      };
    }

    const linuxBin = await this.findFirstInstalledBinary(descriptor.linuxCommands);
    if (!linuxBin) {
      this.store.recordLog({
        category: 'app',
        action: 'open_app',
        target: descriptor.displayName,
        status: 'error',
        detail: `${descriptor.displayName} is not installed on this ${process.platform} host.`,
      });
      throw new Error(
        `${descriptor.displayName} is not installed on this ${process.platform} environment.`,
      );
    }

    const { spawn } = await import('child_process');
    const child = spawn(linuxBin, [], {
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();

    this.store.recordLog({
      category: 'app',
      action: 'open_app',
      target: descriptor.displayName,
      status: 'success',
      detail: `Launched ${linuxBin}.`,
    });
    return {
      success: true,
      appName: descriptor.displayName,
      alreadyRunning: false,
      message: `Opened ${descriptor.displayName}.`,
    };
  }

  public async focusApplication(appQuery: string): Promise<{
    success: boolean;
    appName: string;
    message: string;
  }> {
    const descriptor = resolveAppDescriptor(appQuery);
    if (!descriptor) {
      throw new Error(`Application "${appQuery}" was not recognized.`);
    }

    const { apps } = await this.listApplicationsAndProcesses();
    const info = apps.find((a) => a.id === descriptor.id);
    if (!info?.running) {
      throw new Error(`${descriptor.displayName} is not currently running.`);
    }

    if (process.platform === 'win32') {
      const pid = info.pids[0];
      const psScript = [
        '$wshell = New-Object -ComObject WScript.Shell;',
        `$null = $wshell.AppActivate(${Number(pid)})`,
      ].join(' ');
      await this.runPowerShellEncoded(psScript);
    }

    this.store.recordLog({
      category: 'app',
      action: 'focus_app',
      target: descriptor.displayName,
      status: 'success',
      detail: `Switched focus to ${descriptor.displayName}.`,
    });
    return {
      success: true,
      appName: descriptor.displayName,
      message: `Switched to ${descriptor.displayName}.`,
    };
  }

  public async closeApplication(
    appQuery: string,
    confirmToken?: string,
  ): Promise<
    | PcConfirmationChallenge
    | { success: boolean; appName: string; message: string }
  > {
    const perms = this.store.getPermissions();
    if (!perms.allowAppClose) {
      this.store.recordLog({
        category: 'app',
        action: 'close_app',
        target: appQuery,
        status: 'blocked',
        detail: 'Closing applications is disabled in permissions.',
      });
      throw new Error('Closing applications is disabled in ULTRON Permissions.');
    }

    const descriptor = resolveAppDescriptor(appQuery);
    if (!descriptor) {
      throw new Error(
        `Application "${appQuery}" is not in the approved application catalog.`,
      );
    }

    if (perms.requireConfirmForCloseApp) {
      if (
        !confirmToken ||
        !this.store.consumeConfirmationToken(
          confirmToken,
          'close_app',
          descriptor.id,
        )
      ) {
        const challenge = this.store.createConfirmationChallenge(
          'close_app',
          descriptor.id,
          `Are you sure you want to close ${descriptor.displayName}? Unsaved work could be lost.`,
        );
        this.store.recordLog({
          category: 'app',
          action: 'close_app',
          target: descriptor.displayName,
          status: 'pending_confirm',
          detail: 'Requested user permission before closing application.',
        });
        return challenge;
      }
    }

    const { apps } = await this.listApplicationsAndProcesses();
    const info = apps.find((a) => a.id === descriptor.id);
    if (!info?.running) {
      return {
        success: false,
        appName: descriptor.displayName,
        message: `${descriptor.displayName} is not currently running.`,
      };
    }

    if (process.platform === 'win32') {
      await execFileAsync('taskkill', ['/IM', descriptor.winExecutable, '/T']);
    } else {
      for (const pid of info.pids) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // Process may have exited
        }
      }
    }

    this.store.recordLog({
      category: 'app',
      action: 'close_app',
      target: descriptor.displayName,
      status: 'success',
      detail: `Closed ${descriptor.displayName} with user confirmation.`,
    });
    return {
      success: true,
      appName: descriptor.displayName,
      message: `Closed ${descriptor.displayName}.`,
    };
  }

  // =========================================================================
  // 2. Folder & File Control
  // =========================================================================
  public listDirectory(
    rootKey: PcRootKey = 'workspace',
    relativePath = '',
  ): PcDirectoryListing {
    const perms = this.store.getPermissions();
    if (!perms.allowFileRead) {
      throw new Error('File reading is disabled in ULTRON Permissions.');
    }

    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) {
      this.store.recordLog({
        category: 'file',
        action: 'list_dir',
        target: `${rootKey}:${relativePath}`,
        status: 'blocked',
        detail: resolved.reason,
      });
      throw new Error(resolved.reason);
    }

    const availableRoots = (Object.keys(this.roots) as PcRootKey[]).map((key) => ({
      key,
      label: ROOT_LABELS[key],
      exists: fs.existsSync(this.roots[key]),
    }));

    if (!fs.existsSync(resolved.fullPath)) {
      return {
        rootKey,
        rootLabel: ROOT_LABELS[rootKey],
        currentPath: resolved.relativePath,
        entries: [],
        availableRoots,
      };
    }

    const dirents = fs.readdirSync(resolved.fullPath, { withFileTypes: true });
    const entries: PcFileEntry[] = [];

    for (const d of dirents) {
      const childFull = path.join(resolved.fullPath, d.name);
      const childRel = path
        .relative(resolved.rootDir, childFull)
        .replace(/\\/g, '/');

      if (resolveSafePcPath(this.roots, rootKey, childRel).ok === false) {
        continue;
      }

      try {
        const stat = fs.statSync(childFull);
        entries.push({
          name: d.name,
          relativePath: childRel,
          rootKey,
          kind: d.isDirectory() ? 'folder' : 'file',
          sizeBytes: d.isDirectory() ? 0 : stat.size,
          modifiedAt: stat.mtimeMs,
          extension: d.isDirectory() ? '' : path.extname(d.name).toLowerCase(),
        });
      } catch {
        // Skip unreadable OS entries
      }
    }

    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return {
      rootKey,
      rootLabel: ROOT_LABELS[rootKey],
      currentPath: resolved.relativePath,
      entries,
      availableRoots,
    };
  }

  public searchFiles(
    query: string,
    rootKey: PcRootKey = 'workspace',
    maxResults = 40,
  ): PcFileEntry[] {
    const perms = this.store.getPermissions();
    if (!perms.allowFileRead) {
      throw new Error('File reading is disabled in ULTRON Permissions.');
    }

    const q = query.trim().toLowerCase();
    if (!q) return [];

    const resolved = resolveSafePcPath(this.roots, rootKey, '');
    if (!resolved.ok || !fs.existsSync(resolved.fullPath)) {
      return [];
    }

    const results: PcFileEntry[] = [];
    const queue: Array<{ dir: string; depth: number }> = [
      { dir: resolved.fullPath, depth: 0 },
    ];

    while (queue.length > 0 && results.length < maxResults) {
      const current = queue.shift()!;
      if (current.depth > 4) continue;
      let dirents: fs.Dirent[];
      try {
        dirents = fs.readdirSync(current.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const d of dirents) {
        if (results.length >= maxResults) break;
        const full = path.join(current.dir, d.name);
        const rel = path.relative(resolved.rootDir, full).replace(/\\/g, '/');
        if (!resolveSafePcPath(this.roots, rootKey, rel).ok) continue;

        try {
          const stat = fs.statSync(full);
          if (d.name.toLowerCase().includes(q)) {
            results.push({
              name: d.name,
              relativePath: rel,
              rootKey,
              kind: d.isDirectory() ? 'folder' : 'file',
              sizeBytes: d.isDirectory() ? 0 : stat.size,
              modifiedAt: stat.mtimeMs,
              extension: d.isDirectory() ? '' : path.extname(d.name).toLowerCase(),
            });
          }
          if (d.isDirectory()) {
            queue.push({ dir: full, depth: current.depth + 1 });
          }
        } catch {
          // Skip inaccessible items
        }
      }
    }

    this.store.recordLog({
      category: 'file',
      action: 'search_files',
      target: `${rootKey}:${query}`,
      status: 'success',
      detail: `Found ${results.length} matching item(s).`,
    });
    return results;
  }

  public createFolder(
    rootKey: PcRootKey,
    relativePath: string,
  ): { success: boolean; createdPath: string } {
    const perms = this.store.getPermissions();
    if (!perms.allowFileWrite) {
      throw new Error('Creating folders is disabled in ULTRON Permissions.');
    }

    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) {
      this.store.recordLog({
        category: 'file',
        action: 'create_folder',
        target: `${rootKey}:${relativePath}`,
        status: 'blocked',
        detail: resolved.reason,
      });
      throw new Error(resolved.reason);
    }

    fs.mkdirSync(resolved.fullPath, { recursive: true });
    this.store.recordLog({
      category: 'file',
      action: 'create_folder',
      target: `${rootKey}/${resolved.relativePath}`,
      status: 'success',
      detail: 'Created folder.',
    });
    return { success: true, createdPath: resolved.relativePath };
  }

  public writeTextFile(params: {
    rootKey: PcRootKey;
    relativePath: string;
    content: string;
    confirmToken?: string;
  }): PcConfirmationChallenge | { success: boolean; relativePath: string } {
    const perms = this.store.getPermissions();
    if (!perms.allowFileWrite) {
      throw new Error('Writing files is disabled in ULTRON Permissions.');
    }

    const resolved = resolveSafePcPath(this.roots, params.rootKey, params.relativePath);
    if (!resolved.ok) {
      throw new Error(resolved.reason);
    }

    if (fs.existsSync(resolved.fullPath) && perms.requireConfirmForDeleteOrOverwrite) {
      const targetKey = `${params.rootKey}/${resolved.relativePath}`;
      if (
        !params.confirmToken ||
        !this.store.consumeConfirmationToken(
          params.confirmToken,
          'overwrite_file',
          targetKey,
        )
      ) {
        const challenge = this.store.createConfirmationChallenge(
          'overwrite_file',
          targetKey,
          `File "${resolved.relativePath}" already exists. Are you sure you want to overwrite it?`,
        );
        this.store.recordLog({
          category: 'file',
          action: 'overwrite_file',
          target: targetKey,
          status: 'pending_confirm',
          detail: 'Requested confirmation before overwriting existing file.',
        });
        return challenge;
      }
    }

    fs.mkdirSync(path.dirname(resolved.fullPath), { recursive: true });
    fs.writeFileSync(resolved.fullPath, params.content, 'utf8');
    this.store.recordLog({
      category: 'file',
      action: 'write_file',
      target: `${params.rootKey}/${resolved.relativePath}`,
      status: 'success',
      detail: `Saved ${Buffer.byteLength(params.content, 'utf8')} bytes.`,
    });
    return { success: true, relativePath: resolved.relativePath };
  }

  public renameEntry(
    rootKey: PcRootKey,
    relativePath: string,
    newName: string,
    confirmToken?: string,
  ): PcConfirmationChallenge | { success: boolean; newRelativePath: string } {
    const perms = this.store.getPermissions();
    if (!perms.allowFileWrite) {
      throw new Error('Renaming files or folders is disabled in ULTRON Permissions.');
    }

    const cleanName = newName.trim();
    if (!cleanName || cleanName.includes('/') || cleanName.includes('\\') || cleanName === '..') {
      throw new Error('Please provide a valid file or folder name.');
    }

    const src = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!src.ok) throw new Error(src.reason);
    if (!fs.existsSync(src.fullPath)) {
      throw new Error(`Source "${relativePath}" does not exist.`);
    }

    const parentRel = path.posix.dirname(src.relativePath);
    const destRel = parentRel === '.' ? cleanName : `${parentRel}/${cleanName}`;
    const dest = resolveSafePcPath(this.roots, rootKey, destRel);
    if (!dest.ok) throw new Error(dest.reason);

    if (fs.existsSync(dest.fullPath) && perms.requireConfirmForDeleteOrOverwrite) {
      const targetKey = `${rootKey}/${dest.relativePath}`;
      if (
        !confirmToken ||
        !this.store.consumeConfirmationToken(confirmToken, 'overwrite_file', targetKey)
      ) {
        return this.store.createConfirmationChallenge(
          'overwrite_file',
          targetKey,
          `Destination "${dest.relativePath}" already exists. Overwrite it?`,
        );
      }
    }

    fs.renameSync(src.fullPath, dest.fullPath);
    this.store.recordLog({
      category: 'file',
      action: 'rename_entry',
      target: `${rootKey}/${src.relativePath} -> ${dest.relativePath}`,
      status: 'success',
      detail: 'Renamed successfully.',
    });
    return { success: true, newRelativePath: dest.relativePath };
  }

  public copyOrMoveEntry(params: {
    operation: 'copy' | 'move';
    sourceRoot: PcRootKey;
    sourcePath: string;
    destRoot: PcRootKey;
    destPath: string;
    confirmToken?: string;
  }): PcConfirmationChallenge | { success: boolean; destRelativePath: string } {
    const perms = this.store.getPermissions();
    if (!perms.allowFileWrite) {
      throw new Error('File modification is disabled in ULTRON Permissions.');
    }

    const src = resolveSafePcPath(this.roots, params.sourceRoot, params.sourcePath);
    if (!src.ok) throw new Error(src.reason);
    if (!fs.existsSync(src.fullPath)) {
      throw new Error(`Source "${params.sourcePath}" does not exist.`);
    }

    const dest = resolveSafePcPath(this.roots, params.destRoot, params.destPath);
    if (!dest.ok) throw new Error(dest.reason);

    const destTargetKey = `${params.destRoot}/${dest.relativePath}`;
    if (fs.existsSync(dest.fullPath) && perms.requireConfirmForDeleteOrOverwrite) {
      if (
        !params.confirmToken ||
        !this.store.consumeConfirmationToken(
          params.confirmToken,
          'overwrite_file',
          destTargetKey,
        )
      ) {
        return this.store.createConfirmationChallenge(
          'overwrite_file',
          destTargetKey,
          `Target "${destTargetKey}" already exists. Are you sure you want to overwrite it?`,
        );
      }
    }

    fs.mkdirSync(path.dirname(dest.fullPath), { recursive: true });
    if (params.operation === 'copy') {
      fs.cpSync(src.fullPath, dest.fullPath, { recursive: true, force: true });
    } else {
      fs.renameSync(src.fullPath, dest.fullPath);
    }

    this.store.recordLog({
      category: 'file',
      action: `${params.operation}_entry`,
      target: `${params.sourceRoot}/${src.relativePath} -> ${destTargetKey}`,
      status: 'success',
      detail: `${params.operation === 'copy' ? 'Copied' : 'Moved'} successfully.`,
    });
    return { success: true, destRelativePath: dest.relativePath };
  }

  public deleteEntry(
    rootKey: PcRootKey,
    relativePath: string,
    confirmToken?: string,
  ): PcConfirmationChallenge | { success: boolean; deletedPath: string } {
    const perms = this.store.getPermissions();
    if (!perms.allowFileDelete) {
      this.store.recordLog({
        category: 'file',
        action: 'delete_entry',
        target: `${rootKey}/${relativePath}`,
        status: 'blocked',
        detail: 'File deletion disabled in ULTRON Permissions.',
      });
      throw new Error('File deletion is disabled in ULTRON Permissions.');
    }

    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) throw new Error(resolved.reason);
    if (resolved.fullPath === resolved.rootDir) {
      throw new Error('Cannot delete a top-level root folder.');
    }
    if (!fs.existsSync(resolved.fullPath)) {
      throw new Error(`"${relativePath}" does not exist.`);
    }

    const targetKey = `${rootKey}/${resolved.relativePath}`;
    if (perms.requireConfirmForDeleteOrOverwrite) {
      if (
        !confirmToken ||
        !this.store.consumeConfirmationToken(confirmToken, 'delete_file', targetKey)
      ) {
        const challenge = this.store.createConfirmationChallenge(
          'delete_file',
          targetKey,
          `Are you sure you want to permanently delete "${resolved.relativePath}"?`,
        );
        this.store.recordLog({
          category: 'file',
          action: 'delete_entry',
          target: targetKey,
          status: 'pending_confirm',
          detail: 'Requested user confirmation before deleting file or folder.',
        });
        return challenge;
      }
    }

    fs.rmSync(resolved.fullPath, { recursive: true, force: false });
    this.store.recordLog({
      category: 'file',
      action: 'delete_entry',
      target: targetKey,
      status: 'success',
      detail: 'Deleted permanently after user confirmation.',
    });
    return { success: true, deletedPath: resolved.relativePath };
  }

  public readDocument(
    rootKey: PcRootKey,
    relativePath: string,
  ): PcFileReadResult {
    const perms = this.store.getPermissions();
    if (!perms.allowFileRead) {
      throw new Error('File reading is disabled in ULTRON Permissions.');
    }

    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) throw new Error(resolved.reason);
    if (!fs.existsSync(resolved.fullPath)) {
      throw new Error(`File "${relativePath}" was not found.`);
    }

    const stat = fs.statSync(resolved.fullPath);
    if (stat.isDirectory()) {
      throw new Error(`"${relativePath}" is a folder, not a file.`);
    }
    if (stat.size > 6 * 1024 * 1024) {
      throw new Error('File exceeds the 6 MB document reader limit.');
    }

    const ext = path.extname(resolved.fullPath).toLowerCase();
    const isPdf = ext === '.pdf';
    if (!isPdf && !TEXT_READ_EXTENSIONS.has(ext) && ext !== '') {
      throw new Error(
        `Unsupported preview format (${ext}). Supported formats include text documents, code files, and PDFs.`,
      );
    }

    const rawBuffer = fs.readFileSync(resolved.fullPath);
    let text = isPdf ? extractReadablePdfText(rawBuffer) : rawBuffer.toString('utf8');
    if (isPdf && !text) {
      text =
        'No uncompressed text layer was detected in this PDF. Try a text-based PDF or export its text.';
    }

    const MAX_CHARS = 32000;
    const truncated = text.length > MAX_CHARS;
    const content = truncated ? `${text.slice(0, MAX_CHARS)}\n\n...[truncated]` : text;

    this.store.recordLog({
      category: 'file',
      action: 'read_document',
      target: `${rootKey}/${resolved.relativePath}`,
      status: 'success',
      detail: `Read ${isPdf ? 'PDF' : 'text'} document (${stat.size} bytes).`,
    });

    return {
      name: path.basename(resolved.fullPath),
      relativePath: resolved.relativePath,
      rootKey,
      kind: isPdf ? 'pdf' : 'text',
      sizeBytes: stat.size,
      modifiedAt: stat.mtimeMs,
      content,
      truncated,
    };
  }

  public getFileInfo(
    rootKey: PcRootKey,
    relativePath: string,
  ): PcFileEntry {
    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) throw new Error(resolved.reason);
    if (!fs.existsSync(resolved.fullPath)) {
      throw new Error(`"${relativePath}" was not found.`);
    }
    const stat = fs.statSync(resolved.fullPath);
    return {
      name: path.basename(resolved.fullPath),
      relativePath: resolved.relativePath,
      rootKey,
      kind: stat.isDirectory() ? 'folder' : 'file',
      sizeBytes: stat.isDirectory() ? 0 : stat.size,
      modifiedAt: stat.mtimeMs,
      extension: stat.isDirectory() ? '' : path.extname(resolved.fullPath).toLowerCase(),
    };
  }

  public async openFolder(
    rootKey: PcRootKey,
    relativePath = '',
  ): Promise<{ success: boolean; openedPath: string; listing: PcDirectoryListing }> {
    const resolved = resolveSafePcPath(this.roots, rootKey, relativePath);
    if (!resolved.ok) throw new Error(resolved.reason);

    if (this.onOpenLocalPath && fs.existsSync(resolved.fullPath)) {
      await this.onOpenLocalPath(resolved.fullPath);
    } else if (process.platform === 'win32' && fs.existsSync(resolved.fullPath)) {
      await execFileAsync('explorer.exe', [resolved.fullPath]);
    }

    const listing = this.listDirectory(rootKey, relativePath);
    this.store.recordLog({
      category: 'file',
      action: 'open_folder',
      target: `${rootKey}/${resolved.relativePath}`,
      status: 'success',
      detail: `Opened folder (${listing.entries.length} item(s)).`,
    });
    return {
      success: true,
      openedPath: resolved.relativePath,
      listing,
    };
  }

  // =========================================================================
  // 3. Website & Google Control
  // =========================================================================
  public async openWebTarget(params: {
    action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
    queryOrUrl?: string;
  }): Promise<{ success: boolean; url: string; label: string }> {
    const built = buildWebControlUrl(params);
    if (!built.ok) {
      throw new Error(built.error);
    }

    if (this.onOpenExternalUrl) {
      await this.onOpenExternalUrl(built.url);
    } else if (process.platform === 'win32') {
      await this.runPowerShellEncoded(`Start-Process '${built.url.replace(/'/g, "''")}'`);
    }

    this.store.recordLog({
      category: 'web',
      action: params.action,
      target: built.url,
      status: 'success',
      detail: `Prepared ${built.label} for browser opening.`,
    });
    return { success: true, url: built.url, label: built.label };
  }

  // =========================================================================
  // 4. System Volume Control
  // =========================================================================
  public async getVolumeState(): Promise<PcVolumeState> {
    if (process.platform === 'win32') {
      try {
        const script = [
          'Add-Type -TypeDefinition @"',
          'using System;',
          'using System.Runtime.InteropServices;',
          '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
          'interface IAudioEndpointVolume {',
          '  int _0(); int _1(); int _2(); int _3(); int _4(); int _5();',
          '  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);',
          '  int _7();',
          '  int GetMasterVolumeLevelScalar(out float pfLevel);',
          '  int _9(); int _10(); int _11();',
          '  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);',
          '  int GetMute(out bool pbMute);',
          '}',
          '[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
          'interface IMMDevice { int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }',
          '[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
          'interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }',
          '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}',
          'public class AudioHelper {',
          '  private static IAudioEndpointVolume Vol() {',
          '    var enumerator = new MMDeviceEnumerator() as IMMDeviceEnumerator;',
          '    IMMDevice dev; enumerator.GetDefaultAudioEndpoint(0, 1, out dev);',
          '    var iid = typeof(IAudioEndpointVolume).GUID; object epv;',
          '    dev.Activate(ref iid, 23, IntPtr.Zero, out epv); return (IAudioEndpointVolume)epv;',
          '  }',
          '  public static string Read() { float lvl; bool m; var v = Vol(); v.GetMasterVolumeLevelScalar(out lvl); v.GetMute(out m); return ((int)Math.Round(lvl * 100)) + "|" + m; }',
          '}',
          '"@;',
          '[AudioHelper]::Read()',
        ].join('\n');
        const { stdout } = await this.runPowerShellEncoded(script);
        const [lvlStr, muteStr] = stdout.trim().split('|');
        const level = Number(lvlStr);
        return {
          supported: Number.isFinite(level),
          level: Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : null,
          muted: muteStr?.toLowerCase() === 'true',
          platformNote: 'Connected to Windows CoreAudio endpoint.',
        };
      } catch (err) {
        return {
          supported: false,
          level: null,
          muted: null,
          platformNote: `Unable to query Windows audio device: ${err instanceof Error ? err.message : 'unknown error'}`,
        };
      }
    }

    // Linux ALSA/Pulse probe
    try {
      const { stdout } = await execFileAsync('amixer', ['sget', 'Master']);
      const match = /\[(\d+)%\].*\[(on|off)\]/i.exec(stdout);
      if (match) {
        return {
          supported: true,
          level: Number(match[1]),
          muted: match[2]?.toLowerCase() === 'off',
          platformNote: 'Connected to ALSA Master mixer.',
        };
      }
    } catch {
      // Headless Linux containers typically lack audio hardware
    }

    return {
      supported: false,
      level: null,
      muted: null,
      platformNote:
        'Hardware volume endpoint unavailable on this Linux container; Windows desktop runtime provides live CoreAudio control.',
    };
  }

  public async setVolume(params: {
    action: 'set' | 'up' | 'down' | 'mute' | 'unmute';
    level?: number;
  }): Promise<PcVolumeState> {
    const perms = this.store.getPermissions();
    if (!perms.allowVolumeAndMedia) {
      throw new Error('Volume control is disabled in ULTRON Permissions.');
    }

    if (process.platform === 'win32') {
      const current = await this.getVolumeState();
      const baseLevel = current.level ?? 50;
      const targetLevel =
        params.action === 'set'
          ? Math.max(0, Math.min(100, Math.round(params.level ?? baseLevel)))
          : params.action === 'up'
            ? Math.min(100, baseLevel + 10)
            : params.action === 'down'
              ? Math.max(0, baseLevel - 10)
              : baseLevel;
      const scalar = (targetLevel / 100).toFixed(2);
      const muteCall =
        params.action === 'mute'
          ? '$v.SetMute($true, [Guid]::Empty);'
          : params.action === 'unmute'
            ? '$v.SetMute($false, [Guid]::Empty);'
            : `$v.SetMasterVolumeLevelScalar(${scalar}, [Guid]::Empty);`;

      const script = [
        'Add-Type -TypeDefinition @"',
        'using System; using System.Runtime.InteropServices;',
        '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
        'interface IAudioEndpointVolume { int _0(); int _1(); int _2(); int _3(); int _4(); int _5(); int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext); int _7(); int GetMasterVolumeLevelScalar(out float pfLevel); int _9(); int _10(); int _11(); int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext); int GetMute(out bool pbMute); }',
        '[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
        'interface IMMDevice { int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface); }',
        '[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
        'interface IMMDeviceEnumerator { int _0(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }',
        '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}',
        'public class AudioSet { public static void Apply() {',
        '  var e = new MMDeviceEnumerator() as IMMDeviceEnumerator;',
        '  IMMDevice dev; e.GetDefaultAudioEndpoint(0, 1, out dev);',
        '  var iid = typeof(IAudioEndpointVolume).GUID; object o; dev.Activate(ref iid, 23, IntPtr.Zero, out o);',
        `  var v = (IAudioEndpointVolume)o; ${muteCall}`,
        '} }',
        '"@; [AudioSet]::Apply()',
      ].join('\n');

      await this.runPowerShellEncoded(script);
      const updated = await this.getVolumeState();
      this.store.recordLog({
        category: 'volume',
        action: `volume_${params.action}`,
        target: params.action === 'set' ? `${targetLevel}%` : params.action,
        status: 'success',
        detail: `Volume level: ${updated.level ?? targetLevel}%, muted: ${Boolean(updated.muted)}`,
      });
      return updated;
    }

    // Try ALSA on Linux if available
    try {
      const arg =
        params.action === 'mute'
          ? 'mute'
          : params.action === 'unmute'
            ? 'unmute'
            : params.action === 'up'
              ? '10%+'
              : params.action === 'down'
                ? '10%-'
                : `${Math.max(0, Math.min(100, Math.round(params.level ?? 50)))}%`;
      await execFileAsync('amixer', ['sset', 'Master', arg]);
      const updated = await this.getVolumeState();
      this.store.recordLog({
        category: 'volume',
        action: `volume_${params.action}`,
        target: arg,
        status: 'success',
        detail: 'Updated Linux ALSA Master volume.',
      });
      return updated;
    } catch {
      this.store.recordLog({
        category: 'volume',
        action: `volume_${params.action}`,
        target: String(params.level ?? params.action),
        status: 'error',
        detail: 'No hardware audio endpoint available in this headless Linux container.',
      });
      throw new Error(
        'No hardware audio mixer is attached to this Linux container. Run ULTRON Desktop on Windows for live Windows CoreAudio volume control.',
      );
    }
  }

  // =========================================================================
  // 5. Media Playback Control
  // =========================================================================
  public async controlMedia(
    action: PcMediaAction,
  ): Promise<{ success: boolean; action: PcMediaAction; message: string }> {
    const perms = this.store.getPermissions();
    if (!perms.allowVolumeAndMedia) {
      throw new Error('Media playback control is disabled in ULTRON Permissions.');
    }

    const vkMap: Record<PcMediaAction, number> = {
      play_pause: 0xb3,
      next: 0xb0,
      previous: 0xb1,
      stop: 0xb2,
    };

    if (process.platform === 'win32') {
      const vk = vkMap[action];
      const psScript = [
        'Add-Type -TypeDefinition @"',
        'using System; using System.Runtime.InteropServices;',
        'public class MediaKey { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); }',
        '"@;',
        `[MediaKey]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero);`,
        `[MediaKey]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero);`,
      ].join('\n');
      await this.runPowerShellEncoded(psScript);
      this.store.recordLog({
        category: 'media',
        action: `media_${action}`,
        target: 'Windows Media Transport',
        status: 'success',
        detail: `Sent media key ${action}.`,
      });
      return {
        success: true,
        action,
        message: `Executed media command: ${action.replace('_', ' ')}.`,
      };
    }

    const playerctlMap: Record<PcMediaAction, string> = {
      play_pause: 'play-pause',
      next: 'next',
      previous: 'previous',
      stop: 'stop',
    };
    try {
      await execFileAsync('playerctl', [playerctlMap[action]]);
      this.store.recordLog({
        category: 'media',
        action: `media_${action}`,
        target: 'MPRIS / playerctl',
        status: 'success',
        detail: `Executed playerctl ${playerctlMap[action]}.`,
      });
      return {
        success: true,
        action,
        message: `Executed media command: ${action.replace('_', ' ')}.`,
      };
    } catch {
      this.store.recordLog({
        category: 'media',
        action: `media_${action}`,
        target: 'Media Transport',
        status: 'error',
        detail: 'No active media player transport available on this headless container.',
      });
      throw new Error(
        'No active Windows media session or playerctl daemon is available in this container.',
      );
    }
  }

  // =========================================================================
  // 6. Screenshot System
  // =========================================================================
  public setScreenshotFolder(rootKey: PcRootKey): PcRootKey {
    return this.store.setScreenshotFolderRoot(rootKey);
  }

  public listScreenshots(): PcScreenshotResult[] {
    const rootKey = this.store.getScreenshotFolderRoot();
    const resolved = resolveSafePcPath(this.roots, rootKey, '');
    if (!resolved.ok || !fs.existsSync(resolved.fullPath)) return [];
    const files = fs
      .readdirSync(resolved.fullPath, { withFileTypes: true })
      .filter((d) => d.isFile() && /^ultron-shot-.*\.png$/i.test(d.name))
      .map((d) => {
        const full = path.join(resolved.fullPath, d.name);
        const stat = fs.statSync(full);
        const data = fs.readFileSync(full);
        return {
          id: d.name.replace(/\.png$/i, ''),
          filename: d.name,
          rootKey,
          relativePath: d.name,
          mode: (d.name.includes('-window-') ? 'active_window' : 'desktop') as PcScreenshotMode,
          dataUrl: `data:image/png;base64,${data.toString('base64')}`,
          mimeType: 'image/png' as const,
          createdAt: stat.mtimeMs,
          sharedWithVision: false,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 8);
    return files;
  }

  public async captureScreenshot(params: {
    mode: PcScreenshotMode;
    rootKey?: PcRootKey;
    capturedPngBase64?: string;
  }): Promise<PcScreenshotResult> {
    const perms = this.store.getPermissions();
    if (!perms.allowScreenshotCapture) {
      throw new Error('Screenshot capture is disabled in ULTRON Permissions.');
    }

    const folderRoot = params.rootKey ?? this.store.getScreenshotFolderRoot();
    const folderCheck = resolveSafePcPath(this.roots, folderRoot, '');
    if (!folderCheck.ok) {
      throw new Error(folderCheck.reason);
    }
    fs.mkdirSync(folderCheck.fullPath, { recursive: true });

    let pngBuffer: Buffer | null = null;

    if (params.capturedPngBase64) {
      if (!/^[A-Za-z0-9+/=]+$/.test(params.capturedPngBase64)) {
        throw new Error('Captured screenshot payload was not valid base64.');
      }
      const candidate = Buffer.from(params.capturedPngBase64, 'base64');
      if (candidate.length === 0 || candidate.length > 15 * 1024 * 1024) {
        throw new Error('Captured screenshot exceeds 15 MB limit.');
      }
      pngBuffer = candidate;
    } else if (this.onElectronCaptureScreen) {
      pngBuffer = await this.onElectronCaptureScreen(params.mode);
    } else if (process.platform === 'win32') {
      pngBuffer = await this.captureWindowsScreenshotBuffer(params.mode);
    } else {
      pngBuffer = await this.captureLinuxScreenshotBuffer();
    }

    if (!pngBuffer) {
      this.store.recordLog({
        category: 'screenshot',
        action: `capture_${params.mode}`,
        target: folderRoot,
        status: 'error',
        detail: 'No native display server available for headless screenshot capture.',
      });
      throw new Error(
        'Native desktop display capture is unavailable from the server process here; use browser Screen Capture permission or run on Windows Desktop / Electron.',
      );
    }

    const filename = `ultron-shot-${params.mode === 'active_window' ? 'window' : 'desktop'}-${Date.now()}.png`;
    const target = resolveSafePcPath(this.roots, folderRoot, filename);
    if (!target.ok) throw new Error(target.reason);
    fs.writeFileSync(target.fullPath, pngBuffer);

    this.store.recordLog({
      category: 'screenshot',
      action: `capture_${params.mode}`,
      target: `${folderRoot}/${filename}`,
      status: 'success',
      detail: `Saved screenshot (${pngBuffer.length} bytes).`,
    });

    return {
      id: filename.replace(/\.png$/i, ''),
      filename,
      rootKey: folderRoot,
      relativePath: filename,
      mode: params.mode,
      dataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
      mimeType: 'image/png',
      createdAt: Date.now(),
      sharedWithVision: false,
    };
  }

  public requestOrConfirmShareScreenshot(params: {
    screenshotId: string;
    confirmToken?: string;
  }): PcConfirmationChallenge | { approved: true; screenshotId: string } {
    const perms = this.store.getPermissions();
    if (perms.requireConfirmForShareScreenshot) {
      if (
        !params.confirmToken ||
        !this.store.consumeConfirmationToken(
          params.confirmToken,
          'share_screenshot',
          params.screenshotId,
        )
      ) {
        const challenge = this.store.createConfirmationChallenge(
          'share_screenshot',
          params.screenshotId,
          'Do you grant ULTRON permission to share and inspect this screenshot?',
        );
        this.store.recordLog({
          category: 'screenshot',
          action: 'share_screenshot',
          target: params.screenshotId,
          status: 'pending_confirm',
          detail: 'Requested user permission before sharing screenshot.',
        });
        return challenge;
      }
    }

    this.store.recordLog({
      category: 'screenshot',
      action: 'share_screenshot',
      target: params.screenshotId,
      status: 'success',
      detail: 'User granted permission to share screenshot with ULTRON Vision.',
    });
    return { approved: true, screenshotId: params.screenshotId };
  }

  // =========================================================================
  // 7. Smart PC Command Execution
  // =========================================================================
  public async executeApprovedCommand(
    rawCommand: string,
    shell: PcCommandShell = 'powershell',
  ): Promise<PcCommandExecutionResult> {
    const perms = this.store.getPermissions();
    if (!perms.allowCommandExecution) {
      this.store.recordLog({
        category: 'command',
        action: 'run_command',
        target: rawCommand,
        status: 'blocked',
        detail: 'Command execution disabled in ULTRON Permissions.',
      });
      return {
        allowed: false,
        shell,
        command: rawCommand,
        stdout: '',
        stderr: '',
        exitCode: null,
        durationMs: 0,
        blockedReason: 'Command execution is disabled in ULTRON Permissions.',
      };
    }

    const validation = validatePcCommand(rawCommand, shell);
    if (!validation.allowed) {
      this.store.recordLog({
        category: 'command',
        action: 'run_command',
        target: rawCommand.slice(0, 120),
        status: 'blocked',
        detail: validation.reason ?? 'Blocked by command validator.',
      });
      return {
        allowed: false,
        shell,
        command: rawCommand,
        stdout: '',
        stderr: '',
        exitCode: null,
        durationMs: 0,
        blockedReason: validation.reason,
      };
    }

    const start = Date.now();
    try {
      let stdout = '';
      let stderr = '';
      let platformNote: string | undefined;

      if (process.platform === 'win32') {
        if (shell === 'powershell') {
          const psCmd = [validation.normalizedCommand, ...validation.args].join(' ');
          const out = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', psCmd],
            { cwd: this.roots.workspace, timeout: 10000, maxBuffer: 512 * 1024 },
          );
          stdout = out.stdout;
          stderr = out.stderr;
        } else {
          const out = await execFileAsync(
            'cmd.exe',
            ['/d', '/s', '/c', validation.normalizedCommand, ...validation.args],
            { cwd: this.roots.workspace, timeout: 10000, maxBuffer: 512 * 1024 },
          );
          stdout = out.stdout;
          stderr = out.stderr;
        }
      } else {
        const mapped = this.mapApprovedCommandForLinux(
          validation.normalizedCommand,
          validation.args,
        );
        if (!mapped) {
          platformNote = `Command "${validation.normalizedCommand}" validated cleanly; full PowerShell/CMD execution runs on Windows hosts.`;
          stdout = `[Validated ${shell.toUpperCase()} command: ${validation.normalizedCommand}]\nHost OS: ${process.platform} (${os.hostname()})`;
        } else {
          const out = await execFileAsync(mapped.bin, mapped.args, {
            cwd: this.roots.workspace,
            timeout: 8000,
            maxBuffer: 512 * 1024,
          });
          stdout = out.stdout;
          stderr = out.stderr;
        }
      }

      const durationMs = Date.now() - start;
      this.store.recordLog({
        category: 'command',
        action: 'run_command',
        target: `${shell}: ${validation.normalizedCommand} ${validation.args.join(' ')}`.trim(),
        status: 'success',
        detail: `Exited 0 in ${durationMs}ms.`,
      });

      return {
        allowed: true,
        shell,
        command: `${validation.normalizedCommand} ${validation.args.join(' ')}`.trim(),
        stdout: stdout.slice(0, 12000),
        stderr: stderr.slice(0, 4000),
        exitCode: 0,
        durationMs,
        platformNote,
      };
    } catch (err) {
      const durationMs = Date.now() - start;
      const errMsg = err instanceof Error ? err.message : 'Command failed.';
      this.store.recordLog({
        category: 'command',
        action: 'run_command',
        target: `${shell}: ${validation.normalizedCommand}`,
        status: 'error',
        detail: errMsg.slice(0, 200),
      });
      return {
        allowed: true,
        shell,
        command: `${validation.normalizedCommand} ${validation.args.join(' ')}`.trim(),
        stdout: '',
        stderr: errMsg,
        exitCode: 1,
        durationMs,
      };
    }
  }

  // =========================================================================
  // 8. Shutdown & Restart System (Mandatory Confirmation)
  // =========================================================================
  public async executePowerAction(params: {
    action: PcPowerAction;
    confirmToken?: string;
    delaySeconds?: number;
  }): Promise<
    | PcConfirmationChallenge
    | { success: boolean; action: PcPowerAction; message: string; pendingPowerTimer: { action: 'shutdown' | 'restart'; scheduledAt: number } | null }
  > {
    const perms = this.store.getPermissions();
    if (!perms.allowPowerActions) {
      this.store.recordLog({
        category: 'power',
        action: `power_${params.action}`,
        target: 'Windows Power',
        status: 'blocked',
        detail: 'Power actions disabled in ULTRON Permissions.',
      });
      throw new Error('System power actions are disabled in ULTRON Permissions.');
    }

    if (params.action === 'cancel') {
      if (process.platform === 'win32') {
        try {
          await execFileAsync('shutdown.exe', ['/a']);
        } catch {
          // May have no pending OS shutdown
        }
      }
      this.pendingPowerTimer = null;
      this.store.recordLog({
        category: 'power',
        action: 'power_cancel',
        target: 'Windows Power',
        status: 'success',
        detail: 'Canceled pending shutdown/restart timer.',
      });
      return {
        success: true,
        action: 'cancel',
        message: 'Canceled any pending shutdown or restart.',
        pendingPowerTimer: null,
      };
    }

    const question = getPowerConfirmationQuestion(params.action);
    if (
      !params.confirmToken ||
      !this.store.consumeConfirmationToken(
        params.confirmToken,
        params.action,
        'local-pc',
      )
    ) {
      const challenge = this.store.createConfirmationChallenge(
        params.action,
        'local-pc',
        question,
      );
      this.store.recordLog({
        category: 'power',
        action: `power_${params.action}`,
        target: 'local-pc',
        status: 'pending_confirm',
        detail: question,
      });
      return challenge;
    }

    const delaySec = Math.max(10, Math.min(300, Math.round(params.delaySeconds ?? 30)));
    if (process.platform === 'win32') {
      const flag = params.action === 'restart' ? '/r' : '/s';
      await execFileAsync('shutdown.exe', [flag, '/t', String(delaySec)]);
      this.pendingPowerTimer = {
        action: params.action,
        scheduledAt: Date.now() + delaySec * 1000,
      };
      this.store.recordLog({
        category: 'power',
        action: `power_${params.action}`,
        target: 'Windows Power',
        status: 'success',
        detail: `Scheduled ${params.action} in ${delaySec}s after explicit user confirmation.`,
      });
      return {
        success: true,
        action: params.action,
        message: `Scheduled Windows ${params.action} in ${delaySec} seconds. You can cancel anytime before it completes.`,
        pendingPowerTimer: this.pendingPowerTimer,
      };
    }

    this.store.recordLog({
      category: 'power',
      action: `power_${params.action}`,
      target: `${process.platform} host`,
      status: 'error',
      detail: 'Windows shutdown/restart command confirmed, but host is not Windows.',
    });
    throw new Error(
      `Confirmation verified, but "${params.action}" requires running ULTRON on a Windows PC host.`,
    );
  }

  // =========================================================================
  // Internal OS Helpers (No shell: true)
  // =========================================================================
  private async runPowerShellEncoded(script: string): Promise<{ stdout: string; stderr: string }> {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    return execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 10000, maxBuffer: 512 * 1024 },
    );
  }

  private async getRunningProcesses(): Promise<PcRunningProcess[]> {
    try {
      if (process.platform === 'win32') {
        const { stdout } = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], {
          timeout: 6000,
          maxBuffer: 1024 * 1024,
        });
        const list: PcRunningProcess[] = [];
        for (const line of stdout.split(/\r?\n/)) {
          const m = /^"([^"]+)","(\d+)"/.exec(line.trim());
          if (m) {
            list.push({ name: m[1]!, pid: Number(m[2]) });
          }
        }
        return list;
      }

      const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,comm='], {
        timeout: 4000,
        maxBuffer: 512 * 1024,
      });
      const list: PcRunningProcess[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        const m = /^\s*(\d+)\s+(.+)$/.exec(line);
        if (m) {
          list.push({ pid: Number(m[1]), name: m[2]!.trim() });
        }
      }
      return list;
    } catch {
      return [];
    }
  }

  private async checkAppAvailability(entry: {
    winExecutable: string;
    linuxCommands: string[];
  }): Promise<boolean> {
    if (process.platform === 'win32') {
      try {
        await execFileAsync('where.exe', [entry.winExecutable], { timeout: 2000 });
        return true;
      } catch {
        return false;
      }
    }
    const found = await this.findFirstInstalledBinary(entry.linuxCommands);
    return Boolean(found);
  }

  private async findFirstInstalledBinary(candidates: string[]): Promise<string | null> {
    for (const cmd of candidates) {
      try {
        await execFileAsync('which', [cmd], { timeout: 1500 });
        return cmd;
      } catch {
        // Not installed
      }
    }
    return null;
  }

  private async captureWindowsScreenshotBuffer(
    mode: PcScreenshotMode,
  ): Promise<Buffer | null> {
    const tmpFile = path.join(os.tmpdir(), `ultron-cap-${Date.now()}.png`);
    try {
      const psScript =
        mode === 'active_window'
          ? [
              'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;',
              'Add-Type @"',
              'using System; using System.Runtime.InteropServices;',
              'public class WinRect { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect); public struct RECT { public int Left; public int Top; public int Right; public int Bottom; } }',
              '"@;',
              '$h = [WinRect]::GetForegroundWindow(); $r = New-Object WinRect+RECT; [WinRect]::GetWindowRect($h, [ref]$r) | Out-Null;',
              '$w = [Math]::Max(1, $r.Right - $r.Left); $ht = [Math]::Max(1, $r.Bottom - $r.Top);',
              '$bmp = New-Object System.Drawing.Bitmap($w, $ht);',
              '$g = [System.Drawing.Graphics]::FromImage($bmp);',
              '$g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size);',
              `$bmp.Save('${tmpFile.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png);`,
              '$g.Dispose(); $bmp.Dispose();',
            ].join('\n')
          : [
              'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;',
              '$bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen;',
              '$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height);',
              '$g = [System.Drawing.Graphics]::FromImage($bmp);',
              '$g.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bmp.Size);',
              `$bmp.Save('${tmpFile.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png);`,
              '$g.Dispose(); $bmp.Dispose();',
            ].join('\n');

      await this.runPowerShellEncoded(psScript);
      if (fs.existsSync(tmpFile)) {
        return fs.readFileSync(tmpFile);
      }
      return null;
    } finally {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    }
  }

  private async captureLinuxScreenshotBuffer(): Promise<Buffer | null> {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      return null;
    }
    const tmpFile = path.join(os.tmpdir(), `ultron-cap-${Date.now()}.png`);
    try {
      await execFileAsync('scrot', [tmpFile], { timeout: 4000 });
      return fs.existsSync(tmpFile) ? fs.readFileSync(tmpFile) : null;
    } catch {
      return null;
    } finally {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    }
  }

  private mapApprovedCommandForLinux(
    canonical: string,
    args: string[],
  ): { bin: string; args: string[] } | null {
    switch (canonical.toLowerCase()) {
      case 'whoami':
        return { bin: 'whoami', args: [] };
      case 'hostname':
        return { bin: 'hostname', args: [] };
      case 'get-date':
        return { bin: 'date', args: [] };
      case 'dir':
      case 'get-childitem': {
        const target = args[0] && !args[0].includes('..') ? args[0] : '.';
        return { bin: 'ls', args: ['-la', target] };
      }
      case 'tasklist':
      case 'get-process':
        return { bin: 'ps', args: ['-eo', 'pid,comm,%cpu,%mem'] };
      case 'ping':
        return args[0] ? { bin: 'ping', args: ['-c', '2', args[0]] } : null;
      default:
        return null;
    }
  }
}
