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

export type PcControlTab = 'overview' | 'apps' | 'files' | 'screen' | 'permissions';

export interface UltronDesktopBridge {
  isElectron: boolean;
  getStatus: () => Promise<PcSystemStatus>;
  getPermissions: () => Promise<PcPermissionsConfig>;
  updatePermissions: (
    patch: Partial<PcPermissionsConfig>,
  ) => Promise<PcPermissionsConfig>;
  getLogs: (limit?: number) => Promise<PcActionLogEntry[]>;
  listApps: () => Promise<{
    apps: PcAppInfo[];
    runningProcesses: PcRunningProcess[];
  }>;
  openApp: (appQuery: string) => Promise<{
    success: boolean;
    appName: string;
    alreadyRunning?: boolean;
    message: string;
  }>;
  closeApp: (
    appQuery: string,
    confirmToken?: string,
  ) => Promise<
    | PcConfirmationChallenge
    | { success: boolean; appName: string; message: string }
  >;
  focusApp: (appQuery: string) => Promise<{
    success: boolean;
    appName: string;
    message: string;
  }>;
  listFiles: (
    rootKey: PcRootKey,
    relativePath?: string,
  ) => Promise<PcDirectoryListing>;
  searchFiles: (query: string, rootKey: PcRootKey) => Promise<PcFileEntry[]>;
  createFolder: (
    rootKey: PcRootKey,
    relativePath: string,
  ) => Promise<{ success: boolean; createdPath: string }>;
  writeFile: (params: {
    rootKey: PcRootKey;
    relativePath: string;
    content: string;
    confirmToken?: string;
  }) => Promise<PcConfirmationChallenge | { success: boolean; relativePath: string }>;
  renameEntry: (params: {
    rootKey: PcRootKey;
    relativePath: string;
    newName: string;
    confirmToken?: string;
  }) => Promise<
    PcConfirmationChallenge | { success: boolean; newRelativePath: string }
  >;
  copyOrMoveEntry: (params: {
    operation: 'copy' | 'move';
    sourceRoot: PcRootKey;
    sourcePath: string;
    destRoot: PcRootKey;
    destPath: string;
    confirmToken?: string;
  }) => Promise<
    PcConfirmationChallenge | { success: boolean; destRelativePath: string }
  >;
  deleteEntry: (
    rootKey: PcRootKey,
    relativePath: string,
    confirmToken?: string,
  ) => Promise<PcConfirmationChallenge | { success: boolean; deletedPath: string }>;
  readFile: (
    rootKey: PcRootKey,
    relativePath: string,
  ) => Promise<PcFileReadResult>;
  getFileInfo: (
    rootKey: PcRootKey,
    relativePath: string,
  ) => Promise<PcFileEntry>;
  openFolder: (
    rootKey: PcRootKey,
    relativePath?: string,
  ) => Promise<{ success: boolean; openedPath: string; listing: PcDirectoryListing }>;
  openWeb: (params: {
    action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
    queryOrUrl?: string;
  }) => Promise<{ success: boolean; url: string; label: string }>;
  getVolume: () => Promise<PcVolumeState>;
  setVolume: (params: {
    action: 'set' | 'up' | 'down' | 'mute' | 'unmute';
    level?: number;
  }) => Promise<PcVolumeState>;
  controlMedia: (
    action: PcMediaAction,
  ) => Promise<{ success: boolean; action: PcMediaAction; message: string }>;
  listScreenshots: () => Promise<PcScreenshotResult[]>;
  setScreenshotFolder: (rootKey: PcRootKey) => Promise<PcRootKey>;
  captureScreenshot: (params: {
    mode: PcScreenshotMode;
    rootKey?: PcRootKey;
    capturedPngBase64?: string;
  }) => Promise<PcScreenshotResult>;
  shareScreenshot: (params: {
    screenshotId: string;
    confirmToken?: string;
  }) => Promise<PcConfirmationChallenge | { approved: true; screenshotId: string }>;
  runCommand: (
    command: string,
    shell: PcCommandShell,
  ) => Promise<PcCommandExecutionResult>;
  executePower: (params: {
    action: PcPowerAction;
    confirmToken?: string;
    delaySeconds?: number;
  }) => Promise<
    | PcConfirmationChallenge
    | {
        success: boolean;
        action: PcPowerAction;
        message: string;
        pendingPowerTimer: { action: 'shutdown' | 'restart'; scheduledAt: number } | null;
      }
  >;
}

declare global {
  interface Window {
    ultronDesktop?: UltronDesktopBridge;
  }
}

export interface PendingConfirmationState {
  challenge: PcConfirmationChallenge;
  retryPayload:
    | { kind: 'close_app'; appQuery: string }
    | { kind: 'delete_file'; rootKey: PcRootKey; relativePath: string }
    | { kind: 'write_file'; rootKey: PcRootKey; relativePath: string; content: string }
    | { kind: 'rename_file'; rootKey: PcRootKey; relativePath: string; newName: string }
    | {
        kind: 'copy_move';
        operation: 'copy' | 'move';
        sourceRoot: PcRootKey;
        sourcePath: string;
        destRoot: PcRootKey;
        destPath: string;
      }
    | { kind: 'share_screenshot'; screenshot: PcScreenshotResult }
    | { kind: 'power'; action: 'shutdown' | 'restart'; delaySeconds?: number };
}

export interface PcControlEngineState {
  activeTab: PcControlTab;
  status: PcSystemStatus | null;
  permissions: PcPermissionsConfig;
  logs: PcActionLogEntry[];
  apps: PcAppInfo[];
  runningProcesses: PcRunningProcess[];
  currentRoot: PcRootKey;
  currentPath: string;
  directory: PcDirectoryListing | null;
  searchResults: PcFileEntry[] | null;
  selectedEntry: PcFileEntry | null;
  openDocument: PcFileReadResult | null;
  volume: PcVolumeState;
  screenshots: PcScreenshotResult[];
  selectedScreenshotId: string | null;
  commandResults: PcCommandExecutionResult[];
  pendingConfirmation: PendingConfirmationState | null;
  isLoading: boolean;
  feedbackMessage: string | null;
  error: string | null;
}

export const DEFAULT_CLIENT_PERMISSIONS: PcPermissionsConfig = {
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

export function isConfirmationChallenge(
  value: unknown,
): value is PcConfirmationChallenge {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as PcConfirmationChallenge).requiresConfirmation === true &&
    typeof (value as PcConfirmationChallenge).confirmToken === 'string'
  );
}

export type PcControlListener = (state: PcControlEngineState) => void;

export class PcControlEngine {
  private state: PcControlEngineState = {
    activeTab: 'overview',
    status: null,
    permissions: { ...DEFAULT_CLIENT_PERMISSIONS },
    logs: [],
    apps: [],
    runningProcesses: [],
    currentRoot: 'workspace',
    currentPath: '.',
    directory: null,
    searchResults: null,
    selectedEntry: null,
    openDocument: null,
    volume: {
      supported: false,
      level: null,
      muted: null,
      platformNote: 'Loading audio state...',
    },
    screenshots: [],
    selectedScreenshotId: null,
    commandResults: [],
    pendingConfirmation: null,
    isLoading: false,
    feedbackMessage: null,
    error: null,
  };

  private listeners = new Set<PcControlListener>();

  public getState(): PcControlEngineState {
    return {
      ...this.state,
      logs: [...this.state.logs],
      apps: [...this.state.apps],
      runningProcesses: [...this.state.runningProcesses],
      screenshots: [...this.state.screenshots],
      commandResults: [...this.state.commandResults],
    };
  }

  public subscribe(listener: PcControlListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setTab(tab: PcControlTab): void {
    this.state = { ...this.state, activeTab: tab, error: null };
    this.emit();
  }

  public clearNotices(): void {
    this.state = { ...this.state, error: null, feedbackMessage: null };
    this.emit();
  }

  public setSelectedEntry(entry: PcFileEntry | null): void {
    this.state = { ...this.state, selectedEntry: entry };
    this.emit();
  }

  public closeDocumentReader(): void {
    this.state = { ...this.state, openDocument: null };
    this.emit();
  }

  public selectScreenshot(id: string | null): void {
    this.state = { ...this.state, selectedScreenshotId: id };
    this.emit();
  }

  public cancelConfirmation(): void {
    this.state = { ...this.state, pendingConfirmation: null };
    this.emit();
  }

  private getBridge(): UltronDesktopBridge | null {
    if (typeof window !== 'undefined' && window.ultronDesktop) {
      return window.ultronDesktop;
    }
    return null;
  }

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const data = (await res.json()) as T & { error?: string; blockedReason?: string };
    if (!res.ok) {
      throw new Error(data.error || data.blockedReason || `Request failed (${res.status})`);
    }
    return data;
  }

  public async refreshAll(): Promise<void> {
    this.state = { ...this.state, isLoading: true, error: null };
    this.emit();
    try {
      const bridge = this.getBridge();
      if (bridge) {
        const [status, permissions, logs, appsData, dir, volume, screenshots] =
          await Promise.all([
            bridge.getStatus(),
            bridge.getPermissions(),
            bridge.getLogs(60),
            bridge.listApps(),
            bridge.listFiles(
              this.state.currentRoot,
              this.state.currentPath === '.' ? '' : this.state.currentPath,
            ),
            bridge.getVolume(),
            bridge.listScreenshots(),
          ]);
        this.state = {
          ...this.state,
          status,
          permissions,
          logs,
          apps: appsData.apps,
          runningProcesses: appsData.runningProcesses,
          directory: dir,
          volume,
          screenshots,
          selectedScreenshotId:
            this.state.selectedScreenshotId ?? screenshots[0]?.id ?? null,
          isLoading: false,
        };
      } else {
        const [statusRes, appsRes, dirRes, volRes, shotsRes] = await Promise.all([
          this.requestJson<{
            status: PcSystemStatus;
            permissions: PcPermissionsConfig;
            logs: PcActionLogEntry[];
          }>('/api/pc/status'),
          this.requestJson<{
            apps: PcAppInfo[];
            runningProcesses: PcRunningProcess[];
          }>('/api/pc/apps'),
          this.requestJson<PcDirectoryListing>(
            `/api/pc/files/list?rootKey=${encodeURIComponent(this.state.currentRoot)}&relativePath=${encodeURIComponent(this.state.currentPath === '.' ? '' : this.state.currentPath)}`,
          ),
          this.requestJson<PcVolumeState>('/api/pc/volume'),
          this.requestJson<{ screenshots: PcScreenshotResult[] }>(
            '/api/pc/screenshot/list',
          ),
        ]);
        this.state = {
          ...this.state,
          status: statusRes.status,
          permissions: statusRes.permissions,
          logs: statusRes.logs,
          apps: appsRes.apps,
          runningProcesses: appsRes.runningProcesses,
          directory: dirRes,
          volume: volRes,
          screenshots: shotsRes.screenshots,
          selectedScreenshotId:
            this.state.selectedScreenshotId ?? shotsRes.screenshots[0]?.id ?? null,
          isLoading: false,
        };
      }
      this.emit();
    } catch (err) {
      this.state = {
        ...this.state,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Unable to refresh PC status.',
      };
      this.emit();
    }
  }

  public async refreshLogs(): Promise<void> {
    try {
      const bridge = this.getBridge();
      const logs = bridge
        ? await bridge.getLogs(60)
        : (await this.requestJson<{ logs: PcActionLogEntry[] }>('/api/pc/logs?limit=60')).logs;
      this.state = { ...this.state, logs };
      this.emit();
    } catch {
      // ignore background log refresh errors
    }
  }

  public async updatePermissions(
    patch: Partial<PcPermissionsConfig>,
  ): Promise<PcPermissionsConfig> {
    const previousPermissions = this.state.permissions;
    this.state = {
      ...this.state,
      permissions: {
        ...previousPermissions,
        ...patch,
        requireConfirmForPowerActions: true,
      },
      error: null,
    };
    this.emit();

    try {
      const bridge = this.getBridge();
      if (bridge) {
        const permissions = await bridge.updatePermissions(patch);
        const logs = await bridge.getLogs(60);
        this.state = {
          ...this.state,
          permissions,
          logs,
          feedbackMessage: 'Permissions updated.',
          error: null,
        };
        this.emit();
        return permissions;
      }

      const res = await this.requestJson<{
        permissions: PcPermissionsConfig;
        logs: PcActionLogEntry[];
      }>('/api/pc/permissions', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      this.state = {
        ...this.state,
        permissions: res.permissions,
        logs: res.logs,
        feedbackMessage: 'Permissions updated.',
        error: null,
      };
      this.emit();
      return res.permissions;
    } catch (err) {
      this.state = {
        ...this.state,
        permissions: previousPermissions,
        error:
          err instanceof Error ? err.message : 'Failed to update permissions.',
      };
      this.emit();
      throw err;
    }
  }

  // =========================================================================
  // Apps
  // =========================================================================
  public async openApp(appQuery: string) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.openApp(appQuery)
        : await this.requestJson<{
            success: boolean;
            appName: string;
            alreadyRunning?: boolean;
            message: string;
          }>('/api/pc/apps/open', {
            method: 'POST',
            body: JSON.stringify({ appQuery }),
          });
      this.state = { ...this.state, feedbackMessage: res.message, error: null };
      await this.refreshAppsAndLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open application.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async focusApp(appQuery: string) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.focusApp(appQuery)
        : await this.requestJson<{
            success: boolean;
            appName: string;
            message: string;
          }>('/api/pc/apps/focus', {
            method: 'POST',
            body: JSON.stringify({ appQuery }),
          });
      this.state = { ...this.state, feedbackMessage: res.message, error: null };
      await this.refreshLogs();
      this.emit();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to focus application.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw err;
    }
  }

  public async closeApp(appQuery: string, confirmToken?: string) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.closeApp(appQuery, confirmToken)
        : await this.requestJson<
            | PcConfirmationChallenge
            | { success: boolean; appName: string; message: string }
          >('/api/pc/apps/close', {
            method: 'POST',
            body: JSON.stringify({ appQuery, confirmToken }),
          });

      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: { kind: 'close_app', appQuery },
          },
        };
        await this.refreshLogs();
        this.emit();
        return res;
      }

      this.state = {
        ...this.state,
        pendingConfirmation: null,
        feedbackMessage: res.message,
        error: null,
      };
      await this.refreshAppsAndLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to close application.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  private async refreshAppsAndLogs(): Promise<void> {
    const bridge = this.getBridge();
    const [appsData, logs] = bridge
      ? await Promise.all([bridge.listApps(), bridge.getLogs(60)])
      : await Promise.all([
          this.requestJson<{
            apps: PcAppInfo[];
            runningProcesses: PcRunningProcess[];
          }>('/api/pc/apps'),
          this.requestJson<{ logs: PcActionLogEntry[] }>('/api/pc/logs?limit=60').then(
            (r) => r.logs,
          ),
        ]);
    this.state = {
      ...this.state,
      apps: appsData.apps,
      runningProcesses: appsData.runningProcesses,
      logs,
    };
    this.emit();
  }

  // =========================================================================
  // Files & Folders
  // =========================================================================
  public async navigateDirectory(
    rootKey: PcRootKey,
    relativePath = '',
  ): Promise<PcDirectoryListing> {
    try {
      const bridge = this.getBridge();
      const listing = bridge
        ? await bridge.listFiles(rootKey, relativePath)
        : await this.requestJson<PcDirectoryListing>(
            `/api/pc/files/list?rootKey=${encodeURIComponent(rootKey)}&relativePath=${encodeURIComponent(relativePath)}`,
          );
      this.state = {
        ...this.state,
        currentRoot: rootKey,
        currentPath: listing.currentPath,
        directory: listing,
        searchResults: null,
        selectedEntry: null,
        error: null,
      };
      this.emit();
      return listing;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open folder.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw err;
    }
  }

  public async openFolderNative(
    rootKey: PcRootKey,
    relativePath = '',
  ): Promise<{ success: boolean; openedPath: string; listing: PcDirectoryListing }> {
    const bridge = this.getBridge();
    const res = bridge
      ? await bridge.openFolder(rootKey, relativePath)
      : await this.requestJson<{
          success: boolean;
          openedPath: string;
          listing: PcDirectoryListing;
        }>('/api/pc/files/open-folder', {
          method: 'POST',
          body: JSON.stringify({ rootKey, relativePath }),
        });
    this.state = {
      ...this.state,
      currentRoot: rootKey,
      currentPath: res.listing.currentPath,
      directory: res.listing,
      searchResults: null,
      feedbackMessage: `Opened ${rootKey}/${res.listing.currentPath === '.' ? '' : res.listing.currentPath}`,
      error: null,
    };
    await this.refreshLogs();
    this.emit();
    return res;
  }

  public async searchFiles(
    query: string,
    rootKey: PcRootKey = this.state.currentRoot,
  ): Promise<PcFileEntry[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      this.state = { ...this.state, searchResults: null };
      this.emit();
      return [];
    }
    const bridge = this.getBridge();
    const entries = bridge
      ? await bridge.searchFiles(trimmed, rootKey)
      : (
          await this.requestJson<{ entries: PcFileEntry[] }>(
            `/api/pc/files/search?rootKey=${encodeURIComponent(rootKey)}&query=${encodeURIComponent(trimmed)}`,
          )
        ).entries;
    this.state = {
      ...this.state,
      searchResults: entries,
      feedbackMessage: `Found ${entries.length} item(s) matching "${trimmed}".`,
      error: null,
    };
    await this.refreshLogs();
    this.emit();
    return entries;
  }

  public async createFolder(
    folderName: string,
    rootKey: PcRootKey = this.state.currentRoot,
    parentPath: string = this.state.currentPath === '.' ? '' : this.state.currentPath,
  ) {
    const clean = folderName.trim().replace(/^[/\\]+/, '');
    if (!clean) throw new Error('Folder name is required.');
    const relativePath = parentPath ? `${parentPath}/${clean}` : clean;

    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.createFolder(rootKey, relativePath)
        : await this.requestJson<{ success: boolean; createdPath: string }>(
            '/api/pc/files/mkdir',
            {
              method: 'POST',
              body: JSON.stringify({ rootKey, relativePath }),
            },
          );
      this.state = {
        ...this.state,
        feedbackMessage: `Created folder "${res.createdPath}".`,
        error: null,
      };
      await this.navigateDirectory(rootKey, parentPath);
      await this.refreshLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create folder.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async writeTextFile(params: {
    rootKey?: PcRootKey;
    relativePath: string;
    content: string;
    confirmToken?: string;
  }) {
    const rootKey = params.rootKey ?? this.state.currentRoot;
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.writeFile({
            rootKey,
            relativePath: params.relativePath,
            content: params.content,
            confirmToken: params.confirmToken,
          })
        : await this.requestJson<
            PcConfirmationChallenge | { success: boolean; relativePath: string }
          >('/api/pc/files/write', {
            method: 'POST',
            body: JSON.stringify({
              rootKey,
              relativePath: params.relativePath,
              content: params.content,
              confirmToken: params.confirmToken,
            }),
          });

      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: {
              kind: 'write_file',
              rootKey,
              relativePath: params.relativePath,
              content: params.content,
            },
          },
        };
        await this.refreshLogs();
        this.emit();
        return res;
      }

      this.state = {
        ...this.state,
        pendingConfirmation: null,
        feedbackMessage: `Saved "${res.relativePath}".`,
        error: null,
      };
      await this.navigateDirectory(
        rootKey,
        this.state.currentPath === '.' ? '' : this.state.currentPath,
      );
      await this.refreshLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save file.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw err;
    }
  }

  public async renameEntry(params: {
    rootKey: PcRootKey;
    relativePath: string;
    newName: string;
    confirmToken?: string;
  }) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.renameEntry(params)
        : await this.requestJson<
            PcConfirmationChallenge | { success: boolean; newRelativePath: string }
          >('/api/pc/files/rename', {
            method: 'POST',
            body: JSON.stringify(params),
          });
      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: {
              kind: 'rename_file',
              rootKey: params.rootKey,
              relativePath: params.relativePath,
              newName: params.newName,
            },
          },
        };
        this.emit();
        return res;
      }
      this.state = {
        ...this.state,
        pendingConfirmation: null,
        feedbackMessage: `Renamed to "${res.newRelativePath}".`,
        error: null,
      };
      await this.navigateDirectory(
        params.rootKey,
        this.state.currentPath === '.' ? '' : this.state.currentPath,
      );
      await this.refreshLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to rename.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw err;
    }
  }

  public async copyOrMoveEntry(params: {
    operation: 'copy' | 'move';
    sourceRoot: PcRootKey;
    sourcePath: string;
    destRoot: PcRootKey;
    destPath: string;
    confirmToken?: string;
  }) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.copyOrMoveEntry(params)
        : await this.requestJson<
            PcConfirmationChallenge | { success: boolean; destRelativePath: string }
          >('/api/pc/files/copy-move', {
            method: 'POST',
            body: JSON.stringify(params),
          });
      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: {
              kind: 'copy_move',
              ...params,
            },
          },
        };
        this.emit();
        return res;
      }
      this.state = {
        ...this.state,
        pendingConfirmation: null,
        feedbackMessage: `${params.operation === 'copy' ? 'Copied' : 'Moved'} to "${res.destRelativePath}".`,
        error: null,
      };
      await this.navigateDirectory(
        this.state.currentRoot,
        this.state.currentPath === '.' ? '' : this.state.currentPath,
      );
      await this.refreshLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to copy/move entry.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw err;
    }
  }

  public async deleteEntry(
    rootKey: PcRootKey,
    relativePath: string,
    confirmToken?: string,
  ) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.deleteEntry(rootKey, relativePath, confirmToken)
        : await this.requestJson<
            PcConfirmationChallenge | { success: boolean; deletedPath: string }
          >('/api/pc/files/delete', {
            method: 'POST',
            body: JSON.stringify({ rootKey, relativePath, confirmToken }),
          });

      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: {
              kind: 'delete_file',
              rootKey,
              relativePath,
            },
          },
        };
        await this.refreshLogs();
        this.emit();
        return res;
      }

      this.state = {
        ...this.state,
        pendingConfirmation: null,
        selectedEntry: null,
        feedbackMessage: `Deleted "${res.deletedPath}".`,
        error: null,
      };
      await this.navigateDirectory(
        rootKey,
        this.state.currentPath === '.' ? '' : this.state.currentPath,
      );
      await this.refreshLogs();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete item.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async readDocument(
    rootKey: PcRootKey,
    relativePath: string,
  ): Promise<PcFileReadResult> {
    try {
      const bridge = this.getBridge();
      const doc = bridge
        ? await bridge.readFile(rootKey, relativePath)
        : await this.requestJson<PcFileReadResult>(
            `/api/pc/files/read?rootKey=${encodeURIComponent(rootKey)}&relativePath=${encodeURIComponent(relativePath)}`,
          );
      this.state = { ...this.state, openDocument: doc, error: null };
      await this.refreshLogs();
      this.emit();
      return doc;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read document.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  // =========================================================================
  // Web, Volume, Media
  // =========================================================================
  public async openWeb(params: {
    action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
    queryOrUrl?: string;
  }) {
    const bridge = this.getBridge();
    const res = bridge
      ? await bridge.openWeb(params)
      : await this.requestJson<{ success: boolean; url: string; label: string }>(
          '/api/pc/web/open',
          {
            method: 'POST',
            body: JSON.stringify(params),
          },
        );
    if (!bridge && typeof document !== 'undefined') {
      const anchor = document.createElement('a');
      anchor.href = res.url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
    this.state = {
      ...this.state,
      feedbackMessage: `Opened ${res.label}.`,
      error: null,
    };
    await this.refreshLogs();
    this.emit();
    return res;
  }

  public async setVolume(params: {
    action: 'set' | 'up' | 'down' | 'mute' | 'unmute';
    level?: number;
  }): Promise<PcVolumeState> {
    try {
      const bridge = this.getBridge();
      const volume = bridge
        ? await bridge.setVolume(params)
        : await this.requestJson<PcVolumeState>('/api/pc/volume', {
            method: 'POST',
            body: JSON.stringify(params),
          });
      this.state = {
        ...this.state,
        volume,
        feedbackMessage: `Volume ${volume.muted ? 'muted' : `${volume.level ?? ''}%`}.`,
        error: null,
      };
      await this.refreshLogs();
      this.emit();
      return volume;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Volume control unavailable.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async controlMedia(action: PcMediaAction) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.controlMedia(action)
        : await this.requestJson<{
            success: boolean;
            action: PcMediaAction;
            message: string;
          }>('/api/pc/media', {
            method: 'POST',
            body: JSON.stringify({ action }),
          });
      this.state = {
        ...this.state,
        feedbackMessage: res.message,
        error: null,
      };
      await this.refreshLogs();
      this.emit();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Media control unavailable.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  // =========================================================================
  // Screenshots (Full Desktop, Active Window, Browser Capture + Share Gate)
  // =========================================================================
  public async setScreenshotFolder(rootKey: PcRootKey): Promise<void> {
    const bridge = this.getBridge();
    if (bridge) {
      await bridge.setScreenshotFolder(rootKey);
    } else {
      await this.requestJson('/api/pc/screenshot/folder', {
        method: 'POST',
        body: JSON.stringify({ rootKey }),
      });
    }
    await this.refreshAll();
  }

  public async captureScreenshot(
    mode: PcScreenshotMode,
    rootKey?: PcRootKey,
  ): Promise<PcScreenshotResult> {
    try {
      const bridge = this.getBridge();
      let shot: PcScreenshotResult;
      if (bridge) {
        shot = await bridge.captureScreenshot({ mode, rootKey });
      } else {
        try {
          shot = await this.requestJson<PcScreenshotResult>('/api/pc/screenshot', {
            method: 'POST',
            body: JSON.stringify({ mode, rootKey }),
          });
        } catch (nativeErr) {
          // If server has no headless X11/Windows desktop, try browser getDisplayMedia capture permission
          if (
            typeof navigator !== 'undefined' &&
            typeof navigator.mediaDevices?.getDisplayMedia === 'function'
          ) {
            const base64 = await captureScreenFrameBase64(mode);
            shot = await this.requestJson<PcScreenshotResult>('/api/pc/screenshot', {
              method: 'POST',
              body: JSON.stringify({
                mode,
                rootKey,
                capturedPngBase64: base64,
              }),
            });
          } else {
            throw nativeErr;
          }
        }
      }

      this.state = {
        ...this.state,
        screenshots: [shot, ...this.state.screenshots].slice(0, 8),
        selectedScreenshotId: shot.id,
        feedbackMessage: `Saved screenshot ${shot.filename} to ${shot.rootKey}.`,
        error: null,
      };
      await this.refreshLogs();
      this.emit();
      return shot;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to capture screenshot.';
      this.state = { ...this.state, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async requestShareScreenshot(
    screenshot: PcScreenshotResult,
    confirmToken?: string,
    onApproved?: (shot: PcScreenshotResult) => void,
  ) {
    const bridge = this.getBridge();
    const res = bridge
      ? await bridge.shareScreenshot({ screenshotId: screenshot.id, confirmToken })
      : await this.requestJson<
          PcConfirmationChallenge | { approved: true; screenshotId: string }
        >('/api/pc/screenshot/share', {
          method: 'POST',
          body: JSON.stringify({ screenshotId: screenshot.id, confirmToken }),
        });

    if (isConfirmationChallenge(res)) {
      this.state = {
        ...this.state,
        pendingConfirmation: {
          challenge: res,
          retryPayload: { kind: 'share_screenshot', screenshot },
        },
      };
      await this.refreshLogs();
      this.emit();
      return res;
    }

    onApproved?.(screenshot);
    this.state = {
      ...this.state,
      pendingConfirmation: null,
      screenshots: this.state.screenshots.map((s) =>
        s.id === screenshot.id ? { ...s, sharedWithVision: true } : s,
      ),
      feedbackMessage: `Shared "${screenshot.filename}" with ULTRON Vision.`,
      error: null,
    };
    await this.refreshLogs();
    this.emit();
    return res;
  }

  // =========================================================================
  // Commands & Power
  // =========================================================================
  public async runCommand(
    command: string,
    shell: PcCommandShell = 'powershell',
  ): Promise<PcCommandExecutionResult> {
    const bridge = this.getBridge();
    let result: PcCommandExecutionResult;
    if (bridge) {
      result = await bridge.runCommand(command, shell);
    } else {
      const res = await fetch('/api/pc/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, shell }),
      });
      result = (await res.json()) as PcCommandExecutionResult;
    }

    this.state = {
      ...this.state,
      commandResults: [result, ...this.state.commandResults].slice(0, 12),
      error: result.allowed ? null : (result.blockedReason ?? 'Command blocked.'),
      feedbackMessage: result.allowed
        ? `Executed ${result.command} (exit ${result.exitCode ?? 0}).`
        : null,
    };
    await this.refreshLogs();
    this.emit();
    return result;
  }

  public async executePowerAction(
    action: PcPowerAction,
    confirmToken?: string,
    delaySeconds = 30,
  ) {
    try {
      const bridge = this.getBridge();
      const res = bridge
        ? await bridge.executePower({ action, confirmToken, delaySeconds })
        : await this.requestJson<
            | PcConfirmationChallenge
            | {
                success: boolean;
                action: PcPowerAction;
                message: string;
                pendingPowerTimer: {
                  action: 'shutdown' | 'restart';
                  scheduledAt: number;
                } | null;
              }
          >('/api/pc/power', {
            method: 'POST',
            body: JSON.stringify({ action, confirmToken, delaySeconds }),
          });

      if (isConfirmationChallenge(res)) {
        this.state = {
          ...this.state,
          pendingConfirmation: {
            challenge: res,
            retryPayload: {
              kind: 'power',
              action: action === 'restart' ? 'restart' : 'shutdown',
              delaySeconds,
            },
          },
        };
        await this.refreshLogs();
        this.emit();
        return res;
      }

      this.state = {
        ...this.state,
        pendingConfirmation: null,
        status: this.state.status
          ? { ...this.state.status, pendingPowerTimer: res.pendingPowerTimer }
          : null,
        feedbackMessage: res.message,
        error: null,
      };
      await this.refreshLogs();
      this.emit();
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to execute power action.';
      this.state = { ...this.state, pendingConfirmation: null, error: msg };
      await this.refreshLogs();
      this.emit();
      throw err;
    }
  }

  public async confirmPendingAction(
    onApprovedShare?: (shot: PcScreenshotResult) => void,
  ): Promise<void> {
    const pending = this.state.pendingConfirmation;
    if (!pending) return;
    const token = pending.challenge.confirmToken;
    const payload = pending.retryPayload;

    switch (payload.kind) {
      case 'close_app':
        await this.closeApp(payload.appQuery, token);
        break;
      case 'delete_file':
        await this.deleteEntry(payload.rootKey, payload.relativePath, token);
        break;
      case 'write_file':
        await this.writeTextFile({
          rootKey: payload.rootKey,
          relativePath: payload.relativePath,
          content: payload.content,
          confirmToken: token,
        });
        break;
      case 'rename_file':
        await this.renameEntry({
          rootKey: payload.rootKey,
          relativePath: payload.relativePath,
          newName: payload.newName,
          confirmToken: token,
        });
        break;
      case 'copy_move':
        await this.copyOrMoveEntry({
          operation: payload.operation,
          sourceRoot: payload.sourceRoot,
          sourcePath: payload.sourcePath,
          destRoot: payload.destRoot,
          destPath: payload.destPath,
          confirmToken: token,
        });
        break;
      case 'share_screenshot':
        await this.requestShareScreenshot(payload.screenshot, token, onApprovedShare);
        break;
      case 'power':
        await this.executePowerAction(
          payload.action,
          token,
          payload.delaySeconds ?? 30,
        );
        break;
    }
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

async function captureScreenFrameBase64(mode: PcScreenshotMode): Promise<string> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      displaySurface: mode === 'active_window' ? 'window' : 'monitor',
    },
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((resolve) => setTimeout(resolve, 150));

    const width = Math.max(1, video.videoWidth || 1280);
    const height = Math.max(1, video.videoHeight || 720);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable for screenshot capture.');
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    return dataUrl.replace(/^data:image\/png;base64,/, '');
  } finally {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
}
