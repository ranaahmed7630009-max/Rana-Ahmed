import path from 'path';
import { fileURLToPath } from 'url';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { PcControlService } from '../src/server/pcControlService.ts';
import type {
  PcCommandShell,
  PcMediaAction,
  PcPermissionsConfig,
  PcPowerAction,
  PcRootKey,
  PcScreenshotMode,
} from '../src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEV_SERVER_URL = process.env.ULTRON_APP_URL || 'http://localhost:3000';

let mainWindow: BrowserWindow | null = null;

function isTrustedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function assertTrustedIpcSender(event: IpcMainInvokeEvent): void {
  const frameUrl = event.senderFrame?.url ?? '';
  if (!frameUrl) return;
  if (
    frameUrl.startsWith('http://localhost:3000') ||
    frameUrl.startsWith('http://127.0.0.1:3000') ||
    frameUrl.startsWith('file://')
  ) {
    return;
  }
  throw new Error('Blocked untrusted IPC sender origin.');
}

const pcControlService = new PcControlService({
  isElectron: true,
  onOpenExternalUrl: async (url: string) => {
    if (!isTrustedExternalUrl(url)) {
      throw new Error('Blocked unsafe external URL protocol.');
    }
    await shell.openExternal(url);
  },
  onOpenLocalPath: async (targetPath: string) => {
    const err = await shell.openPath(targetPath);
    if (err) {
      throw new Error(err);
    }
  },
  onElectronCaptureScreen: async (mode: PcScreenshotMode) => {
    const sources = await desktopCapturer.getSources({
      types: mode === 'active_window' ? ['window', 'screen'] : ['screen'],
      thumbnailSize: { width: 1920, height: 1080 },
    });
    const preferred =
      mode === 'active_window'
        ? sources.find((s) => !s.id.startsWith('screen:') && !s.thumbnail.isEmpty()) ??
          sources[0]
        : sources[0];
    if (!preferred || preferred.thumbnail.isEmpty()) {
      return null;
    }
    return preferred.thumbnail.toPNG();
  },
});

function registerSecurePcIpcHandlers(): void {
  const handle = <TArgs extends unknown[], TResult>(
    channel: string,
    fn: (...args: TArgs) => Promise<TResult> | TResult,
  ) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      assertTrustedIpcSender(event);
      return fn(...(args as TArgs));
    });
  };

  handle('ultron:pc:status', () => pcControlService.getSystemStatus());
  handle('ultron:pc:permissions:get', () => pcControlService.getPermissions());
  handle('ultron:pc:permissions:update', (patch: Partial<PcPermissionsConfig>) =>
    pcControlService.updatePermissions(patch),
  );
  handle('ultron:pc:logs', (limit = 60) =>
    pcControlService.getLogs(typeof limit === 'number' ? limit : 60),
  );

  handle('ultron:pc:apps:list', () =>
    pcControlService.listApplicationsAndProcesses(),
  );
  handle('ultron:pc:apps:open', (appQuery: string) =>
    pcControlService.openApplication(appQuery),
  );
  handle(
    'ultron:pc:apps:close',
    (payload: { appQuery: string; confirmToken?: string }) =>
      pcControlService.closeApplication(payload.appQuery, payload.confirmToken),
  );
  handle('ultron:pc:apps:focus', (appQuery: string) =>
    pcControlService.focusApplication(appQuery),
  );

  handle(
    'ultron:pc:files:list',
    (payload: { rootKey: PcRootKey; relativePath?: string }) =>
      pcControlService.listDirectory(payload.rootKey, payload.relativePath),
  );
  handle(
    'ultron:pc:files:search',
    (payload: { query: string; rootKey: PcRootKey }) =>
      pcControlService.searchFiles(payload.query, payload.rootKey),
  );
  handle(
    'ultron:pc:files:mkdir',
    (payload: { rootKey: PcRootKey; relativePath: string }) =>
      pcControlService.createFolder(payload.rootKey, payload.relativePath),
  );
  handle(
    'ultron:pc:files:write',
    (payload: {
      rootKey: PcRootKey;
      relativePath: string;
      content: string;
      confirmToken?: string;
    }) => pcControlService.writeTextFile(payload),
  );
  handle(
    'ultron:pc:files:rename',
    (payload: {
      rootKey: PcRootKey;
      relativePath: string;
      newName: string;
      confirmToken?: string;
    }) =>
      pcControlService.renameEntry(
        payload.rootKey,
        payload.relativePath,
        payload.newName,
        payload.confirmToken,
      ),
  );
  handle(
    'ultron:pc:files:copyMove',
    (payload: {
      operation: 'copy' | 'move';
      sourceRoot: PcRootKey;
      sourcePath: string;
      destRoot: PcRootKey;
      destPath: string;
      confirmToken?: string;
    }) => pcControlService.copyOrMoveEntry(payload),
  );
  handle(
    'ultron:pc:files:delete',
    (payload: {
      rootKey: PcRootKey;
      relativePath: string;
      confirmToken?: string;
    }) =>
      pcControlService.deleteEntry(
        payload.rootKey,
        payload.relativePath,
        payload.confirmToken,
      ),
  );
  handle(
    'ultron:pc:files:read',
    (payload: { rootKey: PcRootKey; relativePath: string }) =>
      pcControlService.readDocument(payload.rootKey, payload.relativePath),
  );
  handle(
    'ultron:pc:files:info',
    (payload: { rootKey: PcRootKey; relativePath: string }) =>
      pcControlService.getFileInfo(payload.rootKey, payload.relativePath),
  );
  handle(
    'ultron:pc:files:openFolder',
    (payload: { rootKey: PcRootKey; relativePath?: string }) =>
      pcControlService.openFolder(payload.rootKey, payload.relativePath),
  );

  handle(
    'ultron:pc:web:open',
    (payload: {
      action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
      queryOrUrl?: string;
    }) => pcControlService.openWebTarget(payload),
  );

  handle('ultron:pc:volume:get', () => pcControlService.getVolumeState());
  handle(
    'ultron:pc:volume:set',
    (payload: {
      action: 'set' | 'up' | 'down' | 'mute' | 'unmute';
      level?: number;
    }) => pcControlService.setVolume(payload),
  );

  handle('ultron:pc:media', (action: PcMediaAction) =>
    pcControlService.controlMedia(action),
  );

  handle('ultron:pc:screenshot:list', () =>
    pcControlService.listScreenshots(),
  );
  handle('ultron:pc:screenshot:setFolder', (rootKey: PcRootKey) =>
    pcControlService.setScreenshotFolder(rootKey),
  );
  handle(
    'ultron:pc:screenshot:capture',
    (payload: {
      mode: PcScreenshotMode;
      rootKey?: PcRootKey;
      capturedPngBase64?: string;
    }) => pcControlService.captureScreenshot(payload),
  );
  handle(
    'ultron:pc:screenshot:share',
    (payload: { screenshotId: string; confirmToken?: string }) =>
      pcControlService.requestOrConfirmShareScreenshot(payload),
  );

  handle(
    'ultron:pc:command',
    (payload: { command: string; shell: PcCommandShell }) =>
      pcControlService.executeApprovedCommand(payload.command, payload.shell),
  );

  handle(
    'ultron:pc:power',
    (payload: {
      action: PcPowerAction;
      confirmToken?: string;
      delaySeconds?: number;
    }) => pcControlService.executePowerAction(payload),
  );
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#05070c',
    title: 'ULTRON Desktop Assistant',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (app.isPackaged) {
    await mainWindow.loadFile(path.resolve(__dirname, '..', 'dist', 'index.html'));
  } else {
    await mainWindow.loadURL(DEV_SERVER_URL);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

void app.whenReady().then(() => {
  registerSecurePcIpcHandlers();
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
