import type {
  MemoryBackupInfo,
  MemoryCategory,
  MemoryEntry,
  MemoryRecallPacket,
  MemoryStats,
  MemoryStatus,
} from '../shared/types';

export interface PendingMemoryDelete {
  memoryId: string;
  summary: string;
  token: string;
}

export interface MemoryEngineState {
  memories: MemoryEntry[];
  stats: MemoryStats;
  backups: MemoryBackupInfo[];
  lastRecall: MemoryRecallPacket | null;
  pendingDelete: PendingMemoryDelete | null;
  activeCategory: MemoryCategory | 'all';
  activeStatus: MemoryStatus | 'all';
  isLoading: boolean;
  isBackingUp: boolean;
  error: string | null;
  lastBackupMessage: string | null;
}

export type MemoryEngineListener = (state: MemoryEngineState) => void;

const EMPTY_STATS: MemoryStats = {
  totalMemories: 0,
  totalTurns: 0,
  unfinishedCount: 0,
  historicalCount: 0,
  categoryCounts: {
    personal_info: 0,
    preferences: 0,
    important_conversations: 0,
    projects_tasks: 0,
    previous_instructions: 0,
    goals_plans: 0,
    important_dates: 0,
    past_decisions: 0,
    frequent_topics: 0,
  },
  backupCount: 0,
};

export class MemoryEngine {
  private state: MemoryEngineState = {
    memories: [],
    stats: { ...EMPTY_STATS, categoryCounts: { ...EMPTY_STATS.categoryCounts } },
    backups: [],
    lastRecall: null,
    pendingDelete: null,
    activeCategory: 'all',
    activeStatus: 'all',
    isLoading: false,
    isBackingUp: false,
    error: null,
    lastBackupMessage: null,
  };

  private listeners = new Set<MemoryEngineListener>();

  public getState(): MemoryEngineState {
    return {
      ...this.state,
      memories: [...this.state.memories],
      backups: [...this.state.backups],
      stats: {
        ...this.state.stats,
        categoryCounts: { ...this.state.stats.categoryCounts },
      },
    };
  }

  public subscribe(listener: MemoryEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setCategoryFilter(category: MemoryCategory | 'all'): void {
    this.state = { ...this.state, activeCategory: category };
    this.emit();
    void this.refresh();
  }

  public setStatusFilter(status: MemoryStatus | 'all'): void {
    this.state = { ...this.state, activeStatus: status };
    this.emit();
    void this.refresh();
  }

  public clearSearch(): void {
    this.state = { ...this.state, lastRecall: null, error: null };
    this.emit();
  }

  public cancelDelete(): void {
    this.state = { ...this.state, pendingDelete: null };
    this.emit();
  }

  public async refresh(): Promise<void> {
    this.state = { ...this.state, isLoading: true, error: null };
    this.emit();

    try {
      const params = new URLSearchParams();
      if (this.state.activeCategory !== 'all') {
        params.set('category', this.state.activeCategory);
      }
      if (this.state.activeStatus !== 'all') {
        params.set('status', this.state.activeStatus);
      }
      const res = await fetch(`/api/memories?${params.toString()}`);
      const data = (await res.json()) as {
        memories?: MemoryEntry[];
        stats?: MemoryStats;
        backups?: MemoryBackupInfo[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load memories.');
      }
      this.state = {
        ...this.state,
        memories: data.memories ?? [],
        stats: data.stats ?? this.state.stats,
        backups: data.backups ?? [],
        isLoading: false,
      };
      this.emit();
    } catch (err) {
      this.state = {
        ...this.state,
        isLoading: false,
        error: err instanceof Error ? err.message : 'Unable to fetch memories.',
      };
      this.emit();
    }
  }

  public async search(
    query: string,
    category?: MemoryCategory,
  ): Promise<MemoryRecallPacket> {
    const clean = query.trim();
    if (!clean) {
      this.clearSearch();
      return {
        query: '',
        timeRangeLabel: null,
        exactMatches: [],
        summarizedMemories: [],
        found: false,
      };
    }

    this.state = { ...this.state, isLoading: true, error: null };
    this.emit();

    try {
      const res = await fetch('/api/memories/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: clean,
          category:
            category ??
            (this.state.activeCategory !== 'all'
              ? this.state.activeCategory
              : undefined),
          includeHistorical: true,
          limit: 12,
        }),
      });
      const data = (await res.json()) as MemoryRecallPacket & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Memory search failed.');
      }
      this.state = {
        ...this.state,
        lastRecall: data,
        isLoading: false,
      };
      this.emit();
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Memory search failed.';
      this.state = { ...this.state, isLoading: false, error: msg };
      this.emit();
      throw err;
    }
  }

  public async saveMemory(input: {
    summary: string;
    category?: MemoryCategory;
    relatedProject?: string | null;
    status?: MemoryStatus;
    importance?: number;
  }): Promise<{ memory: MemoryEntry; action: string }> {
    this.state = { ...this.state, error: null };
    this.emit();

    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as {
      memory?: MemoryEntry;
      action?: string;
      error?: string;
    };
    if (!res.ok || !data.memory) {
      const msg = data.error || 'Failed to save memory.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw new Error(msg);
    }
    await this.refresh();
    return { memory: data.memory, action: data.action ?? 'created' };
  }

  public async updateMemory(
    id: string,
    patch: {
      summary?: string;
      category?: MemoryCategory;
      status?: MemoryStatus;
      relatedProject?: string | null;
      preserveHistory?: boolean;
    },
  ): Promise<{ memory: MemoryEntry; archivedPreviousId?: string }> {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as {
      memory?: MemoryEntry;
      archivedPreviousId?: string;
      error?: string;
    };
    if (!res.ok || !data.memory) {
      const msg = data.error || 'Failed to update memory.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw new Error(msg);
    }
    await this.refresh();
    return {
      memory: data.memory,
      archivedPreviousId: data.archivedPreviousId,
    };
  }

  public async requestDelete(id: string): Promise<PendingMemoryDelete> {
    const res = await fetch(
      `/api/memories/${encodeURIComponent(id)}/delete-request`,
      { method: 'POST' },
    );
    const data = (await res.json()) as PendingMemoryDelete & { error?: string };
    if (!res.ok || !data.token) {
      const msg = data.error || 'Unable to prepare memory deletion.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw new Error(msg);
    }
    const pending: PendingMemoryDelete = {
      memoryId: data.memoryId,
      summary: data.summary,
      token: data.token,
    };
    this.state = { ...this.state, pendingDelete: pending };
    this.emit();
    return pending;
  }

  public async confirmDelete(memoryId: string, token: string): Promise<void> {
    const res = await fetch(`/api/memories/${encodeURIComponent(memoryId)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = (await res.json()) as { success?: boolean; error?: string };
    if (!res.ok) {
      const msg = data.error || 'Failed to delete memory.';
      this.state = { ...this.state, error: msg };
      this.emit();
      throw new Error(msg);
    }
    this.state = {
      ...this.state,
      pendingDelete: null,
      lastRecall:
        this.state.lastRecall
          ? {
              ...this.state.lastRecall,
              summarizedMemories: this.state.lastRecall.summarizedMemories.filter(
                (m) => m.id !== memoryId,
              ),
            }
          : null,
    };
    await this.refresh();
  }

  public async createBackup(): Promise<MemoryBackupInfo> {
    this.state = {
      ...this.state,
      isBackingUp: true,
      error: null,
      lastBackupMessage: null,
    };
    this.emit();
    try {
      const res = await fetch('/api/memories/backup', { method: 'POST' });
      const data = (await res.json()) as {
        backup?: MemoryBackupInfo;
        backups?: MemoryBackupInfo[];
        error?: string;
      };
      if (!res.ok || !data.backup) {
        throw new Error(data.error || 'Database backup failed.');
      }
      this.state = {
        ...this.state,
        isBackingUp: false,
        backups: data.backups ?? this.state.backups,
        stats: {
          ...this.state.stats,
          backupCount: (data.backups ?? this.state.backups).length,
        },
        lastBackupMessage: `Backup saved: ${data.backup.filename}`,
      };
      this.emit();
      return data.backup;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Database backup failed.';
      this.state = { ...this.state, isBackingUp: false, error: msg };
      this.emit();
      throw err;
    }
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
