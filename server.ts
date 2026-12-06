import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import { MemoryStore } from './src/server/memoryStore.ts';
import { AssistantStore } from './src/server/assistantStore.ts';
import { AssistantService } from './src/server/assistantService.ts';
import { PcControlService } from './src/server/pcControlService.ts';
import { ResearchService } from './src/server/researchService.ts';
import { VisionService } from './src/server/visionService.ts';
import { DeveloperService } from './src/server/developerService.ts';
import { buildDeterministicDailyPlan } from './src/core/AssistantLogic.ts';
import {
  buildInitialDevWorkflow,
  explainTerminalCommandDeterministic,
} from './src/core/DeveloperLogic.ts';
import {
  ImageProviderRouter,
  ProviderRateLimitError,
} from './src/server/imageProviders.ts';
import {
  normalizeAspectRatio,
  normalizeImageProvider,
  normalizeImageStyle,
  normalizeQualityTier,
} from './src/core/ImageEngine.ts';
import {
  ULTRON_SYSTEM_PROMPT,
  ULTRON_TOOL_DECLARATIONS,
} from './src/shared/tools.ts';
import type {
  ClientToServerMessage,
  CodingAssistRequest,
  CodingAssistResponse,
  DevStackTemplateId,
  ImageGenerationRequest,
  ImageStudioMode,
  MemoryCategory,
  MemoryStatus,
  PcCommandShell,
  PcMediaAction,
  PcPermissionsConfig,
  PcPowerAction,
  PcRootKey,
  PcScreenshotMode,
  ServerToClientMessage,
  ToolCallItem,
  WritingStreamRequest,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const LIVE_MODEL = 'gemini-3.1-flash-live-preview';
const CODING_MODEL = 'gemini-4-hydrogen';
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function sendJson(ws: WebSocket, payload: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function extractCleanApiError(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : 'Failed to generate coding response.';
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string };
    return parsed?.error?.message || parsed?.message || raw;
  } catch {
    return raw;
  }
}

function buildCodingSystemInstruction(req: CodingAssistRequest): string {
  const langRule =
    req.responseLanguage === 'bengali'
      ? 'Write summary, explanation, and setupInstructions in clear, natural Bengali (বাংলা) using standard technical terms in English.'
      : req.responseLanguage === 'mixed'
        ? 'Write explanation in natural mixed Bangla-English (Banglish / Bengali with clear English technical terms) matching a friendly developer conversation.'
        : 'Write summary, explanation, and setupInstructions in clear, concise English.';

  const lineByLineRule = req.explainLineByLine
    ? '\n- Line-by-Line Explanation Mode is ENABLED: explain the code line-by-line (referencing line numbers), break down functions, APIs, dependencies, and architecture in beginner-friendly language.'
    : '';

  return `You are ULTRON, an expert senior software engineer, full-stack developer, and debugging specialist in Advanced Developer Mode.
${langRule}${lineByLineRule}

Capabilities & Engineering Standards:
- Write clean, modular, secure, production-ready code across Python (scripts, automation, classes, FastAPI/Flask APIs), HTML/CSS/JS, React/TypeScript (strong interfaces/types, hooks, Vite), Node.js/Express backends, SQL, and Electron Windows desktop packaging (contextIsolation, electron-builder NSIS .exe targets).
- Follow the 9-step engineering mindset internally: understand request -> inspect project structure -> identify files -> plan -> generate/edit code -> note static validation checks -> clearly suggest real terminal commands -> report results accurately.
- For browser web apps/widgets, include index.html, styles.css, and app.js (or clean modular files) that work directly in a sandboxed HTML preview iframe without missing external local paths.
- For Python, React/TS, Node, or Electron Windows desktop apps, generate clean multi-file structures with accurate package.json/requirements.txt/configs and README/setupInstructions.
- When mode is "explain" or "review", set hasProjectChanges to false unless the user asks for fixes, and provide deep diagnostics and clear architecture/code reasoning.
- When mode is "debug" or "refactor", fix root causes, detect syntax/runtime/logical bugs and dependency conflicts, check security (XSS, SQL injection, path traversal, no secret hardcoding), set hasProjectChanges to true, and clearly explain what changed and why.
- If terminalOutput is included, diagnose compiler errors, stack traces, missing dependencies, and provide exact step-by-step fixes.
- If an image/screenshot is attached, read visible errors, stack traces, UI layout issues, or code directly from the screenshot.
- STRICT HONESTY RULE: Never claim the code was executed or passed tests unless tests were actually run; only suggest safe validation commands in recommendedCommands.`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '16mb' }));
  const memoryStore = new MemoryStore();
  const assistantStore = new AssistantStore();
  const assistantService = new AssistantService(assistantStore);
  const imageRouter = new ImageProviderRouter();
  const pcControlService = new PcControlService();
  const researchService = new ResearchService();
  const visionService = new VisionService();
  const developerService = new DeveloperService();

  app.get('/api/health', (_req, res) => {
    const stats = memoryStore.getStats();
    res.json({
      ok: true,
      model: LIVE_MODEL,
      codingModel: CODING_MODEL,
      configured: Boolean(getConfiguredApiKey()),
      memoryCount: stats.totalMemories,
      turnsCount: stats.totalTurns,
    });
  });

  app.get('/api/memories', (req, res) => {
    try {
      const category =
        typeof req.query.category === 'string' && req.query.category !== 'all'
          ? (req.query.category as MemoryCategory)
          : undefined;
      const status =
        typeof req.query.status === 'string' && req.query.status !== 'all'
          ? (req.query.status as MemoryStatus)
          : undefined;
      const limit = Number(req.query.limit ?? 100);
      const memories = memoryStore.listMemories({
        category,
        status,
        limit: Number.isFinite(limit) ? limit : 100,
      });
      res.json({
        memories,
        stats: memoryStore.getStats(),
        backups: memoryStore.listBackups(),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/memories/stats', (_req, res) => {
    try {
      res.json({
        stats: memoryStore.getStats(),
        backups: memoryStore.listBackups(),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/memories/search', async (req, res) => {
    try {
      const body = req.body as {
        query?: unknown;
        category?: unknown;
        includeHistorical?: unknown;
        limit?: unknown;
      };
      const query = typeof body?.query === 'string' ? body.query.trim() : '';
      if (!query) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      const category =
        typeof body?.category === 'string' && body.category !== 'all'
          ? (body.category as MemoryCategory)
          : undefined;
      const packet = await memoryStore.searchMemories({
        query,
        category,
        includeHistorical:
          typeof body?.includeHistorical === 'boolean'
            ? body.includeHistorical
            : true,
        limit: typeof body?.limit === 'number' ? body.limit : 10,
      });
      res.json(packet);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/memories', async (req, res) => {
    try {
      const body = req.body as {
        summary?: unknown;
        userMessage?: unknown;
        ultronResponse?: unknown;
        category?: unknown;
        keywords?: unknown;
        relatedProject?: unknown;
        importance?: unknown;
        status?: unknown;
      };
      const summary =
        typeof body?.summary === 'string' ? body.summary.trim() : '';
      if (!summary) {
        res.status(400).json({ error: 'Memory summary is required.' });
        return;
      }
      const result = await memoryStore.saveMemory({
        summary,
        userMessage:
          typeof body?.userMessage === 'string' ? body.userMessage : summary,
        ultronResponse:
          typeof body?.ultronResponse === 'string' ? body.ultronResponse : '',
        category:
          typeof body?.category === 'string'
            ? (body.category as MemoryCategory)
            : undefined,
        keywords: Array.isArray(body?.keywords)
          ? body.keywords.filter((x): x is string => typeof x === 'string')
          : undefined,
        relatedProject:
          typeof body?.relatedProject === 'string' ? body.relatedProject : null,
        importance:
          typeof body?.importance === 'number' ? body.importance : undefined,
        status:
          typeof body?.status === 'string'
            ? (body.status as MemoryStatus)
            : undefined,
        sourceType: 'manual_note',
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/memories/ingest-turn', async (req, res) => {
    try {
      const body = req.body as {
        conversationId?: unknown;
        userMessage?: unknown;
        ultronResponse?: unknown;
      };
      const userMessage =
        typeof body?.userMessage === 'string' ? body.userMessage : '';
      const ultronResponse =
        typeof body?.ultronResponse === 'string' ? body.ultronResponse : '';
      if (!userMessage.trim() && !ultronResponse.trim()) {
        res.status(400).json({ error: 'Conversation turn text is required.' });
        return;
      }
      const result = await memoryStore.ingestConversationTurn({
        conversationId:
          typeof body?.conversationId === 'string'
            ? body.conversationId
            : undefined,
        userMessage,
        ultronResponse,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/memories/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'Memory ID is required.' });
        return;
      }
      const body = req.body as {
        summary?: unknown;
        category?: unknown;
        status?: unknown;
        relatedProject?: unknown;
        keywords?: unknown;
        preserveHistory?: unknown;
      };
      const updated = await memoryStore.updateMemory(id, {
        summary: typeof body?.summary === 'string' ? body.summary : undefined,
        category:
          typeof body?.category === 'string'
            ? (body.category as MemoryCategory)
            : undefined,
        status:
          typeof body?.status === 'string'
            ? (body.status as MemoryStatus)
            : undefined,
        relatedProject:
          body?.relatedProject === null
            ? null
            : typeof body?.relatedProject === 'string'
              ? body.relatedProject
              : undefined,
        keywords: Array.isArray(body?.keywords)
          ? body.keywords.filter((x): x is string => typeof x === 'string')
          : undefined,
        preserveHistory:
          typeof body?.preserveHistory === 'boolean'
            ? body.preserveHistory
            : true,
      });
      if (!updated) {
        res.status(404).json({ error: 'Memory not found.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/memories/:id/delete-request', (req, res) => {
    const id = String(req.params.id || '').trim();
    const challenge = memoryStore.requestDeleteConfirmation(id);
    if (!challenge) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ ...challenge, requiresConfirmation: true });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const body = req.body as { token?: unknown } | undefined;
    const headerToken = req.header('x-memory-confirm-token');
    const token =
      typeof body?.token === 'string'
        ? body.token
        : typeof headerToken === 'string'
          ? headerToken
          : '';

    if (!token) {
      const challenge = memoryStore.requestDeleteConfirmation(id);
      if (!challenge) {
        res.status(404).json({ error: 'Memory not found.' });
        return;
      }
      res.status(409).json({
        error: 'Explicit confirmation is required before permanently deleting a memory.',
        requiresConfirmation: true,
        ...challenge,
      });
      return;
    }

    const deleted = memoryStore.confirmDeleteMemory(id, token);
    if (!deleted) {
      res.status(403).json({
        error: 'Invalid or expired deletion confirmation token.',
      });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  app.post('/api/memories/backup', async (_req, res) => {
    try {
      const backupInfo = await memoryStore.createBackup();
      res.json({
        backup: backupInfo,
        backups: memoryStore.listBackups(),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/coding/assist', async (req, res) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets to use the Coding Engine.',
      });
      return;
    }

    const body = req.body as Partial<CodingAssistRequest> | undefined;
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Coding prompt is required.' });
      return;
    }

    const safeReq: CodingAssistRequest = {
      prompt,
      mode: body?.mode ?? 'generate',
      languageHint: body?.languageHint,
      responseLanguage: body?.responseLanguage ?? 'english',
      files: Array.isArray(body?.files) ? body.files : [],
      activeFilePath: body?.activeFilePath,
      imageBase64:
        typeof body?.imageBase64 === 'string' ? body.imageBase64 : undefined,
      conversationSummary: body?.conversationSummary,
      terminalOutput:
        typeof body?.terminalOutput === 'string' ? body.terminalOutput : undefined,
      explainLineByLine: Boolean(body?.explainLineByLine),
    };

    const workspaceContext = safeReq.files
      .slice(0, 12)
      .map(
        (f) =>
          `--- FILE: ${f.path} (${f.language}) ---\n${f.content.slice(0, 12000)}`,
      )
      .join('\n\n');

    const textPrompt = [
      `Mode: ${safeReq.mode}`,
      safeReq.languageHint ? `Language/Stack hint: ${safeReq.languageHint}` : '',
      safeReq.activeFilePath ? `Active file: ${safeReq.activeFilePath}` : '',
      safeReq.explainLineByLine ? 'Detail level: Line-by-line beginner-friendly breakdown requested.' : '',
      safeReq.terminalOutput
        ? `Recent terminal / error output:\n${safeReq.terminalOutput.slice(0, 4000)}`
        : '',
      safeReq.conversationSummary
        ? `Session context: ${safeReq.conversationSummary}`
        : '',
      `User request: ${safeReq.prompt}`,
      workspaceContext ? `\nCurrent workspace files:\n${workspaceContext}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (safeReq.imageBase64) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: safeReq.imageBase64,
        },
      });
    }
    parts.push({ text: textPrompt });

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const requestConfig = {
        systemInstruction: buildCodingSystemInstruction(safeReq),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Short 3-8 word summary of the solution or analysis.',
            },
            explanation: {
              type: Type.STRING,
              description:
                'Clear explanation of what was built, root cause, or code walkthrough.',
            },
            hasProjectChanges: {
              type: Type.BOOLEAN,
              description:
                'True when returning updated/generated project files, false for pure explanation/review.',
            },
            files: {
              type: Type.ARRAY,
              description:
                'Complete updated project files when hasProjectChanges is true.',
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  language: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ['path', 'language', 'content'],
              },
            },
            diagnostics: {
              type: Type.ARRAY,
              description: 'Detected bugs, warnings, or review notes.',
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  filePath: { type: Type.STRING },
                  line: { type: Type.INTEGER },
                  message: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
                required: ['id', 'severity', 'filePath', 'message'],
              },
            },
            setupInstructions: {
              type: Type.ARRAY,
              description: 'Short practical steps to run or verify the code.',
              items: { type: Type.STRING },
            },
            recommendedCommands: {
              type: Type.ARRAY,
              description: 'Safe suggested terminal commands (e.g. "npm run lint", "python3 -m py_compile main.py").',
              items: { type: Type.STRING },
            },
          },
          required: [
            'summary',
            'explanation',
            'hasProjectChanges',
            'files',
            'diagnostics',
            'setupInstructions',
          ],
        },
      };

      const callModel = (model: string) =>
        Promise.race([
          ai.models.generateContent({
            model,
            contents: { parts },
            config: requestConfig,
          }),
          new Promise<never>((_resolve, reject) =>
            setTimeout(() => reject(new Error('Coding assistant timed out after 22s.')), 22000),
          ),
        ]);

      let response;
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await callModel(CODING_MODEL);
          break;
        } catch (err) {
          lastError = err;
          const text = err instanceof Error ? err.message : String(err);
          const transient =
            text.includes('503') ||
            text.includes('UNAVAILABLE') ||
            text.includes('429');
          if (!transient) {
            throw err;
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      }
      if (!response) {
        const lastText =
          lastError instanceof Error ? lastError.message : String(lastError);
        if (lastText.includes('503') || lastText.includes('UNAVAILABLE')) {
          response = await callModel('gemini-3.1-flash-lite');
        } else {
          throw lastError ?? new Error('No response from Gemini coding model.');
        }
      }

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as CodingAssistResponse;
      const workflowSteps = buildInitialDevWorkflow({
        prompt: safeReq.prompt,
        activeStep: 9,
        tested: false,
      });

      res.json({
        summary: parsed.summary || 'Coding assistance complete',
        explanation: parsed.explanation || '',
        hasProjectChanges: Boolean(parsed.hasProjectChanges),
        files: Array.isArray(parsed.files) ? parsed.files : [],
        diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [],
        setupInstructions: Array.isArray(parsed.setupInstructions)
          ? parsed.setupInstructions
          : [],
        recommendedCommands: Array.isArray(parsed.recommendedCommands)
          ? parsed.recommendedCommands
          : [],
        workflowSteps,
      } satisfies CodingAssistResponse);
    } catch (error) {
      const msg = extractCleanApiError(error);
      res.status(502).json({ error: msg });
    }
  });

  // =========================================================================
  // ULTRON Advanced Developer Mode (/api/dev/*)
  // =========================================================================
  app.get('/api/dev/tree', (req, res) => {
    try {
      const limit = Number(req.query.limit ?? 300);
      res.json({
        entries: developerService.inspectProjectTree(
          Number.isFinite(limit) ? limit : 300,
        ),
        backups: developerService.listBackups(25),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/dev/file', (req, res) => {
    const relativePath =
      typeof req.query.path === 'string' ? req.query.path.trim() : '';
    if (!relativePath) {
      res.status(400).json({ error: 'File path is required.' });
      return;
    }
    try {
      const file = developerService.readProjectFile(relativePath);
      res.json({ file });
    } catch (err) {
      const msg = extractCleanApiError(err);
      const status = msg.includes('Access denied')
        ? 403
        : msg.includes('not found')
          ? 404
          : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/dev/files/mkdir', (req, res) => {
    const relativePath =
      typeof req.body?.relativePath === 'string' ? req.body.relativePath.trim() : '';
    if (!relativePath) {
      res.status(400).json({ error: 'Folder path is required.' });
      return;
    }
    try {
      res.status(201).json(developerService.createFolder(relativePath));
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('Access denied') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/dev/files/write', (req, res) => {
    const relativePath =
      typeof req.body?.relativePath === 'string' ? req.body.relativePath.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string' ? req.body.confirmToken.trim() : undefined;
    if (!relativePath) {
      res.status(400).json({ error: 'File path is required.' });
      return;
    }
    try {
      const result = developerService.writeProjectFile({
        relativePath,
        content,
        confirmToken,
      });
      res.json(result);
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('Access denied') || msg.includes('Protected') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/dev/files/rename', (req, res) => {
    const relativePath =
      typeof req.body?.relativePath === 'string' ? req.body.relativePath.trim() : '';
    const newPath =
      typeof req.body?.newPath === 'string' ? req.body.newPath.trim() : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string' ? req.body.confirmToken.trim() : undefined;
    if (!relativePath || !newPath) {
      res.status(400).json({ error: 'Both relativePath and newPath are required.' });
      return;
    }
    try {
      res.json(
        developerService.renameProjectFile({ relativePath, newPath, confirmToken }),
      );
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('Access denied') || msg.includes('Protected') ? 403 : 400).json({ error: msg });
    }
  });

  app.post('/api/dev/files/delete', (req, res) => {
    const relativePath =
      typeof req.body?.relativePath === 'string' ? req.body.relativePath.trim() : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string' ? req.body.confirmToken.trim() : undefined;
    if (!relativePath) {
      res.status(400).json({ error: 'File path is required.' });
      return;
    }
    try {
      res.json(developerService.deleteProjectFile({ relativePath, confirmToken }));
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('Access denied') || msg.includes('Protected') ? 403 : 400).json({ error: msg });
    }
  });

  app.get('/api/dev/backups', (_req, res) => {
    res.json({ backups: developerService.listBackups(30) });
  });

  app.post('/api/dev/backups/restore', (req, res) => {
    const backupId =
      typeof req.body?.backupId === 'string' ? req.body.backupId.trim() : '';
    if (!backupId) {
      res.status(400).json({ error: 'backupId is required.' });
      return;
    }
    try {
      const result = developerService.restoreBackup(backupId);
      res.json({ ...result, backups: developerService.listBackups(30) });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/dev/terminal/explain', (req, res) => {
    const command =
      typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!command) {
      res.status(400).json({ error: 'Terminal command is required.' });
      return;
    }
    res.json(explainTerminalCommandDeterministic(command));
  });

  app.post('/api/dev/terminal/run', async (req, res) => {
    const command =
      typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string' ? req.body.confirmToken.trim() : undefined;
    if (!command) {
      res.status(400).json({ error: 'Command is required.' });
      return;
    }
    try {
      const result = await developerService.runControlledCommand({
        command,
        confirmToken,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/dev/errors/analyze', async (req, res) => {
    const errorText =
      typeof req.body?.errorText === 'string' ? req.body.errorText : '';
    const activeFilePath =
      typeof req.body?.activeFilePath === 'string' ? req.body.activeFilePath : undefined;
    const files = Array.isArray(req.body?.files) ? req.body.files : undefined;
    try {
      const analysis = await developerService.analyzeError({
        errorText,
        files,
        activeFilePath,
      });
      res.json(analysis);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/dev/scaffold', (req, res) => {
    const rawId =
      typeof req.body?.templateId === 'string' ? req.body.templateId.trim() : '';
    const templateId: DevStackTemplateId =
      rawId === 'python_app' ||
      rawId === 'react_ts' ||
      rawId === 'node_api' ||
      rawId === 'electron_win'
        ? rawId
        : 'html_web';
    const projectName =
      typeof req.body?.projectName === 'string' ? req.body.projectName.trim() : undefined;
    res.json(developerService.scaffoldTemplate({ templateId, projectName }));
  });

  app.post('/api/writing/stream', async (req, res) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets to generate writing.',
      });
      return;
    }

    const body = req.body as Partial<WritingStreamRequest> | undefined;
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Writing instruction is required.' });
      return;
    }

    const safeReq: WritingStreamRequest = {
      prompt,
      category: body?.category ?? 'auto',
      responseLanguage: body?.responseLanguage ?? 'english',
      currentContent:
        typeof body?.currentContent === 'string' ? body.currentContent : undefined,
      currentTitle:
        typeof body?.currentTitle === 'string' ? body.currentTitle : undefined,
      conversationSummary:
        typeof body?.conversationSummary === 'string'
          ? body.conversationSummary
          : undefined,
      isFollowUp: Boolean(body?.isFollowUp),
    };

    const langDirective =
      safeReq.responseLanguage === 'bengali'
        ? 'Write the requested content in natural, fluent Bengali (বাংলা), unless the user explicitly asks for code or another language.'
        : safeReq.responseLanguage === 'mixed'
          ? 'Match the user’s Bengali/English language preference naturally.'
          : 'Write in the exact language requested by the user (English by default, or Bengali if requested).';

    const codeDirective =
      safeReq.category === 'code'
        ? 'Output clean, production-ready code directly without wrapping it in conversational preamble or markdown fences unless writing markdown. Never claim the code was executed.'
        : 'Output ONLY the finished, ready-to-use text directly (email, story, script, application, prompt, document, or message) with NO meta-commentary like "Here is your draft:" and NO instructions on how to write it.';

    const systemInstruction = `You are ULTRON's Intelligent Writing & Code Generation Engine.
${langDirective}
${codeDirective}
Follow exact constraints cleanly. When editing an existing draft, preserve what works and apply the exact requested changes cleanly.`;

    const fullPrompt = safeReq.isFollowUp && safeReq.currentContent
      ? [
          safeReq.currentTitle ? `Document title: ${safeReq.currentTitle}` : '',
          `Category: ${safeReq.category}`,
          safeReq.conversationSummary ? `Context: ${safeReq.conversationSummary}` : '',
          `Current draft:\n---\n${safeReq.currentContent}\n---`,
          `Apply this exact edit instruction and return the complete updated content: ${safeReq.prompt}`,
        ]
          .filter(Boolean)
          .join('\n\n')
      : [
          `Category: ${safeReq.category}`,
          safeReq.conversationSummary ? `Context: ${safeReq.conversationSummary}` : '',
          `Write this completely now: ${safeReq.prompt}`,
        ]
          .filter(Boolean)
          .join('\n\n');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      let stream;
      try {
        stream = await ai.models.generateContentStream({
          model: CODING_MODEL,
          contents: fullPrompt,
          config: { systemInstruction },
        });
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err);
        if (text.includes('503') || text.includes('UNAVAILABLE')) {
          stream = await ai.models.generateContentStream({
            model: 'gemini-3.1-flash-lite',
            contents: fullPrompt,
            config: { systemInstruction },
          });
        } else {
          throw err;
        }
      }

      for await (const chunk of stream) {
        if (chunk.text) {
          writeEvent({ type: 'chunk', text: chunk.text });
        }
      }
      writeEvent({ type: 'done' });
      res.end();
    } catch (error) {
      writeEvent({ type: 'error', error: extractCleanApiError(error) });
      res.end();
    }
  });

  app.get('/api/image/providers', (_req, res) => {
    res.json({
      providers: imageRouter.getProviderStatuses(),
      quotaPolicy:
        'Requests are unlimited on the ULTRON client/server and strictly subject to active upstream provider rate limits and quotas.',
    });
  });

  app.post('/api/image/generate', async (req, res) => {
    const body = req.body as Partial<ImageGenerationRequest> | undefined;
    const rawMode = body?.mode;
    const mode: ImageStudioMode =
      rawMode === 'edit' || rawMode === 'variation' || rawMode === 'enhance'
        ? rawMode
        : 'generate';

    const prompt =
      typeof body?.prompt === 'string' && body.prompt.trim()
        ? body.prompt.trim()
        : mode === 'enhance'
          ? 'Enhance clarity, lighting, and detail'
          : '';

    if (!prompt) {
      res.status(400).json({
        error: 'Image prompt is required.',
        providers: imageRouter.getProviderStatuses(),
      });
      return;
    }
    if (prompt.length > 2000) {
      res.status(400).json({
        error: 'Image prompt must be 2000 characters or fewer.',
        providers: imageRouter.getProviderStatuses(),
      });
      return;
    }

    const style = normalizeImageStyle(body?.style);
    const aspectRatio = normalizeAspectRatio(body?.aspectRatio);
    const quality = normalizeQualityTier(body?.quality);
    const provider = normalizeImageProvider(body?.provider);
    const preserveIdentity = body?.preserveIdentity !== false;

    const refBase64 =
      typeof body?.referenceImageBase64 === 'string'
        ? body.referenceImageBase64.trim()
        : '';
    const refMime =
      typeof body?.referenceMimeType === 'string'
        ? body.referenceMimeType.trim().toLowerCase()
        : '';

    const requiresRef = mode === 'edit' || mode === 'enhance';
    if (requiresRef || refBase64.length > 0) {
      if (!refBase64 || !ALLOWED_IMAGE_MIME_TYPES.has(refMime)) {
        res.status(400).json({
          error:
            'Image editing and enhancement require a valid PNG, JPEG, or WebP reference image.',
          providers: imageRouter.getProviderStatuses(),
        });
        return;
      }

      if (!/^[A-Za-z0-9+/=]+$/.test(refBase64)) {
        res.status(400).json({
          error: 'Reference image data is not valid base64.',
          providers: imageRouter.getProviderStatuses(),
        });
        return;
      }

      const decodedBytes = Buffer.byteLength(refBase64, 'base64');
      if (decodedBytes === 0 || decodedBytes > 8 * 1024 * 1024) {
        res.status(400).json({
          error: 'Reference image must be 8 MB or smaller.',
          providers: imageRouter.getProviderStatuses(),
        });
        return;
      }
    }

    try {
      const result = await imageRouter.generate({
        mode,
        prompt,
        style,
        aspectRatio,
        quality,
        provider,
        preserveIdentity,
        referenceImageBase64: refBase64 || undefined,
        referenceMimeType: refMime || undefined,
      });

      res.json({
        result,
        providers: imageRouter.getProviderStatuses(),
      });
    } catch (error) {
      const providers = imageRouter.getProviderStatuses();
      if (error instanceof ProviderRateLimitError) {
        res.status(error.statusCode).json({
          error: error.message,
          retryAfterSec: error.retryAfterSec,
          providers,
        });
        return;
      }
      res.status(502).json({
        error: extractCleanApiError(error),
        providers,
      });
    }
  });

  // =========================================================================
  // ULTRON Advanced PC Control System (/api/pc/*)
  // =========================================================================
  const VALID_PC_ROOTS = new Set<PcRootKey>([
    'workspace',
    'downloads',
    'documents',
    'desktop',
    'pictures',
    'screenshots',
  ]);
  const normalizePcRoot = (raw: unknown, fallback: PcRootKey = 'workspace'): PcRootKey =>
    typeof raw === 'string' && VALID_PC_ROOTS.has(raw as PcRootKey)
      ? (raw as PcRootKey)
      : fallback;

  app.get('/api/pc/status', (_req, res) => {
    try {
      res.json({
        status: pcControlService.getSystemStatus(),
        permissions: pcControlService.getPermissions(),
        logs: pcControlService.getLogs(40),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/pc/permissions', (_req, res) => {
    res.json({ permissions: pcControlService.getPermissions() });
  });

  app.patch('/api/pc/permissions', (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Partial<PcPermissionsConfig> = {};
      const keys: Array<keyof PcPermissionsConfig> = [
        'allowAppLaunch',
        'allowAppClose',
        'allowFileRead',
        'allowFileWrite',
        'allowFileDelete',
        'allowCommandExecution',
        'allowVolumeAndMedia',
        'allowScreenshotCapture',
        'allowPowerActions',
        'requireConfirmForCloseApp',
        'requireConfirmForDeleteOrOverwrite',
        'requireConfirmForShareScreenshot',
      ];
      for (const k of keys) {
        if (typeof body[k] === 'boolean') {
          patch[k] = body[k] as boolean;
        }
      }
      const permissions = pcControlService.updatePermissions(patch);
      res.json({ permissions, logs: pcControlService.getLogs(40) });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/pc/logs', (req, res) => {
    const limit = Number(req.query.limit ?? 60);
    res.json({
      logs: pcControlService.getLogs(Number.isFinite(limit) ? limit : 60),
    });
  });

  app.get('/api/pc/apps', async (_req, res) => {
    try {
      const result = await pcControlService.listApplicationsAndProcesses();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/pc/apps/open', async (req, res) => {
    const appQuery =
      typeof req.body?.appQuery === 'string' ? req.body.appQuery.trim() : '';
    if (!appQuery) {
      res.status(400).json({ error: 'Application name is required.' });
      return;
    }
    try {
      const result = await pcControlService.openApplication(appQuery);
      res.json(result);
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/apps/focus', async (req, res) => {
    const appQuery =
      typeof req.body?.appQuery === 'string' ? req.body.appQuery.trim() : '';
    if (!appQuery) {
      res.status(400).json({ error: 'Application name is required.' });
      return;
    }
    try {
      const result = await pcControlService.focusApplication(appQuery);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/pc/apps/close', async (req, res) => {
    const appQuery =
      typeof req.body?.appQuery === 'string' ? req.body.appQuery.trim() : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string'
        ? req.body.confirmToken.trim()
        : undefined;
    if (!appQuery) {
      res.status(400).json({ error: 'Application name is required.' });
      return;
    }
    try {
      const result = await pcControlService.closeApplication(
        appQuery,
        confirmToken,
      );
      res.json(result);
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/pc/files/list', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.query.rootKey, 'workspace');
      const relativePath =
        typeof req.query.relativePath === 'string' ? req.query.relativePath : '';
      res.json(pcControlService.listDirectory(rootKey, relativePath));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/pc/files/search', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.query.rootKey, 'workspace');
      const query = typeof req.query.query === 'string' ? req.query.query : '';
      res.json({ entries: pcControlService.searchFiles(query, rootKey) });
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/pc/files/read', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.query.rootKey, 'workspace');
      const relativePath =
        typeof req.query.relativePath === 'string' ? req.query.relativePath : '';
      if (!relativePath) {
        res.status(400).json({ error: 'File path is required.' });
        return;
      }
      res.json(pcControlService.readDocument(rootKey, relativePath));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/pc/files/info', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.query.rootKey, 'workspace');
      const relativePath =
        typeof req.query.relativePath === 'string' ? req.query.relativePath : '';
      res.json(pcControlService.getFileInfo(rootKey, relativePath));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/mkdir', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.body?.rootKey, 'workspace');
      const relativePath =
        typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      res.status(201).json(pcControlService.createFolder(rootKey, relativePath));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/write', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.body?.rootKey, 'workspace');
      const relativePath =
        typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      const content =
        typeof req.body?.content === 'string' ? req.body.content : '';
      const confirmToken =
        typeof req.body?.confirmToken === 'string'
          ? req.body.confirmToken
          : undefined;
      if (!relativePath) {
        res.status(400).json({ error: 'File path is required.' });
        return;
      }
      res.json(
        pcControlService.writeTextFile({
          rootKey,
          relativePath,
          content,
          confirmToken,
        }),
      );
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/rename', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.body?.rootKey, 'workspace');
      const relativePath =
        typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      const newName =
        typeof req.body?.newName === 'string' ? req.body.newName : '';
      const confirmToken =
        typeof req.body?.confirmToken === 'string'
          ? req.body.confirmToken
          : undefined;
      res.json(
        pcControlService.renameEntry(
          rootKey,
          relativePath,
          newName,
          confirmToken,
        ),
      );
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/copy-move', (req, res) => {
    try {
      const operation = req.body?.operation === 'move' ? 'move' : 'copy';
      const sourceRoot = normalizePcRoot(req.body?.sourceRoot, 'workspace');
      const destRoot = normalizePcRoot(req.body?.destRoot, sourceRoot);
      const sourcePath =
        typeof req.body?.sourcePath === 'string' ? req.body.sourcePath : '';
      const destPath =
        typeof req.body?.destPath === 'string' ? req.body.destPath : '';
      const confirmToken =
        typeof req.body?.confirmToken === 'string'
          ? req.body.confirmToken
          : undefined;
      res.json(
        pcControlService.copyOrMoveEntry({
          operation,
          sourceRoot,
          sourcePath,
          destRoot,
          destPath,
          confirmToken,
        }),
      );
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/delete', (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.body?.rootKey, 'workspace');
      const relativePath =
        typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      const confirmToken =
        typeof req.body?.confirmToken === 'string'
          ? req.body.confirmToken
          : undefined;
      res.json(
        pcControlService.deleteEntry(rootKey, relativePath, confirmToken),
      );
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') || message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/files/open-folder', async (req, res) => {
    try {
      const rootKey = normalizePcRoot(req.body?.rootKey, 'workspace');
      const relativePath =
        typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      res.json(await pcControlService.openFolder(rootKey, relativePath));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('Access denied') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/web/open', async (req, res) => {
    const rawAction = req.body?.action;
    const action =
      rawAction === 'google_search' ||
      rawAction === 'youtube_open' ||
      rawAction === 'youtube_search'
        ? rawAction
        : 'open';
    const queryOrUrl =
      typeof req.body?.queryOrUrl === 'string' ? req.body.queryOrUrl : '';
    try {
      res.json(await pcControlService.openWebTarget({ action, queryOrUrl }));
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/pc/volume', async (_req, res) => {
    res.json(await pcControlService.getVolumeState());
  });

  app.post('/api/pc/volume', async (req, res) => {
    const rawAction = req.body?.action;
    const action =
      rawAction === 'up' ||
      rawAction === 'down' ||
      rawAction === 'mute' ||
      rawAction === 'unmute'
        ? rawAction
        : 'set';
    const level =
      typeof req.body?.level === 'number' ? req.body.level : undefined;
    try {
      res.json(await pcControlService.setVolume({ action, level }));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/media', async (req, res) => {
    const raw = req.body?.action;
    const action: PcMediaAction =
      raw === 'next' || raw === 'previous' || raw === 'stop'
        ? raw
        : 'play_pause';
    try {
      res.json(await pcControlService.controlMedia(action));
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.get('/api/pc/screenshot/list', (_req, res) => {
    try {
      res.json({
        folderRoot: pcControlService.getSystemStatus().screenshotFolderRoot,
        screenshots: pcControlService.listScreenshots(),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/pc/screenshot/folder', (req, res) => {
    const rootKey = normalizePcRoot(req.body?.rootKey, 'screenshots');
    const saved = pcControlService.setScreenshotFolder(rootKey);
    res.json({ screenshotFolderRoot: saved });
  });

  app.post('/api/pc/screenshot', async (req, res) => {
    const mode: PcScreenshotMode =
      req.body?.mode === 'active_window' ? 'active_window' : 'desktop';
    const rootKey = req.body?.rootKey
      ? normalizePcRoot(req.body.rootKey, 'screenshots')
      : undefined;
    const capturedPngBase64 =
      typeof req.body?.capturedPngBase64 === 'string'
        ? req.body.capturedPngBase64
        : undefined;
    try {
      const shot = await pcControlService.captureScreenshot({
        mode,
        rootKey,
        capturedPngBase64,
      });
      res.json(shot);
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  app.post('/api/pc/screenshot/share', (req, res) => {
    const screenshotId =
      typeof req.body?.screenshotId === 'string' ? req.body.screenshotId : '';
    const confirmToken =
      typeof req.body?.confirmToken === 'string'
        ? req.body.confirmToken
        : undefined;
    if (!screenshotId) {
      res.status(400).json({ error: 'Screenshot ID is required.' });
      return;
    }
    res.json(
      pcControlService.requestOrConfirmShareScreenshot({
        screenshotId,
        confirmToken,
      }),
    );
  });

  app.post('/api/pc/command', async (req, res) => {
    const command =
      typeof req.body?.command === 'string' ? req.body.command : '';
    const shell: PcCommandShell =
      req.body?.shell === 'cmd' ? 'cmd' : 'powershell';
    const result = await pcControlService.executeApprovedCommand(command, shell);
    res.status(result.allowed ? 200 : 403).json(result);
  });

  app.post('/api/pc/power', async (req, res) => {
    const raw = req.body?.action;
    const action: PcPowerAction =
      raw === 'restart' || raw === 'cancel' ? raw : 'shutdown';
    const confirmToken =
      typeof req.body?.confirmToken === 'string'
        ? req.body.confirmToken
        : undefined;
    const delaySeconds =
      typeof req.body?.delaySeconds === 'number'
        ? req.body.delaySeconds
        : undefined;
    try {
      const result = await pcControlService.executePowerAction({
        action,
        confirmToken,
        delaySeconds,
      });
      res.json(result);
    } catch (err) {
      const message = extractCleanApiError(err);
      res.status(message.includes('disabled') ? 403 : 400).json({ error: message });
    }
  });

  // =========================================================================
  // ULTRON Advanced Internet & Research System (/api/research/*)
  // =========================================================================
  app.post('/api/research/search', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }
    try {
      const data = await researchService.searchLiveWeb(query);
      res.json(data);
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('rate limit') ? 429 : 502).json({ error: msg });
    }
  });

  app.get('/api/research/news', async (req, res) => {
    const category =
      typeof req.query.category === 'string' ? req.query.category : 'breaking';
    const query = typeof req.query.query === 'string' ? req.query.query : '';
    try {
      const data = await researchService.fetchNews(category, query);
      res.json(data);
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('rate limit') ? 429 : 502).json({ error: msg });
    }
  });

  app.get('/api/research/weather', async (req, res) => {
    const location =
      typeof req.query.location === 'string' ? req.query.location.trim() : '';
    const lat =
      typeof req.query.lat === 'string' && req.query.lat.trim() !== ''
        ? Number(req.query.lat)
        : undefined;
    const lon =
      typeof req.query.lon === 'string' && req.query.lon.trim() !== ''
        ? Number(req.query.lon)
        : undefined;
    try {
      const data = await researchService.getWeather({ location, lat, lon });
      res.json(data);
    } catch (err) {
      const msg = extractCleanApiError(err);
      const status = msg.includes('required') || msg.includes('find location') ? 400 : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/research/wikipedia', async (req, res) => {
    const query =
      typeof req.query.query === 'string' ? req.query.query.trim() : '';
    const simple = req.query.simple !== 'false';
    if (!query) {
      res.status(400).json({ error: 'Wikipedia query is required.' });
      return;
    }
    try {
      const data = await researchService.searchWikipedia(query, simple);
      res.json(data);
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('No Wikipedia article') ? 404 : 502).json({ error: msg });
    }
  });

  app.get('/api/research/youtube', async (req, res) => {
    const query =
      typeof req.query.query === 'string' ? req.query.query.trim() : '';
    if (!query) {
      res.status(400).json({ error: 'YouTube search query is required.' });
      return;
    }
    try {
      const data = await researchService.searchYouTube(query);
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/research/summarize', async (req, res) => {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const length = req.body?.length;
    const focusQuery =
      typeof req.body?.focusQuery === 'string' ? req.body.focusQuery : '';
    if (!url) {
      res.status(400).json({ error: 'Website URL is required.' });
      return;
    }
    try {
      const data = await researchService.summarizeWebsite({
        url,
        length,
        focusQuery,
      });
      res.json(data);
    } catch (err) {
      const msg = extractCleanApiError(err);
      const status =
        msg.includes('Private') ||
        msg.includes('Only public') ||
        msg.includes('blocked') ||
        msg.includes('Invalid URL')
          ? 400
          : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/research/deep', async (req, res) => {
    const topic =
      typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    if (!topic) {
      res.status(400).json({ error: 'Research topic is required.' });
      return;
    }
    try {
      const data = await researchService.runDeepResearch(topic);
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/research/fact-check', async (req, res) => {
    const claim =
      typeof req.body?.claim === 'string' ? req.body.claim.trim() : '';
    if (!claim) {
      res.status(400).json({ error: 'Claim to fact-check is required.' });
      return;
    }
    try {
      const data = await researchService.factCheckClaim(claim);
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/research/history', (req, res) => {
    const limit = Number(req.query.limit ?? 40);
    res.json({
      history: researchService.listHistory(Number.isFinite(limit) ? limit : 40),
    });
  });

  app.delete('/api/research/history/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const deleted = researchService.deleteHistoryEntry(id);
    if (!deleted) {
      res.status(404).json({ error: 'History item not found.' });
      return;
    }
    res.json({ success: true, history: researchService.listHistory(40) });
  });

  app.delete('/api/research/history', (_req, res) => {
    researchService.clearHistory();
    res.json({ success: true, history: [] });
  });

  // =========================================================================
  // ULTRON Advanced Computer Vision & Visual Intelligence (/api/vision/*)
  // =========================================================================
  app.post('/api/vision/analyze', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const imageDataUrlOrBase64 =
      typeof body?.imageDataUrlOrBase64 === 'string'
        ? body.imageDataUrlOrBase64
        : '';
    if (!imageDataUrlOrBase64.trim()) {
      res.status(400).json({ error: 'An image, screenshot, or camera frame is required.' });
      return;
    }
    try {
      const result = await visionService.analyzeImage({
        imageDataUrlOrBase64,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        mode:
          body.mode === 'screenshot' ||
          body.mode === 'objects' ||
          body.mode === 'ocr' ||
          body.mode === 'vqa'
            ? body.mode
            : 'general',
        source:
          body.source === 'camera' ||
          body.source === 'screen' ||
          body.source === 'pc_screenshot'
            ? body.source
            : 'upload',
        label: typeof body.label === 'string' ? body.label : undefined,
        question: typeof body.question === 'string' ? body.question : undefined,
        responseLanguage:
          typeof body.responseLanguage === 'string' ? body.responseLanguage : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = extractCleanApiError(err);
      const isBadInput =
        msg.includes('Unsupported image') ||
        msg.includes('exceeds') ||
        msg.includes('empty') ||
        msg.includes('malformed') ||
        msg.includes('binary header');
      const status = isBadInput ? 400 : msg.includes('429') || msg.toLowerCase().includes('quota') ? 429 : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/vision/ocr', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const imageDataUrlOrBase64 =
      typeof body?.imageDataUrlOrBase64 === 'string'
        ? body.imageDataUrlOrBase64
        : '';
    if (!imageDataUrlOrBase64.trim()) {
      res.status(400).json({ error: 'An image or screenshot is required for OCR.' });
      return;
    }
    try {
      const result = await visionService.extractOcr({
        imageDataUrlOrBase64,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        label: typeof body.label === 'string' ? body.label : undefined,
        engine:
          body.engine === 'gemini' || body.engine === 'tesseract'
            ? body.engine
            : 'auto',
        languageHint:
          typeof body.languageHint === 'string' ? body.languageHint : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = extractCleanApiError(err);
      const isBadInput =
        msg.includes('Unsupported image') ||
        msg.includes('exceeds') ||
        msg.includes('empty') ||
        msg.includes('binary header');
      const status = isBadInput ? 400 : msg.includes('429') || msg.toLowerCase().includes('quota') ? 429 : 502;
      res.status(status).json({ error: msg });
    }
  });

  app.post('/api/vision/document', async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const filename =
      typeof body?.filename === 'string' ? body.filename.trim() : '';
    if (!filename) {
      res.status(400).json({ error: 'Document filename is required.' });
      return;
    }
    try {
      const result = await visionService.analyzeDocument({
        filename,
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        contentBase64:
          typeof body.contentBase64 === 'string' ? body.contentBase64 : undefined,
        rawText: typeof body.rawText === 'string' ? body.rawText : undefined,
        question: typeof body.question === 'string' ? body.question : undefined,
        sectionQuery:
          typeof body.sectionQuery === 'string' ? body.sectionQuery : undefined,
        responseLanguage:
          typeof body.responseLanguage === 'string' ? body.responseLanguage : undefined,
      });
      res.json(result);
    } catch (err) {
      const msg = extractCleanApiError(err);
      const isBadInput =
        msg.includes('Unsupported') ||
        msg.includes('blocked') ||
        msg.includes('exceeds') ||
        msg.includes('empty') ||
        msg.includes('required');
      res.status(isBadInput ? 400 : 502).json({ error: msg });
    }
  });

  app.get('/api/vision/history', (req, res) => {
    const limit = Number(req.query.limit ?? 40);
    res.json({
      history: visionService.listHistory(Number.isFinite(limit) ? limit : 40),
    });
  });

  app.delete('/api/vision/history/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const deleted = visionService.deleteHistoryEntry(id);
    if (!deleted) {
      res.status(404).json({ error: 'Vision history entry not found.' });
      return;
    }
    res.json({ success: true, history: visionService.listHistory(40) });
  });

  app.delete('/api/vision/history', (_req, res) => {
    visionService.clearHistory();
    res.json({ success: true, history: [] });
  });

  // =========================================================================
  // ULTRON Advanced Personal Assistant Mode (/api/assistant/*)
  // =========================================================================
  const extractConfirmToken = (req: express.Request): string | undefined => {
    const bodyToken =
      typeof req.body?.confirmToken === 'string'
        ? req.body.confirmToken
        : typeof req.body?.token === 'string'
          ? req.body.token
          : undefined;
    const headerToken = req.header('x-assistant-confirm-token');
    const queryToken =
      typeof req.query.confirmToken === 'string' ? req.query.confirmToken : undefined;
    const raw = (bodyToken || headerToken || queryToken || '').trim();
    return raw || undefined;
  };

  const extractBearerToken = (req: express.Request): string => {
    const auth = req.header('authorization') || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    return m ? m[1]!.trim() : '';
  };

  app.get('/api/assistant/overview', (req, res) => {
    try {
      const tz =
        typeof req.query.timezone === 'string' && req.query.timezone.trim()
          ? req.query.timezone.trim()
          : undefined;
      res.json(assistantStore.getOverviewSnapshot(tz));
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/assistant/planner/briefing', async (req, res) => {
    try {
      const tz =
        typeof req.body?.timezone === 'string' ? req.body.timezone.trim() : undefined;
      const focusPrompt =
        typeof req.body?.focusPrompt === 'string' ? req.body.focusPrompt : undefined;
      const briefing = await assistantService.generateDailyBriefing({
        timezone: tz,
        focusPrompt,
      });
      res.json(briefing);
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/assistant/projects/suggest', async (req, res) => {
    const projectName =
      typeof req.body?.projectName === 'string' ? req.body.projectName.trim() : '';
    if (!projectName) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    try {
      const subtasks = await assistantService.suggestProjectBreakdown({
        projectName,
        description:
          typeof req.body?.description === 'string' ? req.body.description : undefined,
        deadlineAt:
          typeof req.body?.deadlineAt === 'number' ? req.body.deadlineAt : null,
      });
      res.json({ subtasks });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  // Reminders
  app.post('/api/assistant/reminders', (req, res) => {
    try {
      const remindAt = Number(req.body?.remindAt);
      if (!Number.isFinite(remindAt)) {
        res.status(400).json({ error: 'Valid reminder timestamp is required.' });
        return;
      }
      const reminder = assistantStore.createReminder({
        title: String(req.body?.title ?? ''),
        notes: typeof req.body?.notes === 'string' ? req.body.notes : '',
        remindAt,
        recurrence: req.body?.recurrence,
        timezone:
          typeof req.body?.timezone === 'string' ? req.body.timezone : undefined,
      });
      res.status(201).json({ reminder });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/reminders/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const updated = assistantStore.updateReminder(id, req.body ?? {});
      if (!updated) {
        res.status(404).json({ error: 'Reminder not found.' });
        return;
      }
      res.json({ reminder: updated });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/assistant/reminders/:id/complete', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.completeReminder(id);
    if (!out) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    res.json(out);
  });

  app.post('/api/assistant/reminders/:id/snooze', (req, res) => {
    const id = String(req.params.id || '').trim();
    const minutes =
      typeof req.body?.minutes === 'number' ? req.body.minutes : 10;
    const reminder = assistantStore.snoozeReminder(id, minutes);
    if (!reminder) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    res.json({ reminder });
  });

  app.delete('/api/assistant/reminders/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.deleteReminder(id, extractConfirmToken(req));
    if (out.challenge) {
      res.status(409).json(out.challenge);
      return;
    }
    if (!out.deleted) {
      res.status(404).json({ error: 'Reminder not found.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  // Calendar Events
  app.post('/api/assistant/events', (req, res) => {
    try {
      const startAt = Number(req.body?.startAt);
      if (!Number.isFinite(startAt)) {
        res.status(400).json({ error: 'Valid event startAt timestamp is required.' });
        return;
      }
      const event = assistantStore.createEvent({
        title: String(req.body?.title ?? ''),
        description:
          typeof req.body?.description === 'string' ? req.body.description : '',
        startAt,
        endAt:
          typeof req.body?.endAt === 'number' && Number.isFinite(req.body.endAt)
            ? req.body.endAt
            : undefined,
        allDay: Boolean(req.body?.allDay),
        location:
          typeof req.body?.location === 'string' ? req.body.location : '',
        reminderMinutes:
          typeof req.body?.reminderMinutes === 'number'
            ? req.body.reminderMinutes
            : 15,
        recurrence: req.body?.recurrence,
      });
      res.status(201).json({ event });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/events/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const event = assistantStore.updateEvent(id, req.body ?? {});
      if (!event) {
        res.status(404).json({ error: 'Calendar event not found.' });
        return;
      }
      res.json({ event });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.delete('/api/assistant/events/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.deleteEvent(id, extractConfirmToken(req));
    if (out.challenge) {
      res.status(409).json(out.challenge);
      return;
    }
    if (!out.deleted) {
      res.status(404).json({ error: 'Calendar event not found.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  app.post('/api/assistant/google-calendar/sync', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in with Google Calendar first to sync.' });
      return;
    }
    try {
      const result = await assistantService.syncGoogleCalendarEvents(token);
      res.json(result);
    } catch (err) {
      const msg = extractCleanApiError(err);
      res.status(msg.includes('expired') ? 401 : 502).json({ error: msg });
    }
  });

  app.post('/api/assistant/google-calendar/events', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in with Google Calendar first.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const startAt = Number(req.body?.startAt);
    const endAt =
      typeof req.body?.endAt === 'number' && Number.isFinite(req.body.endAt)
        ? req.body.endAt
        : startAt + 3_600_000;
    if (!title || !Number.isFinite(startAt)) {
      res.status(400).json({ error: 'Title and valid startAt timestamp are required.' });
      return;
    }
    try {
      const out = await assistantService.createGoogleCalendarEvent({
        accessToken: token,
        title,
        description:
          typeof req.body?.description === 'string' ? req.body.description : '',
        location: typeof req.body?.location === 'string' ? req.body.location : '',
        startAt,
        endAt,
        allDay: Boolean(req.body?.allDay),
        confirmToken: extractConfirmToken(req),
      });
      if (!out.created) {
        res.status(409).json(out.challenge);
        return;
      }
      res.status(201).json({ event: out.event });
    } catch (err) {
      res.status(502).json({ error: extractCleanApiError(err) });
    }
  });

  app.delete('/api/assistant/google-calendar/events/:id', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sign in with Google Calendar first.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    try {
      const out = await assistantService.deleteGoogleCalendarEvent({
        accessToken: token,
        localEventId: id,
        confirmToken: extractConfirmToken(req),
      });
      if (out.challenge) {
        res.status(409).json(out.challenge);
        return;
      }
      if (!out.deleted) {
        res.status(404).json({ error: 'Google Calendar event not found.' });
        return;
      }
      res.json({ success: true, deletedId: id });
    } catch (err) {
      res.status(502).json({ error: extractCleanApiError(err) });
    }
  });

  // Tasks & Projects
  app.post('/api/assistant/tasks', (req, res) => {
    try {
      const task = assistantStore.createTask({
        title: String(req.body?.title ?? ''),
        description:
          typeof req.body?.description === 'string' ? req.body.description : '',
        priority: req.body?.priority,
        category: typeof req.body?.category === 'string' ? req.body.category : 'General',
        deadlineAt:
          typeof req.body?.deadlineAt === 'number' && Number.isFinite(req.body.deadlineAt)
            ? req.body.deadlineAt
            : null,
        projectId:
          typeof req.body?.projectId === 'string' && req.body.projectId.trim()
            ? req.body.projectId.trim()
            : null,
      });
      res.status(201).json({ task, projects: assistantStore.listProjects() });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/tasks/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const task = assistantStore.updateTask(id, req.body ?? {});
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      res.json({ task, projects: assistantStore.listProjects() });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.delete('/api/assistant/tasks/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.deleteTask(id, extractConfirmToken(req));
    if (out.challenge) {
      res.status(409).json(out.challenge);
      return;
    }
    if (!out.deleted) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ success: true, deletedId: id, projects: assistantStore.listProjects() });
  });

  app.post('/api/assistant/projects', (req, res) => {
    try {
      const project = assistantStore.createProject({
        name: String(req.body?.name ?? ''),
        description:
          typeof req.body?.description === 'string' ? req.body.description : '',
        deadlineAt:
          typeof req.body?.deadlineAt === 'number' && Number.isFinite(req.body.deadlineAt)
            ? req.body.deadlineAt
            : null,
        subtasks: Array.isArray(req.body?.subtasks) ? req.body.subtasks : undefined,
      });
      res.status(201).json({
        project,
        tasks: assistantStore.listTasks(),
        projects: assistantStore.listProjects(),
      });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/projects/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const project = assistantStore.updateProject(id, req.body ?? {});
      if (!project) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      res.json({ project, projects: assistantStore.listProjects() });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.delete('/api/assistant/projects/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.deleteProject(id, extractConfirmToken(req));
    if (out.challenge) {
      res.status(409).json(out.challenge);
      return;
    }
    if (!out.deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  // Alarms
  app.post('/api/assistant/alarms', (req, res) => {
    try {
      const alarm = assistantStore.createAlarm({
        label: typeof req.body?.label === 'string' ? req.body.label : 'Alarm',
        timeHhmm: String(req.body?.timeHhmm ?? ''),
        repeatDays: Array.isArray(req.body?.repeatDays)
          ? req.body.repeatDays.filter((x: unknown): x is string => typeof x === 'string')
          : [],
        enabled: req.body?.enabled !== false,
        soundId: req.body?.soundId,
        snoozeMinutes:
          typeof req.body?.snoozeMinutes === 'number' ? req.body.snoozeMinutes : 5,
      });
      res.status(201).json({ alarm });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/alarms/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const alarm = assistantStore.updateAlarm(id, req.body ?? {});
      if (!alarm) {
        res.status(404).json({ error: 'Alarm not found.' });
        return;
      }
      res.json({ alarm });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/assistant/alarms/:id/snooze', (req, res) => {
    const id = String(req.params.id || '').trim();
    const minutes =
      typeof req.body?.minutes === 'number' ? req.body.minutes : undefined;
    const alarm = assistantStore.snoozeAlarm(id, minutes);
    if (!alarm) {
      res.status(404).json({ error: 'Alarm not found.' });
      return;
    }
    res.json({ alarm });
  });

  app.post('/api/assistant/alarms/:id/triggered', (req, res) => {
    const id = String(req.params.id || '').trim();
    const alarm = assistantStore.markAlarmTriggered(id);
    if (!alarm) {
      res.status(404).json({ error: 'Alarm not found.' });
      return;
    }
    res.json({ alarm });
  });

  app.delete('/api/assistant/alarms/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const deleted = assistantStore.deleteAlarm(id);
    if (!deleted) {
      res.status(404).json({ error: 'Alarm not found.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  // Notes
  app.post('/api/assistant/notes', (req, res) => {
    try {
      const note = assistantStore.createNote({
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        content: String(req.body?.content ?? ''),
        folder: typeof req.body?.folder === 'string' ? req.body.folder : 'General',
        pinned: Boolean(req.body?.pinned),
        tags: Array.isArray(req.body?.tags)
          ? req.body.tags.filter((x: unknown): x is string => typeof x === 'string')
          : [],
      });
      res.status(201).json({ note });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.patch('/api/assistant/notes/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const note = assistantStore.updateNote(id, req.body ?? {});
      if (!note) {
        res.status(404).json({ error: 'Note not found.' });
        return;
      }
      res.json({ note });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.delete('/api/assistant/notes/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const out = assistantStore.deleteNote(id, extractConfirmToken(req));
    if (out.challenge) {
      res.status(409).json(out.challenge);
      return;
    }
    if (!out.deleted) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  // Conversation History (backed by MemoryStore conversations & turns — distinct from saved memories)
  app.get('/api/assistant/conversations', (req, res) => {
    try {
      const query = typeof req.query.query === 'string' ? req.query.query : '';
      const limit = Number(req.query.limit ?? 80);
      res.json({
        conversations: memoryStore.listConversations({
          query,
          limit: Number.isFinite(limit) ? limit : 80,
        }),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/assistant/conversations/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const detail = memoryStore.getConversationDetail(id);
    if (!detail) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(detail);
  });

  app.patch('/api/assistant/conversations/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const title = typeof req.body?.title === 'string' ? req.body.title : '';
    try {
      const updated = memoryStore.renameConversation(id, title);
      if (!updated) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      res.json({ conversation: updated });
    } catch (err) {
      res.status(400).json({ error: extractCleanApiError(err) });
    }
  });

  app.post('/api/assistant/conversations/:id/continue', (req, res) => {
    const id = String(req.params.id || '').trim();
    const ctx = memoryStore.buildConversationContinueContext(id);
    if (!ctx) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json(ctx);
  });

  app.delete('/api/assistant/conversations/:id', (req, res) => {
    const id = String(req.params.id || '').trim();
    const token = extractConfirmToken(req);
    if (!token) {
      const reqDel = memoryStore.requestDeleteConversationConfirmation(id);
      if (!reqDel) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      res.status(409).json({
        requiresConfirmation: true,
        confirmToken: reqDel.token,
        entityType: 'conversation',
        action: 'delete',
        targetId: id,
        question: `Delete conversation "${reqDel.title}" permanently? (Saved long-term memories will stay separate.)`,
        expiresAt: Date.now() + 5 * 60_000,
      });
      return;
    }
    const deleted = memoryStore.confirmDeleteConversation(id, token);
    if (!deleted) {
      res.status(403).json({ error: 'Invalid or expired confirmation token.' });
      return;
    }
    res.json({ success: true, deletedId: id });
  });

  // Assistant SQLite Backup & Export
  app.post('/api/assistant/backup', async (_req, res) => {
    try {
      const backupInfo = await assistantStore.createBackup();
      res.json({
        backup: backupInfo,
        backups: assistantStore.listBackups(),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  app.get('/api/assistant/export', (req, res) => {
    try {
      const tz =
        typeof req.query.timezone === 'string' && req.query.timezone.trim()
          ? req.query.timezone.trim()
          : undefined;
      res.json({
        assistantData: assistantStore.getOverviewSnapshot(tz),
        conversations: memoryStore.listConversations({ limit: 200 }),
      });
    } catch (err) {
      res.status(500).json({ error: extractCleanApiError(err) });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/live' });

  wss.on('connection', async (clientWs) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      sendJson(clientWs, {
        type: 'error',
        message:
          'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets to connect ULTRON.',
      });
      clientWs.close(1008, 'Missing API key');
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let liveSession: Session | null = null;
    let isClosing = false;
    const conversationId = memoryStore.startConversation();
    let userTurnBuffer = '';
    let ultronTurnBuffer = '';

    const flushTurnToMemory = async () => {
      const uText = userTurnBuffer.trim();
      const aText = ultronTurnBuffer.trim();
      userTurnBuffer = '';
      ultronTurnBuffer = '';
      if (!uText && !aText) return;
      try {
        const ingested = await memoryStore.ingestConversationTurn({
          conversationId,
          userMessage: uText,
          ultronResponse: aText,
        });
        if (ingested.savedMemory) {
          sendJson(clientWs, {
            type: 'memorySynced',
            memoryId: ingested.savedMemory.id,
            summary: ingested.savedMemory.summary,
            category: ingested.savedMemory.category,
          });
        }
      } catch {
        // Non-blocking background persistence
      }
    };

    const closeAll = () => {
      if (isClosing) return;
      isClosing = true;
      void flushTurnToMemory().finally(() => {
        memoryStore.endConversation(conversationId);
      });
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
      if (
        clientWs.readyState === WebSocket.OPEN ||
        clientWs.readyState === WebSocket.CONNECTING
      ) {
        clientWs.close();
      }
    };

    try {
      const persistedMemoryContext = memoryStore.buildSessionMemoryPrompt(16);
      const assistantSnap = assistantStore.getOverviewSnapshot();
      const dailySummary = buildDeterministicDailyPlan({
        timezone: assistantSnap.timezone,
        events: assistantSnap.events,
        reminders: assistantSnap.reminders,
        tasks: assistantSnap.tasks,
        projects: assistantSnap.projects,
        notes: assistantSnap.notes,
      });
      const scheduleContext = `PERSONAL ASSISTANT SNAPSHOT (${dailySummary.headline}):
- Briefing: ${dailySummary.morningBriefing}
- Active Alarms: ${assistantSnap.alarms.filter((a) => a.enabled).length}
- Notes Saved: ${assistantSnap.notes.length}`;
      liveSession = await ai.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          systemInstruction: `${ULTRON_SYSTEM_PROMPT}\n\n${persistedMemoryContext}\n\n${scheduleContext}`,
          tools: [{ functionDeclarations: ULTRON_TOOL_DECLARATIONS }],
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            const inText = message.serverContent?.inputTranscription?.text;
            if (inText) {
              userTurnBuffer = `${userTurnBuffer} ${inText}`.trim();
              sendJson(clientWs, { type: 'inputTranscript', text: inText });
            }

            const outText = message.serverContent?.outputTranscription?.text;
            if (outText) {
              ultronTurnBuffer = `${ultronTurnBuffer} ${outText}`.trim();
              sendJson(clientWs, { type: 'outputTranscript', text: outText });
            }

            if (message.serverContent?.interrupted) {
              sendJson(clientWs, { type: 'interrupted' });
            }

            if (message.serverContent?.turnComplete) {
              void flushTurnToMemory();
              sendJson(clientWs, { type: 'turnComplete' });
            }

            const rawCalls = message.toolCall?.functionCalls ?? [];
            if (rawCalls.length > 0) {
              const functionCalls: ToolCallItem[] = rawCalls.map((call, i) => ({
                id: call.id || `call-${Date.now()}-${i}`,
                name: call.name || '',
                args: (call.args as Record<string, unknown>) ?? {},
              }));
              sendJson(clientWs, { type: 'toolCall', functionCalls });
            }
          },
          onerror: (err: ErrorEvent) => {
            sendJson(clientWs, {
              type: 'error',
              message: err?.message || 'Gemini Live connection error.',
            });
            closeAll();
          },
          onclose: (event: CloseEvent) => {
            if (!isClosing && event?.reason) {
              sendJson(clientWs, {
                type: 'error',
                message: `Live session ended: ${event.reason}`,
              });
            }
            closeAll();
          },
        },
      });

      if (clientWs.readyState === WebSocket.OPEN) {
        sendJson(clientWs, { type: 'ready' });
      } else {
        closeAll();
        return;
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to connect to Gemini Live API.';
      sendJson(clientWs, { type: 'error', message });
      closeAll();
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!liveSession || isClosing) return;
      try {
        const msg = JSON.parse(rawData.toString()) as ClientToServerMessage;
        if (msg.type === 'audio' && msg.data) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'video' && msg.data) {
          liveSession.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType: msg.mimeType || 'image/jpeg',
            },
          });
        } else if (msg.type === 'contextNote' && msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        } else if (
          msg.type === 'toolResponse' &&
          Array.isArray(msg.functionResponses)
        ) {
          liveSession.sendToolResponse({
            functionResponses: msg.functionResponses.map((r) => ({
              id: r.id,
              name: r.name,
              response: r.response,
            })),
          });
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    clientWs.on('close', () => {
      closeAll();
    });

    clientWs.on('error', () => {
      closeAll();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ULTRON server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ULTRON server:', err);
  process.exit(1);
});
