import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  AppWindow,
  ArrowUp,
  Camera,
  CheckCircle2,
  ClipboardCopy,
  Edit3,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Monitor,
  Pause,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Square,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  PcControlEngine,
  PcControlEngineState,
  PcControlTab,
} from '../core/PcControlEngine';
import type { PerceptionEngine } from '../core/PerceptionEngine';
import type {
  PcCommandShell,
  PcFileEntry,
  PcPermissionsConfig,
  PcRootKey,
  PcScreenshotResult,
} from '../shared/types';

interface PcControlModalProps {
  isOpen: boolean;
  pcControlEngine: PcControlEngine;
  perceptionEngine: PerceptionEngine;
  onClose: () => void;
}

const TABS: Array<{ id: PcControlTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'apps', label: 'Apps' },
  { id: 'files', label: 'Files' },
  { id: 'screen', label: 'Screen & Shell' },
  { id: 'permissions', label: 'Permissions & Logs' },
];

const ROOT_OPTIONS: Array<{ key: PcRootKey; label: string }> = [
  { key: 'workspace', label: 'Workspace' },
  { key: 'downloads', label: 'Downloads' },
  { key: 'documents', label: 'Documents' },
  { key: 'desktop', label: 'Desktop' },
  { key: 'pictures', label: 'Pictures' },
  { key: 'screenshots', label: 'Screenshots' },
];

const PERMISSION_ROWS: Array<{
  key: keyof PcPermissionsConfig;
  label: string;
  description: string;
  lockedOn?: boolean;
}> = [
  {
    key: 'allowAppLaunch',
    label: 'Launch Approved Apps',
    description: 'Allow ULTRON to open browsers, editors, and system utilities.',
  },
  {
    key: 'allowAppClose',
    label: 'Close Running Apps',
    description: 'Allow ULTRON to terminate running desktop applications.',
  },
  {
    key: 'allowFileRead',
    label: 'Read Safe Folders, Text & PDFs',
    description: 'Browse user folders, search files, and read text/PDF documents.',
  },
  {
    key: 'allowFileWrite',
    label: 'Create, Rename, Copy & Move Files',
    description: 'Create folders, save notes, and organize files inside safe folders.',
  },
  {
    key: 'allowFileDelete',
    label: 'Delete Files & Folders',
    description: 'Permit permanent file/folder deletion after explicit confirmation.',
  },
  {
    key: 'allowVolumeAndMedia',
    label: 'System Volume & Media Playback',
    description: 'Control master audio volume, mute state, and media transport.',
  },
  {
    key: 'allowScreenshotCapture',
    label: 'Screenshot Capture',
    description: 'Capture desktop or active window screenshots to a safe folder.',
  },
  {
    key: 'allowCommandExecution',
    label: 'Approved PowerShell & CMD Commands',
    description: 'Execute allowlisted read-only system & network commands.',
  },
  {
    key: 'allowPowerActions',
    label: 'Computer Shutdown & Restart',
    description: 'Allow scheduled shutdown/restart after explicit confirmation.',
  },
  {
    key: 'requireConfirmForCloseApp',
    label: 'Confirm Before Closing Apps',
    description: 'Ask user permission before closing any running application.',
  },
  {
    key: 'requireConfirmForDeleteOrOverwrite',
    label: 'Confirm Before Delete or Overwrite',
    description: 'Always ask confirmation before deleting or overwriting files.',
  },
  {
    key: 'requireConfirmForShareScreenshot',
    label: 'Confirm Before Sharing Screenshots',
    description: 'Require explicit approval before sending a screenshot to Vision.',
  },
  {
    key: 'requireConfirmForPowerActions',
    label: 'Confirm Before Shutdown / Restart',
    description: 'Mandatory safety safeguard — cannot be disabled.',
    lockedOn: true,
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PcControlModal({
  isOpen,
  pcControlEngine,
  perceptionEngine,
  onClose,
}: PcControlModalProps) {
  const [state, setState] = useState<PcControlEngineState>(() =>
    pcControlEngine.getState(),
  );

  // Local input states
  const [webInput, setWebInput] = useState('https://github.com');
  const [googleQuery, setGoogleQuery] = useState('');
  const [youtubeQuery, setYoutubeQuery] = useState('');
  const [volumeSlider, setVolumeSlider] = useState(50);

  const [processFilter, setProcessFilter] = useState('');

  const [fileSearch, setFileSearch] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [newFileName, setNewFileName] = useState('');
  const [newFileContent, setNewFileContent] = useState('');
  const [showNewFileBox, setShowNewFileBox] = useState(false);

  const [renameTarget, setRenameTarget] = useState<PcFileEntry | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [copyMoveTarget, setCopyMoveTarget] = useState<{
    entry: PcFileEntry;
    operation: 'copy' | 'move';
  } | null>(null);
  const [copyMoveDestPath, setCopyMoveDestPath] = useState('');
  const [copyMoveDestRoot, setCopyMoveDestRoot] =
    useState<PcRootKey>('workspace');

  const [commandInput, setCommandInput] = useState('whoami');
  const [commandShell, setCommandShell] = useState<PcCommandShell>('powershell');
  const [isConfirming, setIsConfirming] = useState(false);

  useEffect(() => {
    return pcControlEngine.subscribe((next) => {
      setState(next);
      if (typeof next.volume.level === 'number') {
        setVolumeSlider(next.volume.level);
      }
    });
  }, [pcControlEngine]);

  useEffect(() => {
    if (!isOpen) return;
    void pcControlEngine.refreshAll();
  }, [isOpen, pcControlEngine]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (state.pendingConfirmation) {
          pcControlEngine.cancelConfirmation();
        } else if (state.openDocument) {
          pcControlEngine.closeDocumentReader();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pcControlEngine, onClose, state.pendingConfirmation, state.openDocument]);

  const filteredProcesses = useMemo(() => {
    const q = processFilter.trim().toLowerCase();
    if (!q) return state.runningProcesses;
    return state.runningProcesses.filter(
      (p) => p.name.toLowerCase().includes(q) || String(p.pid).includes(q),
    );
  }, [state.runningProcesses, processFilter]);

  const selectedScreenshot: PcScreenshotResult | null = useMemo(() => {
    if (!state.screenshots.length) return null;
    return (
      state.screenshots.find((s) => s.id === state.selectedScreenshotId) ??
      state.screenshots[0] ??
      null
    );
  }, [state.screenshots, state.selectedScreenshotId]);

  if (!isOpen) return null;

  const displayedEntries =
    state.searchResults !== null
      ? state.searchResults
      : state.directory?.entries ?? [];

  const handleConfirmApproval = async () => {
    if (isConfirming) return;
    setIsConfirming(true);
    try {
      await pcControlEngine.confirmPendingAction((approvedShot) => {
        const base64 = approvedShot.dataUrl.replace(
          /^data:image\/png;base64,/,
          '',
        );
        perceptionEngine.setSharedVision({
          id: approvedShot.id,
          dataUrl: approvedShot.dataUrl,
          base64Jpeg: base64,
          label: approvedShot.filename,
          source: 'upload',
          timestamp: approvedShot.createdAt,
        });
      });
    } catch {
      // Error surfaced cleanly via engine state
    } finally {
      setIsConfirming(false);
    }
  };

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    try {
      await pcControlEngine.createFolder(newFolderName.trim());
      setNewFolderName('');
    } catch {
      // surfaced via state.error
    }
  };

  const handleSaveNewFile = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFileName.trim()) return;
    const basePath =
      state.currentPath && state.currentPath !== '.'
        ? `${state.currentPath}/${newFileName.trim()}`
        : newFileName.trim();
    try {
      await pcControlEngine.writeTextFile({
        rootKey: state.currentRoot,
        relativePath: basePath,
        content: newFileContent,
      });
      setNewFileName('');
      setNewFileContent('');
      setShowNewFileBox(false);
    } catch {
      // surfaced via state.error
    }
  };

  const handleNavigateParent = () => {
    if (!state.currentPath || state.currentPath === '.') return;
    const parts = state.currentPath.split('/').filter(Boolean);
    parts.pop();
    void pcControlEngine.navigateDirectory(state.currentRoot, parts.join('/'));
  };

  const handleRunCommand = async (e: FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim()) return;
    await pcControlEngine.runCommand(commandInput.trim(), commandShell);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON PC Control Center"
      className="fixed inset-0 z-40 flex flex-col bg-[#050811]/97 text-slate-100"
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#080d1a] px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/10 text-cyan-300">
            <Monitor className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display truncate text-sm font-semibold tracking-wide text-slate-100 sm:text-base">
              ULTRON PC Control System
            </h2>
            <p className="font-mono-tabular truncate text-xs text-slate-400">
              {state.status
                ? `${state.status.runtimeLabel} · ${state.status.hostname} · ${state.status.freeMemoryMb}/${state.status.totalMemoryMb} MB free`
                : 'Connecting to local PC controller...'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void pcControlEngine.refreshAll()}
            aria-label="Refresh PC status"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${state.isLoading ? 'animate-spin text-cyan-300' : ''}`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PC Control Center"
            className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Single-line Navigation Tabs */}
      <nav
        aria-label="PC Control sections"
        className="flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-[#070b15] px-4 py-2 sm:px-6"
      >
        {TABS.map((tab) => {
          const active = state.activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => pcControlEngine.setTab(tab.id)}
              className={`min-h-[36px] shrink-0 cursor-pointer whitespace-nowrap rounded-xl border px-3.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Notices Banner */}
      {(state.error || state.feedbackMessage || state.status?.pendingPowerTimer) && (
        <div className="border-b border-white/10 bg-[#080d1a] px-4 py-2 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs">
            {state.error && (
              <div
                role="alert"
                className="flex flex-1 items-center gap-2 text-rose-200"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{state.error}</span>
              </div>
            )}
            {!state.error && state.feedbackMessage && (
              <div className="flex flex-1 items-center gap-2 text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{state.feedbackMessage}</span>
              </div>
            )}
            {state.status?.pendingPowerTimer && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-amber-100">
                <Power className="h-3.5 w-3.5 text-amber-300" />
                <span>
                  Scheduled {state.status.pendingPowerTimer.action}
                </span>
                <button
                  type="button"
                  onClick={() => void pcControlEngine.executePowerAction('cancel')}
                  className="cursor-pointer font-semibold text-amber-200 underline hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}
            {(state.error || state.feedbackMessage) && (
              <button
                type="button"
                onClick={() => pcControlEngine.clearNotices()}
                className="cursor-pointer text-[11px] text-slate-400 hover:text-white"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto min-h-0 w-full max-w-6xl flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
        {state.activeTab === 'overview' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* System Summary */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <HardDrive className="h-4 w-4 text-cyan-300" />
                  Host Overview
                </h3>
                <span className="font-mono-tabular text-[11px] text-slate-400">
                  {state.status?.platform} · {state.status?.arch}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-white/8 bg-[#070b15] p-3">
                  <p className="text-[11px] text-slate-400">User · Host</p>
                  <p className="mt-1 truncate font-medium text-slate-100">
                    {state.status?.username ?? '—'}
                  </p>
                  <p className="font-mono-tabular truncate text-[11px] text-slate-400">
                    {state.status?.hostname ?? '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/8 bg-[#070b15] p-3">
                  <p className="text-[11px] text-slate-400">Memory Free</p>
                  <p className="font-mono-tabular mt-1 font-medium text-cyan-200">
                    {state.status ? `${state.status.freeMemoryMb} MB` : '—'}
                  </p>
                  <p className="font-mono-tabular text-[11px] text-slate-400">
                    of {state.status?.totalMemoryMb ?? 0} MB
                  </p>
                </div>
                <div className="col-span-2 rounded-xl border border-white/8 bg-[#070b15] p-3 sm:col-span-1">
                  <p className="text-[11px] text-slate-400">CPU · Uptime</p>
                  <p className="font-mono-tabular mt-1 font-medium text-slate-100">
                    {state.status?.cpuCount ?? 0} Cores
                  </p>
                  <p className="font-mono-tabular text-[11px] text-slate-400">
                    {state.status
                      ? `${Math.floor(state.status.uptimeSeconds / 60)}m uptime`
                      : '—'}
                  </p>
                </div>
              </div>
            </section>

            {/* Volume & Media Controls */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Volume2 className="h-4 w-4 text-cyan-300" />
                  Volume &amp; Media Controls
                </h3>
                <span className="font-mono-tabular text-xs text-cyan-200">
                  {state.volume.muted
                    ? 'MUTED'
                    : state.volume.level !== null
                      ? `${state.volume.level}%`
                      : 'OS Audio'}
                </span>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={volumeSlider}
                    aria-label="System volume percentage"
                    onChange={(e) => setVolumeSlider(Number(e.target.value))}
                    className="h-2 min-w-[120px] flex-1 cursor-pointer accent-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void pcControlEngine.setVolume({
                        action: 'set',
                        level: volumeSlider,
                      })
                    }
                    className="min-h-[34px] cursor-pointer rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                  >
                    Set {volumeSlider}%
                  </button>
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.setVolume({ action: 'down' })}
                    className="min-h-[34px] cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
                  >
                    -10%
                  </button>
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.setVolume({ action: 'up' })}
                    className="min-h-[34px] cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
                  >
                    +10%
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void pcControlEngine.setVolume({
                        action: state.volume.muted ? 'unmute' : 'mute',
                      })
                    }
                    className="flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
                  >
                    {state.volume.muted ? (
                      <Volume2 className="h-3.5 w-3.5 text-emerald-300" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5 text-amber-300" />
                    )}
                    <span>{state.volume.muted ? 'Unmute' : 'Mute'}</span>
                  </button>
                </div>

                <p className="text-[11px] text-slate-400">
                  {state.volume.platformNote}
                </p>

                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.controlMedia('previous')}
                    aria-label="Previous track"
                    className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.controlMedia('play_pause')}
                    aria-label="Play or pause media"
                    className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <Pause className="h-3.5 w-3.5" />
                    <span>Play / Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.controlMedia('next')}
                    aria-label="Next track"
                    className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10"
                  >
                    <span>Next</span>
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void pcControlEngine.controlMedia('stop')}
                    aria-label="Stop playback"
                    className="flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10"
                  >
                    <Square className="h-3 w-3" />
                    <span>Stop</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Website, Google & YouTube Launcher */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <h3 className="font-display mb-3 flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Globe className="h-4 w-4 text-cyan-300" />
                Website, Google &amp; YouTube Control
              </h3>
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={webInput}
                    onChange={(e) => setWebInput(e.target.value)}
                    placeholder="Website URL or domain (e.g. github.com)"
                    aria-label="Website URL"
                    className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void pcControlEngine.openWeb({
                        action: 'open',
                        queryOrUrl: webInput,
                      })
                    }
                    className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                  >
                    Open Site
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={googleQuery}
                    onChange={(e) => setGoogleQuery(e.target.value)}
                    placeholder="Search Google..."
                    aria-label="Google search query"
                    className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void pcControlEngine.openWeb({
                        action: 'google_search',
                        queryOrUrl: googleQuery || 'React tutorials',
                      })
                    }
                    className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    Search Google
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={youtubeQuery}
                    onChange={(e) => setYoutubeQuery(e.target.value)}
                    placeholder="Search YouTube videos..."
                    aria-label="YouTube search query"
                    className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void pcControlEngine.openWeb({
                        action: youtubeQuery.trim()
                          ? 'youtube_search'
                          : 'youtube_open',
                        queryOrUrl: youtubeQuery,
                      })
                    }
                    className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-3 text-xs font-medium text-fuchsia-100 hover:bg-fuchsia-500/25"
                  >
                    {youtubeQuery.trim() ? 'Search YouTube' : 'Open YouTube'}
                  </button>
                </div>
              </div>
            </section>

            {/* Power Control with Mandatory Confirmation */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Power className="h-4 w-4 text-amber-300" />
                  Shutdown &amp; Restart Control
                </h3>
                <span className="text-[11px] font-medium text-amber-300">
                  Confirmation Required
                </span>
              </div>
              <p className="mb-3 text-xs leading-relaxed text-slate-400">
                ULTRON will never shut down or restart your PC without explicit confirmation.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void pcControlEngine.executePowerAction('shutdown')}
                  className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/25"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Shut Down PC</span>
                </button>
                <button
                  type="button"
                  onClick={() => void pcControlEngine.executePowerAction('restart')}
                  className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart PC</span>
                </button>
                <button
                  type="button"
                  onClick={() => void pcControlEngine.executePowerAction('cancel')}
                  className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  <span>Cancel Pending Shutdown</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {state.activeTab === 'apps' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <AppWindow className="h-4 w-4 text-cyan-300" />
                  Approved Application Catalog
                </h3>
                <span className="text-xs text-slate-400">
                  Closing any running app asks permission first
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {state.apps.map((app) => (
                  <div
                    key={app.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#070b15] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-100">
                          {app.name}
                        </p>
                        <p className="font-mono-tabular mt-0.5 text-[11px] text-slate-400">
                          {app.category} ·{' '}
                          {app.running
                            ? `Running (PID ${app.pids[0] ?? '—'})`
                            : app.installedOrAvailable
                              ? 'Available'
                              : 'Not detected here'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                          app.running
                            ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            : 'border border-white/10 bg-white/5 text-slate-400'
                        }`}
                      >
                        {app.running ? 'Active' : 'Idle'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void pcControlEngine.openApp(app.id)}
                        className="min-h-[32px] flex-1 cursor-pointer rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                      >
                        {app.running ? 'Switch' : 'Open'}
                      </button>
                      {app.running && (
                        <button
                          type="button"
                          onClick={() => void pcControlEngine.closeApp(app.id)}
                          className="min-h-[32px] cursor-pointer rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 text-xs font-medium text-rose-100 hover:bg-rose-500/25"
                        >
                          Close
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Running OS Processes ({filteredProcesses.length})
                </h3>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={processFilter}
                    onChange={(e) => setProcessFilter(e.target.value)}
                    placeholder="Filter processes or PID..."
                    aria-label="Filter running processes"
                    className="min-h-[34px] w-full rounded-xl border border-white/10 bg-[#070b15] pr-3 pl-8 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
              <div className="max-h-60 overflow-y-auto rounded-xl border border-white/8 bg-[#070b15]">
                {filteredProcesses.map((proc) => (
                  <div
                    key={`${proc.pid}-${proc.name}`}
                    className="flex items-center justify-between border-b border-white/5 px-3 py-2 text-xs last:border-b-0"
                  >
                    <span className="truncate font-medium text-slate-200">
                      {proc.name}
                    </span>
                    <span className="font-mono-tabular shrink-0 text-slate-400">
                      PID {proc.pid}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {state.activeTab === 'files' && (
          <div className="space-y-4">
            {/* Root Folder Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#0a0f1d] p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {ROOT_OPTIONS.map((root) => (
                  <button
                    key={root.key}
                    type="button"
                    onClick={() =>
                      void pcControlEngine.navigateDirectory(root.key, '')
                    }
                    className={`min-h-[32px] cursor-pointer rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                      state.currentRoot === root.key
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {root.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  void pcControlEngine.openFolderNative(
                    state.currentRoot,
                    state.currentPath === '.' ? '' : state.currentPath,
                  )
                }
                className="flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10"
              >
                <FolderOpen className="h-3.5 w-3.5 text-cyan-300" />
                <span>Open Folder</span>
              </button>
            </div>

            {/* Navigation + Search + New Folder / Note */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void pcControlEngine.searchFiles(fileSearch);
                }}
                className="flex items-center gap-2 rounded-2xl border border-white/10 bg-[#0a0f1d] p-3"
              >
                <button
                  type="button"
                  onClick={handleNavigateParent}
                  disabled={!state.currentPath || state.currentPath === '.'}
                  aria-label="Go to parent folder"
                  className="flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={fileSearch}
                    onChange={(e) => setFileSearch(e.target.value)}
                    placeholder={`Search files in ${state.currentRoot}...`}
                    aria-label="Search files by name"
                    className="min-h-[36px] w-full rounded-xl border border-white/10 bg-[#070b15] pr-3 pl-8 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                >
                  Search
                </button>
                {state.searchResults !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setFileSearch('');
                      void pcControlEngine.navigateDirectory(
                        state.currentRoot,
                        state.currentPath === '.' ? '' : state.currentPath,
                      );
                    }}
                    className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs text-slate-300"
                  >
                    Clear
                  </button>
                )}
              </form>

              <form
                onSubmit={(e) => void handleCreateFolder(e)}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#0a0f1d] p-3"
              >
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="New folder name (e.g. ULTRON Projects)"
                  aria-label="New folder name"
                  className="min-h-[36px] min-w-[160px] flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  disabled={!newFolderName.trim()}
                  className="flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-45"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Create Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewFileBox((v) => !v)}
                  className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  {showNewFileBox ? 'Close Note' : 'New Text File'}
                </button>
              </form>
            </div>

            {showNewFileBox && (
              <form
                onSubmit={(e) => void handleSaveNewFile(e)}
                className="space-y-2.5 rounded-2xl border border-cyan-400/25 bg-[#0a0f1d] p-4"
              >
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="Filename (e.g. notes.txt)"
                    aria-label="New file name"
                    className="min-h-[36px] flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    disabled={!newFileName.trim()}
                    className="min-h-[36px] cursor-pointer rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-45"
                  >
                    Save File
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={newFileContent}
                  onChange={(e) => setNewFileContent(e.target.value)}
                  placeholder="Write text content..."
                  aria-label="New file text content"
                  className="w-full rounded-xl border border-white/10 bg-[#070b15] p-3 text-xs text-slate-100 outline-none focus:border-cyan-400"
                />
              </form>
            )}

            {/* Path & Entries */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-tabular text-xs text-slate-300">
                  Location:{' '}
                  <span className="text-cyan-300">
                    {state.currentRoot}/
                    {state.currentPath === '.' ? '' : state.currentPath}
                  </span>
                </p>
                <span className="font-mono-tabular text-xs text-slate-400">
                  {displayedEntries.length} item(s)
                </span>
              </div>

              {displayedEntries.length === 0 ? (
                <div className="rounded-xl border border-white/8 bg-[#070b15] p-6 text-center text-xs text-slate-400">
                  This folder is currently empty or no matching files were found.
                </div>
              ) : (
                <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#070b15]">
                  {displayedEntries.map((entry) => (
                    <div
                      key={`${entry.rootKey}-${entry.relativePath}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.kind === 'folder') {
                            void pcControlEngine.navigateDirectory(
                              entry.rootKey,
                              entry.relativePath,
                            );
                          } else {
                            pcControlEngine.setSelectedEntry(entry);
                            void pcControlEngine.readDocument(
                              entry.rootKey,
                              entry.relativePath,
                            );
                          }
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left hover:text-cyan-200"
                      >
                        {entry.kind === 'folder' ? (
                          <Folder className="h-4 w-4 shrink-0 text-amber-300" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-cyan-300" />
                        )}
                        <span className="truncate font-medium text-slate-100">
                          {entry.name}
                        </span>
                        <span className="font-mono-tabular hidden shrink-0 text-[11px] text-slate-500 sm:inline">
                          {entry.kind === 'folder'
                            ? 'Folder'
                            : formatBytes(entry.sizeBytes)}
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {entry.kind === 'file' && (
                          <button
                            type="button"
                            onClick={() =>
                              void pcControlEngine.readDocument(
                                entry.rootKey,
                                entry.relativePath,
                              )
                            }
                            aria-label={`Read ${entry.name}`}
                            className="flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] text-slate-200 hover:bg-white/10"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Read</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(entry);
                            setRenameValue(entry.name);
                          }}
                          aria-label={`Rename ${entry.name}`}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                        >
                          <Edit3 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCopyMoveTarget({ entry, operation: 'copy' });
                            setCopyMoveDestRoot(entry.rootKey);
                            setCopyMoveDestPath(`copy-${entry.name}`);
                          }}
                          aria-label={`Copy or move ${entry.name}`}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                        >
                          <ClipboardCopy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void pcControlEngine.deleteEntry(
                              entry.rootKey,
                              entry.relativePath,
                            )
                          }
                          aria-label={`Delete ${entry.name}`}
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-200 hover:bg-rose-500/25"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Inline Rename Form */}
            {renameTarget && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void pcControlEngine
                    .renameEntry({
                      rootKey: renameTarget.rootKey,
                      relativePath: renameTarget.relativePath,
                      newName: renameValue,
                    })
                    .then(() => setRenameTarget(null))
                    .catch(() => {});
                }}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-cyan-400/30 bg-[#0a0f1d] p-3 text-xs"
              >
                <span className="text-slate-300">
                  Rename <strong className="text-white">{renameTarget.name}</strong> to:
                </span>
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="min-h-[34px] flex-1 rounded-lg border border-white/10 bg-[#070b15] px-2.5 text-slate-100 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="min-h-[34px] cursor-pointer rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 font-medium text-cyan-100"
                >
                  Apply Rename
                </button>
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/10 px-3 text-slate-300"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Inline Copy/Move Form */}
            {copyMoveTarget && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void pcControlEngine
                    .copyOrMoveEntry({
                      operation: copyMoveTarget.operation,
                      sourceRoot: copyMoveTarget.entry.rootKey,
                      sourcePath: copyMoveTarget.entry.relativePath,
                      destRoot: copyMoveDestRoot,
                      destPath: copyMoveDestPath,
                    })
                    .then(() => setCopyMoveTarget(null))
                    .catch(() => {});
                }}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-cyan-400/30 bg-[#0a0f1d] p-3 text-xs"
              >
                <select
                  value={copyMoveTarget.operation}
                  onChange={(e) =>
                    setCopyMoveTarget({
                      ...copyMoveTarget,
                      operation: e.target.value === 'move' ? 'move' : 'copy',
                    })
                  }
                  className="min-h-[34px] rounded-lg border border-white/10 bg-[#070b15] px-2 text-slate-100"
                >
                  <option value="copy">Copy</option>
                  <option value="move">Move</option>
                </select>
                <span className="text-slate-300">
                  {copyMoveTarget.entry.name} →
                </span>
                <select
                  value={copyMoveDestRoot}
                  onChange={(e) =>
                    setCopyMoveDestRoot(e.target.value as PcRootKey)
                  }
                  className="min-h-[34px] rounded-lg border border-white/10 bg-[#070b15] px-2 text-slate-100"
                >
                  {ROOT_OPTIONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={copyMoveDestPath}
                  onChange={(e) => setCopyMoveDestPath(e.target.value)}
                  className="min-h-[34px] min-w-[160px] flex-1 rounded-lg border border-white/10 bg-[#070b15] px-2.5 text-slate-100"
                />
                <button
                  type="submit"
                  className="min-h-[34px] cursor-pointer rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 font-medium text-cyan-100"
                >
                  Confirm {copyMoveTarget.operation}
                </button>
                <button
                  type="button"
                  onClick={() => setCopyMoveTarget(null)}
                  className="min-h-[34px] cursor-pointer rounded-lg border border-white/10 px-3 text-slate-300"
                >
                  Cancel
                </button>
              </form>
            )}

            {/* Document Reader */}
            {state.openDocument && (
              <section
                aria-label="Document Reader"
                className="rounded-2xl border border-cyan-400/35 bg-[#0a0f1d] p-4"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-cyan-100">
                      {state.openDocument.name}
                    </h4>
                    <p className="font-mono-tabular text-[11px] text-slate-400">
                      {state.openDocument.kind.toUpperCase()} ·{' '}
                      {formatBytes(state.openDocument.sizeBytes)}
                      {state.openDocument.truncated ? ' · Truncated' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => pcControlEngine.closeDocumentReader()}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <pre className="max-h-72 overflow-auto rounded-xl border border-white/8 bg-[#050811] p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-200">
                  {state.openDocument.content}
                </pre>
              </section>
            )}
          </div>
        )}

        {state.activeTab === 'screen' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Screenshot System */}
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Camera className="h-4 w-4 text-cyan-300" />
                  Screenshot System
                </h3>
                <select
                  value={state.status?.screenshotFolderRoot ?? 'screenshots'}
                  onChange={(e) =>
                    void pcControlEngine.setScreenshotFolder(
                      e.target.value as PcRootKey,
                    )
                  }
                  aria-label="Screenshot save folder"
                  className="min-h-[32px] rounded-lg border border-white/10 bg-[#070b15] px-2 text-xs text-slate-200"
                >
                  {ROOT_OPTIONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      Save to: {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void pcControlEngine.captureScreenshot('desktop')}
                  className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Capture Full Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void pcControlEngine.captureScreenshot('active_window')
                  }
                  className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
                >
                  <AppWindow className="h-3.5 w-3.5" />
                  <span>Capture Active Window</span>
                </button>
              </div>

              {selectedScreenshot ? (
                <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#070b15] p-3">
                  <img
                    src={selectedScreenshot.dataUrl}
                    alt={selectedScreenshot.filename}
                    className="max-h-56 w-full rounded-lg border border-white/10 object-contain"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono-tabular truncate text-slate-300">
                      {selectedScreenshot.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void pcControlEngine.requestShareScreenshot(
                          selectedScreenshot,
                        )
                      }
                      className="flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-lg border border-fuchsia-400/35 bg-fuchsia-500/15 px-3 text-xs font-medium text-fuchsia-100 hover:bg-fuchsia-500/25"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Share with ULTRON Vision</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-white/8 bg-[#070b15] p-6 text-center text-xs text-slate-400">
                  No screenshots saved yet. Capture the desktop or active window above.
                </div>
              )}

              {state.screenshots.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {state.screenshots.map((shot) => (
                    <button
                      key={shot.id}
                      type="button"
                      onClick={() => pcControlEngine.selectScreenshot(shot.id)}
                      className={`h-14 w-24 shrink-0 cursor-pointer overflow-hidden rounded-lg border ${
                        selectedScreenshot?.id === shot.id
                          ? 'border-cyan-400'
                          : 'border-white/10 opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={shot.dataUrl}
                        alt={shot.filename}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Smart Approved Command Console */}
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Terminal className="h-4 w-4 text-cyan-300" />
                  Validated Command Execution
                </h3>
                <span className="text-[11px] text-emerald-300">
                  Allowlist Protected
                </span>
              </div>

              <form onSubmit={(e) => void handleRunCommand(e)} className="flex gap-2">
                <select
                  value={commandShell}
                  onChange={(e) =>
                    setCommandShell(
                      e.target.value === 'cmd' ? 'cmd' : 'powershell',
                    )
                  }
                  aria-label="Command shell"
                  className="min-h-[36px] rounded-xl border border-white/10 bg-[#070b15] px-2.5 text-xs text-slate-200"
                >
                  <option value="powershell">PowerShell</option>
                  <option value="cmd">CMD</option>
                </select>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder="Enter approved command (e.g. whoami, Get-Date, dir)"
                  aria-label="PC command input"
                  className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#070b15] px-3 font-mono text-xs text-slate-100 outline-none focus:border-cyan-400"
                />
                <button
                  type="submit"
                  className="min-h-[36px] shrink-0 cursor-pointer rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                >
                  Run
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {['whoami', 'hostname', 'Get-Date', 'Get-Process', 'dir'].map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setCommandInput(preset);
                        if (preset.startsWith('Get-')) {
                          setCommandShell('powershell');
                        }
                      }}
                      className="cursor-pointer rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:bg-white/10"
                    >
                      {preset}
                    </button>
                  ),
                )}
              </div>

              <div className="max-h-72 space-y-2.5 overflow-y-auto">
                {state.commandResults.length === 0 ? (
                  <div className="rounded-xl border border-white/8 bg-[#070b15] p-5 text-center text-xs text-slate-400">
                    Dangerous or unapproved shell commands are blocked automatically before execution.
                  </div>
                ) : (
                  state.commandResults.map((res, idx) => (
                    <div
                      key={`${res.command}-${idx}`}
                      className={`rounded-xl border p-3 text-xs ${
                        res.allowed
                          ? 'border-white/10 bg-[#070b15]'
                          : 'border-rose-400/35 bg-rose-950/35'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="truncate font-semibold text-cyan-200">
                          {res.shell.toUpperCase()} &gt; {res.command}
                        </span>
                        <span
                          className={`font-mono-tabular shrink-0 ${
                            res.allowed ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {res.allowed
                            ? `exit ${res.exitCode ?? 0} · ${res.durationMs}ms`
                            : 'BLOCKED'}
                        </span>
                      </div>
                      {res.blockedReason && (
                        <p className="text-rose-200">{res.blockedReason}</p>
                      )}
                      {res.stdout && (
                        <pre className="mt-1 max-h-40 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-slate-200">
                          {res.stdout}
                        </pre>
                      )}
                      {res.stderr && (
                        <pre className="mt-1 max-h-28 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-rose-300">
                          {res.stderr}
                        </pre>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {state.activeTab === 'permissions' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Persistent Permissions */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <Shield className="h-4 w-4 text-cyan-300" />
                  Safety &amp; Permission Guardrails
                </h3>
                <span className="text-[11px] text-slate-400">
                  Saved permanently in SQLite
                </span>
              </div>

              <div className="space-y-2">
                {PERMISSION_ROWS.map((item) => {
                  const enabled = state.permissions[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#070b15] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-100">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {item.description}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={item.lockedOn || state.status === null}
                        onChange={(e) =>
                          void pcControlEngine
                            .updatePermissions({
                              [item.key]: e.target.checked,
                            })
                            .catch(() => {})
                        }
                        aria-label={item.label}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-cyan-400 disabled:cursor-not-allowed"
                      />
                    </label>
                  );
                })}
              </div>
            </section>

            {/* Activity History */}
            <section className="rounded-2xl border border-white/10 bg-[#0a0f1d] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  PC Action Audit Log ({state.logs.length})
                </h3>
                <button
                  type="button"
                  onClick={() => void pcControlEngine.refreshLogs()}
                  className="cursor-pointer text-xs text-cyan-300 hover:underline"
                >
                  Reload
                </button>
              </div>
              <div className="max-h-[540px] space-y-2 overflow-y-auto">
                {state.logs.length === 0 ? (
                  <div className="rounded-xl border border-white/8 bg-[#070b15] p-6 text-center text-xs text-slate-400">
                    No PC control actions recorded yet.
                  </div>
                ) : (
                  state.logs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-white/8 bg-[#070b15] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-100">
                          {log.category.toUpperCase()} · {log.action}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                            log.status === 'success'
                              ? 'bg-emerald-500/15 text-emerald-200'
                              : log.status === 'pending_confirm'
                                ? 'bg-amber-500/15 text-amber-200'
                                : 'bg-rose-500/15 text-rose-200'
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px] text-cyan-200">
                        {log.target}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span className="truncate">{log.detail}</span>
                        <span className="font-mono-tabular shrink-0">
                          {new Date(log.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Mandatory Confirmation Dialog Overlay */}
      {state.pendingConfirmation && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirm sensitive PC action"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-amber-400/45 bg-[#0b1222] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div className="space-y-1.5">
                <h3 className="font-display text-sm font-semibold text-amber-100">
                  Permission Required
                </h3>
                <p className="text-sm leading-relaxed text-slate-100">
                  {state.pendingConfirmation.challenge.question}
                </p>
                <p className="font-mono text-[11px] text-slate-400">
                  Target: {state.pendingConfirmation.challenge.target}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => pcControlEngine.cancelConfirmation()}
                className="min-h-[38px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isConfirming}
                onClick={() => void handleConfirmApproval()}
                className="min-h-[38px] cursor-pointer rounded-xl border border-amber-400/50 bg-amber-500/25 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/35 disabled:opacity-50"
              >
                {isConfirming ? 'Applying...' : 'Confirm & Proceed'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
