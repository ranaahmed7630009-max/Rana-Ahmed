import type {
  ClientToServerMessage,
  ServerToClientMessage,
  ToolResponseItem,
} from '../shared/types';
import { AssistantEngine } from './AssistantEngine';
import { AudioPlayer } from './AudioPlayer';
import { AudioStreamer } from './AudioStreamer';
import { CodingEngine } from './CodingEngine';
import { ConversationManager } from './ConversationManager';
import { ImageEngine } from './ImageEngine';
import { IntelligenceEngine, isQuietCommand } from './IntelligenceEngine';
import { MemoryEngine } from './MemoryEngine';
import { isMemoryRecallQuery } from './MemoryLogic';
import { PcControlEngine } from './PcControlEngine';
import { PerceptionEngine } from './PerceptionEngine';
import { ResearchEngine } from './ResearchEngine';
import { StateManager } from './StateManager';
import { ToolManager } from './ToolManager';
import { VisionEngine } from './VisionEngine';
import { WritingEngine } from './WritingEngine';

export class LiveSession {
  public readonly stateManager: StateManager;
  public readonly audioStreamer: AudioStreamer;
  public readonly audioPlayer: AudioPlayer;
  public readonly perceptionEngine: PerceptionEngine;
  public readonly conversationManager: ConversationManager;
  public readonly intelligenceEngine: IntelligenceEngine;
  public readonly codingEngine: CodingEngine;
  public readonly writingEngine: WritingEngine;
  public readonly memoryEngine: MemoryEngine;
  public readonly imageEngine: ImageEngine;
  public readonly pcControlEngine: PcControlEngine;
  public readonly researchEngine: ResearchEngine;
  public readonly visionEngine: VisionEngine;
  public readonly assistantEngine: AssistantEngine;
  public readonly toolManager: ToolManager;

  private ws: WebSocket | null = null;
  private isConnectingOrActive = false;
  private ambientTimer: ReturnType<typeof setInterval> | null = null;
  private nextAmbientThresholdMs = 17000;

  constructor(deps?: {
    stateManager?: StateManager;
    audioStreamer?: AudioStreamer;
    audioPlayer?: AudioPlayer;
    perceptionEngine?: PerceptionEngine;
    conversationManager?: ConversationManager;
    intelligenceEngine?: IntelligenceEngine;
    codingEngine?: CodingEngine;
    writingEngine?: WritingEngine;
    memoryEngine?: MemoryEngine;
    imageEngine?: ImageEngine;
    pcControlEngine?: PcControlEngine;
    researchEngine?: ResearchEngine;
    visionEngine?: VisionEngine;
    assistantEngine?: AssistantEngine;
    toolManager?: ToolManager;
  }) {
    this.stateManager = deps?.stateManager ?? new StateManager();
    this.audioStreamer = deps?.audioStreamer ?? new AudioStreamer();
    this.audioPlayer = deps?.audioPlayer ?? new AudioPlayer();
    this.perceptionEngine = deps?.perceptionEngine ?? new PerceptionEngine();
    this.conversationManager =
      deps?.conversationManager ?? new ConversationManager();
    this.intelligenceEngine =
      deps?.intelligenceEngine ?? new IntelligenceEngine();
    this.codingEngine = deps?.codingEngine ?? new CodingEngine();
    this.writingEngine = deps?.writingEngine ?? new WritingEngine();
    this.memoryEngine = deps?.memoryEngine ?? new MemoryEngine();
    this.imageEngine = deps?.imageEngine ?? new ImageEngine();
    this.pcControlEngine = deps?.pcControlEngine ?? new PcControlEngine();
    this.researchEngine = deps?.researchEngine ?? new ResearchEngine();
    this.visionEngine = deps?.visionEngine ?? new VisionEngine();
    this.assistantEngine = deps?.assistantEngine ?? new AssistantEngine();
    this.assistantEngine.setContinueHandler((contextPrompt, title) => {
      this.conversationManager.recordEvent(
        'transcript',
        `Loaded previous conversation context: ${title}`,
      );
      this.sendMessage({
        type: 'contextNote',
        text: contextPrompt,
      });
    });
    this.toolManager =
      deps?.toolManager ??
      new ToolManager(this.stateManager, {
        codingEngine: this.codingEngine,
        writingEngine: this.writingEngine,
        memoryEngine: this.memoryEngine,
        imageEngine: this.imageEngine,
        pcControlEngine: this.pcControlEngine,
        researchEngine: this.researchEngine,
        visionEngine: this.visionEngine,
        assistantEngine: this.assistantEngine,
        perceptionEngine: this.perceptionEngine,
        conversationManager: this.conversationManager,
        intelligenceEngine: this.intelligenceEngine,
        onQuietRequested: () => {
          this.audioPlayer.interrupt();
          this.stateManager.handleInterruption();
        },
      });

    this.perceptionEngine.configure({
      onCameraFrame: (base64Jpeg) => {
        this.sendMessage({
          type: 'video',
          data: base64Jpeg,
          mimeType: 'image/jpeg',
        });
      },
      onVisionChange: (attachment) => {
        this.stateManager.setSharedVision(attachment);
        this.visionEngine.setActiveImage(
          attachment,
          attachment?.source === 'camera' ? 'camera' : 'upload',
        );
        if (attachment) {
          this.stateManager.setActiveIntent('vision_inspect');
          this.conversationManager.setActiveIntent('vision_inspect');
          this.conversationManager.recordEvent(
            'vision',
            `User shared image: ${attachment.label}`,
          );
          this.sendMessage({
            type: 'video',
            data: attachment.base64Jpeg,
            mimeType: 'image/jpeg',
          });
          this.sendMessage({
            type: 'contextNote',
            text: `The user just shared an image (${attachment.label}). Inspect it carefully and be ready to help if they ask about it.`,
          });
        }
      },
      onCameraStateChange: (enabled) => {
        this.stateManager.setCameraEnabled(enabled);
        this.visionEngine.setCameraStatus({
          cameraActive: enabled,
          cameraPermission: enabled ? 'granted' : undefined,
        });
        if (enabled) {
          this.stateManager.setActiveIntent('vision_inspect');
          this.conversationManager.recordEvent('vision', 'Camera enabled by user');
        }
      },
    });
  }

  public async connect(): Promise<void> {
    if (this.isConnectingOrActive) return;
    this.isConnectingOrActive = true;
    this.stateManager.setError(null);
    this.stateManager.setQuietMode(false);
    this.stateManager.setAssistantState('connecting');

    try {
      await this.audioPlayer.initialize({
        onPlaybackStateChange: (playing) => {
          const current = this.stateManager.getSnapshot().assistantState;
          if (current === 'disconnected') return;
          if (playing) {
            this.conversationManager.touchSpeechActivity(false);
            this.stateManager.setAssistantState('speaking');
          } else if (current === 'speaking') {
            this.conversationManager.touchSpeechActivity(false);
            this.stateManager.setAssistantState('listening');
          }
        },
        onLevel: (outputLevel) => {
          this.stateManager.setLevels({ outputLevel });
        },
      });

      await this.audioStreamer.start({
        onAudioChunk: (base64Pcm16) => {
          this.sendMessage({ type: 'audio', data: base64Pcm16 });
        },
        onLevel: (inputLevel) => {
          this.stateManager.setLevels({ inputLevel });
        },
        onSpeechStart: () => {
          this.conversationManager.touchSpeechActivity(true);
          if (this.stateManager.getSnapshot().assistantState === 'speaking') {
            this.audioPlayer.interrupt();
            this.stateManager.handleInterruption();
          }
        },
      });

      await this.openWebSocket();
      this.startAmbientImpulseLoop();

      const pendingVision = this.perceptionEngine.getSharedVision();
      if (pendingVision) {
        this.sendMessage({
          type: 'video',
          data: pendingVision.base64Jpeg,
          mimeType: 'image/jpeg',
        });
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to start ULTRON voice session.';
      await this.cleanup();
      this.stateManager.setError(formatFriendlyError(message));
      this.stateManager.setAssistantState('disconnected');
    }
  }

  public async disconnect(): Promise<void> {
    await this.cleanup();
    this.stateManager.setAssistantState('disconnected');
  }

  public toggleMute(): boolean {
    const nextMuted = !this.stateManager.getSnapshot().isMuted;
    this.audioStreamer.setMuted(nextMuted);
    this.stateManager.setMuted(nextMuted);
    return nextMuted;
  }

  public toggleQuietMode(): boolean {
    const nextQuiet = !this.stateManager.getSnapshot().quietMode;
    this.stateManager.setQuietMode(nextQuiet);
    if (nextQuiet) {
      this.audioPlayer.interrupt();
      this.stateManager.handleInterruption();
      this.sendMessage({
        type: 'contextNote',
        text: 'User toggled quiet mode ON. Stop speaking and wait silently until spoken to.',
      });
    } else {
      this.conversationManager.touchSpeechActivity(true);
      this.sendMessage({
        type: 'contextNote',
        text: 'Quiet mode is now OFF. You can talk naturally like a human companion again.',
      });
    }
    return nextQuiet;
  }

  public toggleSpontaneousTalk(): boolean {
    const next = !this.stateManager.getSnapshot().spontaneousTalkEnabled;
    this.stateManager.setSpontaneousTalkEnabled(next);
    return next;
  }

  public async toggleCamera(videoElement?: HTMLVideoElement | null): Promise<boolean> {
    if (this.perceptionEngine.isCameraActive()) {
      this.perceptionEngine.stopCamera();
      return false;
    }
    try {
      await this.perceptionEngine.startCamera(videoElement);
      return true;
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to access camera.';
      this.stateManager.setError(formatFriendlyError(msg));
      return false;
    }
  }

  public async shareImageFile(file: File): Promise<void> {
    try {
      await this.perceptionEngine.ingestImageFile(file);
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Unable to load image.';
      this.stateManager.setError(msg);
    }
  }

  private startAmbientImpulseLoop(): void {
    this.stopAmbientImpulseLoop();
    this.nextAmbientThresholdMs = 15000 + Math.floor(Math.random() * 9000);
    this.ambientTimer = setInterval(() => {
      const snap = this.stateManager.getSnapshot();
      if (
        !this.isConnectingOrActive ||
        snap.assistantState !== 'listening' ||
        snap.isMuted ||
        snap.quietMode ||
        !snap.spontaneousTalkEnabled
      ) {
        return;
      }

      const silenceMs = this.conversationManager.getSilenceDurationMs();
      const checks = this.conversationManager.getAmbientCheckCount();
      if (silenceMs >= this.nextAmbientThresholdMs && checks < 2) {
        this.conversationManager.markAmbientCheck();
        this.nextAmbientThresholdMs = 18000 + Math.floor(Math.random() * 10000);
        const lang = this.conversationManager.getLanguagePreference();
        this.sendMessage({
          type: 'contextNote',
          text: `[AMBIENT_SILENCE_CHECK] The voice call has been quiet for ~${Math.round(
            silenceMs / 1000,
          )}s. Behave naturally like a human: if you feel like staying silent, call stayQuiet. If you feel like talking, chime in with one brief, spontaneous thought, playful tease, or casual check-in (matching language: ${lang}).`,
        });
      }
    }, 3000);
  }

  private stopAmbientImpulseLoop(): void {
    if (this.ambientTimer !== null) {
      clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
  }

  private openWebSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/live`;
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      let settled = false;

      socket.onopen = () => {
        // Wait for server 'ready' event confirming Gemini Live connection
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as ServerToClientMessage;
          if (msg.type === 'ready') {
            if (!settled) {
              settled = true;
              this.conversationManager.touchSpeechActivity(true);
              this.stateManager.setAssistantState('listening');
              resolve();
            }
            return;
          }
          if (msg.type === 'error') {
            if (!settled) {
              settled = true;
              reject(new Error(msg.message));
            } else {
              this.stateManager.setError(msg.message);
              void this.disconnect();
            }
            return;
          }
          this.handleServerMessage(msg);
        } catch {
          // Ignore malformed frame
        }
      };

      socket.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Could not establish voice link to ULTRON.'));
        }
      };

      socket.onclose = (event) => {
        if (!settled) {
          settled = true;
          reject(
            new Error(
              event.reason || 'Voice session closed before becoming ready.',
            ),
          );
          return;
        }
        if (this.isConnectingOrActive) {
          void this.cleanup().then(() => {
            this.stateManager.setAssistantState('disconnected');
          });
        }
      };
    });
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    switch (msg.type) {
      case 'audio':
        if (this.stateManager.getSnapshot().quietMode) {
          break;
        }
        this.audioPlayer.enqueuePcm24k(msg.data);
        break;

      case 'inputTranscript': {
        const text = msg.text.trim();
        if (!text) break;
        this.conversationManager.touchSpeechActivity(true);
        const analysis = this.intelligenceEngine.analyzeUserText(
          text,
          Boolean(this.perceptionEngine.getSharedVision()),
        );
        this.conversationManager.setLanguagePreference(analysis.languagePreference);
        this.conversationManager.setActiveIntent(analysis.intent);
        this.conversationManager.recordEvent('transcript', `User: ${text}`);

        if (isQuietCommand(text)) {
          this.audioPlayer.interrupt();
          this.stateManager.handleInterruption();
          this.stateManager.setQuietMode(true);
        } else {
          if (text.length > 2) {
            this.stateManager.setQuietMode(false);
          }
          if (isMemoryRecallQuery(text)) {
            void this.memoryEngine.search(text).then((packet) => {
              if (!packet.found) {
                this.sendMessage({
                  type: 'contextNote',
                  text: `[AUTO_MEMORY_CHECK] Searched persistent SQLite memory for "${text}" — NO matching memory found. Be honest and tell the user you do not have that saved.`,
                });
                return;
              }
              const summaryLines = packet.summarizedMemories
                .slice(0, 4)
                .map(
                  (m) =>
                    `- [Summary ${new Date(m.createdAt).toISOString().slice(0, 10)}] ${m.summary}`,
                );
              const exactLines = packet.exactMatches
                .slice(0, 3)
                .map(
                  (m) =>
                    `- [Exact Quote ${new Date(m.createdAt).toISOString().slice(0, 10)}] User said: "${m.userMessage}"`,
                );
              this.sendMessage({
                type: 'contextNote',
                text: `[AUTO_MEMORY_CHECK] Retrieved from persistent SQLite memory (${packet.timeRangeLabel ?? 'all time'}):\n${[...exactLines, ...summaryLines].join('\n')}`,
              });
            }).catch(() => {});
          }
        }
        break;
      }

      case 'outputTranscript': {
        const text = msg.text.trim();
        if (!text) break;
        this.conversationManager.touchSpeechActivity(false);
        this.conversationManager.recordEvent('transcript', `ULTRON: ${text}`);
        break;
      }

      case 'memorySynced': {
        this.conversationManager.recordEvent(
          'transcript',
          `Saved memory (${msg.category}): ${msg.summary}`,
        );
        void this.memoryEngine.refresh();
        break;
      }

      case 'interrupted':
        this.audioPlayer.interrupt();
        this.stateManager.handleInterruption();
        break;

      case 'turnComplete':
        break;

      case 'toolCall':
        void this.handleToolCalls(msg.functionCalls);
        break;

      default:
        break;
    }
  }

  private async handleToolCalls(
    calls: Array<{ id: string; name: string; args: Record<string, unknown> }>,
  ): Promise<void> {
    const responses: ToolResponseItem[] = await Promise.all(
      calls.map((call) => this.toolManager.executeToolCall(call)),
    );
    if (responses.length > 0) {
      this.sendMessage({
        type: 'toolResponse',
        functionResponses: responses,
      });
    }
  }

  private sendMessage(message: ClientToServerMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private async cleanup(): Promise<void> {
    this.isConnectingOrActive = false;
    this.stopAmbientImpulseLoop();
    this.perceptionEngine.stopCamera();

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close();
      }
    }

    await this.audioStreamer.stop();
    await this.audioPlayer.dispose();
  }
}

function formatFriendlyError(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('notallowed')) {
    return 'Device permission is needed. Please allow microphone/camera access and try again.';
  }
  if (lower.includes('notfound') || lower.includes('requested device')) {
    return 'No microphone or camera was detected on this device.';
  }
  return raw;
}
