import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  Brain,
  Calendar,
  Check,
  DatabaseBackup,
  Edit3,
  History,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MemoryEngine, MemoryEngineState } from '../core/MemoryEngine';
import {
  formatRelativeMemoryAge,
  MEMORY_CATEGORY_LABELS,
} from '../core/MemoryLogic';
import type {
  MemoryCategory,
  MemoryEntry,
  MemorySearchResult,
  MemoryStatus,
} from '../shared/types';

interface MemoryVaultModalProps {
  isOpen: boolean;
  memoryEngine: MemoryEngine;
  onClose: () => void;
}

const ALL_CATEGORIES = Object.keys(MEMORY_CATEGORY_LABELS) as MemoryCategory[];

export function MemoryVaultModal({
  isOpen,
  memoryEngine,
  onClose,
}: MemoryVaultModalProps) {
  const [state, setState] = useState<MemoryEngineState>(() =>
    memoryEngine.getState(),
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newCategory, setNewCategory] =
    useState<MemoryCategory>('personal_info');
  const [newProject, setNewProject] = useState('');
  const [newUnfinished, setNewUnfinished] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [editingStatus, setEditingStatus] = useState<MemoryStatus>('active');
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    return memoryEngine.subscribe(setState);
  }, [memoryEngine]);

  useEffect(() => {
    if (!isOpen) return;
    void memoryEngine.refresh();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, memoryEngine, onClose]);

  if (!isOpen) return null;

  const handleSearch = (event: FormEvent) => {
    event.preventDefault();
    if (!searchQuery.trim()) {
      memoryEngine.clearSearch();
      return;
    }
    void memoryEngine.search(searchQuery);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    memoryEngine.clearSearch();
  };

  const handleCreateMemory = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newSummary.trim();
    if (!trimmed || isSaving) return;
    setIsSaving(true);
    try {
      await memoryEngine.saveMemory({
        summary: trimmed,
        category: newCategory,
        relatedProject: newProject.trim() || null,
        status: newUnfinished ? 'unfinished' : 'active',
        importance: 4,
      });
      setNewSummary('');
      setNewProject('');
      setNewUnfinished(false);
    } catch {
      // Error surfaced via state.error
    } finally {
      setIsSaving(false);
    }
  };

  const startEditing = (item: MemoryEntry) => {
    setEditingId(item.id);
    setEditingText(item.summary);
    setEditingStatus(item.status === 'historical' ? 'active' : item.status);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editingText.trim() || isUpdating) return;
    setIsUpdating(true);
    try {
      await memoryEngine.updateMemory(id, {
        summary: editingText.trim(),
        status: editingStatus,
        preserveHistory: true,
      });
      setEditingId(null);
      if (searchQuery.trim()) {
        await memoryEngine.search(searchQuery);
      }
    } catch {
      // Error surfaced via state.error
    } finally {
      setIsUpdating(false);
    }
  };

  const recall = state.lastRecall;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Memory Vault"
      className="fixed inset-0 z-40 flex flex-col bg-[#050811]/95 text-slate-100 backdrop-blur-2xl"
    >
      {/* Top Header */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#0a0f1c]/90 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
            <Brain className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-display truncate text-sm font-semibold tracking-wide text-slate-100 sm:text-base">
              ULTRON Memory Vault
            </h2>
            <p className="truncate text-xs text-slate-400">
              {state.stats.totalMemories} memories · {state.stats.totalTurns}{' '}
              exact turns · {state.stats.unfinishedCount} unfinished
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => void memoryEngine.createBackup()}
            disabled={state.isBackingUp}
            aria-label="Backup memory database"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <DatabaseBackup className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {state.isBackingUp ? 'Backing up...' : 'Backup DB'}
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory vault"
            className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Search & Category Filters */}
      <div className="flex flex-col gap-2.5 border-b border-white/10 bg-[#080d19]/90 px-4 py-3 sm:px-6">
        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Ask memory: "What did I tell you two months ago about my AI project?"'
              aria-label="Search stored memories"
              className="min-h-[38px] w-full rounded-xl border border-white/10 bg-[#0d1424] pr-3 pl-9 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />
          </div>

          <button
            type="submit"
            disabled={state.isLoading}
            className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/30 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Recall</span>
          </button>

          {recall && (
            <button
              type="button"
              onClick={handleClearSearch}
              className="flex min-h-[38px] shrink-0 cursor-pointer items-center rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
            >
              Reset
            </button>
          )}
        </form>

        {/* Category + Status Strip */}
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
          <select
            value={state.activeStatus}
            onChange={(e) =>
              memoryEngine.setStatusFilter(e.target.value as MemoryStatus | 'all')
            }
            aria-label="Filter by memory status"
            className="min-h-[32px] shrink-0 rounded-lg border border-white/10 bg-[#0d1424] px-2 text-[11px] font-medium text-slate-200 outline-none focus:border-cyan-400"
          >
            <option value="all">All states</option>
            <option value="active">Active</option>
            <option value="unfinished">Unfinished</option>
            <option value="historical">Historical</option>
          </select>

          <button
            type="button"
            onClick={() => memoryEngine.setCategoryFilter('all')}
            className={`min-h-[32px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
              state.activeCategory === 'all'
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            All ({state.stats.totalMemories})
          </button>

          {ALL_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => memoryEngine.setCategoryFilter(cat)}
              className={`min-h-[32px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                state.activeCategory === cat
                  ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {MEMORY_CATEGORY_LABELS[cat]} ({state.stats.categoryCounts[cat] ?? 0})
            </button>
          ))}
        </div>
      </div>

      {/* Main Scrollable Vault Body */}
      <main className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
        {state.error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-950/55 p-3 text-xs text-rose-100"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{state.error}</span>
          </div>
        )}

        {state.lastBackupMessage && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
            <span className="flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0 text-emerald-300" />
              {state.lastBackupMessage} ({state.backups.length} total backups)
            </span>
          </div>
        )}

        {/* Two-Step Permanent Deletion Confirmation Guard */}
        {state.pendingDelete && (
          <div
            role="alertdialog"
            aria-label="Confirm permanent memory deletion"
            className="flex flex-col gap-3 rounded-2xl border border-amber-400/40 bg-amber-950/40 p-4 text-xs text-amber-100 shadow-xl"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <p className="font-semibold text-amber-200">
                  Confirm permanent deletion
                </p>
                <p className="mt-1 text-slate-200">
                  Are you sure you want ULTRON to permanently forget:{' '}
                  <span className="font-medium text-white">
                    “{state.pendingDelete.summary}”
                  </span>
                  ?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => memoryEngine.cancelDelete()}
                className="min-h-[34px] cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                Keep memory
              </button>
              <button
                type="button"
                onClick={() =>
                  void memoryEngine.confirmDelete(
                    state.pendingDelete!.memoryId,
                    state.pendingDelete!.token,
                  )
                }
                className="min-h-[34px] cursor-pointer rounded-lg border border-rose-400/45 bg-rose-500/25 px-3.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/35"
              >
                Permanently Forget
              </button>
            </div>
          </div>
        )}

        {/* Manual "Remember This" Composer */}
        <form
          onSubmit={(e) => void handleCreateMemory(e)}
          className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#0a101d]/85 p-3.5"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="ULTRON, remember this... (e.g. I prefer clean Bengali explanations or my AI project launches next month)"
              aria-label="New memory summary"
              className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1424] px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-fuchsia-400"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as MemoryCategory)
                }
                aria-label="New memory category"
                className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs text-slate-200 outline-none focus:border-fuchsia-400"
              >
                {ALL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {MEMORY_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newProject}
                onChange={(e) => setNewProject(e.target.value)}
                placeholder="Project (optional)"
                aria-label="Related project"
                className="min-h-[38px] w-32 rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-fuchsia-400"
              />
              <label className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={newUnfinished}
                  onChange={(e) => setNewUnfinished(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>Unfinished</span>
              </label>
              <button
                type="submit"
                disabled={!newSummary.trim() || isSaving}
                className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-fuchsia-400/40 bg-fuchsia-500/20 px-3.5 text-xs font-semibold text-fuchsia-100 transition-colors hover:bg-fuchsia-500/30 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isSaving ? 'Saving...' : 'Remember'}</span>
              </button>
            </div>
          </div>
        </form>

        {/* Recall Search Results (Distinguishing Exact Quotes vs Summarized Memories) */}
        {recall ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-3.5 py-2 text-xs">
              <span className="text-cyan-100">
                Recall results for{' '}
                <strong className="font-semibold">“{recall.query}”</strong>
                {recall.timeRangeLabel && (
                  <span className="ml-2 rounded-md border border-cyan-300/30 bg-cyan-400/15 px-2 py-0.5 text-[11px] text-cyan-200">
                    Time filter: {recall.timeRangeLabel}
                  </span>
                )}
              </span>
            </div>

            {!recall.found ? (
              <div className="rounded-2xl border border-white/10 bg-[#0a101d]/80 p-6 text-center text-sm text-slate-300">
                No matching memory was found in ULTRON’s stored history. ULTRON
                will never invent a memory that wasn’t saved.
              </div>
            ) : (
              <>
                {recall.exactMatches.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
                      <History className="h-3.5 w-3.5" />
                      Exact Conversation History ({recall.exactMatches.length})
                    </h3>
                    <div className="space-y-2">
                      {recall.exactMatches.map((m: MemorySearchResult) => (
                        <div
                          key={m.id}
                          className="rounded-xl border border-cyan-400/25 bg-[#091221]/90 p-3.5 text-xs"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span className="font-medium text-cyan-200">
                              Exact Quote · {m.matchReason}
                            </span>
                            <span>
                              {formatRelativeMemoryAge(m.createdAt)} ·{' '}
                              {new Date(m.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="text-slate-100">
                            <span className="font-semibold text-cyan-300">
                              You:
                            </span>{' '}
                            {m.userMessage}
                          </p>
                          {m.ultronResponse && (
                            <p className="mt-1 text-slate-300">
                              <span className="font-semibold text-fuchsia-300">
                                ULTRON:
                              </span>{' '}
                              {m.ultronResponse}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {recall.summarizedMemories.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-fuchsia-300 uppercase">
                      <Brain className="h-3.5 w-3.5" />
                      Summarized Long-Term Memories (
                      {recall.summarizedMemories.length})
                    </h3>
                    <div className="space-y-2.5">
                      {recall.summarizedMemories.map((item) =>
                        renderMemoryCard(item, item.matchReason),
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        ) : (
          <section className="space-y-2.5">
            {state.memories.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#0a101d]/80 p-8 text-center text-sm text-slate-400">
                No memories saved in this view yet. Talk naturally with ULTRON
                or save an important note above—everything persists across
                restarts.
              </div>
            ) : (
              state.memories.map((item) => renderMemoryCard(item))
            )}
          </section>
        )}
      </main>
    </div>
  );

  function renderMemoryCard(item: MemoryEntry, matchReason?: string) {
    const isEditing = editingId === item.id;
    const dateStr = new Date(item.createdAt).toLocaleDateString();
    const ageStr = formatRelativeMemoryAge(item.createdAt);

    return (
      <article
        key={item.id}
        className={`rounded-2xl border p-4 transition-colors ${
          item.status === 'historical'
            ? 'border-white/8 bg-[#070b14]/70 opacity-75'
            : item.status === 'unfinished'
              ? 'border-amber-400/25 bg-[#0c1220]/90'
              : 'border-white/10 bg-[#0a101d]/90'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-md border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 font-medium text-cyan-200">
              {MEMORY_CATEGORY_LABELS[item.category]}
            </span>

            {matchReason && (
              <span className="rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-200">
                {matchReason}
              </span>
            )}

            {item.status === 'unfinished' && (
              <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-medium text-amber-200">
                Unfinished
              </span>
            )}
            {item.status === 'historical' && (
              <span className="flex items-center gap-1 rounded-md border border-slate-500/30 bg-slate-700/25 px-2 py-0.5 text-slate-300">
                <Archive className="h-3 w-3" />
                Historical
              </span>
            )}
            {item.relatedProject && (
              <span className="rounded-md border border-fuchsia-400/25 bg-fuchsia-500/10 px-2 py-0.5 text-fuchsia-200">
                Project: {item.relatedProject}
              </span>
            )}
            {item.relatedMemoryIds.length > 0 && (
              <span className="flex items-center gap-1 text-slate-400">
                <Link2 className="h-3 w-3" />
                {item.relatedMemoryIds.length} linked
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <Calendar className="h-3 w-3" />
              {ageStr} ({dateStr})
            </span>

            {!isEditing && (
              <button
                type="button"
                onClick={() => startEditing(item)}
                aria-label="Update memory"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <Edit3 className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void memoryEngine.requestDelete(item.id)}
              aria-label="Delete memory"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {isEditing ? (
          <div className="mt-3 space-y-2">
            <textarea
              value={editingText}
              onChange={(e) => setEditingText(e.target.value)}
              rows={2}
              aria-label="Updated memory summary"
              className="w-full rounded-xl border border-cyan-400/35 bg-[#060a14] p-2.5 text-xs text-slate-100 outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={editingStatus}
                onChange={(e) =>
                  setEditingStatus(e.target.value as MemoryStatus)
                }
                aria-label="Memory status"
                className="min-h-[32px] rounded-lg border border-white/10 bg-[#0d1424] px-2 text-xs text-slate-200"
              >
                <option value="active">Active</option>
                <option value="unfinished">Unfinished</option>
                <option value="historical">Historical</option>
              </select>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="min-h-[32px] cursor-pointer rounded-lg border border-white/10 px-3 text-xs text-slate-300 hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => void handleSaveEdit(item.id)}
                  className="min-h-[32px] cursor-pointer rounded-lg border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
                >
                  {isUpdating ? 'Updating...' : 'Save Update (Keep History)'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-2.5 space-y-1.5">
            <p className="text-sm leading-relaxed text-slate-100">
              {item.summary}
            </p>
            {item.userMessage &&
              item.userMessage.toLowerCase() !== item.summary.toLowerCase() && (
                <p className="text-xs text-slate-400">
                  Original: “{item.userMessage}”
                </p>
              )}
          </div>
        )}
      </article>
    );
  }
}
