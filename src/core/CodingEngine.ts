import type {
  CodeDiagnostic,
  CodingAssistRequest,
  CodingAssistResponse,
  CodingMode,
  DevChatMessage,
  DevErrorAnalysisResult,
  DevStackTemplateId,
  DevTerminalRunResult,
  DevTreeEntry,
  DevWorkbenchTab,
  DevWorkflowStep,
  DevWorkspaceBackup,
  PendingCodeProposal,
  ProjectFile,
  SupportedLanguagePreference,
} from '../shared/types';
import {
  analyzeErrorLogDeterministic,
  buildInitialDevWorkflow,
  explainTerminalCommandDeterministic,
  getDevStackTemplate,
  runStaticDevDiagnostics,
} from './DeveloperBrowserLogic';
import { analyzeStaticCodeIssues } from './IntelligenceEngine';

export interface DevTerminalExplanation {
  command: string;
  shellTypes: string[];
  summary: string;
  breakdown: string[];
  safetyNote: string;
}

export interface PendingDiskConfirmation {
  action: 'write' | 'rename' | 'delete';
  relativePath: string;
  newPath?: string;
  content?: string;
  confirmToken: string;
  question: string;
  diffSummary?: string;
}

export interface PendingTerminalConfirmation {
  command: string;
  confirmToken: string;
  question: string;
}

export interface CodingWorkspaceState {
  files: ProjectFile[];
  folders: string[];
  activeFilePath: string;
  explanation: string;
  summary: string;
  diagnostics: CodeDiagnostic[];
  runtimeLogs: string[];
  setupInstructions: string[];
  pendingProposal: PendingCodeProposal | null;
  isGenerating: boolean;
  error: string | null;
  workbenchTab: DevWorkbenchTab;
  explainLineByLine: boolean;
  chatMessages: DevChatMessage[];
  workflowSteps: DevWorkflowStep[];
  recommendedCommands: string[];
  terminalHistory: DevTerminalRunResult[];
  terminalExplanation: DevTerminalExplanation | null;
  pendingTerminalConfirm: PendingTerminalConfirmation | null;
  errorAnalysis: DevErrorAnalysisResult | null;
  diskTree: DevTreeEntry[];
  backups: DevWorkspaceBackup[];
  pendingDiskConfirm: PendingDiskConfirmation | null;
  diskNotice: string | null;
  isAnalyzingError: boolean;
  isRunningTerminal: boolean;
  lastValidationStatus: {
    command: string;
    passed: boolean;
    exitCode: number | null;
    testedAt: number;
  } | null;
}

export type CodingListener = (state: CodingWorkspaceState) => void;

export const DEFAULT_STARTER_FILES: ProjectFile[] = [
  {
    path: 'index.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ULTRON Sandbox</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <h1>ULTRON Workspace</h1>
    <p id="status">Ready to build and preview your web project.</p>
    <button id="actionBtn" type="button">Test interaction</button>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    language: 'css',
    content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at top, #0f172a, #05070c);
  color: #f1f5f9;
  font-family: system-ui, sans-serif;
}

.card {
  max-width: 420px;
  padding: 28px;
  border-radius: 20px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(56, 189, 248, 0.25);
  text-align: center;
}

button {
  margin-top: 12px;
  padding: 10px 18px;
  border-radius: 999px;
  border: 1px solid rgba(34, 211, 238, 0.6);
  background: rgba(14, 165, 233, 0.2);
  color: #f8fafc;
  font-weight: 600;
  cursor: pointer;
}`,
  },
  {
    path: 'app.js',
    language: 'javascript',
    content: `const btn = document.getElementById('actionBtn');
const status = document.getElementById('status');
let taps = 0;

if (btn && status) {
  btn.addEventListener('click', () => {
    taps += 1;
    status.textContent = \`Interactive preview verified (\${taps} click\${taps === 1 ? '' : 's'}).\`;
  });
}`,
  },
];

export function sanitizeProjectPath(rawPath: string): string {
  const cleaned = rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.\//g, '')
    .replace(/\.\./g, '');
  return cleaned || 'untitled.txt';
}

export function inferLanguageFromPath(filePath: string): string {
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

export function buildWebPreviewDocument(files: ProjectFile[]): string | null {
  const htmlFile =
    files.find((f) => f.path.toLowerCase() === 'index.html') ??
    files.find((f) => f.language === 'html' || f.path.endsWith('.html'));

  if (!htmlFile) {
    return null;
  }

  const cssBlocks = files
    .filter((f) => f.language === 'css' || f.path.endsWith('.css'))
    .map((f) => f.content)
    .join('\n');

  const jsBlocks = files
    .filter((f) => f.language === 'javascript' || f.path.endsWith('.js'))
    .map((f) => f.content)
    .join('\n');

  const errorCaptureScript = `<script>
window.addEventListener('error', function(e) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: e.message || 'Runtime error' }, '*');
});
window.addEventListener('unhandledrejection', function(e) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: String(e.reason || 'Unhandled rejection') }, '*');
});
</script>`;

  let doc = htmlFile.content;
  doc = doc.replace(/<link[^>]+href=["'](?!https?:)[^"']+["'][^>]*>/gi, '');
  doc = doc.replace(/<script[^>]+src=["'](?!https?:)[^"']+["'][^>]*><\/script>/gi, '');

  const headInject = `${errorCaptureScript}${cssBlocks ? `<style>${cssBlocks}</style>` : ''}`;
  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${headInject}</head>`);
  } else {
    doc = `${headInject}${doc}`;
  }

  if (jsBlocks) {
    const safeJsLiteral = JSON.stringify(jsBlocks).replace(/<\//g, '<\\/');
    const scriptTag = `<script>
try {
  (new Function(${safeJsLiteral}))();
} catch (err) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: (err && err.name ? err.name + ': ' : '') + (err && err.message ? err.message : String(err)) }, '*');
}
</script>`;
    if (/<\/body>/i.test(doc)) {
      doc = doc.replace(/<\/body>/i, `${scriptTag}</body>`);
    } else {
      doc = `${doc}${scriptTag}`;
    }
  }

  return doc;
}

function combineDiagnostics(
  files: ProjectFile[],
  aiDiagnostics: CodeDiagnostic[] = [],
): CodeDiagnostic[] {
  const staticList = [...analyzeStaticCodeIssues(files), ...runStaticDevDiagnostics(files)];
  const merged = [...aiDiagnostics];
  const seen = new Set(aiDiagnostics.map((d) => d.id));
  for (const item of staticList) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export class CodingEngine {
  private state: CodingWorkspaceState = {
    files: DEFAULT_STARTER_FILES.map((f) => ({ ...f })),
    folders: [],
    activeFilePath: 'index.html',
    explanation:
      'Developer Mode ready. Build Python tools, React/TypeScript apps, HTML/CSS/JS widgets, Electron Windows apps, inspect disk files, diagnose terminal errors, or explain code line-by-line.',
    summary: 'ULTRON Developer Mode',
    diagnostics: [],
    runtimeLogs: [],
    setupInstructions: ['Preview runs directly inside the sandboxed browser frame.'],
    pendingProposal: null,
    isGenerating: false,
    error: null,
    workbenchTab: 'chat',
    explainLineByLine: false,
    chatMessages: [],
    workflowSteps: [],
    recommendedCommands: ['npm run lint'],
    terminalHistory: [],
    terminalExplanation: null,
    pendingTerminalConfirm: null,
    errorAnalysis: null,
    diskTree: [],
    backups: [],
    pendingDiskConfirm: null,
    diskNotice: null,
    isAnalyzingError: false,
    isRunningTerminal: false,
    lastValidationStatus: null,
  };

  private listeners = new Set<CodingListener>();
  private hasUserModifiedStarter = false;

  public getState(): CodingWorkspaceState {
    return {
      ...this.state,
      files: this.state.files.map((f) => ({ ...f })),
      folders: [...this.state.folders],
      diagnostics: [...this.state.diagnostics],
      runtimeLogs: [...this.state.runtimeLogs],
      setupInstructions: [...this.state.setupInstructions],
      chatMessages: [...this.state.chatMessages],
      workflowSteps: [...this.state.workflowSteps],
      recommendedCommands: [...this.state.recommendedCommands],
      terminalHistory: [...this.state.terminalHistory],
      diskTree: [...this.state.diskTree],
      backups: [...this.state.backups],
    };
  }

  public subscribe(listener: CodingListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setWorkbenchTab(tab: DevWorkbenchTab): void {
    if (this.state.workbenchTab === tab) return;
    this.state = { ...this.state, workbenchTab: tab };
    this.emit();
  }

  public setExplainLineByLine(enabled: boolean): void {
    if (this.state.explainLineByLine === enabled) return;
    this.state = { ...this.state, explainLineByLine: enabled };
    this.emit();
  }

  public selectFile(path: string): void {
    if (!this.state.files.some((f) => f.path === path)) return;
    this.state = { ...this.state, activeFilePath: path };
    this.emit();
  }

  public setActiveFileLanguage(language: string): void {
    const active = this.state.activeFilePath;
    const files = this.state.files.map((f) =>
      f.path === active ? { ...f, language } : f,
    );
    this.state = {
      ...this.state,
      files,
      diagnostics: combineDiagnostics(files),
    };
    this.emit();
  }

  public updateFileContent(path: string, content: string): void {
    this.hasUserModifiedStarter = true;
    const files = this.state.files.map((f) =>
      f.path === path ? { ...f, content } : f,
    );
    const diagnostics = combineDiagnostics(files);
    this.state = { ...this.state, files, diagnostics };
    this.emit();
  }

  public addFile(rawPath: string): ProjectFile {
    this.hasUserModifiedStarter = true;
    const path = sanitizeProjectPath(rawPath);
    const existing = this.state.files.find((f) => f.path === path);
    if (existing) {
      this.selectFile(existing.path);
      return existing;
    }
    const created: ProjectFile = {
      path,
      language: inferLanguageFromPath(path),
      content: '',
    };
    const files = [...this.state.files, created];
    const parts = path.split('/');
    const nextFolders = new Set(this.state.folders);
    if (parts.length > 1) {
      nextFolders.add(parts.slice(0, -1).join('/'));
    }
    this.state = {
      ...this.state,
      files,
      folders: Array.from(nextFolders),
      activeFilePath: created.path,
      diagnostics: combineDiagnostics(files),
    };
    this.emit();
    return created;
  }

  public createFolder(rawFolderPath: string): string {
    const folder = sanitizeProjectPath(rawFolderPath).replace(/\/+$/, '');
    if (!folder || folder === 'untitled.txt') return '';
    if (!this.state.folders.includes(folder)) {
      this.state = {
        ...this.state,
        folders: [...this.state.folders, folder],
        diskNotice: `Workspace folder "${folder}" created.`,
      };
      this.emit();
    }
    return folder;
  }

  public renameFile(oldPath: string, rawNewPath: string): boolean {
    const newPath = sanitizeProjectPath(rawNewPath);
    if (!newPath || oldPath === newPath) return false;
    if (this.state.files.some((f) => f.path === newPath)) return false;
    this.hasUserModifiedStarter = true;
    const files = this.state.files.map((f) =>
      f.path === oldPath
        ? { ...f, path: newPath, language: inferLanguageFromPath(newPath) }
        : f,
    );
    const activeFilePath =
      this.state.activeFilePath === oldPath ? newPath : this.state.activeFilePath;
    this.state = {
      ...this.state,
      files,
      activeFilePath,
      diagnostics: combineDiagnostics(files),
    };
    this.emit();
    return true;
  }

  public deleteFile(path: string): void {
    if (this.state.files.length <= 1) return;
    this.hasUserModifiedStarter = true;
    const files = this.state.files.filter((f) => f.path !== path);
    const activeFilePath =
      this.state.activeFilePath === path
        ? files[0]!.path
        : this.state.activeFilePath;
    this.state = {
      ...this.state,
      files,
      activeFilePath,
      diagnostics: combineDiagnostics(files),
    };
    this.emit();
  }

  public scaffoldTemplate(
    templateId: DevStackTemplateId,
    projectName = 'ultron-app',
  ): void {
    const bundle = getDevStackTemplate(templateId, projectName);
    const files = bundle.files.map((f) => ({ ...f }));
    const activeFilePath = files[0]?.path ?? 'index.html';
    const hasHtml = files.some((f) => f.path.toLowerCase().endsWith('.html'));
    this.hasUserModifiedStarter = false;
    this.state = {
      ...this.state,
      files,
      activeFilePath,
      summary: bundle.summary,
      explanation: `Loaded "${bundle.summary}" scaffold. Ready to customize, validate, or save to disk.`,
      setupInstructions: bundle.setupInstructions,
      diagnostics: combineDiagnostics(files),
      pendingProposal: null,
      error: null,
      workbenchTab: hasHtml ? 'preview' : 'chat',
      recommendedCommands:
        templateId === 'python_app'
          ? ['python3 -m py_compile main.py']
          : templateId === 'react_ts'
            ? ['npm run lint', 'npm run build']
            : ['npm run lint'],
      workflowSteps: buildInitialDevWorkflow({
        prompt: `Scaffold ${bundle.summary}`,
        activeStep: 5,
        tested: false,
      }),
    };
    this.emit();
  }

  public addRuntimeLog(message: string): void {
    const logs = [...this.state.runtimeLogs, message].slice(-25);
    this.state = { ...this.state, runtimeLogs: logs };
    this.emit();
  }

  public clearRuntimeLogs(): void {
    if (this.state.runtimeLogs.length === 0) return;
    this.state = { ...this.state, runtimeLogs: [] };
    this.emit();
  }

  public clearDiskNotice(): void {
    if (!this.state.diskNotice) return;
    this.state = { ...this.state, diskNotice: null };
    this.emit();
  }

  public applyPendingProposal(): void {
    const proposal = this.state.pendingProposal;
    if (!proposal) return;
    this.hasUserModifiedStarter = true;
    const files = proposal.files.map((f) => ({
      path: sanitizeProjectPath(f.path),
      language: f.language || inferLanguageFromPath(f.path),
      content: f.content,
    }));
    const activeFilePath = files.some((f) => f.path === this.state.activeFilePath)
      ? this.state.activeFilePath
      : (files[0]?.path ?? 'index.html');

    this.state = {
      ...this.state,
      files,
      activeFilePath,
      summary: proposal.summary,
      explanation: proposal.explanation,
      diagnostics: combineDiagnostics(files, proposal.diagnostics),
      setupInstructions: proposal.setupInstructions,
      pendingProposal: null,
      error: null,
    };
    this.emit();
  }

  public discardPendingProposal(): void {
    if (!this.state.pendingProposal) return;
    this.state = { ...this.state, pendingProposal: null };
    this.emit();
  }

  public async loadDiskTree(): Promise<void> {
    try {
      const res = await fetch('/api/dev/tree');
      if (!res.ok) return;
      const data = (await res.json()) as {
        entries?: DevTreeEntry[];
        backups?: DevWorkspaceBackup[];
      };
      this.state = {
        ...this.state,
        diskTree: Array.isArray(data.entries) ? data.entries : [],
        backups: Array.isArray(data.backups) ? data.backups : this.state.backups,
      };
      this.emit();
    } catch {
      // Ignore network fetch errors on optional tree refresh
    }
  }

  public async openDiskFile(relativePath: string): Promise<ProjectFile | null> {
    this.state = { ...this.state, error: null, diskNotice: null };
    this.emit();
    try {
      const res = await fetch(`/api/dev/file?path=${encodeURIComponent(relativePath)}`);
      const data = (await res.json()) as { file?: ProjectFile; error?: string };
      if (!res.ok || !data.file) {
        throw new Error(data.error || `Unable to open ${relativePath}`);
      }
      const loaded = data.file;
      const existingIdx = this.state.files.findIndex((f) => f.path === loaded.path);
      const nextFiles =
        existingIdx >= 0
          ? this.state.files.map((f, idx) => (idx === existingIdx ? loaded : f))
          : [...this.state.files, loaded];
      this.hasUserModifiedStarter = true;
      this.state = {
        ...this.state,
        files: nextFiles,
        activeFilePath: loaded.path,
        diagnostics: combineDiagnostics(nextFiles),
        diskNotice: `Opened "${loaded.path}" from workspace disk.`,
      };
      this.emit();
      return loaded;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to open file from disk.';
      this.state = { ...this.state, error: msg };
      this.emit();
      return null;
    }
  }

  public async createDiskFolder(relativePath: string): Promise<void> {
    try {
      const res = await fetch('/api/dev/files/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to create folder on disk.');
      this.createFolder(relativePath);
      this.state = {
        ...this.state,
        diskNotice: data.message || `Created folder "${relativePath}".`,
      };
      this.emit();
      void this.loadDiskTree();
    } catch (err) {
      this.state = {
        ...this.state,
        error: err instanceof Error ? err.message : 'Folder creation failed.',
      };
      this.emit();
    }
  }

  public async saveFileToDisk(
    relativePath: string,
    content: string,
    confirmToken?: string,
  ): Promise<{ ok: boolean; requiresConfirmation?: boolean }> {
    this.state = { ...this.state, error: null, diskNotice: null };
    this.emit();
    try {
      const res = await fetch('/api/dev/files/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath, content, confirmToken }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        requiresConfirmation?: boolean;
        confirmToken?: string;
        question?: string;
        diffSummary?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save file.');
      }
      if (data.requiresConfirmation && data.confirmToken && data.question) {
        this.state = {
          ...this.state,
          pendingDiskConfirm: {
            action: 'write',
            relativePath,
            content,
            confirmToken: data.confirmToken,
            question: data.question,
            diffSummary: data.diffSummary,
          },
        };
        this.emit();
        return { ok: false, requiresConfirmation: true };
      }
      this.state = {
        ...this.state,
        pendingDiskConfirm: null,
        diskNotice: data.message || `Saved "${relativePath}" to disk.`,
      };
      this.emit();
      void this.loadDiskTree();
      return { ok: true };
    } catch (err) {
      this.state = {
        ...this.state,
        error: err instanceof Error ? err.message : 'Save failed.',
      };
      this.emit();
      return { ok: false };
    }
  }

  public async requestDiskDelete(relativePath: string, confirmToken?: string): Promise<void> {
    this.state = { ...this.state, error: null };
    this.emit();
    try {
      const res = await fetch('/api/dev/files/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath, confirmToken }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        requiresConfirmation?: boolean;
        confirmToken?: string;
        question?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Delete request failed.');
      if (data.requiresConfirmation && data.confirmToken && data.question) {
        this.state = {
          ...this.state,
          pendingDiskConfirm: {
            action: 'delete',
            relativePath,
            confirmToken: data.confirmToken,
            question: data.question,
          },
        };
        this.emit();
        return;
      }
      this.state = {
        ...this.state,
        pendingDiskConfirm: null,
        diskNotice: data.message || `Deleted "${relativePath}".`,
      };
      this.emit();
      void this.loadDiskTree();
    } catch (err) {
      this.state = {
        ...this.state,
        error: err instanceof Error ? err.message : 'Delete failed.',
      };
      this.emit();
    }
  }

  public async confirmPendingDiskAction(): Promise<void> {
    const pending = this.state.pendingDiskConfirm;
    if (!pending) return;
    if (pending.action === 'write') {
      await this.saveFileToDisk(
        pending.relativePath,
        pending.content ?? '',
        pending.confirmToken,
      );
    } else if (pending.action === 'delete') {
      await this.requestDiskDelete(pending.relativePath, pending.confirmToken);
    } else if (pending.action === 'rename' && pending.newPath) {
      await this.requestDiskRename(
        pending.relativePath,
        pending.newPath,
        pending.confirmToken,
      );
    }
  }

  public async requestDiskRename(
    relativePath: string,
    newPath: string,
    confirmToken?: string,
  ): Promise<void> {
    try {
      const res = await fetch('/api/dev/files/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relativePath, newPath, confirmToken }),
      });
      const data = (await res.json()) as {
        requiresConfirmation?: boolean;
        confirmToken?: string;
        question?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Rename failed.');
      if (data.requiresConfirmation && data.confirmToken && data.question) {
        this.state = {
          ...this.state,
          pendingDiskConfirm: {
            action: 'rename',
            relativePath,
            newPath,
            confirmToken: data.confirmToken,
            question: data.question,
          },
        };
        this.emit();
        return;
      }
      this.renameFile(relativePath, newPath);
      this.state = {
        ...this.state,
        pendingDiskConfirm: null,
        diskNotice: data.message || `Renamed "${relativePath}" -> "${newPath}".`,
      };
      this.emit();
      void this.loadDiskTree();
    } catch (err) {
      this.state = {
        ...this.state,
        error: err instanceof Error ? err.message : 'Rename failed.',
      };
      this.emit();
    }
  }

  public dismissPendingDiskAction(): void {
    if (!this.state.pendingDiskConfirm) return;
    this.state = { ...this.state, pendingDiskConfirm: null };
    this.emit();
  }

  public async restoreBackup(backupId: string): Promise<void> {
    try {
      const res = await fetch('/api/dev/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupId }),
      });
      const data = (await res.json()) as {
        restoredPath?: string;
        backups?: DevWorkspaceBackup[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Backup restore failed.');
      this.state = {
        ...this.state,
        backups: data.backups ?? this.state.backups,
        diskNotice: `Restored backup cleanly to "${data.restoredPath}".`,
      };
      this.emit();
      if (data.restoredPath) {
        await this.openDiskFile(data.restoredPath);
      }
    } catch (err) {
      this.state = {
        ...this.state,
        error: err instanceof Error ? err.message : 'Restore failed.',
      };
      this.emit();
    }
  }

  public async explainTerminalCommand(command: string): Promise<DevTerminalExplanation> {
    const trimmed = command.trim();
    const localFallback = explainTerminalCommandDeterministic(trimmed);
    try {
      const res = await fetch('/api/dev/terminal/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: trimmed }),
      });
      if (!res.ok) throw new Error('explain failed');
      const data = (await res.json()) as DevTerminalExplanation;
      this.state = { ...this.state, terminalExplanation: data };
      this.emit();
      return data;
    } catch {
      this.state = { ...this.state, terminalExplanation: localFallback };
      this.emit();
      return localFallback;
    }
  }

  public async runTerminalCommand(
    command: string,
    confirmToken?: string,
  ): Promise<DevTerminalRunResult> {
    this.state = {
      ...this.state,
      isRunningTerminal: true,
      error: null,
      workbenchTab: 'terminal',
    };
    this.emit();

    try {
      const res = await fetch('/api/dev/terminal/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: command.trim(), confirmToken }),
      });
      const data = (await res.json()) as DevTerminalRunResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Terminal request failed.');
      }

      if (data.requiresConfirmation && data.confirmToken && data.question) {
        this.state = {
          ...this.state,
          isRunningTerminal: false,
          pendingTerminalConfirm: {
            command: data.command,
            confirmToken: data.confirmToken,
            question: data.question,
          },
        };
        this.emit();
        return data;
      }

      const nextHistory = [data, ...this.state.terminalHistory].slice(0, 15);
      const nextValidation = data.executed
        ? {
            command: data.command,
            passed: data.exitCode === 0,
            exitCode: data.exitCode,
            testedAt: Date.now(),
          }
        : this.state.lastValidationStatus;

      const updatedWorkflow = this.state.workflowSteps.map((step) =>
        step.step === 7 && data.executed
          ? {
              ...step,
              status: data.exitCode === 0 ? ('done' as const) : ('failed' as const),
              detail: data.testedNotice,
            }
          : step,
      );

      this.state = {
        ...this.state,
        isRunningTerminal: false,
        pendingTerminalConfirm: null,
        terminalHistory: nextHistory,
        lastValidationStatus: nextValidation,
        workflowSteps: updatedWorkflow,
      };
      this.emit();
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Terminal execution error.';
      this.state = {
        ...this.state,
        isRunningTerminal: false,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async confirmPendingTerminalCommand(): Promise<DevTerminalRunResult | null> {
    const pending = this.state.pendingTerminalConfirm;
    if (!pending) return null;
    return this.runTerminalCommand(pending.command, pending.confirmToken);
  }

  public dismissPendingTerminalCommand(): void {
    if (!this.state.pendingTerminalConfirm) return;
    this.state = { ...this.state, pendingTerminalConfirm: null };
    this.emit();
  }

  public async analyzeErrorLog(errorText: string): Promise<DevErrorAnalysisResult> {
    const trimmed = errorText.trim();
    this.state = {
      ...this.state,
      isAnalyzingError: true,
      error: null,
      workbenchTab: 'errors',
    };
    this.emit();

    try {
      const res = await fetch('/api/dev/errors/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          errorText: trimmed,
          files: this.state.files,
          activeFilePath: this.state.activeFilePath,
        }),
      });
      const data = (await res.json()) as DevErrorAnalysisResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Error analysis failed.');

      this.state = {
        ...this.state,
        isAnalyzingError: false,
        errorAnalysis: data,
      };
      this.emit();
      return data;
    } catch {
      const fallback = analyzeErrorLogDeterministic(trimmed);
      this.state = {
        ...this.state,
        isAnalyzingError: false,
        errorAnalysis: fallback,
      };
      this.emit();
      return fallback;
    }
  }

  public applyErrorFixProposal(): void {
    const fixedFiles = this.state.errorAnalysis?.fixedFiles;
    if (!fixedFiles || fixedFiles.length === 0) return;
    this.state = {
      ...this.state,
      pendingProposal: {
        id: `errfix-${Date.now()}`,
        summary: `Fix for ${this.state.errorAnalysis?.errorType ?? 'detected error'}`,
        explanation: this.state.errorAnalysis?.rootCause ?? 'Review proposed error fix before applying.',
        files: fixedFiles.map((f) => ({
          path: sanitizeProjectPath(f.path),
          language: f.language || inferLanguageFromPath(f.path),
          content: f.content,
        })),
        diagnostics: [],
        setupInstructions: this.state.errorAnalysis?.stepByStepFixes ?? [],
      },
    };
    this.emit();
  }

  public async runAssist(params: {
    prompt: string;
    mode: CodingMode;
    languageHint?: string;
    responseLanguage?: SupportedLanguagePreference;
    imageBase64?: string;
    conversationSummary?: string;
    requireConfirmationIfExisting?: boolean;
    terminalOutput?: string;
    explainLineByLine?: boolean;
  }): Promise<CodingAssistResponse> {
    const userMsg: DevChatMessage = {
      id: `devchat-u-${Date.now()}`,
      role: 'user',
      text: params.prompt,
      timestamp: Date.now(),
    };

    const explainLineByLine =
      params.explainLineByLine ?? this.state.explainLineByLine;

    this.state = {
      ...this.state,
      isGenerating: true,
      error: null,
      chatMessages: [...this.state.chatMessages, userMsg].slice(-30),
      workflowSteps: buildInitialDevWorkflow({
        prompt: params.prompt,
        activeStep: 5,
        tested: false,
      }),
    };
    this.emit();

    const payload: CodingAssistRequest = {
      prompt: params.prompt,
      mode: params.mode,
      languageHint: params.languageHint,
      responseLanguage: params.responseLanguage,
      files: this.state.files,
      activeFilePath: this.state.activeFilePath,
      imageBase64: params.imageBase64,
      conversationSummary: params.conversationSummary,
      terminalOutput: params.terminalOutput,
      explainLineByLine,
    };

    try {
      const response = await fetch('/api/coding/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as CodingAssistResponse & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'Coding assistant request failed.');
      }

      const normalizedFiles = (data.files ?? []).map((f) => ({
        path: sanitizeProjectPath(f.path),
        language: f.language || inferLanguageFromPath(f.path),
        content: f.content,
      }));

      const assistantMsg: DevChatMessage = {
        id: `devchat-a-${Date.now()}`,
        role: 'assistant',
        text: `${data.summary}\n\n${data.explanation}`,
        workflowSteps: data.workflowSteps,
        timestamp: Date.now(),
      };

      const shouldHoldForConfirmation =
        Boolean(params.requireConfirmationIfExisting ?? true) &&
        this.hasUserModifiedStarter &&
        data.hasProjectChanges &&
        normalizedFiles.length > 0 &&
        params.mode !== 'explain';

      const nextWorkflow =
        data.workflowSteps && data.workflowSteps.length > 0
          ? data.workflowSteps
          : buildInitialDevWorkflow({
              prompt: params.prompt,
              activeStep: 9,
              tested: false,
            });

      const nextCommands =
        data.recommendedCommands && data.recommendedCommands.length > 0
          ? data.recommendedCommands
          : this.state.recommendedCommands;

      if (shouldHoldForConfirmation) {
        this.state = {
          ...this.state,
          isGenerating: false,
          explanation: data.explanation,
          summary: data.summary,
          diagnostics: combineDiagnostics(this.state.files, data.diagnostics),
          setupInstructions: data.setupInstructions ?? [],
          recommendedCommands: nextCommands,
          workflowSteps: nextWorkflow,
          chatMessages: [...this.state.chatMessages, assistantMsg].slice(-30),
          pendingProposal: {
            id: `proposal-${Date.now()}`,
            summary: data.summary,
            explanation: data.explanation,
            files: normalizedFiles,
            diagnostics: data.diagnostics ?? [],
            setupInstructions: data.setupInstructions ?? [],
          },
        };
      } else if (data.hasProjectChanges && normalizedFiles.length > 0) {
        this.hasUserModifiedStarter = params.mode !== 'generate';
        const nextActive = normalizedFiles.some(
          (f) => f.path === this.state.activeFilePath,
        )
          ? this.state.activeFilePath
          : (normalizedFiles[0]?.path ?? 'index.html');

        this.state = {
          ...this.state,
          files: normalizedFiles,
          activeFilePath: nextActive,
          summary: data.summary,
          explanation: data.explanation,
          diagnostics: combineDiagnostics(normalizedFiles, data.diagnostics),
          setupInstructions: data.setupInstructions ?? [],
          recommendedCommands: nextCommands,
          workflowSteps: nextWorkflow,
          chatMessages: [...this.state.chatMessages, assistantMsg].slice(-30),
          pendingProposal: null,
          isGenerating: false,
        };
      } else {
        this.state = {
          ...this.state,
          summary: data.summary,
          explanation: data.explanation,
          diagnostics: combineDiagnostics(this.state.files, data.diagnostics),
          setupInstructions: data.setupInstructions ?? [],
          recommendedCommands: nextCommands,
          workflowSteps: nextWorkflow,
          chatMessages: [...this.state.chatMessages, assistantMsg].slice(-30),
          isGenerating: false,
        };
      }

      this.emit();
      return data;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Coding Engine.';
      this.state = {
        ...this.state,
        isGenerating: false,
        error: msg,
        workflowSteps: buildInitialDevWorkflow({
          prompt: params.prompt,
          activeStep: 8,
          tested: false,
          hasError: true,
        }),
      };
      this.emit();
      throw err;
    }
  }

  public exportBundleJson(): string {
    return JSON.stringify(
      {
        summary: this.state.summary,
        setupInstructions: this.state.setupInstructions,
        files: this.state.files,
      },
      null,
      2,
    );
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
