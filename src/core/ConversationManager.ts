import type {
  SupportedLanguagePreference,
  TaskIntent,
} from '../shared/types';

export interface ContextEvent {
  timestamp: number;
  kind: 'tool' | 'vision' | 'coding' | 'writing' | 'emotion' | 'transcript';
  summary: string;
}

export class ConversationManager {
  private languagePreference: SupportedLanguagePreference = 'english';
  private activeIntent: TaskIntent = 'voice_chat';
  private events: ContextEvent[] = [];
  private activeProjectSummary = '';
  private activeDocumentSummary = '';
  private lastSpeechActivityAt = Date.now();
  private ambientCheckCount = 0;

  public getLanguagePreference(): SupportedLanguagePreference {
    return this.languagePreference;
  }

  public setLanguagePreference(pref: SupportedLanguagePreference): void {
    this.languagePreference = pref;
  }

  public getActiveIntent(): TaskIntent {
    return this.activeIntent;
  }

  public setActiveIntent(intent: TaskIntent): void {
    this.activeIntent = intent;
  }

  public setActiveProjectSummary(summary: string): void {
    this.activeProjectSummary = summary.trim();
  }

  public setActiveDocumentSummary(summary: string): void {
    this.activeDocumentSummary = summary.trim();
  }

  public touchSpeechActivity(byUser: boolean): void {
    this.lastSpeechActivityAt = Date.now();
    if (byUser) {
      this.ambientCheckCount = 0;
    }
  }

  public getSilenceDurationMs(now = Date.now()): number {
    return Math.max(0, now - this.lastSpeechActivityAt);
  }

  public getAmbientCheckCount(): number {
    return this.ambientCheckCount;
  }

  public markAmbientCheck(): void {
    this.ambientCheckCount += 1;
    this.lastSpeechActivityAt = Date.now();
  }

  public recordEvent(kind: ContextEvent['kind'], summary: string): void {
    const trimmed = summary.trim();
    if (!trimmed) return;
    this.events.push({
      timestamp: Date.now(),
      kind,
      summary: trimmed,
    });
    if (this.events.length > 24) {
      this.events = this.events.slice(-24);
    }
  }

  public getRecentEvents(): ContextEvent[] {
    return [...this.events];
  }

  public getContextSummary(): string {
    const parts: string[] = [
      `Active intent: ${this.activeIntent}`,
      `Language preference: ${this.languagePreference}`,
    ];
    if (this.activeProjectSummary) {
      parts.push(`Active coding project: ${this.activeProjectSummary}`);
    }
    if (this.activeDocumentSummary) {
      parts.push(`Active writing draft: ${this.activeDocumentSummary}`);
    }
    if (this.events.length > 0) {
      const recent = this.events
        .slice(-6)
        .map((e) => `[${e.kind}] ${e.summary}`)
        .join('; ');
      parts.push(`Recent context: ${recent}`);
    }
    return parts.join(' | ');
  }

  public reset(): void {
    this.languagePreference = 'english';
    this.activeIntent = 'voice_chat';
    this.events = [];
    this.activeProjectSummary = '';
    this.activeDocumentSummary = '';
    this.lastSpeechActivityAt = Date.now();
    this.ambientCheckCount = 0;
  }
}
