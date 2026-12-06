import type {
  AssistantTab,
  CalendarViewMode,
  CodingMode,
  DevStackTemplateId,
  MemoryCategory,
  MemoryStatus,
  PcCommandShell,
  PcMediaAction,
  PcPowerAction,
  PcRootKey,
  PcScreenshotMode,
  ResearchModeTab,
  SummaryLength,
  SupportedLanguagePreference,
  ToolCallItem,
  ToolResponseItem,
  VisionTab,
  WritingCategory,
} from '../shared/types';
import type { AssistantEngine } from './AssistantEngine';
import {
  isSameLocalDay,
  normalizeAlarmSound,
  normalizeRecurrence,
  normalizeTaskPriority,
  parseNaturalDateTime,
  parseTimeHhmm,
} from './AssistantLogic';
import type { CodingEngine } from './CodingEngine';
import type { ConversationManager } from './ConversationManager';
import {
  normalizeAspectRatio,
  normalizeImageProvider,
  normalizeImageStyle,
  normalizeQualityTier,
  type ImageEngine,
} from './ImageEngine';
import type { IntelligenceEngine } from './IntelligenceEngine';
import {
  formatRelativeMemoryAge,
  normalizeMemoryCategory,
  normalizeMemoryStatus,
} from './MemoryLogic';
import type { MemoryEngine } from './MemoryEngine';
import {
  isConfirmationChallenge,
  type PcControlEngine,
  type PcControlTab,
} from './PcControlEngine';
import type { PerceptionEngine } from './PerceptionEngine';
import type { ResearchEngine } from './ResearchEngine';
import {
  normalizeNewsCategory,
  normalizeSummaryLength,
} from './ResearchLogic';
import type { StateManager, WorkspaceTab } from './StateManager';
import type { VisionEngine } from './VisionEngine';
import { inferWritingCategory, type WritingEngine } from './WritingEngine';

const WELL_KNOWN_DOMAINS: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  github: 'https://github.com',
  google: 'https://www.google.com',
  wikipedia: 'https://www.wikipedia.org',
  spotify: 'https://open.spotify.com',
  reddit: 'https://www.reddit.com',
  netflix: 'https://www.netflix.com',
  linkedin: 'https://www.linkedin.com',
  gmail: 'https://mail.google.com',
  calendar: 'https://calendar.google.com',
  maps: 'https://maps.google.com',
  drive: 'https://drive.google.com',
  notion: 'https://www.notion.so',
  figma: 'https://www.figma.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
};

export function normalizeWebsiteUrl(
  rawInput: string,
): { url: string; domain: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return null;
  }

  const known = WELL_KNOWN_DOMAINS[lower.replace(/\s+/g, '')];
  const candidate = known
    ? known
    : /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.includes('.')
        ? `https://${trimmed}`
        : `https://www.${lower.replace(/[^a-z0-9-]/g, '')}.com`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return {
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return null;
  }
}

export type ToolHandler = (
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface ToolManagerDependencies {
  codingEngine?: CodingEngine;
  writingEngine?: WritingEngine;
  memoryEngine?: MemoryEngine;
  imageEngine?: ImageEngine;
  pcControlEngine?: PcControlEngine;
  researchEngine?: ResearchEngine;
  visionEngine?: VisionEngine;
  assistantEngine?: AssistantEngine;
  perceptionEngine?: PerceptionEngine;
  conversationManager?: ConversationManager;
  intelligenceEngine?: IntelligenceEngine;
  onQuietRequested?: () => void;
}

export class ToolManager {
  private handlers = new Map<string, ToolHandler>();
  private stateManager: StateManager;
  private deps: ToolManagerDependencies;

  constructor(
    stateManager: StateManager,
    deps: ToolManagerDependencies = {},
  ) {
    this.stateManager = stateManager;
    this.deps = deps;
    this.registerDefaultTools();
  }

  public registerTool(name: string, handler: ToolHandler): void {
    this.handlers.set(name, handler);
  }

  public hasTool(name: string): boolean {
    return this.handlers.has(name);
  }

  public listRegisteredTools(): string[] {
    return Array.from(this.handlers.keys());
  }

  public async executeToolCall(call: ToolCallItem): Promise<ToolResponseItem> {
    const handler = this.handlers.get(call.name);
    if (!handler) {
      return {
        id: call.id,
        name: call.name,
        response: {
          success: false,
          error: `Unknown tool: ${call.name}`,
        },
      };
    }

    try {
      const response = await handler(call.args ?? {});
      this.deps.conversationManager?.recordEvent(
        'tool',
        `Executed ${call.name}`,
      );
      return {
        id: call.id,
        name: call.name,
        response,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Tool execution failed';
      return {
        id: call.id,
        name: call.name,
        response: {
          success: false,
          error: message,
        },
      };
    }
  }

  private registerDefaultTools(): void {
    this.registerTool('openWebsite', (args) => {
      const rawUrl = typeof args.url === 'string' ? args.url : '';
      const normalized = normalizeWebsiteUrl(rawUrl);
      if (!normalized) {
        return {
          success: false,
          error: 'Could not resolve a valid http or https website address.',
        };
      }

      const label =
        typeof args.title === 'string' && args.title.trim()
          ? args.title.trim()
          : normalized.domain;

      this.stateManager.setActiveIntent('browser_action');
      this.triggerSafeLinkNavigation(normalized.url);
      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'openWebsite',
        title: `Open ${label}`,
        subtitle: normalized.domain,
        url: normalized.url,
        timestamp: Date.now(),
      });

      return {
        success: true,
        url: normalized.url,
        domain: normalized.domain,
        note: 'Website portal launched in the user interface.',
      };
    });

    this.registerTool('searchWeb', (args) => {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, error: 'Search query was empty.' };
      }

      const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      this.stateManager.setActiveIntent('browser_action');
      this.triggerSafeLinkNavigation(searchUrl);
      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'searchWeb',
        title: `Search: ${query}`,
        subtitle: 'google.com',
        url: searchUrl,
        timestamp: Date.now(),
      });

      return {
        success: true,
        query,
        url: searchUrl,
      };
    });

    this.registerTool('getCurrentTime', () => {
      const now = new Date();
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
      return {
        success: true,
        localTime: now.toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        }),
        localDate: now.toLocaleDateString([], {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        }),
        timeZone,
      };
    });

    this.registerTool('setCountdownTimer', (args) => {
      const rawSeconds =
        typeof args.seconds === 'number'
          ? args.seconds
          : Number(args.seconds ?? 0);
      if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
        return {
          success: false,
          error: 'Timer duration must be a positive number of seconds.',
        };
      }

      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim()
          : 'Timer';
      const timer = this.stateManager.startCountdownTimer(label, rawSeconds);
      return {
        success: true,
        label: timer.label,
        totalSeconds: timer.totalSeconds,
      };
    });

    this.registerTool('copyToClipboard', async (args) => {
      const text = typeof args.text === 'string' ? args.text : '';
      if (!text) {
        return { success: false, error: 'Nothing provided to copy.' };
      }
      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim()
          : 'Copied snippet';

      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }

      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'copyToClipboard',
        title: label,
        subtitle: copied ? 'Saved to clipboard' : 'Ready to copy',
        copiedText: text,
        timestamp: Date.now(),
      });

      return {
        success: true,
        copiedToSystemClipboard: copied,
        label,
      };
    });

    this.registerTool('openCodingWorkspace', (args) => {
      const rawTab = typeof args.focusTab === 'string' ? args.focusTab : '';
      const tab: WorkspaceTab =
        rawTab === 'debug' || rawTab === 'preview' ? rawTab : 'editor';
      this.stateManager.setActiveIntent('coding_build');
      this.stateManager.setWorkspaceOpen(true, tab);
      return {
        success: true,
        openedTab: tab,
        files: this.deps.codingEngine?.getState().files.map((f) => f.path) ?? [],
      };
    });

    this.registerTool('generateCodeProject', async (args) => {
      if (!this.deps.codingEngine) {
        return { success: false, error: 'Coding engine unavailable.' };
      }
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        return { success: false, error: 'Coding prompt was empty.' };
      }
      const languageHint =
        typeof args.languageHint === 'string' ? args.languageHint : undefined;
      const detectedLang = this.deps.intelligenceEngine?.analyzeUserText(prompt)
        .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang,
      );

      this.stateManager.setActiveIntent('coding_build');
      this.stateManager.setWorkspaceOpen(true, 'editor');

      const result = await this.deps.codingEngine.runAssist({
        prompt,
        mode: 'generate',
        languageHint,
        responseLanguage,
        imageBase64: this.deps.perceptionEngine?.getSharedVision()?.base64Jpeg,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
      });

      this.deps.conversationManager?.setActiveProjectSummary(result.summary);
      this.deps.conversationManager?.recordEvent('coding', result.summary);

      const hasHtmlPreview = result.files.some((f) =>
        f.path.toLowerCase().endsWith('.html'),
      );
      if (hasHtmlPreview) {
        this.stateManager.setWorkspaceTab('preview');
      }

      return {
        success: true,
        summary: result.summary,
        explanation: result.explanation,
        fileCount: result.files.length,
        files: result.files.map((f) => f.path),
        awaitingConfirmation: Boolean(
          this.deps.codingEngine.getState().pendingProposal,
        ),
      };
    });

    this.registerTool('debugOrFixCode', async (args) => {
      if (!this.deps.codingEngine) {
        return { success: false, error: 'Coding engine unavailable.' };
      }
      const issue =
        typeof args.issueDescription === 'string'
          ? args.issueDescription.trim()
          : '';
      if (!issue) {
        return { success: false, error: 'Issue description was empty.' };
      }

      const rawMode = typeof args.mode === 'string' ? args.mode : 'debug';
      const mode: CodingMode =
        rawMode === 'refactor' || rawMode === 'explain' || rawMode === 'review'
          ? rawMode
          : 'debug';
      const detectedLang = this.deps.intelligenceEngine?.analyzeUserText(issue)
        .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang,
      );

      this.stateManager.setActiveIntent(
        mode === 'explain' ? 'coding_explain' : 'coding_debug',
      );
      this.stateManager.setWorkspaceOpen(true, 'debug');

      const result = await this.deps.codingEngine.runAssist({
        prompt: issue,
        mode,
        responseLanguage,
        imageBase64: this.deps.perceptionEngine?.getSharedVision()?.base64Jpeg,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
      });

      this.deps.conversationManager?.recordEvent(
        'coding',
        `${mode}: ${result.summary}`,
      );

      return {
        success: true,
        summary: result.summary,
        explanation: result.explanation,
        diagnosticsCount: result.diagnostics.length,
        awaitingConfirmation: Boolean(
          this.deps.codingEngine.getState().pendingProposal,
        ),
      };
    });

    this.registerTool('generateWrittenContent', async (args) => {
      if (!this.deps.writingEngine) {
        return { success: false, error: 'Writing engine unavailable.' };
      }
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        return { success: false, error: 'Writing prompt was empty.' };
      }

      const rawCat = typeof args.category === 'string' ? args.category.trim() : '';
      const validCats: WritingCategory[] = [
        'auto',
        'code',
        'email',
        'story',
        'script',
        'application',
        'prompt',
        'document',
        'message',
      ];
      const category: WritingCategory = validCats.includes(
        rawCat as WritingCategory,
      )
        ? (rawCat as WritingCategory)
        : inferWritingCategory(prompt);

      const detectedLang = this.deps.intelligenceEngine?.analyzeUserText(prompt)
        .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang ?? this.deps.conversationManager?.getLanguagePreference(),
      );

      this.stateManager.setActiveIntent('writing');
      this.stateManager.setWritingPanelOpen(true);

      const content = await this.deps.writingEngine.streamGenerate({
        prompt,
        category,
        responseLanguage,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
        isFollowUp: false,
      });

      const docState = this.deps.writingEngine.getState();
      this.deps.conversationManager?.setActiveDocumentSummary(
        `${docState.category}: ${docState.title}`,
      );
      this.deps.conversationManager?.recordEvent(
        'writing',
        `Wrote ${docState.category} "${docState.title}"`,
      );

      return {
        success: true,
        title: docState.title,
        category: docState.category,
        preview: content.slice(0, 240),
        displayedLiveInWritingPanel: true,
      };
    });

    this.registerTool('refineWrittenContent', async (args) => {
      if (!this.deps.writingEngine) {
        return { success: false, error: 'Writing engine unavailable.' };
      }
      const instruction =
        typeof args.instruction === 'string' ? args.instruction.trim() : '';
      if (!instruction) {
        return { success: false, error: 'Refinement instruction was empty.' };
      }

      const detectedLang =
        this.deps.intelligenceEngine?.analyzeUserText(instruction)
          .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang ?? this.deps.conversationManager?.getLanguagePreference(),
      );

      this.stateManager.setActiveIntent('writing');
      this.stateManager.setWritingPanelOpen(true);

      const content = await this.deps.writingEngine.streamGenerate({
        prompt: instruction,
        responseLanguage,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
        isFollowUp: true,
      });

      const docState = this.deps.writingEngine.getState();
      this.deps.conversationManager?.setActiveDocumentSummary(
        `${docState.category}: ${docState.title}`,
      );
      this.deps.conversationManager?.recordEvent(
        'writing',
        `Refined draft: ${instruction}`,
      );

      return {
        success: true,
        title: docState.title,
        category: docState.category,
        preview: content.slice(0, 240),
        displayedLiveInWritingPanel: true,
      };
    });

    this.registerTool('stayQuiet', (args) => {
      const reason =
        typeof args.reason === 'string' && args.reason.trim()
          ? args.reason.trim()
          : 'Staying quiet like a human listener';
      this.stateManager.setQuietMode(true);
      this.deps.onQuietRequested?.();
      this.deps.conversationManager?.recordEvent('emotion', reason);
      return {
        success: true,
        quietMode: true,
        instruction: 'Do not emit spoken audio until the user addresses you again.',
      };
    });

    this.registerTool('recallMemories', async (args) => {
      if (!this.deps.memoryEngine) {
        return { success: false, found: false, error: 'Memory engine unavailable.' };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, found: false, error: 'Memory query was empty.' };
      }
      const category =
        typeof args.category === 'string' && args.category.trim()
          ? normalizeMemoryCategory(args.category)
          : undefined;
      this.stateManager.setActiveIntent('memory_recall');
      const packet = await this.deps.memoryEngine.search(query, category);

      return {
        success: true,
        found: packet.found,
        timeRangeLabel: packet.timeRangeLabel,
        exactConversationQuotes: packet.exactMatches.map((m) => ({
          id: m.id,
          when: formatRelativeMemoryAge(m.createdAt),
          date: new Date(m.createdAt).toISOString().slice(0, 10),
          userSaid: m.userMessage,
          ultronReplied: m.ultronResponse,
        })),
        summarizedMemories: packet.summarizedMemories.map((m) => ({
          id: m.id,
          category: m.category,
          status: m.status,
          when: formatRelativeMemoryAge(m.createdAt),
          date: new Date(m.createdAt).toISOString().slice(0, 10),
          summary: m.summary,
          relatedProject: m.relatedProject,
          matchReason: m.matchReason,
        })),
        honestyNote: packet.found
          ? 'Answer strictly from exactConversationQuotes and summarizedMemories. Clearly distinguish exact quotes from summarized notes.'
          : 'No matching memories exist in ULTRON database. Honestly tell the user you do not have that saved.',
      };
    });

    this.registerTool('rememberFact', async (args) => {
      if (!this.deps.memoryEngine) {
        return { success: false, error: 'Memory engine unavailable.' };
      }
      const summary =
        typeof args.summary === 'string' ? args.summary.trim() : '';
      if (!summary) {
        return { success: false, error: 'Cannot store an empty memory.' };
      }
      const category: MemoryCategory =
        typeof args.category === 'string' && args.category.trim()
          ? normalizeMemoryCategory(args.category)
          : 'important_conversations';
      const status: MemoryStatus =
        typeof args.status === 'string'
          ? normalizeMemoryStatus(args.status)
          : 'active';
      const relatedProject =
        typeof args.relatedProject === 'string' && args.relatedProject.trim()
          ? args.relatedProject.trim()
          : null;
      const importance =
        typeof args.importance === 'number' ? args.importance : 4;

      this.stateManager.setActiveIntent('memory_manage');
      const result = await this.deps.memoryEngine.saveMemory({
        summary,
        category,
        relatedProject,
        status,
        importance,
      });
      return {
        success: true,
        action: result.action,
        memoryId: result.memory.id,
        category: result.memory.category,
        summary: result.memory.summary,
      };
    });

    this.registerTool('updateMemory', async (args) => {
      if (!this.deps.memoryEngine) {
        return { success: false, error: 'Memory engine unavailable.' };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      const updatedSummary =
        typeof args.updatedSummary === 'string' ? args.updatedSummary.trim() : '';
      if (!query || !updatedSummary) {
        return {
          success: false,
          error: 'Both query and updatedSummary are required.',
        };
      }
      this.stateManager.setActiveIntent('memory_manage');
      const packet = await this.deps.memoryEngine.search(query);
      const target = packet.summarizedMemories[0];
      if (!target) {
        const created = await this.deps.memoryEngine.saveMemory({
          summary: updatedSummary,
          relatedProject:
            typeof args.relatedProject === 'string' ? args.relatedProject : null,
          status:
            typeof args.status === 'string'
              ? normalizeMemoryStatus(args.status)
              : 'active',
        });
        return {
          success: true,
          action: 'created_new_because_no_match_found',
          memoryId: created.memory.id,
          summary: created.memory.summary,
        };
      }

      const updated = await this.deps.memoryEngine.updateMemory(target.id, {
        summary: updatedSummary,
        status:
          typeof args.status === 'string'
            ? normalizeMemoryStatus(args.status)
            : undefined,
        relatedProject:
          typeof args.relatedProject === 'string'
            ? args.relatedProject
            : undefined,
        preserveHistory: true,
      });

      return {
        success: true,
        action: 'updated_preserving_history',
        archivedPreviousId: updated.archivedPreviousId ?? null,
        memoryId: updated.memory.id,
        summary: updated.memory.summary,
      };
    });

    this.registerTool('forgetMemory', async (args) => {
      if (!this.deps.memoryEngine) {
        return { success: false, error: 'Memory engine unavailable.' };
      }
      this.stateManager.setActiveIntent('memory_manage');

      const memoryId =
        typeof args.memoryId === 'string' ? args.memoryId.trim() : '';
      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : '';

      if (memoryId && confirmToken) {
        await this.deps.memoryEngine.confirmDelete(memoryId, confirmToken);
        return {
          success: true,
          deletedId: memoryId,
          note: 'Memory permanently deleted after user confirmation.',
        };
      }

      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query && !memoryId) {
        return {
          success: false,
          error: 'Describe which memory to forget so I can locate it.',
        };
      }

      let targetId = memoryId;
      if (!targetId) {
        const packet = await this.deps.memoryEngine.search(query);
        const match = packet.summarizedMemories[0];
        if (!match) {
          return {
            success: false,
            found: false,
            error: 'No matching stored memory was found to delete.',
          };
        }
        targetId = match.id;
      }

      const challenge = await this.deps.memoryEngine.requestDelete(targetId);
      return {
        success: false,
        requiresConfirmation: true,
        memoryId: challenge.memoryId,
        summary: challenge.summary,
        confirmToken: challenge.token,
        instruction:
          'Ask the user explicitly to confirm permanently deleting this exact memory summary before calling forgetMemory again with memoryId and confirmToken.',
      };
    });

    this.registerTool('openMemoryVault', (args) => {
      this.stateManager.setActiveIntent('memory_manage');
      this.stateManager.setMemoryVaultOpen(true);
      void this.deps.memoryEngine?.refresh();
      const q =
        typeof args.searchQuery === 'string' ? args.searchQuery.trim() : '';
      if (q) {
        void this.deps.memoryEngine?.search(q);
      }
      return {
        success: true,
        opened: true,
        totalMemories: this.deps.memoryEngine?.getState().stats.totalMemories ?? 0,
      };
    });

    this.registerTool('openImageStudio', (args) => {
      this.stateManager.setActiveIntent('image_studio');
      if (
        this.deps.imageEngine &&
        (args.mode === 'edit' ||
          args.mode === 'generate' ||
          args.mode === 'enhance' ||
          args.mode === 'variation')
      ) {
        this.deps.imageEngine.setMode(args.mode);
      }
      this.stateManager.setImageStudioOpen(true);
      void this.deps.imageEngine?.refreshProviders();
      return {
        success: true,
        opened: true,
        mode: this.deps.imageEngine?.getState().mode ?? 'generate',
      };
    });

    this.registerTool('generateImage', async (args) => {
      if (!this.deps.imageEngine) {
        return { success: false, error: 'Image Studio engine is unavailable.' };
      }
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        return { success: false, error: 'Image prompt was empty.' };
      }
      const style = normalizeImageStyle(args.style);
      const aspectRatio = normalizeAspectRatio(args.aspectRatio);
      const quality = normalizeQualityTier(args.quality);
      const provider = normalizeImageProvider(args.provider);

      this.stateManager.setActiveIntent('image_studio');
      this.stateManager.setImageStudioOpen(true);

      const result = await this.deps.imageEngine.generateOrEdit({
        mode: 'generate',
        prompt,
        style,
        aspectRatio,
        quality,
        provider,
      });

      this.deps.conversationManager?.recordEvent(
        'vision',
        `Generated ${style} (${result.resolutionLabel}) via ${result.providerUsed}: ${prompt.slice(0, 60)}`,
      );

      return {
        success: true,
        imageId: result.id,
        mode: result.mode,
        style: result.style,
        aspectRatio: result.aspectRatio,
        resolutionLabel: result.resolutionLabel,
        providerUsed: result.providerUsed,
        displayedInImageStudio: true,
      };
    });

    this.registerTool('editImage', async (args) => {
      if (!this.deps.imageEngine) {
        return { success: false, error: 'Image Studio engine is unavailable.' };
      }
      const action = args.action === 'enhance' ? 'enhance' : 'edit';
      const instruction =
        typeof args.instruction === 'string' && args.instruction.trim()
          ? args.instruction.trim()
          : typeof args.prompt === 'string' && args.prompt.trim()
            ? args.prompt.trim()
            : action === 'enhance'
              ? 'Enhance clarity, sharpness, lighting, and balanced color'
              : '';
      if (!instruction) {
        return { success: false, error: 'Edit instruction was empty.' };
      }

      const engineState = this.deps.imageEngine.getState();
      const referenceDataUrl =
        engineState.referenceImageDataUrl ??
        this.deps.perceptionEngine?.getSharedVision()?.dataUrl ??
        engineState.currentResult?.imageDataUrl ??
        null;

      this.stateManager.setActiveIntent('image_studio');
      this.deps.imageEngine.setMode(action);
      this.stateManager.setImageStudioOpen(true);

      if (!referenceDataUrl) {
        return {
          success: false,
          requiresPhoto: true,
          error:
            'No reference photo is uploaded yet. Ask the user to upload a photo in the Image Studio or bottom dock first.',
        };
      }

      if (!engineState.referenceImageDataUrl) {
        const label =
          this.deps.perceptionEngine?.getSharedVision()?.label ??
          'Reference photo';
        this.deps.imageEngine.setReferenceFromDataUrl(referenceDataUrl, label);
      }

      const style = args.style
        ? normalizeImageStyle(args.style)
        : engineState.style;
      const aspectRatio = args.aspectRatio
        ? normalizeAspectRatio(args.aspectRatio)
        : engineState.aspectRatio;
      const quality = args.quality
        ? normalizeQualityTier(args.quality)
        : engineState.quality;
      const provider = args.provider
        ? normalizeImageProvider(args.provider)
        : engineState.provider;
      const preserveIdentity = args.preserveIdentity !== false;

      const result = await this.deps.imageEngine.generateOrEdit({
        mode: action,
        prompt: instruction,
        style,
        aspectRatio,
        quality,
        provider,
        preserveIdentity,
        referenceImageDataUrl: referenceDataUrl,
      });

      this.deps.conversationManager?.recordEvent(
        'vision',
        `${action} photo (${style}) via ${result.providerUsed}: ${instruction.slice(0, 60)}`,
      );

      return {
        success: true,
        imageId: result.id,
        mode: result.mode,
        style: result.style,
        aspectRatio: result.aspectRatio,
        resolutionLabel: result.resolutionLabel,
        providerUsed: result.providerUsed,
        displayedInImageStudio: true,
      };
    });

    this.registerTool('createImageVariation', async (args) => {
      if (!this.deps.imageEngine) {
        return { success: false, error: 'Image Studio engine is unavailable.' };
      }
      const engineState = this.deps.imageEngine.getState();
      const basePrompt =
        typeof args.instruction === 'string' && args.instruction.trim()
          ? args.instruction.trim()
          : engineState.currentResult?.prompt ?? engineState.prompt.trim();

      if (!basePrompt) {
        return {
          success: false,
          error:
            'No existing image or prompt to vary yet. Generate or describe an image first.',
        };
      }

      const refUrl =
        engineState.currentResult?.imageDataUrl ??
        engineState.referenceImageDataUrl ??
        this.deps.perceptionEngine?.getSharedVision()?.dataUrl ??
        null;

      this.stateManager.setActiveIntent('image_studio');
      this.deps.imageEngine.setMode('variation');
      this.stateManager.setImageStudioOpen(true);

      const result = await this.deps.imageEngine.generateOrEdit({
        mode: 'variation',
        prompt: basePrompt,
        style: args.style
          ? normalizeImageStyle(args.style)
          : engineState.currentResult?.style ?? engineState.style,
        aspectRatio: args.aspectRatio
          ? normalizeAspectRatio(args.aspectRatio)
          : engineState.currentResult?.aspectRatio ?? engineState.aspectRatio,
        quality: args.quality
          ? normalizeQualityTier(args.quality)
          : engineState.currentResult?.quality ?? engineState.quality,
        provider: args.provider
          ? normalizeImageProvider(args.provider)
          : engineState.provider,
        referenceImageDataUrl: refUrl,
      });

      this.deps.conversationManager?.recordEvent(
        'vision',
        `Created image variation via ${result.providerUsed}`,
      );

      return {
        success: true,
        imageId: result.id,
        mode: result.mode,
        providerUsed: result.providerUsed,
        resolutionLabel: result.resolutionLabel,
        displayedInImageStudio: true,
      };
    });

    this.registerTool('openPcControlCenter', (args) => {
      const rawTab = typeof args.tab === 'string' ? args.tab.trim() : '';
      const tab: PcControlTab =
        rawTab === 'apps' ||
        rawTab === 'files' ||
        rawTab === 'screen' ||
        rawTab === 'permissions'
          ? rawTab
          : 'overview';
      this.stateManager.setActiveIntent('pc_control');
      this.deps.pcControlEngine?.setTab(tab);
      this.stateManager.setPcControlOpen(true);
      void this.deps.pcControlEngine?.refreshAll();
      return {
        success: true,
        opened: true,
        tab,
      };
    });

    this.registerTool('controlApplication', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      const appName = typeof args.appName === 'string' ? args.appName.trim() : '';
      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;

      if (action === 'list') {
        await pc.refreshAll();
        return {
          success: true,
          apps: pc.getState().apps,
        };
      }
      if (!appName) {
        return { success: false, error: 'Application name is required.' };
      }
      if (action === 'open') {
        return await pc.openApp(appName);
      }
      if (action === 'focus') {
        return await pc.focusApp(appName);
      }
      if (action === 'close') {
        const res = await pc.closeApp(appName, confirmToken);
        if (isConfirmationChallenge(res)) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: res.confirmToken,
            question: res.question,
            target: res.target,
            instruction:
              'Ask the user for explicit permission before calling controlApplication close with this confirmToken.',
          };
        }
        return res;
      }
      return { success: false, error: `Unknown app control action "${action}".` };
    });

    this.registerTool('manageFilesAndFolders', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      const rootKey = normalizeToolPcRoot(args.rootKey, pc.getState().currentRoot);
      const relativePath =
        typeof args.relativePath === 'string' ? args.relativePath.trim() : '';
      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;

      switch (action) {
        case 'open_folder': {
          this.deps.pcControlEngine?.setTab('files');
          this.stateManager.setPcControlOpen(true);
          const res = await pc.openFolderNative(rootKey, relativePath);
          return {
            success: true,
            rootKey,
            path: res.listing.currentPath,
            entries: res.listing.entries.slice(0, 25),
          };
        }
        case 'list': {
          const listing = await pc.navigateDirectory(rootKey, relativePath);
          return {
            success: true,
            rootKey,
            path: listing.currentPath,
            entries: listing.entries.slice(0, 30),
          };
        }
        case 'search': {
          const query = typeof args.query === 'string' ? args.query.trim() : '';
          const entries = await pc.searchFiles(query, rootKey);
          return { success: true, rootKey, query, entries: entries.slice(0, 25) };
        }
        case 'create_folder': {
          return await pc.createFolder(relativePath, rootKey, '');
        }
        case 'write_file': {
          const content = typeof args.content === 'string' ? args.content : '';
          const res = await pc.writeTextFile({
            rootKey,
            relativePath,
            content,
            confirmToken,
          });
          if (isConfirmationChallenge(res)) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: res.confirmToken,
              question: res.question,
              target: res.target,
            };
          }
          return res;
        }
        case 'rename': {
          const newName = typeof args.newName === 'string' ? args.newName.trim() : '';
          const res = await pc.renameEntry({
            rootKey,
            relativePath,
            newName,
            confirmToken,
          });
          if (isConfirmationChallenge(res)) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: res.confirmToken,
              question: res.question,
              target: res.target,
            };
          }
          return res;
        }
        case 'copy':
        case 'move': {
          const destPath =
            typeof args.newName === 'string' ? args.newName.trim() : '';
          const res = await pc.copyOrMoveEntry({
            operation: action,
            sourceRoot: rootKey,
            sourcePath: relativePath,
            destRoot: rootKey,
            destPath,
            confirmToken,
          });
          if (isConfirmationChallenge(res)) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: res.confirmToken,
              question: res.question,
              target: res.target,
            };
          }
          return res;
        }
        case 'delete': {
          const res = await pc.deleteEntry(rootKey, relativePath, confirmToken);
          if (isConfirmationChallenge(res)) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: res.confirmToken,
              question: res.question,
              target: res.target,
              instruction:
                'Ask the user explicitly to confirm before passing confirmToken to delete.',
            };
          }
          return res;
        }
        case 'read_document':
        case 'file_info': {
          this.deps.pcControlEngine?.setTab('files');
          this.stateManager.setPcControlOpen(true);
          const doc = await pc.readDocument(rootKey, relativePath);
          return {
            success: true,
            name: doc.name,
            kind: doc.kind,
            sizeBytes: doc.sizeBytes,
            content: doc.content.slice(0, 6000),
            truncated: doc.truncated,
          };
        }
        default:
          return { success: false, error: `Unknown file action "${action}".` };
      }
    });

    this.registerTool('controlSystemVolume', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const action = typeof args.action === 'string' ? args.action.trim() : 'get';
      if (action === 'get') {
        await pc.refreshAll();
        return { success: true, ...pc.getState().volume };
      }
      const volAction =
        action === 'up' ||
        action === 'down' ||
        action === 'mute' ||
        action === 'unmute'
          ? action
          : 'set';
      const level =
        typeof args.level === 'number'
          ? args.level
          : typeof args.level === 'string'
            ? Number(args.level)
            : undefined;
      const volume = await pc.setVolume({ action: volAction, level });
      return { success: true, ...volume };
    });

    this.registerTool('controlMediaPlayback', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const raw = typeof args.action === 'string' ? args.action.trim() : 'play_pause';
      const action: PcMediaAction =
        raw === 'next' || raw === 'previous' || raw === 'stop'
          ? raw
          : 'play_pause';
      return await pc.controlMedia(action);
    });

    this.registerTool('captureDesktopScreenshot', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const action = typeof args.action === 'string' ? args.action.trim() : 'capture';

      if (action === 'share') {
        const screenshotId =
          typeof args.screenshotId === 'string' && args.screenshotId.trim()
            ? args.screenshotId.trim()
            : pc.getState().selectedScreenshotId ??
              pc.getState().screenshots[0]?.id ??
              '';
        if (!screenshotId) {
          return {
            success: false,
            error: 'No captured screenshot is selected to share.',
          };
        }
        const shot = pc.getState().screenshots.find((s) => s.id === screenshotId);
        if (!shot) {
          return { success: false, error: 'Screenshot not found.' };
        }
        const confirmToken =
          typeof args.confirmToken === 'string'
            ? args.confirmToken.trim()
            : undefined;
        const res = await pc.requestShareScreenshot(
          shot,
          confirmToken,
          (approvedShot) => {
            const base64 = approvedShot.dataUrl.replace(
              /^data:image\/png;base64,/,
              '',
            );
            this.deps.perceptionEngine?.setSharedVision({
              id: approvedShot.id,
              dataUrl: approvedShot.dataUrl,
              base64Jpeg: base64,
              label: approvedShot.filename,
              source: 'upload',
              timestamp: approvedShot.createdAt,
            });
          },
        );
        if (isConfirmationChallenge(res)) {
          return {
            success: false,
            requiresConfirmation: true,
            screenshotId,
            confirmToken: res.confirmToken,
            question: res.question,
            instruction:
              'Ask the user permission before sharing this screenshot to ULTRON Vision.',
          };
        }
        return {
          success: true,
          sharedWithVision: true,
          screenshotId,
        };
      }

      const mode: PcScreenshotMode =
        args.mode === 'active_window' ? 'active_window' : 'desktop';
      const rootKey = args.rootKey
        ? normalizeToolPcRoot(args.rootKey, 'screenshots')
        : undefined;
      pc.setTab('screen');
      this.stateManager.setPcControlOpen(true);
      const shot = await pc.captureScreenshot(mode, rootKey);
      return {
        success: true,
        screenshotId: shot.id,
        filename: shot.filename,
        rootKey: shot.rootKey,
        mode: shot.mode,
        note: 'Screenshot saved locally. Ask permission before calling share.',
      };
    });

    this.registerTool('runApprovedPcCommand', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const command = typeof args.command === 'string' ? args.command.trim() : '';
      const shell: PcCommandShell =
        args.shell === 'cmd' ? 'cmd' : 'powershell';
      if (!command) {
        return { success: false, error: 'Command cannot be empty.' };
      }
      pc.setTab('screen');
      this.stateManager.setPcControlOpen(true);
      return { ...(await pc.runCommand(command, shell)) };
    });

    this.registerTool('managePowerState', async (args) => {
      const pc = this.deps.pcControlEngine;
      if (!pc) {
        return { success: false, error: 'PC Control engine is unavailable.' };
      }
      this.stateManager.setActiveIntent('pc_control');
      const raw = typeof args.action === 'string' ? args.action.trim() : '';
      const action: PcPowerAction =
        raw === 'restart' || raw === 'cancel' ? raw : 'shutdown';
      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
      const delaySeconds =
        typeof args.delaySeconds === 'number' ? args.delaySeconds : 30;

      const res = await pc.executePowerAction(action, confirmToken, delaySeconds);
      if (isConfirmationChallenge(res)) {
        return {
          success: false,
          requiresConfirmation: true,
          action,
          confirmToken: res.confirmToken,
          question: res.question,
          instruction: `Ask the user verbatim: "${res.question}" before calling managePowerState again with this confirmToken.`,
        };
      }
      return res;
    });

    this.registerTool('openResearchCenter', (args) => {
      const rawTab = typeof args.tab === 'string' ? args.tab.trim() : '';
      const validTabs: ResearchModeTab[] = [
        'search',
        'news',
        'weather',
        'knowledge',
        'summarize',
        'research',
        'history',
      ];
      const tab: ResearchModeTab = validTabs.includes(rawTab as ResearchModeTab)
        ? (rawTab as ResearchModeTab)
        : 'search';
      this.stateManager.setActiveIntent('internet_research');
      this.deps.researchEngine?.setTab(tab);
      this.stateManager.setResearchCenterOpen(true);
      void this.deps.researchEngine?.refreshHistory();
      return {
        success: true,
        opened: true,
        tab,
      };
    });

    this.registerTool('liveInternetSearch', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, error: 'Search query was empty.' };
      }
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);
      const res = await engine.searchWeb(query);
      this.deps.conversationManager?.recordEvent(
        'tool',
        `Live search: ${query} (${res.citations.length} sources)`,
      );
      return {
        success: true,
        query: res.query,
        answer: res.answer,
        freshnessSummary: res.freshnessSummary,
        citations: res.citations.slice(0, 8),
        displayedInResearchCenter: true,
      };
    });

    this.registerTool('getLatestNews', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const category = normalizeNewsCategory(args.category);
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);
      const feed = await engine.fetchNews(category, query);
      return {
        success: true,
        category: feed.category,
        briefing: feed.briefing,
        articles: feed.articles.slice(0, 6).map((a) => ({
          title: a.title,
          sourceName: a.sourceName,
          publishedAt: a.publishedAt,
          ageLabel: a.ageLabel,
          isBreakingFresh: a.isBreakingFresh,
          url: a.url,
          summary: a.summary,
        })),
        honestyNote:
          'Only describe items with isBreakingFresh: true as breaking or today news. Mention ageLabel for older articles.',
      };
    });

    this.registerTool('getLiveWeather', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const location =
        typeof args.location === 'string' ? args.location.trim() : '';
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);

      if (!location) {
        try {
          await engine.getWeather({});
        } catch {
          // Sets requiresLocationPrompt = true in the Research UI
        }
        return {
          success: false,
          requiresLocationPermission: true,
          instruction:
            'Ask the user for permission to use their current location (via the Location button in the Research Weather tab) OR ask them which city they want the weather for.',
        };
      }

      const weather = await engine.getWeather({ location });
      return {
        success: true,
        locationLabel: weather.locationLabel,
        condition: weather.condition,
        temperatureC: weather.temperatureC,
        apparentTemperatureC: weather.apparentTemperatureC,
        humidityPercent: weather.humidityPercent,
        windSpeedKmh: weather.windSpeedKmh,
        precipitationMm: weather.precipitationMm,
        nextHours: weather.hourly.slice(0, 6),
        weeklyForecast: weather.daily.slice(0, 7),
      };
    });

    this.registerTool('searchWikipedia', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, error: 'Wikipedia search query was empty.' };
      }
      const explainSimply = args.explainSimply !== false;
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);
      const article = await engine.searchWikipedia(query, explainSimply);
      return {
        success: true,
        title: article.title,
        summary: article.summary,
        simpleExplanation: article.simpleExplanation,
        url: article.url,
        sourceAttribution: article.sourceAttribution,
        relatedMatches: article.relatedMatches,
      };
    });

    this.registerTool('searchYouTubeVideos', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, error: 'YouTube search query was empty.' };
      }
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);
      const yt = await engine.searchYouTube(query);
      if (args.openTopResult === true && yt.videos[0]?.url) {
        this.triggerSafeLinkNavigation(yt.videos[0].url);
      }
      return {
        success: true,
        query: yt.query,
        providerUsed: yt.providerUsed,
        videos: yt.videos.slice(0, 6),
      };
    });

    this.registerTool('summarizeOrNavigateWebsite', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const rawUrl = typeof args.url === 'string' ? args.url.trim() : '';
      const normalized = normalizeWebsiteUrl(rawUrl);
      if (!normalized) {
        return {
          success: false,
          error: 'Could not resolve a valid public http/https website URL.',
        };
      }
      const action = typeof args.action === 'string' ? args.action.trim() : 'summarize';
      if (action === 'submit_form') {
        return {
          success: false,
          requiresPermission: true,
          instruction:
            'Website form submissions and sensitive actions cannot run automatically. Ask the user for explicit confirmation and let them submit forms directly in their browser.',
        };
      }

      const length: SummaryLength = normalizeSummaryLength(args.length);
      const focusQuery =
        typeof args.focusQuery === 'string' ? args.focusQuery.trim() : '';
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);

      const summary = await engine.summarizeWebsite({
        url: normalized.url,
        length,
        focusQuery,
      });

      if (action === 'navigate_links') {
        this.stateManager.setRecentAction({
          id: `action-${Date.now()}`,
          toolName: 'summarizeOrNavigateWebsite',
          title: `Browse ${summary.title}`,
          subtitle: summary.domain,
          url: summary.finalUrl,
          timestamp: Date.now(),
        });
      }

      return {
        success: true,
        title: summary.title,
        finalUrl: summary.finalUrl,
        publishedAt: summary.publishedAt,
        accessRestricted: summary.accessRestricted,
        restrictionReason: summary.restrictionReason,
        overview: summary.overview,
        keyPoints: summary.keyPoints,
        difficultConceptsExplained: summary.difficultConceptsExplained,
        factsAndDates: summary.factsAndDates,
        opinionsNoted: summary.opinionsNoted,
        internalLinks: summary.internalLinks.slice(0, 10),
        requiresPermissionForForms: summary.requiresPermissionForForms,
        formsCount: summary.formsDetected.length,
      };
    });

    this.registerTool('conductDeepResearchOrFactCheck', async (args) => {
      const engine = this.deps.researchEngine;
      if (!engine) {
        return { success: false, error: 'Research engine is unavailable.' };
      }
      const input = typeof args.input === 'string' ? args.input.trim() : '';
      if (!input) {
        return { success: false, error: 'Research topic or claim cannot be empty.' };
      }
      const mode = args.mode === 'fact_check' ? 'fact_check' : 'research';
      this.stateManager.setActiveIntent('internet_research');
      this.stateManager.setResearchCenterOpen(true);

      if (mode === 'fact_check') {
        const check = await engine.factCheckClaim(input);
        return {
          success: true,
          mode: 'fact_check',
          claim: check.claim,
          verdict: check.verdict,
          explanation: check.explanation,
          outdatedWarning: check.outdatedWarning,
          supportingPoints: check.supportingPoints,
          contradictingPoints: check.contradictingPoints,
          missingContext: check.missingContext,
          citations: check.citations.slice(0, 8),
        };
      }

      const report = await engine.runDeepResearch(input);
      return {
        success: true,
        mode: 'research',
        topic: report.topic,
        executiveSummary: report.executiveSummary,
        sections: report.sections,
        agreements: report.agreements,
        disagreements: report.disagreements,
        missingOrUncertain: report.missingOrUncertain,
        factsVsOpinions: report.factsVsOpinions,
        citations: report.citations.slice(0, 10),
      };
    });

    this.registerTool('openVisionDashboard', (args) => {
      const rawTab = typeof args.tab === 'string' ? args.tab.trim() : '';
      const validTabs: VisionTab[] = [
        'overview',
        'objects',
        'ocr',
        'screen',
        'document',
        'history',
      ];
      const tab: VisionTab = validTabs.includes(rawTab as VisionTab)
        ? (rawTab as VisionTab)
        : 'overview';
      this.stateManager.setActiveIntent('vision_inspect');
      this.deps.visionEngine?.setTab(tab);
      this.stateManager.setVisionDashboardOpen(true);
      void this.deps.visionEngine?.refreshHistory();
      return {
        success: true,
        opened: true,
        tab,
        hasActiveImage: Boolean(
          this.deps.visionEngine?.getState().activeImage ||
            this.deps.perceptionEngine?.getSharedVision(),
        ),
        hasActiveDocument: Boolean(this.deps.visionEngine?.getState().activeDocument),
      };
    });

    this.registerTool('analyzeVisualInput', async (args) => {
      const vision = this.deps.visionEngine;
      if (!vision) {
        return { success: false, error: 'Vision engine unavailable.' };
      }
      this.stateManager.setActiveIntent('vision_inspect');
      this.stateManager.setVisionDashboardOpen(true);

      if (!vision.getState().activeImage) {
        const shared = this.deps.perceptionEngine?.getSharedVision();
        if (shared) {
          vision.setActiveImage(shared, shared.source === 'camera' ? 'camera' : 'upload');
        } else if (this.deps.perceptionEngine?.isCameraActive()) {
          try {
            const snap = await this.deps.perceptionEngine.captureCameraSnapshot();
            vision.setActiveImage(snap, 'camera');
          } catch {
            // Fall through cleanly
          }
        }
      }

      if (!vision.getState().activeImage) {
        return {
          success: false,
          noVisualInput: true,
          instruction:
            'No image, screenshot, or camera frame has been provided yet. Tell the user honestly that you cannot see anything until they upload an image, share their screen, or start and capture their camera.',
        };
      }

      const question =
        typeof args.question === 'string' && args.question.trim()
          ? args.question.trim()
          : undefined;
      const rawMode = typeof args.mode === 'string' ? args.mode.trim() : '';
      const mode =
        rawMode === 'screenshot' ||
        rawMode === 'objects' ||
        rawMode === 'vqa' ||
        rawMode === 'general'
          ? rawMode
          : question
            ? 'vqa'
            : 'general';

      vision.setTab(mode === 'objects' ? 'objects' : mode === 'screenshot' ? 'screen' : 'overview');
      const result = await vision.analyzeActiveImage({ mode, question });
      return {
        success: true,
        summary: result.summary,
        answer: result.answer,
        sceneDescription: result.sceneDescription,
        appContext: result.appContext,
        uiElements: result.uiElements.slice(0, 12),
        errorsDetected: result.errorsDetected,
        troubleshootingSteps: result.troubleshootingSteps,
        objectsDetectedCount: result.objects.length,
        uncertaintyNotes: result.uncertaintyNotes,
      };
    });

    this.registerTool('detectObjectsInImage', async (args) => {
      const vision = this.deps.visionEngine;
      if (!vision) {
        return { success: false, error: 'Vision engine unavailable.' };
      }
      this.stateManager.setActiveIntent('vision_inspect');
      vision.setTab('objects');
      this.stateManager.setVisionDashboardOpen(true);

      if (!vision.getState().activeImage) {
        const shared = this.deps.perceptionEngine?.getSharedVision();
        if (shared) {
          vision.setActiveImage(shared, shared.source === 'camera' ? 'camera' : 'upload');
        }
      }
      if (!vision.getState().activeImage) {
        return {
          success: false,
          noVisualInput: true,
          instruction:
            'No image is loaded yet. Ask the user to upload an image or capture a frame first—never guess or invent objects.',
        };
      }

      const focusPrompt =
        typeof args.focusPrompt === 'string' && args.focusPrompt.trim()
          ? args.focusPrompt.trim()
          : 'Detect and count all clearly visible objects with bounding boxes.';
      const result = await vision.analyzeActiveImage({
        mode: 'objects',
        question: focusPrompt,
      });
      return {
        success: true,
        summary: result.summary,
        totalDetected: result.objects.length,
        objectCounts: result.objectCounts,
        objects: result.objects.slice(0, 20),
        uncertaintyNotes: result.uncertaintyNotes,
      };
    });

    this.registerTool('extractTextOcr', async (args) => {
      const vision = this.deps.visionEngine;
      if (!vision) {
        return { success: false, error: 'Vision engine unavailable.' };
      }
      this.stateManager.setActiveIntent('vision_inspect');
      vision.setTab('ocr');
      this.stateManager.setVisionDashboardOpen(true);

      if (!vision.getState().activeImage) {
        const shared = this.deps.perceptionEngine?.getSharedVision();
        if (shared) {
          vision.setActiveImage(shared, shared.source === 'camera' ? 'camera' : 'upload');
        }
      }
      if (!vision.getState().activeImage) {
        return {
          success: false,
          noVisualInput: true,
          instruction:
            'No image or screenshot is loaded yet. Ask the user to upload an image or capture a screen frame before reading text.',
        };
      }

      const engine =
        args.engine === 'gemini' || args.engine === 'tesseract'
          ? args.engine
          : 'auto';
      const languageHint =
        typeof args.languageHint === 'string' ? args.languageHint.trim() : undefined;
      const ocr = await vision.extractOcrFromActiveImage({ engine, languageHint });
      return {
        success: true,
        engineUsed: ocr.engineUsed,
        languageDetected: ocr.languageDetected,
        fullText: ocr.fullText,
        uncertainSegments: ocr.uncertainSegments,
      };
    });

    this.registerTool('analyzeUploadedDocument', async (args) => {
      const vision = this.deps.visionEngine;
      if (!vision) {
        return { success: false, error: 'Vision engine unavailable.' };
      }
      this.stateManager.setActiveIntent('vision_inspect');
      vision.setTab('document');
      this.stateManager.setVisionDashboardOpen(true);

      if (!vision.getState().activeDocument) {
        return {
          success: false,
          noDocument: true,
          instruction:
            'No document is uploaded yet. Ask the user to upload a PDF, DOCX, TXT, CSV, or XLSX file in the Document tab first.',
        };
      }

      const question =
        typeof args.question === 'string' ? args.question.trim() : undefined;
      const sectionQuery =
        typeof args.sectionQuery === 'string' ? args.sectionQuery.trim() : undefined;
      const docRes = await vision.analyzeActiveDocument({ question, sectionQuery });
      return {
        success: true,
        filename: docRes.filename,
        documentKind: docRes.documentKind,
        summary: docRes.summary,
        answer: docRes.answer,
        keyInformation: docRes.keyInformation,
        matchingSections: docRes.matchingSections,
        tablesCount: docRes.tables.length,
        missingInfoNotice: docRes.missingInfoNotice,
      };
    });

    this.registerTool('manageVisionCameraOrScreen', async (args) => {
      const vision = this.deps.visionEngine;
      const target = args.target === 'screen' ? 'screen' : 'camera';
      const action =
        typeof args.action === 'string' ? args.action.trim() : 'request_permission';
      this.stateManager.setActiveIntent('vision_inspect');
      vision?.setTab('screen');
      this.stateManager.setVisionDashboardOpen(true);

      if (target === 'screen') {
        vision?.setScreenConsentPending(true);
        return {
          success: false,
          requiresPermission: true,
          instruction:
            'Screen sharing requires explicit user permission and browser confirmation. Ask the user to confirm screen capture in the Screen & Camera tab.',
        };
      }

      if (action === 'stop') {
        this.deps.perceptionEngine?.stopCamera();
        vision?.setCameraStatus({ cameraActive: false });
        return {
          success: true,
          cameraActive: false,
          note: 'Camera stopped.',
        };
      }

      if (action === 'capture_frame' && this.deps.perceptionEngine?.isCameraActive()) {
        const snap = await this.deps.perceptionEngine.captureCameraSnapshot();
        vision?.setActiveImage(snap, 'camera');
        return {
          success: true,
          captured: true,
          label: snap.label,
        };
      }

      return {
        success: false,
        requiresPermission: true,
        cameraActive: Boolean(this.deps.perceptionEngine?.isCameraActive()),
        instruction:
          'Never silently turn on the camera. Ask the user to tap "Start Camera" in the Screen & Camera tab or bottom dock to grant camera permission.',
      };
    });

    this.registerTool('manageDevProjectFiles', async (args) => {
      const ce = this.deps.codingEngine;
      if (!ce) {
        return { success: false, error: 'Developer Coding engine unavailable.' };
      }
      const action = typeof args.action === 'string' ? args.action.trim() : 'tree';
      const relativePath =
        typeof args.relativePath === 'string' ? args.relativePath.trim() : '';
      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;

      this.stateManager.setActiveIntent('coding_build');
      this.stateManager.setWorkspaceOpen(true, 'editor');

      switch (action) {
        case 'tree': {
          await ce.loadDiskTree();
          return {
            success: true,
            workspaceFiles: ce.getState().files.map((f) => f.path),
            diskEntries: ce.getState().diskTree.slice(0, 60),
          };
        }
        case 'scaffold': {
          const rawTpl =
            typeof args.templateId === 'string' ? args.templateId.trim() : 'html_web';
          const templateId: DevStackTemplateId =
            rawTpl === 'python_app' ||
            rawTpl === 'react_ts' ||
            rawTpl === 'node_api' ||
            rawTpl === 'electron_win'
              ? rawTpl
              : 'html_web';
          const projectName =
            typeof args.projectName === 'string' && args.projectName.trim()
              ? args.projectName.trim()
              : 'ultron-app';
          ce.scaffoldTemplate(templateId, projectName);
          return {
            success: true,
            templateId,
            summary: ce.getState().summary,
            files: ce.getState().files.map((f) => f.path),
          };
        }
        case 'create_folder': {
          if (!relativePath) {
            return { success: false, error: 'relativePath is required to create a folder.' };
          }
          const folder = ce.createFolder(relativePath);
          return { success: true, folder };
        }
        case 'create_file': {
          if (!relativePath) {
            return { success: false, error: 'relativePath is required to create a file.' };
          }
          const file = ce.addFile(relativePath);
          if (typeof args.content === 'string') {
            ce.updateFileContent(file.path, args.content);
          }
          return { success: true, filePath: file.path, language: file.language };
        }
        case 'read_disk': {
          if (!relativePath) {
            return { success: false, error: 'relativePath is required.' };
          }
          const loaded = await ce.openDiskFile(relativePath);
          if (!loaded) {
            return { success: false, error: ce.getState().error || 'Failed to read disk file.' };
          }
          return {
            success: true,
            path: loaded.path,
            language: loaded.language,
            preview: loaded.content.slice(0, 4000),
          };
        }
        case 'write_disk': {
          if (!relativePath) {
            return { success: false, error: 'relativePath is required.' };
          }
          const content =
            typeof args.content === 'string'
              ? args.content
              : ce.getState().files.find((f) => f.path === relativePath)?.content ?? '';
          const res = await ce.saveFileToDisk(relativePath, content, confirmToken);
          const pending = ce.getState().pendingDiskConfirm;
          if (res.requiresConfirmation && pending) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: pending.confirmToken,
              question: pending.question,
              instruction:
                'Ask the user explicitly before re-calling manageDevProjectFiles with confirmToken.',
            };
          }
          return { success: res.ok, message: ce.getState().diskNotice || ce.getState().error };
        }
        case 'rename_disk': {
          const newPath = typeof args.newPath === 'string' ? args.newPath.trim() : '';
          if (!relativePath || !newPath) {
            return { success: false, error: 'Both relativePath and newPath are required.' };
          }
          await ce.requestDiskRename(relativePath, newPath, confirmToken);
          const pending = ce.getState().pendingDiskConfirm;
          if (pending) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: pending.confirmToken,
              question: pending.question,
            };
          }
          return {
            success: !ce.getState().error,
            message: ce.getState().diskNotice || ce.getState().error,
          };
        }
        case 'delete_disk': {
          if (!relativePath) {
            return { success: false, error: 'relativePath is required.' };
          }
          await ce.requestDiskDelete(relativePath, confirmToken);
          const pending = ce.getState().pendingDiskConfirm;
          if (pending) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: pending.confirmToken,
              question: pending.question,
              instruction:
                'Never delete a file without user confirmation. Ask the user before passing confirmToken.',
            };
          }
          return {
            success: !ce.getState().error,
            message: ce.getState().diskNotice || ce.getState().error,
          };
        }
        case 'restore_backup': {
          const backupId = typeof args.backupId === 'string' ? args.backupId.trim() : '';
          if (!backupId) {
            return { success: false, error: 'backupId is required.' };
          }
          await ce.restoreBackup(backupId);
          return {
            success: !ce.getState().error,
            message: ce.getState().diskNotice || ce.getState().error,
          };
        }
        default:
          return { success: false, error: `Unknown developer file action "${action}".` };
      }
    });

    this.registerTool('analyzeTerminalOrBuildError', async (args) => {
      const ce = this.deps.codingEngine;
      if (!ce) {
        return { success: false, error: 'Developer Coding engine unavailable.' };
      }
      const errorText = typeof args.errorText === 'string' ? args.errorText.trim() : '';
      if (!errorText) {
        return { success: false, error: 'errorText cannot be empty.' };
      }
      this.stateManager.setActiveIntent('coding_debug');
      this.stateManager.setWorkspaceOpen(true, 'debug');
      const analysis = await ce.analyzeErrorLog(errorText);
      return {
        success: true,
        ...analysis,
      };
    });

    this.registerTool('runDevValidationOrCommand', async (args) => {
      const ce = this.deps.codingEngine;
      if (!ce) {
        return { success: false, error: 'Developer Coding engine unavailable.' };
      }
      const action = typeof args.action === 'string' ? args.action.trim() : 'explain';
      const command = typeof args.command === 'string' ? args.command.trim() : '';
      if (!command) {
        return { success: false, error: 'command cannot be empty.' };
      }

      this.stateManager.setActiveIntent('coding_debug');
      this.stateManager.setWorkspaceOpen(true, 'debug');
      ce.setWorkbenchTab('terminal');

      if (action === 'explain') {
        const explanation = await ce.explainTerminalCommand(command);
        return {
          success: true,
          mode: 'explain',
          ...explanation,
        };
      }

      const confirmToken =
        typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
      const result = await ce.runTerminalCommand(command, confirmToken);
      if (result.requiresConfirmation) {
        return {
          success: false,
          requiresConfirmation: true,
          command: result.command,
          confirmToken: result.confirmToken,
          question: result.question,
          instruction:
            'Ask the user explicitly before running build, test, or package installation commands.',
        };
      }
      return {
        success: result.executed && result.exitCode === 0,
        ...result,
      };
    });

    this.registerTool('openAssistantDashboard', (args) => {
      const rawTab = typeof args.tab === 'string' ? args.tab.trim() : '';
      const validTabs: AssistantTab[] = [
        'overview',
        'calendar',
        'reminders',
        'tasks',
        'alarms',
        'notes',
        'history',
      ];
      const tab: AssistantTab = validTabs.includes(rawTab as AssistantTab)
        ? (rawTab as AssistantTab)
        : 'overview';
      this.stateManager.setActiveIntent('personal_assistant');
      this.deps.assistantEngine?.setTab(tab);
      this.stateManager.setAssistantDashboardOpen(true);
      void this.deps.assistantEngine?.refreshAll();
      if (tab === 'history') {
        void this.deps.assistantEngine?.loadConversations();
      }
      return {
        success: true,
        opened: true,
        tab,
      };
    });

    this.registerTool('manageReminders', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('reminders');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      if (action === 'list') {
        await assistant.refreshAll();
        return {
          success: true,
          reminders: assistant.getState().reminders,
        };
      }
      if (action === 'create') {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!title) {
          return { success: false, error: 'Reminder title is required.' };
        }
        const whenText =
          typeof args.whenText === 'string' ? args.whenText.trim() : '';
        const parsed = parseNaturalDateTime(whenText);
        const recurrence = args.recurrence
          ? normalizeRecurrence(args.recurrence)
          : parsed.recurrence;
        const reminder = await assistant.createReminder({
          title,
          notes: typeof args.notes === 'string' ? args.notes : '',
          remindAt: parsed.timestampMs,
          recurrence,
        });
        return {
          success: true,
          reminder,
          scheduledLocal: new Date(reminder.remindAt).toLocaleString(),
        };
      }
      const reminderId =
        typeof args.reminderId === 'string' ? args.reminderId.trim() : '';
      if (!reminderId) {
        return { success: false, error: 'reminderId is required for this action.' };
      }
      if (action === 'complete') {
        await assistant.completeReminder(reminderId);
        return { success: true, completedId: reminderId };
      }
      if (action === 'snooze') {
        const mins =
          typeof args.snoozeMinutes === 'number' ? args.snoozeMinutes : 10;
        await assistant.snoozeReminder(reminderId, mins);
        return { success: true, snoozedId: reminderId, minutes: mins };
      }
      if (action === 'delete') {
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteReminder(reminderId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
            instruction:
              'Ask the user explicitly before calling manageReminders delete with confirmToken.',
          };
        }
        return { success: out.deleted, deletedId: reminderId };
      }
      return { success: false, error: `Unknown reminder action "${action}".` };
    });

    this.registerTool('manageCalendarEvents', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      if (args.view === 'day' || args.view === 'week' || args.view === 'month') {
        assistant.setCalendarView(args.view as CalendarViewMode);
      }
      assistant.setTab('calendar');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      if (action === 'sync_google') {
        if (!assistant.getState().googleCalendar.connected) {
          return {
            success: false,
            requiresGoogleSignIn: true,
            instruction:
              'Ask the user to click "Sign in with Google" inside the Calendar tab to grant Google Calendar permission first.',
          };
        }
        const count = await assistant.syncGoogleCalendar();
        return { success: true, syncedCount: count };
      }
      if (action === 'list' || action === 'today') {
        await assistant.refreshAll();
        const now = Date.now();
        const all = assistant.getState().events;
        const events =
          action === 'today'
            ? all.filter((e) => isSameLocalDay(e.startAt, now))
            : all.filter((e) => e.endAt >= now - 3_600_000).slice(0, 20);
        return {
          success: true,
          googleConnected: assistant.getState().googleCalendar.connected,
          events,
        };
      }
      if (action === 'create') {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!title) return { success: false, error: 'Event title is required.' };
        const parsed = parseNaturalDateTime(
          typeof args.whenText === 'string' ? args.whenText : '',
        );
        const durationMin =
          typeof args.durationMinutes === 'number' && args.durationMinutes > 0
            ? args.durationMinutes
            : 60;
        const startAt = parsed.timestampMs;
        const endAt = startAt + durationMin * 60_000;

        if (args.syncToGoogle === true) {
          if (!assistant.getState().googleCalendar.connected) {
            return {
              success: false,
              requiresGoogleSignIn: true,
              error: 'Sign in with Google Calendar first to create a Google Calendar event.',
            };
          }
          const confirmToken =
            typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
          const out = await assistant.createGoogleCalendarEvent(
            {
              title,
              description:
                typeof args.description === 'string' ? args.description : '',
              location: typeof args.location === 'string' ? args.location : '',
              startAt,
              endAt,
            },
            confirmToken,
          );
          if (out.challenge) {
            return {
              success: false,
              requiresConfirmation: true,
              confirmToken: out.challenge.confirmToken,
              question: out.challenge.question,
              instruction:
                'Ask user explicit confirmation before writing an external Google Calendar event.',
            };
          }
          return { success: true, syncedToGoogle: true };
        }

        const event = await assistant.createEvent({
          title,
          description: typeof args.description === 'string' ? args.description : '',
          location: typeof args.location === 'string' ? args.location : '',
          startAt,
          endAt,
          recurrence: parsed.recurrence,
        });
        return {
          success: true,
          event,
          scheduledLocal: new Date(event.startAt).toLocaleString(),
        };
      }
      if (action === 'delete') {
        const eventId =
          typeof args.eventId === 'string' ? args.eventId.trim() : '';
        if (!eventId) return { success: false, error: 'eventId is required.' };
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteEvent(eventId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
          };
        }
        return { success: out.deleted, deletedId: eventId };
      }
      return { success: false, error: `Unknown calendar action "${action}".` };
    });

    this.registerTool('manageTasksAndProjects', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('tasks');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list_pending';
      if (action === 'list_pending') {
        await assistant.refreshAll();
        return {
          success: true,
          pendingTasks: assistant.getState().tasks.filter((t) => t.status !== 'completed'),
          projects: assistant.getState().projects,
        };
      }
      if (action === 'list_projects') {
        await assistant.refreshAll();
        return {
          success: true,
          projects: assistant.getState().projects,
        };
      }
      if (action === 'add_task') {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!title) return { success: false, error: 'Task title is required.' };
        const deadlineAt =
          typeof args.deadlineText === 'string' && args.deadlineText.trim()
            ? parseNaturalDateTime(args.deadlineText).timestampMs
            : null;
        const task = await assistant.createTask({
          title,
          description: typeof args.description === 'string' ? args.description : '',
          priority: normalizeTaskPriority(args.priority),
          category: typeof args.category === 'string' ? args.category : 'General',
          deadlineAt,
          projectId: typeof args.projectId === 'string' ? args.projectId : null,
        });
        return { success: true, task };
      }
      if (action === 'complete_task') {
        const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
        if (!taskId) return { success: false, error: 'taskId is required.' };
        const task = await assistant.updateTask(taskId, { status: 'completed' });
        return { success: true, task };
      }
      if (action === 'delete_task') {
        const taskId = typeof args.taskId === 'string' ? args.taskId.trim() : '';
        if (!taskId) return { success: false, error: 'taskId is required.' };
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteTask(taskId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
          };
        }
        return { success: out.deleted, deletedId: taskId };
      }
      if (action === 'create_project') {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!title) return { success: false, error: 'Project name is required.' };
        const deadlineAt =
          typeof args.deadlineText === 'string' && args.deadlineText.trim()
            ? parseNaturalDateTime(args.deadlineText).timestampMs
            : null;
        const project = await assistant.createProject({
          name: title,
          description: typeof args.description === 'string' ? args.description : '',
          deadlineAt,
          autoSuggestSubtasks: args.autoBreakdown !== false,
        });
        return { success: true, project };
      }
      if (action === 'delete_project') {
        const projectId =
          typeof args.projectId === 'string' ? args.projectId.trim() : '';
        if (!projectId) return { success: false, error: 'projectId is required.' };
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteProject(projectId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
          };
        }
        return { success: out.deleted, deletedId: projectId };
      }
      return { success: false, error: `Unknown task/project action "${action}".` };
    });

    this.registerTool('manageAlarms', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('alarms');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      if (action === 'list') {
        await assistant.refreshAll();
        return {
          success: true,
          alarms: assistant.getState().alarms,
          browserLimitationNote:
            'Browser alarms ring reliably while ULTRON stays open in your browser/app; they cannot wake a sleeping OS or fire if the browser tab is closed.',
        };
      }
      if (action === 'set') {
        const timeText =
          typeof args.timeText === 'string' ? args.timeText.trim() : '';
        const parsedTime = parseTimeHhmm(timeText);
        if (!parsedTime) {
          return {
            success: false,
            error: 'Please provide a clear clock time (e.g. "6:30 AM" or "07:00").',
          };
        }
        const alarm = await assistant.createAlarm({
          label:
            typeof args.label === 'string' && args.label.trim()
              ? args.label.trim()
              : 'ULTRON Alarm',
          timeHhmm: parsedTime,
          repeatDays: Array.isArray(args.repeatDays)
            ? args.repeatDays.filter((x): x is string => typeof x === 'string')
            : [],
          soundId: normalizeAlarmSound(args.soundId),
          snoozeMinutes:
            typeof args.snoozeMinutes === 'number' ? args.snoozeMinutes : 5,
        });
        return {
          success: true,
          alarm,
          browserLimitationNote:
            'Keep ULTRON open in your browser tab or desktop app so the alarm can chime on time (web tabs cannot wake a sleeping PC).',
        };
      }
      if (action === 'dismiss') {
        assistant.dismissActiveAlert();
        return { success: true, dismissed: true };
      }
      const alarmId = typeof args.alarmId === 'string' ? args.alarmId.trim() : '';
      if (!alarmId) return { success: false, error: 'alarmId is required.' };
      if (action === 'snooze') {
        const mins =
          typeof args.snoozeMinutes === 'number' ? args.snoozeMinutes : 5;
        await assistant.snoozeAlarm(alarmId, mins);
        return { success: true, snoozedId: alarmId, minutes: mins };
      }
      if (action === 'toggle') {
        const alarm = await assistant.updateAlarm(alarmId, {
          enabled: typeof args.enabled === 'boolean' ? args.enabled : true,
        });
        return { success: true, alarm };
      }
      if (action === 'delete') {
        await assistant.deleteAlarm(alarmId);
        return { success: true, deletedId: alarmId };
      }
      return { success: false, error: `Unknown alarm action "${action}".` };
    });

    this.registerTool('manageNotes', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('notes');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      if (action === 'list' || action === 'search') {
        await assistant.refreshAll();
        const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const notes = q
          ? assistant
              .getState()
              .notes.filter(
                (n) =>
                  n.title.toLowerCase().includes(q) ||
                  n.content.toLowerCase().includes(q) ||
                  n.folder.toLowerCase().includes(q),
              )
          : assistant.getState().notes;
        return { success: true, notes: notes.slice(0, 25) };
      }
      if (action === 'create') {
        const content = typeof args.content === 'string' ? args.content.trim() : '';
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        if (!content && !title) {
          return { success: false, error: 'Note content or title is required.' };
        }
        const note = await assistant.createNote({
          title: title || undefined,
          content: content || title,
          folder: typeof args.folder === 'string' ? args.folder : 'General',
          pinned: Boolean(args.pinned),
        });
        return { success: true, note };
      }
      const noteId = typeof args.noteId === 'string' ? args.noteId.trim() : '';
      if (!noteId) return { success: false, error: 'noteId is required.' };
      if (action === 'pin' || action === 'unpin') {
        const note = await assistant.updateNote(noteId, {
          pinned: action === 'pin',
        });
        return { success: true, note };
      }
      if (action === 'delete') {
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteNote(noteId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
          };
        }
        return { success: out.deleted, deletedId: noteId };
      }
      return { success: false, error: `Unknown note action "${action}".` };
    });

    this.registerTool('getDailyBriefingOrPlan', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('overview');
      this.stateManager.setAssistantDashboardOpen(true);

      const focusPrompt =
        typeof args.focusPrompt === 'string' ? args.focusPrompt.trim() : undefined;
      const briefing = await assistant.generateBriefing(focusPrompt);
      return {
        success: true,
        ...briefing,
      };
    });

    this.registerTool('manageConversationHistory', async (args) => {
      const assistant = this.deps.assistantEngine;
      if (!assistant) {
        return { success: false, error: 'Personal Assistant engine unavailable.' };
      }
      this.stateManager.setActiveIntent('personal_assistant');
      assistant.setTab('history');
      this.stateManager.setAssistantDashboardOpen(true);

      const action = typeof args.action === 'string' ? args.action.trim() : 'list';
      if (action === 'list' || action === 'search') {
        const q = typeof args.query === 'string' ? args.query.trim() : '';
        const conversations = await assistant.loadConversations(q);
        return {
          success: true,
          conversations: conversations.slice(0, 20),
          note: 'These are verbatim conversation transcripts stored separately from Long-Term Saved Memories.',
        };
      }
      const conversationId =
        typeof args.conversationId === 'string' ? args.conversationId.trim() : '';
      if (!conversationId) {
        return { success: false, error: 'conversationId is required.' };
      }
      if (action === 'open') {
        const detail = await assistant.selectConversation(conversationId);
        return detail
          ? { success: true, detail }
          : { success: false, error: 'Conversation not found.' };
      }
      if (action === 'rename') {
        const newTitle =
          typeof args.newTitle === 'string' ? args.newTitle.trim() : '';
        await assistant.renameConversation(conversationId, newTitle);
        return { success: true, renamedId: conversationId, title: newTitle };
      }
      if (action === 'continue') {
        const contextPrompt = await assistant.continueConversation(conversationId);
        return {
          success: true,
          continuedId: conversationId,
          contextPrompt,
        };
      }
      if (action === 'delete') {
        const confirmToken =
          typeof args.confirmToken === 'string' ? args.confirmToken.trim() : undefined;
        const out = await assistant.deleteConversation(conversationId, confirmToken);
        if (out.challenge) {
          return {
            success: false,
            requiresConfirmation: true,
            confirmToken: out.challenge.confirmToken,
            question: out.challenge.question,
            instruction:
              'Ask the user explicitly before calling manageConversationHistory delete with confirmToken.',
          };
        }
        return { success: out.deleted, deletedId: conversationId };
      }
      return { success: false, error: `Unknown conversation history action "${action}".` };
    });
  }

  private triggerSafeLinkNavigation(url: string): void {
    if (typeof document === 'undefined') return;
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      // If iframe policy prevents automatic tab open, the HUD Action Portal link provides instant manual launch.
    }
  }
}

function parseResponseLanguage(
  raw: unknown,
  fallback: SupportedLanguagePreference = 'english',
): SupportedLanguagePreference {
  if (raw === 'bengali' || raw === 'mixed' || raw === 'english') {
    return raw;
  }
  return fallback;
}

function normalizeToolPcRoot(raw: unknown, fallback: PcRootKey = 'workspace'): PcRootKey {
  if (
    raw === 'workspace' ||
    raw === 'downloads' ||
    raw === 'documents' ||
    raw === 'desktop' ||
    raw === 'pictures' ||
    raw === 'screenshots'
  ) {
    return raw;
  }
  return fallback;
}
