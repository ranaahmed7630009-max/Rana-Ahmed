import { contextBridge, ipcRenderer } from 'electron';
import type {
  PcCommandShell,
  PcMediaAction,
  PcPermissionsConfig,
  PcPowerAction,
  PcRootKey,
  PcScreenshotMode,
} from '../src/shared/types.ts';

// Whitelisted IPC bridge only — NEVER expose raw ipcRenderer, fs, child_process, or os.
contextBridge.exposeInMainWorld('ultronDesktop', {
  isElectron: true,
  getStatus: () => ipcRenderer.invoke('ultron:pc:status'),
  getPermissions: () => ipcRenderer.invoke('ultron:pc:permissions:get'),
  updatePermissions: (patch: Partial<PcPermissionsConfig>) =>
    ipcRenderer.invoke('ultron:pc:permissions:update', patch),
  getLogs: (limit = 60) => ipcRenderer.invoke('ultron:pc:logs', limit),

  listApps: () => ipcRenderer.invoke('ultron:pc:apps:list'),
  openApp: (appQuery: string) =>
    ipcRenderer.invoke('ultron:pc:apps:open', appQuery),
  closeApp: (appQuery: string, confirmToken?: string) =>
    ipcRenderer.invoke('ultron:pc:apps:close', { appQuery, confirmToken }),
  focusApp: (appQuery: string) =>
    ipcRenderer.invoke('ultron:pc:apps:focus', appQuery),

  listFiles: (rootKey: PcRootKey, relativePath = '') =>
    ipcRenderer.invoke('ultron:pc:files:list', { rootKey, relativePath }),
  searchFiles: (query: string, rootKey: PcRootKey) =>
    ipcRenderer.invoke('ultron:pc:files:search', { query, rootKey }),
  createFolder: (rootKey: PcRootKey, relativePath: string) =>
    ipcRenderer.invoke('ultron:pc:files:mkdir', { rootKey, relativePath }),
  writeFile: (params: {
    rootKey: PcRootKey;
    relativePath: string;
    content: string;
    confirmToken?: string;
  }) => ipcRenderer.invoke('ultron:pc:files:write', params),
  renameEntry: (params: {
    rootKey: PcRootKey;
    relativePath: string;
    newName: string;
    confirmToken?: string;
  }) => ipcRenderer.invoke('ultron:pc:files:rename', params),
  copyOrMoveEntry: (params: {
    operation: 'copy' | 'move';
    sourceRoot: PcRootKey;
    sourcePath: string;
    destRoot: PcRootKey;
    destPath: string;
    confirmToken?: string;
  }) => ipcRenderer.invoke('ultron:pc:files:copyMove', params),
  deleteEntry: (rootKey: PcRootKey, relativePath: string, confirmToken?: string) =>
    ipcRenderer.invoke('ultron:pc:files:delete', {
      rootKey,
      relativePath,
      confirmToken,
    }),
  readFile: (rootKey: PcRootKey, relativePath: string) =>
    ipcRenderer.invoke('ultron:pc:files:read', { rootKey, relativePath }),
  getFileInfo: (rootKey: PcRootKey, relativePath: string) =>
    ipcRenderer.invoke('ultron:pc:files:info', { rootKey, relativePath }),
  openFolder: (rootKey: PcRootKey, relativePath = '') =>
    ipcRenderer.invoke('ultron:pc:files:openFolder', { rootKey, relativePath }),

  openWeb: (params: {
    action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
    queryOrUrl?: string;
  }) => ipcRenderer.invoke('ultron:pc:web:open', params),

  getVolume: () => ipcRenderer.invoke('ultron:pc:volume:get'),
  setVolume: (params: {
    action: 'set' | 'up' | 'down' | 'mute' | 'unmute';
    level?: number;
  }) => ipcRenderer.invoke('ultron:pc:volume:set', params),

  controlMedia: (action: PcMediaAction) =>
    ipcRenderer.invoke('ultron:pc:media', action),

  listScreenshots: () => ipcRenderer.invoke('ultron:pc:screenshot:list'),
  setScreenshotFolder: (rootKey: PcRootKey) =>
    ipcRenderer.invoke('ultron:pc:screenshot:setFolder', rootKey),
  captureScreenshot: (params: {
    mode: PcScreenshotMode;
    rootKey?: PcRootKey;
    capturedPngBase64?: string;
  }) => ipcRenderer.invoke('ultron:pc:screenshot:capture', params),
  shareScreenshot: (params: { screenshotId: string; confirmToken?: string }) =>
    ipcRenderer.invoke('ultron:pc:screenshot:share', params),

  runCommand: (command: string, shell: PcCommandShell) =>
    ipcRenderer.invoke('ultron:pc:command', { command, shell }),

  executePower: (params: {
    action: PcPowerAction;
    confirmToken?: string;
    delaySeconds?: number;
  }) => ipcRenderer.invoke('ultron:pc:power', params),
});
