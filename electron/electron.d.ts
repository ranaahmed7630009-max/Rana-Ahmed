declare module 'electron' {
  export interface IpcMainInvokeEvent {
    senderFrame?: {
      url?: string;
    } | null;
  }

  export interface NativeImage {
    toPNG(): Buffer;
    isEmpty(): boolean;
  }

  export interface DesktopCapturerSource {
    id: string;
    name: string;
    thumbnail: NativeImage;
  }

  export const app: {
    isPackaged: boolean;
    whenReady(): Promise<void>;
    quit(): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
  };

  export class BrowserWindow {
    constructor(options: {
      width?: number;
      height?: number;
      minWidth?: number;
      minHeight?: number;
      backgroundColor?: string;
      title?: string;
      webPreferences?: {
        preload?: string;
        contextIsolation?: boolean;
        nodeIntegration?: boolean;
        sandbox?: boolean;
        webSecurity?: boolean;
        allowRunningInsecureContent?: boolean;
      };
    });
    loadURL(url: string): Promise<void>;
    loadFile(filePath: string): Promise<void>;
    on(event: string, listener: (...args: unknown[]) => void): void;
    webContents: {
      setWindowOpenHandler(
        handler: (details: { url: string }) => { action: 'allow' | 'deny' },
      ): void;
    };
    static getAllWindows(): BrowserWindow[];
  }

  export const contextBridge: {
    exposeInMainWorld(apiKey: string, api: unknown): void;
  };

  export const ipcMain: {
    handle(
      channel: string,
      listener: (
        event: IpcMainInvokeEvent,
        ...args: unknown[]
      ) => Promise<unknown> | unknown,
    ): void;
  };

  export const ipcRenderer: {
    invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  };

  export const shell: {
    openExternal(url: string): Promise<void>;
    openPath(fullPath: string): Promise<string>;
  };

  export const desktopCapturer: {
    getSources(options: {
      types: Array<'screen' | 'window'>;
      thumbnailSize?: { width: number; height: number };
    }): Promise<DesktopCapturerSource[]>;
  };
}
