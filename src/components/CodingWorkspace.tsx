import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type UIEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  FolderTree,
  HardDrive,
  History,
  MessageSquareCode,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildWebPreviewDocument,
  type CodingEngine,
  type CodingWorkspaceState,
} from '../core/CodingEngine';
import type { ConversationManager } from '../core/ConversationManager';
import {
  IntelligenceEngine,
  tokenizeSyntaxLine,
  type SyntaxToken,
} from '../core/IntelligenceEngine';
import type { WorkspaceTab } from '../core/StateManager';
import type {
  CodingMode,
  DevStackTemplateId,
  DevWorkbenchTab,
  VisionAttachment,
} from '../shared/types';

interface CodingWorkspaceProps {
  isOpen: boolean;
  activeTab: WorkspaceTab;
  codingEngine: CodingEngine;
  conversationManager: ConversationManager;
  sharedVision: VisionAttachment | null;
  onSelectTab: (tab: WorkspaceTab) => void;
  onClose: () => void;
}

const TOKEN_CLASSES: Record<SyntaxToken['kind'], string> = {
  plain: 'text-slate-100',
  keyword: 'text-cyan-300',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  tag: 'text-fuchsia-300',
};

const STACK_OPTIONS = [
  { value: '', label: 'Auto detect' },
  { value: 'Python', label: 'Python' },
  { value: 'React + TypeScript', label: 'React + TS' },
  { value: 'HTML/CSS/JS', label: 'HTML / CSS / JS' },
  { value: 'Electron Windows App', label: 'Electron Win EXE' },
  { value: 'Node/Express', label: 'Node / Express' },
  { value: 'SQL', label: 'SQL' },
];

const LANGUAGE_OPTIONS = [
  'html',
  'css',
  'javascript',
  'typescript',
  'tsx',
  'jsx',
  'python',
  'json',
  'sql',
  'markdown',
  'plaintext',
];

const SCAFFOLD_OPTIONS: Array<{ id: DevStackTemplateId; label: string }> = [
  { id: 'html_web', label: 'HTML / CSS / JS App' },
  { id: 'react_ts', label: 'React + TypeScript + Vite' },
  { id: 'python_app', label: 'Python App / FastAPI' },
  { id: 'node_api', label: 'Node.js Express API' },
  { id: 'electron_win', label: 'Electron Windows EXE' },
];

export function CodingWorkspace({
  isOpen,
  activeTab,
  codingEngine,
  conversationManager,
  sharedVision,
  onSelectTab,
  onClose,
}: CodingWorkspaceProps) {
  const [workspace, setWorkspace] = useState<CodingWorkspaceState>(() =>
    codingEngine.getState(),
  );
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<CodingMode>('generate');
  const [languageHint, setLanguageHint] = useState('');
  const [scaffoldId, setScaffoldId] = useState<DevStackTemplateId>('python_app');
  const [explorerMode, setExplorerMode] = useState<'workspace' | 'disk'>('workspace');
  const [newFilePath, setNewFilePath] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [showFolderInput, setShowFolderInput] = useState(false);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState('');
  const [errorLogInput, setErrorLogInput] = useState('');
  const [terminalInput, setTerminalInput] = useState('npm run lint');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);

  const intelligence = useMemo(() => new IntelligenceEngine(), []);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return codingEngine.subscribe(setWorkspace);
  }, [codingEngine]);

  useEffect(() => {
    if (!isOpen) return;
    void codingEngine.loadDiskTree();
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; message?: string }
        | undefined;
      if (data?.type === 'ultron-preview-log' && data.message) {
        codingEngine.addRuntimeLog(data.message);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, codingEngine, onClose]);

  const activeFile = useMemo(
    () =>
      workspace.files.find((f) => f.path === workspace.activeFilePath) ??
      workspace.files[0],
    [workspace.files, workspace.activeFilePath],
  );

  const lines = useMemo(
    () => (activeFile?.content ?? '').split('\n'),
    [activeFile?.content],
  );

  const tokenizedLines = useMemo(
    () =>
      lines.map((line) =>
        tokenizeSyntaxLine(line, activeFile?.language ?? 'plaintext'),
      ),
    [lines, activeFile?.language],
  );

  const previewDoc = useMemo(
    () => buildWebPreviewDocument(workspace.files),
    [workspace.files],
  );

  if (!isOpen) return null;

  const handleEditorScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = target.scrollTop;
      highlightRef.current.scrollLeft = target.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop;
    }
  };

  const handleAssistSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || workspace.isGenerating) return;

    const analysis = intelligence.analyzeUserText(trimmed, Boolean(sharedVision));
    conversationManager.setLanguagePreference(analysis.languagePreference);
    conversationManager.setActiveIntent(analysis.intent);
    codingEngine.setWorkbenchTab('chat');
    onSelectTab('debug');

    try {
      await codingEngine.runAssist({
        prompt: trimmed,
        mode,
        languageHint: languageHint || undefined,
        responseLanguage: analysis.languagePreference,
        imageBase64: sharedVision?.base64Jpeg,
        conversationSummary: conversationManager.getContextSummary(),
        terminalOutput:
          workspace.terminalHistory[0]?.stderr || errorLogInput.trim() || undefined,
        explainLineByLine: workspace.explainLineByLine || mode === 'explain',
      });
      setPrompt('');
      setPreviewNonce((n) => n + 1);
    } catch {
      // Handled in workspace.error
    }
  };

  const handleAddFile = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newFilePath.trim();
    if (!trimmed) return;
    codingEngine.addFile(trimmed);
    setNewFilePath('');
    onSelectTab('editor');
  };

  const handleCreateFolder = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newFolderPath.trim();
    if (!trimmed) return;
    if (explorerMode === 'disk') {
      void codingEngine.createDiskFolder(trimmed);
    } else {
      codingEngine.createFolder(trimmed);
    }
    setNewFolderPath('');
    setShowFolderInput(false);
  };

  const handleCommitRename = (oldPath: string) => {
    const clean = renameTarget.trim();
    if (!clean || clean === oldPath) {
      setRenamingPath(null);
      return;
    }
    codingEngine.renameFile(oldPath, clean);
    setRenamingPath(null);
    setRenameTarget('');
  };

  const handleCopyActiveFile = async () => {
    if (!activeFile) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeFile.content);
        setCopiedFlag(true);
        setTimeout(() => setCopiedFlag(false), 1600);
      }
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleDownloadActiveFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.path.split('/').pop() || 'code.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBundle = () => {
    const json = codingEngine.exportBundleJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ultron-project.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSelectWorkbenchTab = (tab: DevWorkbenchTab) => {
    codingEngine.setWorkbenchTab(tab);
    onSelectTab(tab === 'preview' ? 'preview' : 'debug');
  };

  const errorCount = workspace.diagnostics.filter((d) => d.severity === 'error').length;
  const quickTerminalCommands = [
    'npm run lint',
    'npx tsc --noEmit',
    'git status',
    'node --version',
    ...(activeFile?.path.endsWith('.py') ? [`python3 -m py_compile ${activeFile.path}`] : []),
    'npm run build',
    'npx tsx --test src/core/core.test.ts',
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Developer Mode"
      className="fixed inset-0 z-40 flex flex-col bg-[#050811]/96 text-slate-100 backdrop-blur-2xl"
    >
      {/* Top Developer Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0a0f1c]/95 px-3 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
            <Code2 className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display truncate text-sm font-semibold tracking-wide text-slate-100 sm:text-base">
                ULTRON Developer Mode
              </h2>
              <span
                data-testid="dev-project-status"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono-tabular text-[11px] ${
                  errorCount > 0
                    ? 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                    : workspace.lastValidationStatus
                      ? workspace.lastValidationStatus.passed
                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                        : 'border-rose-400/30 bg-rose-500/15 text-rose-200'
                      : 'border-white/10 bg-white/5 text-slate-300'
                }`}
              >
                {workspace.lastValidationStatus
                  ? `${workspace.lastValidationStatus.command}: ${
                      workspace.lastValidationStatus.passed ? 'passed' : `exit ${workspace.lastValidationStatus.exitCode}`
                    }`
                  : errorCount > 0
                    ? `${errorCount} static error${errorCount === 1 ? '' : 's'}`
                    : `${workspace.files.length} files · unverified`}
              </span>
            </div>
            <p className="truncate text-xs text-slate-400">{workspace.summary}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close developer mode"
            className="flex min-h-[36px] min-w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white sm:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end sm:gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-white/10 bg-[#0d1424] p-1 sm:flex-initial">
            <select
              value={scaffoldId}
              onChange={(e) => setScaffoldId(e.target.value as DevStackTemplateId)}
              aria-label="Project scaffold template"
              className="min-w-0 flex-1 truncate bg-transparent px-2 text-xs text-slate-200 outline-none sm:flex-initial"
            >
              {SCAFFOLD_OPTIONS.map((tpl) => (
                <option key={tpl.id} value={tpl.id} className="bg-[#0d1424]">
                  {tpl.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                codingEngine.scaffoldTemplate(scaffoldId);
                setPreviewNonce((n) => n + 1);
              }}
              className="min-h-[30px] shrink-0 cursor-pointer rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-2.5 text-[11px] font-medium text-cyan-100 hover:bg-cyan-500/25"
            >
              Scaffold
            </button>
          </div>

          <button
            type="button"
            onClick={() => codingEngine.setExplainLineByLine(!workspace.explainLineByLine)}
            aria-pressed={workspace.explainLineByLine}
            aria-label="Toggle line-by-line explanation"
            className={`flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
              workspace.explainLineByLine
                ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-fuchsia-100'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <MessageSquareCode className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Line-by-Line</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyActiveFile()}
            disabled={!activeFile}
            aria-label="Copy current file"
            className="flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            {copiedFlag ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-300" />
            )}
            <span className="hidden md:inline">{copiedFlag ? 'Copied' : 'Copy'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadActiveFile}
            disabled={!activeFile}
            aria-label="Download current file"
            className="flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-300" />
            <span className="hidden md:inline">Download</span>
          </button>

          <button
            type="button"
            onClick={handleExportBundle}
            aria-label="Export project JSON bundle"
            className="hidden sm:flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
          >
            <FolderTree className="h-3.5 w-3.5 text-cyan-300" />
            <span className="hidden xl:inline">Export JSON</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close developer mode"
            className="hidden sm:flex min-h-[36px] min-w-[36px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Confirmation Gate: Proposed AI Code Changes */}
      {workspace.pendingProposal && (
        <div
          role="region"
          aria-label="Proposed project changes"
          className="flex flex-col gap-3 border-b border-amber-400/25 bg-amber-950/35 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-200">
              Review proposed changes before applying
            </p>
            <p className="text-xs leading-relaxed text-amber-100/90">
              {workspace.pendingProposal.explanation || workspace.pendingProposal.summary}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                codingEngine.applyPendingProposal();
                setPreviewNonce((n) => n + 1);
              }}
              className="min-h-[36px] cursor-pointer rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30"
            >
              Apply changes
            </button>
            <button
              type="button"
              onClick={() => codingEngine.discardPendingProposal()}
              className="min-h-[36px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-300 hover:bg-white/10"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Gate: Disk File Overwrite / Rename / Delete */}
      {workspace.pendingDiskConfirm && (
        <div
          role="region"
          aria-label="Confirm disk modification"
          className="flex flex-col gap-3 border-b border-amber-400/30 bg-amber-950/45 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-amber-100">
                {workspace.pendingDiskConfirm.question}
              </p>
              {workspace.pendingDiskConfirm.diffSummary && (
                <p className="font-mono-tabular text-[11px] text-amber-200/80">
                  {workspace.pendingDiskConfirm.diffSummary}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void codingEngine.confirmPendingDiskAction()}
              className="min-h-[34px] cursor-pointer rounded-xl border border-amber-300/50 bg-amber-500/25 px-3 text-xs font-medium text-amber-50 hover:bg-amber-500/35"
            >
              Confirm disk action
            </button>
            <button
              type="button"
              onClick={() => codingEngine.dismissPendingDiskAction()}
              className="min-h-[34px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Gate: Terminal Build / Test / Install */}
      {workspace.pendingTerminalConfirm && (
        <div
          role="region"
          aria-label="Confirm terminal command"
          className="flex flex-col gap-3 border-b border-cyan-400/30 bg-cyan-950/35 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
        >
          <div className="flex items-center gap-2.5">
            <Terminal className="h-4 w-4 shrink-0 text-cyan-300" />
            <p className="text-xs font-medium text-cyan-100">
              {workspace.pendingTerminalConfirm.question}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void codingEngine.confirmPendingTerminalCommand()}
              className="min-h-[34px] cursor-pointer rounded-xl border border-cyan-400/45 bg-cyan-500/25 px-3 text-xs font-medium text-cyan-50 hover:bg-cyan-500/35"
            >
              Authorize & Run
            </button>
            <button
              type="button"
              onClick={() => codingEngine.dismissPendingTerminalCommand()}
              className="min-h-[34px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {workspace.diskNotice && (
        <div className="flex items-center justify-between border-b border-emerald-400/20 bg-emerald-950/35 px-4 py-2 text-xs text-emerald-200 sm:px-6">
          <span>{workspace.diskNotice}</span>
          <button
            type="button"
            onClick={() => codingEngine.clearDiskNotice()}
            aria-label="Dismiss notification"
            className="cursor-pointer rounded p-1 text-emerald-300 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* AI Coding Command Bar */}
      <form
        onSubmit={(e) => void handleAssistSubmit(e)}
        className="flex flex-col gap-2 border-b border-white/10 bg-[#080d19]/90 px-4 py-2.5 sm:flex-row sm:items-center sm:px-6"
      >
        <div className="flex items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as CodingMode)}
            aria-label="Coding mode"
            className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
          >
            <option value="generate">Build / Generate</option>
            <option value="debug">Debug / Fix</option>
            <option value="refactor">Refactor</option>
            <option value="explain">Explain</option>
            <option value="review">Review</option>
          </select>

          <select
            value={languageHint}
            onChange={(e) => setLanguageHint(e.target.value)}
            aria-label="Target language or stack"
            className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
          >
            {STACK_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask ULTRON to build Python/React/Web/Electron apps, fix bugs, or explain code (English / বাংলা)..."
            aria-label="Coding instruction"
            className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1424] px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
          />

          {sharedVision && (
            <span
              title={`Image attached: ${sharedVision.label}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200"
            >
              <Eye className="h-3 w-3" />
              <span className="hidden md:inline">Screenshot</span>
            </span>
          )}

          <button
            type="submit"
            disabled={workspace.isGenerating || !prompt.trim()}
            className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{workspace.isGenerating ? 'Building...' : 'Run AI'}</span>
          </button>
        </div>
      </form>

      {/* Mobile Navigation */}
      <nav
        aria-label="Developer panels"
        className="flex border-b border-white/10 bg-[#070b15] px-2 lg:hidden"
      >
        {(
          [
            {
              id: 'editor',
              label: 'Editor',
              icon: FileCode2,
              onTap: () => onSelectTab('editor'),
              isSelected: activeTab === 'editor',
            },
            {
              id: 'chat',
              label: 'AI Chat',
              icon: MessageSquareCode,
              onTap: () => handleSelectWorkbenchTab('chat'),
              isSelected: activeTab === 'debug' && workspace.workbenchTab === 'chat',
            },
            {
              id: 'errors',
              label: errorCount > 0 ? `Errors (${errorCount})` : 'Errors',
              icon: Wrench,
              onTap: () => handleSelectWorkbenchTab('errors'),
              isSelected: activeTab === 'debug' && workspace.workbenchTab === 'errors',
            },
            {
              id: 'terminal',
              label: 'Terminal',
              icon: Terminal,
              onTap: () => handleSelectWorkbenchTab('terminal'),
              isSelected: activeTab === 'debug' && workspace.workbenchTab === 'terminal',
            },
            {
              id: 'preview',
              label: 'Preview',
              icon: Play,
              onTap: () => handleSelectWorkbenchTab('preview'),
              isSelected: activeTab === 'preview' || (activeTab === 'debug' && workspace.workbenchTab === 'preview'),
            },
          ] as const
        ).map(({ id, label, icon: Icon, onTap, isSelected }) => (
          <button
            key={id}
            type="button"
            onClick={onTap}
            aria-current={isSelected ? 'page' : undefined}
            className={`flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1 border-b-2 text-[11px] font-medium transition-colors ${
              isSelected
                ? 'border-cyan-400 text-cyan-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Main 3-Pane Developer Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_1fr_470px]">
        {/* Left Project Explorer + Repo Tree + Backups */}
        <aside
          className={`${
            activeTab === 'editor' ? 'flex' : 'hidden'
          } max-h-56 flex-col border-b border-white/10 bg-[#080c17] lg:flex lg:max-h-none lg:border-r lg:border-b-0`}
        >
          <div className="flex items-center justify-between gap-1 border-b border-white/10 p-2">
            <div className="flex flex-1 rounded-lg bg-[#0d1424] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setExplorerMode('workspace')}
                className={`flex-1 cursor-pointer rounded-md py-1 font-medium transition-colors ${
                  explorerMode === 'workspace'
                    ? 'bg-cyan-500/20 text-cyan-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Workspace ({workspace.files.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setExplorerMode('disk');
                  void codingEngine.loadDiskTree();
                }}
                className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md py-1 font-medium transition-colors ${
                  explorerMode === 'disk'
                    ? 'bg-cyan-500/20 text-cyan-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HardDrive className="h-3 w-3" />
                <span>Repo Disk</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowFolderInput((v) => !v)}
              aria-label="New folder"
              title="New folder"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {showFolderInput && (
            <form
              onSubmit={handleCreateFolder}
              className="flex items-center gap-1.5 border-b border-white/10 bg-[#0b1020] p-2"
            >
              <input
                type="text"
                value={newFolderPath}
                onChange={(e) => setNewFolderPath(e.target.value)}
                placeholder="src/modules"
                aria-label="New folder path"
                className="min-h-[30px] min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d1424] px-2 text-xs text-slate-100 outline-none focus:border-cyan-400"
              />
              <button
                type="submit"
                className="min-h-[30px] cursor-pointer rounded-lg border border-cyan-400/35 bg-cyan-500/20 px-2 text-[11px] text-cyan-100"
              >
                Create
              </button>
            </form>
          )}

          {explorerMode === 'workspace' ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-2">
              {workspace.folders.length > 0 && (
                <div className="space-y-1">
                  {workspace.folders.map((folder) => (
                    <div
                      key={folder}
                      className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-slate-400"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-300/80" />
                      <span className="truncate font-mono-tabular">{folder}/</span>
                    </div>
                  ))}
                </div>
              )}

              <ul className="space-y-1">
                {workspace.files.map((file) => {
                  const isSelected = file.path === activeFile?.path;
                  const isRenaming = renamingPath === file.path;
                  return (
                    <li key={file.path} className="flex items-center gap-1">
                      {isRenaming ? (
                        <div className="flex flex-1 items-center gap-1">
                          <input
                            type="text"
                            value={renameTarget}
                            onChange={(e) => setRenameTarget(e.target.value)}
                            aria-label={`Rename ${file.path}`}
                            className="min-h-[30px] min-w-0 flex-1 rounded-lg border border-cyan-400/50 bg-[#0d1424] px-2 text-xs text-slate-100 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleCommitRename(file.path)}
                            className="h-7 cursor-pointer rounded bg-emerald-500/20 px-2 text-[11px] text-emerald-200"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => codingEngine.selectFile(file.path)}
                            aria-current={isSelected ? 'true' : undefined}
                            className={`flex min-h-[32px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs transition-colors ${
                              isSelected
                                ? 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-100'
                                : 'border border-transparent text-slate-300 hover:bg-white/5'
                            }`}
                          >
                            <span className="truncate font-mono-tabular">{file.path}</span>
                            <span className="shrink-0 text-[10px] uppercase text-slate-500">
                              {file.language}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingPath(file.path);
                              setRenameTarget(file.path);
                            }}
                            aria-label={`Rename ${file.path}`}
                            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-white/10 hover:text-slate-200"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          {workspace.files.length > 1 && (
                            <button
                              type="button"
                              onClick={() => codingEngine.deleteFile(file.path)}
                              aria-label={`Remove ${file.path}`}
                              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Authorized Workspace Tree
                </span>
                <button
                  type="button"
                  onClick={() => void codingEngine.loadDiskTree()}
                  className="cursor-pointer text-[10px] text-cyan-300 hover:underline"
                >
                  Refresh
                </button>
              </div>
              <ul className="space-y-0.5">
                {workspace.diskTree.slice(0, 120).map((entry) => (
                  <li key={entry.path} className="flex items-center gap-1">
                    {entry.kind === 'folder' ? (
                      <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] text-slate-400">
                        <FolderOpen className="h-3 w-3 text-amber-300/80" />
                        <span className="truncate font-mono-tabular">{entry.path}/</span>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void codingEngine.openDiskFile(entry.path)}
                          className="flex min-h-[28px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-left text-[11px] text-slate-300 hover:bg-white/5"
                        >
                          <span className="truncate font-mono-tabular">{entry.path}</span>
                          <span className="text-[10px] text-slate-500">{entry.language}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void codingEngine.requestDiskDelete(entry.path)}
                          aria-label={`Delete disk file ${entry.path}`}
                          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-500 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>

              {workspace.backups.length > 0 && (
                <div className="border-t border-white/10 pt-2">
                  <p className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    <History className="h-3 w-3 text-cyan-300" />
                    <span>Disk Backups ({workspace.backups.length})</span>
                  </p>
                  <ul className="space-y-1">
                    {workspace.backups.slice(0, 5).map((bak) => (
                      <li
                        key={bak.id}
                        className="flex items-center justify-between gap-1 rounded-lg border border-white/8 bg-white/[0.02] px-2 py-1.5 text-[10px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono-tabular text-slate-200">{bak.targetPath}</p>
                          <p className="truncate text-slate-500">{bak.reason}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void codingEngine.restoreBackup(bak.id)}
                          className="flex shrink-0 cursor-pointer items-center gap-1 rounded bg-white/8 px-1.5 py-1 text-[10px] text-cyan-200 hover:bg-white/15"
                        >
                          <RotateCcw className="h-2.5 w-2.5" />
                          <span>Restore</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <form
            onSubmit={handleAddFile}
            className="flex items-center gap-1.5 border-t border-white/10 p-2"
          >
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="main.py / App.tsx"
              aria-label="New file path"
              className="min-h-[32px] min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d1424] px-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              aria-label="Add file"
              className="flex h-[32px] w-[32px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
          </form>
        </aside>

        {/* Center Syntax-Highlighted Code Editor */}
        <section
          aria-label="Code editor"
          className={`${
            activeTab === 'editor' ? 'flex' : 'hidden'
          } min-h-0 flex-col bg-[#060913] lg:flex lg:border-r lg:border-white/10`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-xs text-slate-400">
            <span className="font-mono-tabular font-medium text-slate-200">
              {activeFile?.path ?? 'No file'}
            </span>
            <div className="flex items-center gap-2">
              <select
                value={activeFile?.language ?? 'plaintext'}
                onChange={(e) => codingEngine.setActiveFileLanguage(e.target.value)}
                aria-label="Editor language"
                className="rounded-lg border border-white/10 bg-[#0d1424] px-2 py-1 text-[11px] text-slate-200 outline-none"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!activeFile}
                onClick={() => {
                  if (activeFile) {
                    void codingEngine.saveFileToDisk(activeFile.path, activeFile.content);
                  }
                }}
                className="flex min-h-[28px] cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Save className="h-3 w-3" />
                <span>Save to Disk</span>
              </button>

              <span className="font-mono-tabular text-[11px] text-slate-500">
                {lines.length}L
              </span>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-11 shrink-0 overflow-hidden border-r border-white/8 bg-[#070b16] py-4 pr-2.5 text-right font-mono-tabular text-[12px] leading-6 text-slate-600 select-none"
            >
              {lines.map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>

            <div className="relative min-w-0 flex-1 overflow-hidden">
              <pre
                ref={highlightRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden p-4 font-mono-tabular text-[13px] leading-6 whitespace-pre"
              >
                {tokenizedLines.map((tokens, lineIndex) => (
                  <div key={lineIndex}>
                    {tokens.map((tok, tokIndex) => (
                      <span key={tokIndex} className={TOKEN_CLASSES[tok.kind]}>
                        {tok.text}
                      </span>
                    ))}
                  </div>
                ))}
              </pre>

              <textarea
                ref={textareaRef}
                value={activeFile?.content ?? ''}
                onChange={(e) => {
                  if (activeFile) {
                    codingEngine.updateFileContent(activeFile.path, e.target.value);
                  }
                }}
                onScroll={handleEditorScroll}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                wrap="off"
                aria-label={`Code editor for ${activeFile?.path ?? 'file'}`}
                className="relative z-10 h-full w-full resize-none overflow-auto bg-transparent p-4 font-mono-tabular text-[13px] leading-6 text-transparent caret-cyan-300 outline-none selection:bg-cyan-500/30"
              />
            </div>
          </div>
        </section>

        {/* Right Developer Workbench */}
        <section
          className={`${
            activeTab === 'debug' || activeTab === 'preview' ? 'flex' : 'hidden'
          } min-h-0 flex-col bg-[#070b15] lg:flex`}
        >
          {/* Desktop Workbench Tabs */}
          <div className="hidden border-b border-white/10 bg-[#090e1b] px-2 lg:flex">
            {(
              [
                { id: 'chat', label: 'AI Chat & Plan', icon: MessageSquareCode },
                {
                  id: 'errors',
                  label: errorCount > 0 ? `Errors (${errorCount})` : 'Errors & Debug',
                  icon: Wrench,
                },
                { id: 'terminal', label: 'Terminal', icon: Terminal },
                { id: 'preview', label: 'Preview', icon: Play },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const selected = workspace.workbenchTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectWorkbenchTab(id)}
                  className={`flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 px-2 text-xs font-medium transition-colors ${
                    selected
                      ? 'border-cyan-400 text-cyan-200'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {workspace.error && (
            <div
              role="alert"
              className="m-3 mb-0 flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-950/50 p-3 text-xs text-rose-100"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{workspace.error}</span>
            </div>
          )}

          {/* Tab 1: AI Chat, 9-Step Workflow & Code Explanation */}
          {workspace.workbenchTab === 'chat' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              {workspace.workflowSteps.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Engineering Workflow (9 Steps)
                  </p>
                  <ol className="space-y-1.5">
                    {workspace.workflowSteps.map((st) => (
                      <li
                        key={st.step}
                        className="flex items-start gap-2 text-[11px] leading-snug"
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono-tabular text-[10px] ${
                            st.status === 'done'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : st.status === 'active'
                                ? 'bg-cyan-500/25 text-cyan-200'
                                : st.status === 'failed'
                                  ? 'bg-rose-500/25 text-rose-200'
                                  : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {st.status === 'done' ? '✓' : st.step}
                        </span>
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-slate-200">{st.title}</span>
                          <span className="text-slate-400"> — {st.detail}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-200">
                    Engineering Notes & Walkthrough
                  </h3>
                  {workspace.explainLineByLine && (
                    <span className="rounded border border-fuchsia-400/30 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] text-fuchsia-200">
                      Line-by-Line
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                  {workspace.explanation}
                </p>
                {workspace.setupInstructions.length > 0 && (
                  <ul className="space-y-1 border-t border-white/8 pt-2 text-[11px] text-slate-400">
                    {workspace.setupInstructions.map((step, i) => (
                      <li key={i}>• {step}</li>
                    ))}
                  </ul>
                )}
              </div>

              {workspace.recommendedCommands.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Suggested Validation Commands
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {workspace.recommendedCommands.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => {
                          setTerminalInput(cmd);
                          handleSelectWorkbenchTab('terminal');
                        }}
                        className="cursor-pointer rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/20"
                      >
                        $ {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {workspace.chatMessages.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Developer Session Log
                  </p>
                  <div className="space-y-2">
                    {workspace.chatMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          msg.role === 'user'
                            ? 'border-cyan-400/25 bg-cyan-950/25 text-cyan-100'
                            : 'border-white/10 bg-white/[0.02] text-slate-200'
                        }`}
                      >
                        <p className="mb-1 text-[10px] font-semibold uppercase text-slate-400">
                          {msg.role === 'user' ? 'You' : 'ULTRON'}
                        </p>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Errors & Debug Analyzer */}
          {workspace.workbenchTab === 'errors' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <label
                  htmlFor="dev-error-log-input"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Analyze Terminal / Compiler / Traceback Error
                </label>
                <textarea
                  id="dev-error-log-input"
                  rows={4}
                  value={errorLogInput}
                  onChange={(e) => setErrorLogInput(e.target.value)}
                  placeholder="Paste npm/tsc/Vite/Python error output or stack trace here..."
                  className="w-full rounded-xl border border-white/10 bg-[#0d1424] p-2.5 font-mono-tabular text-[11px] text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!errorLogInput.trim() || workspace.isAnalyzingError}
                    onClick={() => void codingEngine.analyzeErrorLog(errorLogInput)}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    <span>{workspace.isAnalyzingError ? 'Diagnosing...' : 'Diagnose Error'}</span>
                  </button>
                  {workspace.terminalHistory[0]?.stderr && (
                    <button
                      type="button"
                      onClick={() => {
                        const lastErr = workspace.terminalHistory[0]?.stderr ?? '';
                        setErrorLogInput(lastErr);
                        void codingEngine.analyzeErrorLog(lastErr);
                      }}
                      className="cursor-pointer text-[11px] text-cyan-300 hover:underline"
                    >
                      Load last terminal error
                    </button>
                  )}
                </div>
              </div>

              {workspace.errorAnalysis && (
                <div
                  data-testid="dev-error-analysis-card"
                  className="space-y-2.5 rounded-xl border border-amber-400/25 bg-amber-950/20 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200">
                      {workspace.errorAnalysis.errorType}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {workspace.errorAnalysis.usedAi ? 'AI + Static Diagnosis' : 'Static Diagnosis'}
                    </span>
                  </div>
                  <p className="text-slate-200">{workspace.errorAnalysis.rootCause}</p>

                  {workspace.errorAnalysis.missingDependencies.length > 0 && (
                    <p className="font-mono-tabular text-[11px] text-rose-200">
                      Missing dependencies: {workspace.errorAnalysis.missingDependencies.join(', ')}
                    </p>
                  )}

                  {workspace.errorAnalysis.affectedFiles.length > 0 && (
                    <ul className="space-y-1 font-mono-tabular text-[11px] text-amber-100/90">
                      {workspace.errorAnalysis.affectedFiles.map((f, idx) => (
                        <li key={idx}>
                          {f.path}
                          {f.line ? `:${f.line}` : ''} — {f.reason}
                        </li>
                      ))}
                    </ul>
                  )}

                  <ul className="space-y-1 border-t border-white/10 pt-2 text-[11px] text-slate-300">
                    {workspace.errorAnalysis.stepByStepFixes.map((fix, i) => (
                      <li key={i}>
                        {i + 1}. {fix}
                      </li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {workspace.errorAnalysis.suggestedCommand && (
                      <button
                        type="button"
                        onClick={() => {
                          setTerminalInput(workspace.errorAnalysis!.suggestedCommand!);
                          handleSelectWorkbenchTab('terminal');
                        }}
                        className="cursor-pointer rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 font-mono-tabular text-[11px] text-cyan-100"
                      >
                        Open in Terminal: {workspace.errorAnalysis.suggestedCommand}
                      </button>
                    )}
                    {workspace.errorAnalysis.fixedFiles &&
                      workspace.errorAnalysis.fixedFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => codingEngine.applyErrorFixProposal()}
                          className="cursor-pointer rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-100"
                        >
                          Review Proposed Code Fix
                        </button>
                      )}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  Workspace Static Diagnostics ({workspace.diagnostics.length})
                </h3>
                {workspace.diagnostics.length === 0 ? (
                  <p className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5 text-xs text-emerald-300/90">
                    No static syntax issues detected across open editor files.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {workspace.diagnostics.map((diag) => (
                      <li
                        key={diag.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          diag.severity === 'error'
                            ? 'border-rose-400/30 bg-rose-950/35 text-rose-100'
                            : 'border-amber-400/25 bg-amber-950/25 text-amber-100'
                        }`}
                      >
                        <p className="font-mono-tabular font-semibold">
                          {diag.filePath}
                          {diag.line ? `:${diag.line}` : ''} — {diag.message}
                        </p>
                        {diag.suggestion && (
                          <p className="mt-1 text-[11px] opacity-85">{diag.suggestion}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Allowlisted Terminal Assistance */}
          {workspace.workbenchTab === 'terminal' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                <label
                  htmlFor="dev-terminal-input"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Terminal Assistant (Allowlisted & Authorization-Gated)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="dev-terminal-input"
                    type="text"
                    value={terminalInput}
                    onChange={(e) => setTerminalInput(e.target.value)}
                    placeholder="e.g. npm run lint"
                    className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1424] px-3 font-mono-tabular text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    disabled={!terminalInput.trim()}
                    onClick={() => void codingEngine.explainTerminalCommand(terminalInput)}
                    className="min-h-[36px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    Explain
                  </button>
                  <button
                    type="button"
                    disabled={!terminalInput.trim() || workspace.isRunningTerminal}
                    onClick={() => void codingEngine.runTerminalCommand(terminalInput)}
                    className="min-h-[36px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                  >
                    {workspace.isRunningTerminal ? 'Running...' : 'Execute'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {quickTerminalCommands.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => setTerminalInput(cmd)}
                      className="cursor-pointer rounded-md border border-white/10 bg-[#0d1424] px-2 py-1 font-mono-tabular text-[11px] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>

              {workspace.terminalExplanation && (
                <div className="space-y-1.5 rounded-xl border border-cyan-400/20 bg-cyan-950/20 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular font-semibold text-cyan-200">
                      {workspace.terminalExplanation.command}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {workspace.terminalExplanation.shellTypes.join(' · ')}
                    </span>
                  </div>
                  <p className="text-slate-200">{workspace.terminalExplanation.summary}</p>
                  <ul className="space-y-0.5 text-[11px] text-slate-300">
                    {workspace.terminalExplanation.breakdown.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-amber-200/90">
                    {workspace.terminalExplanation.safetyNote}
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-200">
                  Execution Output ({workspace.terminalHistory.length})
                </h3>
                {workspace.terminalHistory.length === 0 ? (
                  <p className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5 text-xs text-slate-400">
                    No commands executed in this session yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {workspace.terminalHistory.map((run, idx) => (
                      <div
                        key={`${run.command}-${idx}`}
                        data-testid="dev-terminal-run-entry"
                        className="space-y-1.5 rounded-xl border border-white/10 bg-[#04070e] p-3 font-mono-tabular text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-cyan-300">$ {run.command}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
                              run.executed && run.exitCode === 0
                                ? 'bg-emerald-500/20 text-emerald-200'
                                : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {run.executed && run.exitCode === 0 && (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {run.executed ? `exit ${run.exitCode} · ${run.durationMs}ms` : 'blocked'}
                          </span>
                        </div>
                        <p className="font-sans text-[11px] text-slate-400">{run.testedNotice}</p>
                        {run.stdout && (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-white/[0.03] p-2 text-slate-200">
                            {run.stdout}
                          </pre>
                        )}
                        {run.stderr && (
                          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-rose-950/35 p-2 text-rose-200">
                            {run.stderr}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 4: Live HTML Preview */}
          {workspace.workbenchTab === 'preview' && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-white/8 px-4 py-2">
                <span className="text-xs font-medium text-slate-300">
                  Live Sandbox Preview
                </span>
                {previewDoc && (
                  <button
                    type="button"
                    onClick={() => setPreviewNonce((n) => n + 1)}
                    aria-label="Reload preview"
                    className="flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] text-slate-300 hover:bg-white/10"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Reload</span>
                  </button>
                )}
              </div>

              {previewDoc ? (
                <iframe
                  key={previewNonce}
                  title="Live web project preview"
                  sandbox="allow-scripts"
                  srcDoc={previewDoc}
                  className="min-h-0 w-full flex-1 bg-[#05070c]"
                />
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                  <Terminal className="h-6 w-6 text-slate-500" />
                  <p className="text-xs font-medium text-slate-300">
                    No HTML entry file in this project
                  </p>
                  <p className="max-w-xs text-xs text-slate-500">
                    Python, React/TS, Node, and Electron builds can be inspected in Editor, checked in Terminal, or saved to disk.
                  </p>
                </div>
              )}

              {workspace.runtimeLogs.length > 0 && (
                <div className="border-t border-white/10 bg-rose-950/20 p-3">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-rose-200">
                      Sandbox Runtime Logs ({workspace.runtimeLogs.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => codingEngine.clearRuntimeLogs()}
                      className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200"
                    >
                      Clear
                    </button>
                  </div>
                  <ul className="max-h-24 overflow-y-auto font-mono-tabular text-[11px] text-rose-200">
                    {workspace.runtimeLogs.map((log, i) => (
                      <li key={i}>{log}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
