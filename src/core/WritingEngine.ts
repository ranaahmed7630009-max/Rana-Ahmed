import type {
  SupportedLanguagePreference,
  WritingCategory,
  WritingStreamRequest,
} from '../shared/types';

export interface WritingDocumentState {
  title: string;
  category: Exclude<WritingCategory, 'auto'>;
  language: SupportedLanguagePreference;
  content: string;
  lastInstruction: string;
  promptHistory: string[];
  isStreaming: boolean;
  error: string | null;
  updatedAt: number;
}

export type WritingListener = (state: WritingDocumentState) => void;

export function inferWritingCategory(
  prompt: string,
): Exclude<WritingCategory, 'auto'> {
  const lower = prompt.toLowerCase();
  if (
    /\b(python|javascript|typescript|react|html|css|sql|code|function|class|api|component|algorithm|script\s+in\s+python)\b|কোড|পাইথন|জাভাস্ক্রিপ্ট|এইচটিএমএল/i.test(
      lower,
    )
  ) {
    return 'code';
  }
  if (/\b(email|mail|inbox|subject)\b|ইমেইল|মেইল/i.test(lower)) {
    return 'email';
  }
  if (/\b(application|leave|cover letter|resume|cv)\b|আবেদন|ছুটির|দরখাস্ত/i.test(lower)) {
    return 'application';
  }
  if (/\b(story|tale|fiction|novel)\b|গল্প|কাহিনী/i.test(lower)) {
    return 'story';
  }
  if (/\b(script|screenplay|youtube|video|dialogue)\b|স্ক্রিপ্ট|সংলাপ/i.test(lower)) {
    return 'script';
  }
  if (/\b(prompt|system prompt|chatgpt|midjourney)\b|প্রম্পট/i.test(lower)) {
    return 'prompt';
  }
  if (/\b(message|sms|whatsapp|reply|caption|text)\b|মেসেজ|বার্তা/i.test(lower)) {
    return 'message';
  }
  return 'document';
}

export function inferDocumentTitle(
  prompt: string,
  category: Exclude<WritingCategory, 'auto'>,
): string {
  const cleaned = prompt
    .replace(/^(please|can you|ultron|write|draft|create|generate|make)\s+/i, '')
    .trim();
  if (!cleaned) {
    return `ULTRON ${category.charAt(0).toUpperCase()}${category.slice(1)}`;
  }
  const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  return capitalized.length > 54
    ? `${capitalized.slice(0, 51)}...`
    : capitalized;
}

export function inferDownloadFilename(
  title: string,
  category: Exclude<WritingCategory, 'auto'>,
  content: string,
): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'ultron-draft';

  if (category !== 'code') {
    return `${slug}.txt`;
  }

  const sample = content.slice(0, 600);
  if (/<html|<!doctype html/i.test(sample)) return `${slug}.html`;
  if (/import\s+React|from\s+['"]react['"]|export\s+default\s+function/i.test(sample)) {
    return `${slug}.tsx`;
  }
  if (/\bdef\s+\w+\(|import\s+\w+|print\(/i.test(sample)) return `${slug}.py`;
  if (/\binterface\s+\w+|:\s*(string|number|boolean)\b/i.test(sample)) {
    return `${slug}.ts`;
  }
  if (/\bSELECT\b.*\bFROM\b|\bCREATE\s+TABLE\b/i.test(sample)) {
    return `${slug}.sql`;
  }
  if (/^\s*[.#]?[a-zA-Z0-9_-]+\s*\{/m.test(sample) && /:\s*[^;]+;/.test(sample)) {
    return `${slug}.css`;
  }
  return `${slug}.js`;
}

export function computeDocumentStats(content: string): {
  words: number;
  lines: number;
  chars: number;
} {
  const trimmed = content.trim();
  if (!trimmed) {
    return { words: 0, lines: 0, chars: 0 };
  }
  return {
    words: trimmed.split(/\s+/).length,
    lines: content.split('\n').length,
    chars: content.length,
  };
}

export class WritingEngine {
  private state: WritingDocumentState = {
    title: 'Untitled Draft',
    category: 'document',
    language: 'english',
    content: '',
    lastInstruction: '',
    promptHistory: [],
    isStreaming: false,
    error: null,
    updatedAt: Date.now(),
  };

  private listeners = new Set<WritingListener>();
  private abortController: AbortController | null = null;

  public getState(): WritingDocumentState {
    return {
      ...this.state,
      promptHistory: [...this.state.promptHistory],
    };
  }

  public subscribe(listener: WritingListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setContent(content: string): void {
    this.state = {
      ...this.state,
      content,
      updatedAt: Date.now(),
    };
    this.emit();
  }

  public setTitle(title: string): void {
    this.state = {
      ...this.state,
      title: title || 'Untitled Draft',
      updatedAt: Date.now(),
    };
    this.emit();
  }

  public setCategory(category: Exclude<WritingCategory, 'auto'>): void {
    if (this.state.category === category) return;
    this.state = {
      ...this.state,
      category,
      updatedAt: Date.now(),
    };
    this.emit();
  }

  public clear(): void {
    this.cancelStream();
    this.state = {
      title: 'Untitled Draft',
      category: 'document',
      language: 'english',
      content: '',
      lastInstruction: '',
      promptHistory: [],
      isStreaming: false,
      error: null,
      updatedAt: Date.now(),
    };
    this.emit();
  }

  public cancelStream(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.state.isStreaming) {
      this.state = { ...this.state, isStreaming: false };
      this.emit();
    }
  }

  public async streamGenerate(params: {
    prompt: string;
    category?: WritingCategory;
    responseLanguage?: SupportedLanguagePreference;
    conversationSummary?: string;
    isFollowUp?: boolean;
  }): Promise<string> {
    const trimmedPrompt = params.prompt.trim();
    if (!trimmedPrompt) {
      throw new Error('Writing instruction cannot be empty.');
    }

    this.cancelStream();
    const controller = new AbortController();
    this.abortController = controller;

    const isFollowUp = Boolean(
      params.isFollowUp && this.state.content.trim().length > 0,
    );
    const resolvedCategory: Exclude<WritingCategory, 'auto'> =
      params.category && params.category !== 'auto'
        ? params.category
        : isFollowUp
          ? this.state.category
          : inferWritingCategory(trimmedPrompt);

    const nextTitle = isFollowUp
      ? this.state.title
      : inferDocumentTitle(trimmedPrompt, resolvedCategory);

    const previousContent = this.state.content;

    this.state = {
      ...this.state,
      title: nextTitle,
      category: resolvedCategory,
      language: params.responseLanguage ?? this.state.language,
      content: '',
      lastInstruction: trimmedPrompt,
      promptHistory: [...this.state.promptHistory, trimmedPrompt].slice(-12),
      isStreaming: true,
      error: null,
      updatedAt: Date.now(),
    };
    this.emit();

    const body: WritingStreamRequest = {
      prompt: trimmedPrompt,
      category: resolvedCategory,
      responseLanguage: params.responseLanguage ?? this.state.language,
      currentContent: isFollowUp ? previousContent : undefined,
      currentTitle: isFollowUp ? this.state.title : undefined,
      conversationSummary: params.conversationSummary,
      isFollowUp,
    };

    try {
      const response = await fetch('/api/writing/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errPayload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errPayload.error || 'Failed to generate writing.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonPart = line.slice(5).trim();
          if (!jsonPart) continue;
          const evt = JSON.parse(jsonPart) as {
            type?: string;
            text?: string;
            title?: string;
            category?: Exclude<WritingCategory, 'auto'>;
            error?: string;
          };

          if (evt.type === 'meta') {
            this.state = {
              ...this.state,
              title: evt.title || this.state.title,
              category: evt.category || this.state.category,
            };
            this.emit();
          } else if (evt.type === 'chunk' && evt.text) {
            accumulated += evt.text;
            this.state = {
              ...this.state,
              content: accumulated,
              updatedAt: Date.now(),
            };
            this.emit();
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Writing stream failed.');
          }
        }
      }

      this.state = {
        ...this.state,
        content: accumulated || previousContent,
        isStreaming: false,
        updatedAt: Date.now(),
      };
      this.emit();
      return this.state.content;
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        return this.state.content;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to generate writing.';
      this.state = {
        ...this.state,
        content: previousContent || this.state.content,
        isStreaming: false,
        error: message,
      };
      this.emit();
      throw err;
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
