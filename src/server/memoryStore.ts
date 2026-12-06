import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { backup, DatabaseSync } from 'node:sqlite';
import { GoogleGenAI, Type } from '@google/genai';
import {
  computeLexicalScore,
  detectDuplicateOrConflict,
  inferCategoryDeterministically,
  isCorrectionInstruction,
  MEMORY_CATEGORY_LABELS,
  normalizeMemoryCategory,
  normalizeMemoryStatus,
  parseTemporalReference,
  scoreMemoryResults,
  stripTemporalPhrases,
  tokenizeForMemory,
} from '../core/MemoryLogic.ts';
import type {
  ConversationDetail,
  ConversationSummaryItem,
  ConversationTurnItem,
  MemoryBackupInfo,
  MemoryCategory,
  MemoryEntry,
  MemoryRecallPacket,
  MemorySearchResult,
  MemorySourceType,
  MemoryStats,
  MemoryStatus,
} from '../shared/types.ts';

interface MemoryRow {
  id: string;
  conversation_id: string;
  user_message: string;
  ultron_response: string;
  summary: string;
  category: string;
  keywords_json: string;
  related_project: string | null;
  importance: number;
  status: string;
  superseded_by_id: string | null;
  related_memory_ids_json: string;
  source_type: string;
  mention_count: number;
  embedding_json: string | null;
  created_at: number;
  updated_at: number;
}

interface TurnRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  created_at: number;
}

interface DeleteChallenge {
  memoryId: string;
  summary: string;
  expiresAt: number;
}

interface ConversationDeleteChallenge {
  conversationId: string;
  title: string;
  expiresAt: number;
}

interface ExtractedMemoryPayload {
  shouldStore: boolean;
  summary: string;
  category: string;
  keywords: string[];
  relatedProject: string | null;
  importance: number;
  status: string;
}

export class MemoryStore {
  private readonly dbPath: string;
  private readonly backupDir: string;
  private readonly db: DatabaseSync;
  private readonly deleteChallenges = new Map<string, DeleteChallenge>();
  private readonly convDeleteChallenges = new Map<string, ConversationDeleteChallenge>();

  constructor(options?: { dbPath?: string; backupDir?: string }) {
    const defaultDataDir = path.resolve(process.cwd(), 'data');
    this.dbPath = options?.dbPath
      ? path.resolve(options.dbPath)
      : process.env.ULTRON_MEMORY_DB_PATH
        ? path.resolve(process.env.ULTRON_MEMORY_DB_PATH)
        : path.join(defaultDataDir, 'ultron_memory.db');

    this.backupDir = options?.backupDir
      ? path.resolve(options.backupDir)
      : path.join(path.dirname(this.dbPath), 'backups');

    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.initializeSchema();
  }

  public close(): void {
    this.db.close();
  }

  public getDatabasePath(): string {
    return this.dbPath;
  }

  private initializeSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        language_preference TEXT DEFAULT 'english',
        summary TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS conversation_turns (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'ultron')),
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_turns_conv_time
        ON conversation_turns(conversation_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_turns_time
        ON conversation_turns(created_at DESC);

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        user_message TEXT NOT NULL,
        ultron_response TEXT NOT NULL,
        summary TEXT NOT NULL,
        category TEXT NOT NULL,
        keywords_json TEXT NOT NULL,
        related_project TEXT,
        importance INTEGER NOT NULL DEFAULT 3,
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'historical', 'unfinished')),
        superseded_by_id TEXT,
        related_memory_ids_json TEXT NOT NULL DEFAULT '[]',
        source_type TEXT NOT NULL DEFAULT 'synthesized_memory' CHECK(source_type IN ('exact_turn', 'synthesized_memory', 'manual_note')),
        mention_count INTEGER NOT NULL DEFAULT 1,
        embedding_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
      CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status);
      CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memories_project ON memories(related_project);
    `);

    const cols = this.db
      .prepare(`PRAGMA table_info(conversations)`)
      .all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'title')) {
      this.db.exec(`ALTER TABLE conversations ADD COLUMN title TEXT DEFAULT ''`);
    }
  }

  private getAiClient(): GoogleGenAI | null {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || key === 'MY_GEMINI_API_KEY') return null;
    return new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private async generateEmbedding(text: string): Promise<number[] | null> {
    const clean = text.trim();
    if (!clean) return null;
    const ai = this.getAiClient();
    if (!ai) return null;
    try {
      const result = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: clean.slice(0, 4000),
      });
      const values = result.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        return values;
      }
      return null;
    } catch {
      return null;
    }
  }

  public startConversation(
    languagePreference = 'english',
    conversationId?: string,
  ): string {
    const id = conversationId || `conv-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO conversations (id, started_at, language_preference) VALUES (?, ?, ?)`,
      )
      .run(id, now, languagePreference);
    return id;
  }

  public endConversation(conversationId: string): void {
    this.db
      .prepare(`UPDATE conversations SET ended_at = ? WHERE id = ?`)
      .run(Date.now(), conversationId);
  }

  public recordExactTurn(
    conversationId: string,
    role: 'user' | 'ultron',
    content: string,
    createdAt = Date.now(),
  ): string {
    const trimmed = content.trim();
    if (!trimmed) return '';
    this.startConversation('english', conversationId);
    const id = `turn-${createdAt}-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO conversation_turns (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(id, conversationId, role, trimmed, createdAt);
    return id;
  }

  // -------------------------------------------------------------------------
  // Persistent Conversation History (Distinct from Synthesized Memories)
  // -------------------------------------------------------------------------
  public listConversations(options?: {
    query?: string;
    limit?: number;
  }): ConversationSummaryItem[] {
    const limit = Math.max(1, Math.min(200, options?.limit ?? 80));
    const query = options?.query?.trim().toLowerCase() ?? '';

    const rows = this.db
      .prepare(
        `SELECT
           c.id,
           c.started_at,
           c.ended_at,
           c.language_preference,
           c.summary,
           COALESCE(c.title, '') AS title,
           COUNT(t.id) AS turn_count,
           COALESCE(MAX(t.created_at), c.started_at) AS last_message_at
         FROM conversations c
         LEFT JOIN conversation_turns t ON t.conversation_id = c.id
         GROUP BY c.id
         ORDER BY last_message_at DESC
         LIMIT ?`,
      )
      .all(limit * 2) as Array<{
      id: string;
      started_at: number;
      ended_at: number | null;
      language_preference: string | null;
      summary: string | null;
      title: string;
      turn_count: number;
      last_message_at: number;
    }>;

    const results: ConversationSummaryItem[] = [];
    for (const row of rows) {
      const turnCount = Number(row.turn_count || 0);
      if (turnCount === 0 && !row.title && !row.summary) continue;

      const firstUserTurn = this.db
        .prepare(
          `SELECT content FROM conversation_turns
           WHERE conversation_id = ? AND role = 'user'
           ORDER BY created_at ASC LIMIT 1`,
        )
        .get(row.id) as { content?: string } | undefined;

      const latestTurn = this.db
        .prepare(
          `SELECT content FROM conversation_turns
           WHERE conversation_id = ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(row.id) as { content?: string } | undefined;

      const derivedTitle =
        row.title.trim() ||
        (firstUserTurn?.content
          ? firstUserTurn.content.slice(0, 58) +
            (firstUserTurn.content.length > 58 ? '…' : '')
          : `Session · ${new Date(row.started_at).toLocaleDateString()}`);

      const previewText = latestTurn?.content?.slice(0, 140) ?? row.summary ?? '';

      if (query) {
        const matchMeta =
          derivedTitle.toLowerCase().includes(query) ||
          (row.summary ?? '').toLowerCase().includes(query) ||
          previewText.toLowerCase().includes(query);
        const matchTurn = !matchMeta
          ? Boolean(
              this.db
                .prepare(
                  `SELECT 1 AS hit FROM conversation_turns
                   WHERE conversation_id = ? AND LOWER(content) LIKE ? LIMIT 1`,
                )
                .get(row.id, `%${query}%`),
            )
          : true;
        if (!matchMeta && !matchTurn) continue;
      }

      results.push({
        id: row.id,
        title: derivedTitle,
        startedAt: Number(row.started_at),
        endedAt: row.ended_at !== null ? Number(row.ended_at) : null,
        languagePreference: row.language_preference || 'english',
        summary: row.summary || '',
        turnCount,
        lastMessageAt: Number(row.last_message_at || row.started_at),
        previewText,
      });

      if (results.length >= limit) break;
    }

    return results;
  }

  public getConversationDetail(conversationId: string): ConversationDetail | null {
    const convRow = this.db
      .prepare(
        `SELECT id, started_at, ended_at, language_preference, summary, COALESCE(title, '') AS title
         FROM conversations WHERE id = ?`,
      )
      .get(conversationId) as
      | {
          id: string;
          started_at: number;
          ended_at: number | null;
          language_preference: string | null;
          summary: string | null;
          title: string;
        }
      | undefined;

    if (!convRow) return null;

    const turnRows = this.db
      .prepare(
        `SELECT id, conversation_id, role, content, created_at
         FROM conversation_turns
         WHERE conversation_id = ?
         ORDER BY created_at ASC`,
      )
      .all(conversationId) as unknown as TurnRow[];

    const firstUser = turnRows.find((t) => t.role === 'user');
    const latestTurn = turnRows[turnRows.length - 1];
    const title =
      convRow.title.trim() ||
      (firstUser
        ? firstUser.content.slice(0, 58) + (firstUser.content.length > 58 ? '…' : '')
        : `Session · ${new Date(convRow.started_at).toLocaleDateString()}`);

    const turns: ConversationTurnItem[] = turnRows.map((t) => ({
      id: t.id,
      conversationId: t.conversation_id,
      role: t.role === 'user' ? 'user' : 'ultron',
      content: t.content,
      createdAt: Number(t.created_at),
    }));

    return {
      conversation: {
        id: convRow.id,
        title,
        startedAt: Number(convRow.started_at),
        endedAt: convRow.ended_at !== null ? Number(convRow.ended_at) : null,
        languagePreference: convRow.language_preference || 'english',
        summary: convRow.summary || '',
        turnCount: turns.length,
        lastMessageAt: latestTurn ? Number(latestTurn.created_at) : Number(convRow.started_at),
        previewText: latestTurn?.content.slice(0, 140) ?? '',
      },
      turns,
    };
  }

  public renameConversation(
    conversationId: string,
    title: string,
  ): ConversationSummaryItem | null {
    const clean = title.trim();
    if (!clean) throw new Error('Conversation title cannot be empty.');
    const info = this.db
      .prepare(`UPDATE conversations SET title = ? WHERE id = ?`)
      .run(clean.slice(0, 120), conversationId);
    if (Number(info.changes) === 0) return null;
    return this.getConversationDetail(conversationId)?.conversation ?? null;
  }

  public requestDeleteConversationConfirmation(conversationId: string): {
    conversationId: string;
    title: string;
    token: string;
  } | null {
    const detail = this.getConversationDetail(conversationId);
    if (!detail) return null;
    const token = crypto.randomBytes(16).toString('hex');
    this.convDeleteChallenges.set(token, {
      conversationId,
      title: detail.conversation.title,
      expiresAt: Date.now() + 5 * 60_000,
    });
    return {
      conversationId,
      title: detail.conversation.title,
      token,
    };
  }

  public confirmDeleteConversation(conversationId: string, token: string): boolean {
    const challenge = this.convDeleteChallenges.get(token);
    if (!challenge) return false;
    if (challenge.expiresAt < Date.now() || challenge.conversationId !== conversationId) {
      this.convDeleteChallenges.delete(token);
      return false;
    }
    this.convDeleteChallenges.delete(token);
    this.db
      .prepare(`DELETE FROM conversation_turns WHERE conversation_id = ?`)
      .run(conversationId);
    const info = this.db
      .prepare(`DELETE FROM conversations WHERE id = ?`)
      .run(conversationId);
    return Number(info.changes) > 0;
  }

  public buildConversationContinueContext(conversationId: string): {
    conversation: ConversationSummaryItem;
    recentTurns: ConversationTurnItem[];
    contextPrompt: string;
  } | null {
    const detail = this.getConversationDetail(conversationId);
    if (!detail) return null;
    const recentTurns = detail.turns.slice(-10);
    const lines = recentTurns.map(
      (t) => `${t.role === 'user' ? 'User' : 'ULTRON'}: ${t.content}`,
    );
    const contextPrompt = `[CONTINUE_PREVIOUS_CONVERSATION "${detail.conversation.title}" started ${new Date(
      detail.conversation.startedAt,
    ).toLocaleString()}]\nRecent verbatim transcript:\n${lines.join('\n')}`;

    return {
      conversation: detail.conversation,
      recentTurns,
      contextPrompt,
    };
  }

  public listMemories(options?: {
    category?: MemoryCategory;
    status?: MemoryStatus;
    limit?: number;
  }): MemoryEntry[] {
    const limit = Math.max(1, Math.min(250, options?.limit ?? 100));
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (options?.category) {
      clauses.push('category = ?');
      params.push(options.category);
    }
    if (options?.status) {
      clauses.push('status = ?');
      params.push(options.status);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `SELECT * FROM memories ${whereSql} ORDER BY updated_at DESC LIMIT ?`;
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as unknown as MemoryRow[];
    return rows.map((row) => this.rowToMemory(row));
  }

  public getMemoryById(id: string): MemoryEntry | null {
    const row = this.db
      .prepare(`SELECT * FROM memories WHERE id = ?`)
      .get(id) as unknown as MemoryRow | undefined;
    return row ? this.rowToMemory(row) : null;
  }

  public getStats(): MemoryStats {
    const totalMemRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories`)
      .get() as { cnt: number };
    const totalTurnsRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM conversation_turns`)
      .get() as { cnt: number };
    const unfinishedRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories WHERE status = 'unfinished'`)
      .get() as { cnt: number };
    const historicalRow = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM memories WHERE status = 'historical'`)
      .get() as { cnt: number };

    const catRows = this.db
      .prepare(`SELECT category, COUNT(*) AS cnt FROM memories GROUP BY category`)
      .all() as Array<{ category: string; cnt: number }>;

    const categoryCounts: Record<MemoryCategory, number> = {
      personal_info: 0,
      preferences: 0,
      important_conversations: 0,
      projects_tasks: 0,
      previous_instructions: 0,
      goals_plans: 0,
      important_dates: 0,
      past_decisions: 0,
      frequent_topics: 0,
    };
    for (const r of catRows) {
      const cat = normalizeMemoryCategory(r.category);
      categoryCounts[cat] = (categoryCounts[cat] ?? 0) + Number(r.cnt || 0);
    }

    return {
      totalMemories: Number(totalMemRow?.cnt ?? 0),
      totalTurns: Number(totalTurnsRow?.cnt ?? 0),
      unfinishedCount: Number(unfinishedRow?.cnt ?? 0),
      historicalCount: Number(historicalRow?.cnt ?? 0),
      categoryCounts,
      backupCount: this.listBackups().length,
    };
  }

  public async saveMemory(input: {
    summary: string;
    userMessage?: string;
    ultronResponse?: string;
    category?: MemoryCategory;
    keywords?: string[];
    relatedProject?: string | null;
    importance?: number;
    status?: MemoryStatus;
    sourceType?: MemorySourceType;
    conversationId?: string;
    createdAt?: number;
    skipEmbedding?: boolean;
  }): Promise<{ memory: MemoryEntry; action: 'created' | 'deduplicated' | 'updated_with_history' }> {
    const now = input.createdAt ?? Date.now();
    const cleanSummary = input.summary.trim();
    if (!cleanSummary) {
      throw new Error('Memory summary cannot be empty.');
    }

    const userMessage = (input.userMessage ?? cleanSummary).trim();
    const ultronResponse = (input.ultronResponse ?? '').trim();
    const category = input.category
      ? normalizeMemoryCategory(input.category)
      : inferCategoryDeterministically(`${cleanSummary} ${userMessage}`);
    const relatedProject = input.relatedProject?.trim() || null;
    const status = normalizeMemoryStatus(input.status);
    const sourceType: MemorySourceType = input.sourceType ?? 'manual_note';
    const importance = Math.max(1, Math.min(5, Math.round(input.importance ?? 3)));
    const keywords = Array.from(
      new Set([
        ...(input.keywords ?? []).map((k) => k.trim()).filter(Boolean),
        ...tokenizeForMemory(cleanSummary).slice(0, 6),
      ]),
    ).slice(0, 12);

    const conversationId = this.startConversation('english', input.conversationId);

    const embedding = input.skipEmbedding
      ? null
      : await this.generateEmbedding(
          `${MEMORY_CATEGORY_LABELS[category]}: ${cleanSummary} | ${userMessage} ${relatedProject ?? ''}`,
        );

    const { entries: existing, embeddings } = this.loadAllWithEmbeddings();
    const check = detectDuplicateOrConflict(
      cleanSummary,
      userMessage,
      category,
      relatedProject,
      existing,
      embedding,
      embeddings,
    );

    if (check.duplicateOf) {
      const nextMentions = check.duplicateOf.mentionCount + 1;
      const mergedKeywords = Array.from(
        new Set([...check.duplicateOf.keywords, ...keywords]),
      ).slice(0, 14);
      const nextStatus: MemoryStatus =
        nextMentions >= 3 && check.duplicateOf.category === 'important_conversations'
          ? 'active'
          : check.duplicateOf.status;

      this.db
        .prepare(
          `UPDATE memories
           SET mention_count = ?, keywords_json = ?, updated_at = ?, status = ?,
               embedding_json = COALESCE(embedding_json, ?)
           WHERE id = ?`,
        )
        .run(
          nextMentions,
          JSON.stringify(mergedKeywords),
          Math.max(check.duplicateOf.updatedAt, now),
          nextStatus,
          embedding ? JSON.stringify(embedding) : null,
          check.duplicateOf.id,
        );
      return {
        memory: this.getMemoryById(check.duplicateOf.id)!,
        action: 'deduplicated',
      };
    }

    const id = `mem-${now}-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO memories (
          id, conversation_id, user_message, ultron_response, summary, category,
          keywords_json, related_project, importance, status, superseded_by_id,
          related_memory_ids_json, source_type, mention_count, embedding_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, ?, ?)`,
      )
      .run(
        id,
        conversationId,
        userMessage,
        ultronResponse,
        cleanSummary,
        category,
        JSON.stringify(keywords),
        relatedProject,
        importance,
        status,
        JSON.stringify(check.relatedIds),
        sourceType,
        embedding ? JSON.stringify(embedding) : null,
        now,
        now,
      );

    // Preserve prior conflicting facts cleanly as 'historical' instead of silently overwriting
    for (const oldId of check.supersededIds) {
      this.db
        .prepare(
          `UPDATE memories SET status = 'historical', superseded_by_id = ?, updated_at = ? WHERE id = ?`,
        )
        .run(id, now, oldId);
    }

    // Link bidirectional related connections
    for (const relId of check.relatedIds) {
      const rel = existing.find((m) => m.id === relId);
      if (!rel) continue;
      const merged = Array.from(new Set([...rel.relatedMemoryIds, id])).slice(0, 8);
      this.db
        .prepare(`UPDATE memories SET related_memory_ids_json = ? WHERE id = ?`)
        .run(JSON.stringify(merged), relId);
    }

    return {
      memory: this.getMemoryById(id)!,
      action: check.supersededIds.length > 0 ? 'updated_with_history' : 'created',
    };
  }

  public async updateMemory(
    id: string,
    patch: {
      summary?: string;
      category?: MemoryCategory;
      status?: MemoryStatus;
      relatedProject?: string | null;
      keywords?: string[];
      preserveHistory?: boolean;
    },
  ): Promise<{ memory: MemoryEntry; archivedPreviousId?: string } | null> {
    const existing = this.getMemoryById(id);
    if (!existing) return null;

    const now = Date.now();
    const nextSummary = patch.summary?.trim() || existing.summary;
    const summaryChanged =
      nextSummary.toLowerCase() !== existing.summary.trim().toLowerCase();

    // Never silently replace an old fact with a conflicting new fact when summary changes
    if (summaryChanged && patch.preserveHistory !== false && existing.status !== 'historical') {
      const newRes = await this.saveMemory({
        summary: nextSummary,
        userMessage: `Updated fact: ${nextSummary} (replaces earlier note: ${existing.summary})`,
        ultronResponse: existing.ultronResponse,
        category: patch.category ?? existing.category,
        keywords: patch.keywords ?? existing.keywords,
        relatedProject:
          patch.relatedProject !== undefined
            ? patch.relatedProject
            : existing.relatedProject,
        importance: existing.importance,
        status: patch.status && patch.status !== 'historical' ? patch.status : 'active',
        sourceType: existing.sourceType,
        conversationId: existing.conversationId,
      });

      this.db
        .prepare(
          `UPDATE memories SET status = 'historical', superseded_by_id = ?, updated_at = ? WHERE id = ?`,
        )
        .run(newRes.memory.id, now, existing.id);

      const linked = Array.from(
        new Set([...newRes.memory.relatedMemoryIds, existing.id]),
      );
      this.db
        .prepare(`UPDATE memories SET related_memory_ids_json = ? WHERE id = ?`)
        .run(JSON.stringify(linked), newRes.memory.id);

      return {
        memory: this.getMemoryById(newRes.memory.id)!,
        archivedPreviousId: existing.id,
      };
    }

    const nextCategory = patch.category
      ? normalizeMemoryCategory(patch.category)
      : existing.category;
    const nextStatus = patch.status
      ? normalizeMemoryStatus(patch.status)
      : existing.status;
    const nextProject =
      patch.relatedProject !== undefined
        ? patch.relatedProject?.trim() || null
        : existing.relatedProject;
    const nextKeywords = patch.keywords
      ? Array.from(new Set(patch.keywords.map((k) => k.trim()).filter(Boolean)))
      : existing.keywords;

    const nextEmbedding = summaryChanged
      ? await this.generateEmbedding(
          `${MEMORY_CATEGORY_LABELS[nextCategory]}: ${nextSummary} ${nextProject ?? ''}`,
        )
      : null;

    this.db
      .prepare(
        `UPDATE memories
         SET summary = ?, category = ?, status = ?, related_project = ?,
             keywords_json = ?, embedding_json = COALESCE(?, embedding_json),
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextSummary,
        nextCategory,
        nextStatus,
        nextProject,
        JSON.stringify(nextKeywords),
        nextEmbedding ? JSON.stringify(nextEmbedding) : null,
        now,
        id,
      );

    return { memory: this.getMemoryById(id)! };
  }

  public requestDeleteConfirmation(id: string): {
    memoryId: string;
    summary: string;
    token: string;
  } | null {
    const existing = this.getMemoryById(id);
    if (!existing) return null;
    const token = crypto.randomBytes(16).toString('hex');
    this.deleteChallenges.set(token, {
      memoryId: existing.id,
      summary: existing.summary,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });
    return {
      memoryId: existing.id,
      summary: existing.summary,
      token,
    };
  }

  public confirmDeleteMemory(id: string, token: string): boolean {
    const challenge = this.deleteChallenges.get(token);
    if (!challenge) return false;
    if (challenge.expiresAt < Date.now() || challenge.memoryId !== id) {
      this.deleteChallenges.delete(token);
      return false;
    }
    this.deleteChallenges.delete(token);
    const info = this.db.prepare(`DELETE FROM memories WHERE id = ?`).run(id);
    return Number(info.changes) > 0;
  }

  public async ingestConversationTurn(params: {
    conversationId?: string;
    userMessage: string;
    ultronResponse: string;
    createdAt?: number;
    skipLlm?: boolean;
  }): Promise<{
    conversationId: string;
    savedMemory: MemoryEntry | null;
    action: string;
  }> {
    const now = params.createdAt ?? Date.now();
    const userText = params.userMessage.trim();
    const ultronText = params.ultronResponse.trim();
    const convId = this.startConversation('english', params.conversationId);

    if (userText) {
      this.recordExactTurn(convId, 'user', userText, now);
    }
    if (ultronText) {
      this.recordExactTurn(convId, 'ultron', ultronText, now + 1);
    }

    if (!userText || userText.length < 6) {
      return { conversationId: convId, savedMemory: null, action: 'turn_only' };
    }

    // Check trivial noise
    if (/^(hi|hello|hey|ok|okay|hmm|yes|no|bye|thanks|thank you|হ্যালো|হাই|ওকে|ধন্যবাদ)[.!?\s]*$/i.test(userText)) {
      return { conversationId: convId, savedMemory: null, action: 'turn_only' };
    }

    const extracted = params.skipLlm
      ? null
      : await this.extractMemoryWithGemini(userText, ultronText);

    if (extracted && !extracted.shouldStore) {
      return { conversationId: convId, savedMemory: null, action: 'turn_only' };
    }

    const summary =
      extracted?.summary?.trim() ||
      (userText.length > 160 ? `${userText.slice(0, 157)}...` : userText);
    const category = extracted
      ? normalizeMemoryCategory(extracted.category)
      : inferCategoryDeterministically(userText);
    const status = extracted
      ? normalizeMemoryStatus(extracted.status)
      : /\b(unfinished|todo|still working|haven't finished|pending|বাকি আছে)\b/i.test(
            userText,
          )
        ? 'unfinished'
        : 'active';

    const saved = await this.saveMemory({
      conversationId: convId,
      summary,
      userMessage: userText,
      ultronResponse: ultronText,
      category,
      keywords: extracted?.keywords ?? tokenizeForMemory(userText).slice(0, 6),
      relatedProject: extracted?.relatedProject ?? null,
      importance: extracted?.importance ?? (isCorrectionInstruction(userText) ? 4 : 3),
      status,
      sourceType: 'synthesized_memory',
      createdAt: now,
      skipEmbedding: params.skipLlm,
    });

    return {
      conversationId: convId,
      savedMemory: saved.memory,
      action: saved.action,
    };
  }

  private async extractMemoryWithGemini(
    userMessage: string,
    ultronResponse: string,
  ): Promise<ExtractedMemoryPayload | null> {
    const ai = this.getAiClient();
    if (!ai) return null;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          `User said: ${userMessage}`,
          ultronResponse ? `ULTRON replied: ${ultronResponse}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        config: {
          systemInstruction: `You are ULTRON's Memory Distillation Engine.
Analyze a single conversation turn and decide if it contains durable, human-relevant information worth remembering weeks, months, or years later:
- personal_info (name, location, bio, family, contact, background)
- preferences (likes, dislikes, tone/language preferences, tools)
- important_conversations (meaningful life stories, feelings, key events discussed)
- projects_tasks (apps, coding work, tasks, deadlines, unfinished work)
- previous_instructions (standing rules the user wants ULTRON to follow)
- goals_plans (career plans, study plans, future goals)
- important_dates (birthdays, meetings, deadlines, trips, dates)
- past_decisions (choices made, architecture/tool decisions)
- frequent_topics (recurring subjects of high interest)

Set shouldStore=false ONLY for empty small talk (e.g. "how are you", "sounds good", "repeat that").
If shouldStore=true, write a crisp 1-sentence third-person factual summary (preserving exact names, dates, languages, or project details without inventing anything). Set status="unfinished" if the user mentions ongoing or incomplete work.`,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              shouldStore: { type: Type.BOOLEAN },
              summary: { type: Type.STRING },
              category: { type: Type.STRING },
              keywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              relatedProject: { type: Type.STRING },
              importance: { type: Type.INTEGER },
              status: { type: Type.STRING },
            },
            required: ['shouldStore', 'summary', 'category', 'keywords', 'importance', 'status'],
          },
        },
      });
      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw) as ExtractedMemoryPayload;
      return parsed;
    } catch {
      return null;
    }
  }

  public async searchMemories(params: {
    query: string;
    category?: MemoryCategory;
    includeHistorical?: boolean;
    limit?: number;
    now?: number;
    skipEmbedding?: boolean;
  }): Promise<MemoryRecallPacket> {
    const now = params.now ?? Date.now();
    const limit = Math.max(1, Math.min(30, params.limit ?? 10));
    const cleanQuery = params.query.trim();

    if (!cleanQuery) {
      return {
        query: '',
        timeRangeLabel: null,
        exactMatches: [],
        summarizedMemories: [],
        found: false,
      };
    }

    const { entries, embeddings } = this.loadAllWithEmbeddings();
    const topicOnly = stripTemporalPhrases(cleanQuery) || cleanQuery;
    const queryEmbedding = params.skipEmbedding
      ? null
      : await this.generateEmbedding(topicOnly);

    const { temporal, results } = scoreMemoryResults(cleanQuery, entries, {
      now,
      queryEmbedding,
      memoryEmbeddings: embeddings,
      categoryFilter: params.category,
      includeHistorical: params.includeHistorical ?? true,
    });

    // Also search exact raw conversation_turns to strictly distinguish verbatim conversation history from synthesized summaries
    const exactMatches = this.searchExactTurns(cleanQuery, temporal, now, limit);

    const summarizedMemories = results.slice(0, limit);
    return {
      query: cleanQuery,
      timeRangeLabel: temporal.label,
      exactMatches,
      summarizedMemories,
      found: summarizedMemories.length > 0 || exactMatches.length > 0,
    };
  }

  private searchExactTurns(
    query: string,
    temporal: ReturnType<typeof parseTemporalReference>,
    now: number,
    limit: number,
  ): MemorySearchResult[] {
    const clauses: string[] = ["role = 'user'"];
    const params: Array<number | string> = [];
    if (temporal.startMs !== null) {
      clauses.push('created_at >= ?');
      params.push(temporal.startMs);
    }
    if (temporal.endMs !== null) {
      clauses.push('created_at <= ?');
      params.push(temporal.endMs);
    }

    const orderDir = temporal.sortOrder === 'oldest_first' ? 'ASC' : 'DESC';
    const sql = `SELECT * FROM conversation_turns WHERE ${clauses.join(' AND ')} ORDER BY created_at ${orderDir} LIMIT 300`;
    const rows = this.db.prepare(sql).all(...params) as unknown as TurnRow[];

    const topicText = stripTemporalPhrases(query);
    const topicTokens = tokenizeForMemory(topicText);
    const timeOnlyQuery = topicTokens.length === 0 && temporal.label !== null;

    const matches: MemorySearchResult[] = [];
    for (const row of rows) {
      const lexical =
        topicTokens.length > 0
          ? computeLexicalScore(topicTokens, row.content)
          : 0;
      if (!timeOnlyQuery && lexical < 0.25) continue;

      const replyRow = this.db
        .prepare(
          `SELECT content FROM conversation_turns
           WHERE conversation_id = ? AND role = 'ultron' AND created_at >= ?
           ORDER BY created_at ASC LIMIT 1`,
        )
        .get(row.conversation_id, row.created_at) as { content?: string } | undefined;

      matches.push({
        id: row.id,
        conversationId: row.conversation_id,
        userMessage: row.content,
        ultronResponse: replyRow?.content ?? '',
        summary: row.content,
        category: inferCategoryDeterministically(row.content),
        keywords: tokenizeForMemory(row.content).slice(0, 6),
        relatedProject: null,
        importance: 3,
        status: 'active',
        supersededById: null,
        relatedMemoryIds: [],
        sourceType: 'exact_turn',
        mentionCount: 1,
        hasEmbedding: false,
        createdAt: row.created_at,
        updatedAt: row.created_at,
        score: timeOnlyQuery ? 0.75 : Number(lexical.toFixed(3)),
        matchReason: temporal.label
          ? `Exact turn · ${temporal.label}`
          : 'Exact stored conversation quote',
      });
    }

    matches.sort((a, b) =>
      temporal.sortOrder === 'oldest_first'
        ? a.createdAt - b.createdAt
        : b.score - a.score || b.createdAt - a.createdAt,
    );
    return matches.slice(0, Math.min(limit, 5));
  }

  public buildSessionMemoryPrompt(limit = 16): string {
    const active = this.db
      .prepare(
        `SELECT * FROM memories
         WHERE status IN ('active', 'unfinished')
         ORDER BY
           CASE WHEN status = 'unfinished' THEN 0 ELSE 1 END,
           importance DESC,
           updated_at DESC
         LIMIT ?`,
      )
      .all(limit) as unknown as MemoryRow[];

    if (active.length === 0) {
      return 'Persistent Long-Term Memory Status: No long-term user memories are saved yet. If the user asks about past conversations, honestly say nothing has been saved yet—never invent past chats.';
    }

    const lines = active.map((row) => {
      const dateStr = new Date(row.created_at).toISOString().slice(0, 10);
      const tag = row.status === 'unfinished' ? '[UNFINISHED]' : `[${row.category}]`;
      const project = row.related_project ? ` (Project: ${row.related_project})` : '';
      return `- ${tag} (${dateStr})${project}: ${row.summary}`;
    });

    return `PERSISTENT LONG-TERM MEMORY (Loaded from SQLite — always real across restarts):
${lines.join('\n')}`;
  }

  public async createBackup(): Promise<MemoryBackupInfo> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `ultron_memory_backup_${stamp}.db`;
    const resolvedTarget = path.resolve(this.backupDir, filename);
    if (!resolvedTarget.startsWith(this.backupDir + path.sep)) {
      throw new Error('Invalid backup target path.');
    }

    await backup(this.db, resolvedTarget);
    const stat = fs.statSync(resolvedTarget);
    return {
      filename,
      sizeBytes: stat.size,
      createdAt: stat.mtimeMs,
    };
  }

  public listBackups(): MemoryBackupInfo[] {
    if (!fs.existsSync(this.backupDir)) return [];
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.db'))
      .map((filename) => {
        const fullPath = path.resolve(this.backupDir, filename);
        const stat = fs.statSync(fullPath);
        return {
          filename,
          sizeBytes: stat.size,
          createdAt: stat.mtimeMs,
        };
      });
    files.sort((a, b) => b.createdAt - a.createdAt);
    return files;
  }

  private loadAllWithEmbeddings(): {
    entries: MemoryEntry[];
    embeddings: Map<string, number[]>;
  } {
    const rows = this.db
      .prepare(`SELECT * FROM memories ORDER BY updated_at DESC`)
      .all() as unknown as MemoryRow[];
    const entries: MemoryEntry[] = [];
    const embeddings = new Map<string, number[]>();

    for (const row of rows) {
      const entry = this.rowToMemory(row);
      entries.push(entry);
      if (row.embedding_json) {
        try {
          const parsed = JSON.parse(row.embedding_json) as number[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            embeddings.set(entry.id, parsed);
          }
        } catch {
          // Ignore corrupted vector JSON gracefully
        }
      }
    }
    return { entries, embeddings };
  }

  private rowToMemory(row: MemoryRow): MemoryEntry {
    let keywords: string[] = [];
    let relatedIds: string[] = [];
    try {
      const k = JSON.parse(row.keywords_json);
      if (Array.isArray(k)) keywords = k.filter((x) => typeof x === 'string');
    } catch {
      keywords = [];
    }
    try {
      const r = JSON.parse(row.related_memory_ids_json);
      if (Array.isArray(r)) relatedIds = r.filter((x) => typeof x === 'string');
    } catch {
      relatedIds = [];
    }

    return {
      id: row.id,
      conversationId: row.conversation_id,
      userMessage: row.user_message,
      ultronResponse: row.ultron_response,
      summary: row.summary,
      category: normalizeMemoryCategory(row.category),
      keywords,
      relatedProject: row.related_project,
      importance: row.importance,
      status: normalizeMemoryStatus(row.status),
      supersededById: row.superseded_by_id,
      relatedMemoryIds: relatedIds,
      sourceType: (row.source_type as MemorySourceType) || 'synthesized_memory',
      mentionCount: row.mention_count,
      hasEmbedding: Boolean(row.embedding_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
