import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  PenLine,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ConversationManager } from '../core/ConversationManager';
import { IntelligenceEngine } from '../core/IntelligenceEngine';
import {
  computeDocumentStats,
  inferDownloadFilename,
  type WritingDocumentState,
  type WritingEngine,
} from '../core/WritingEngine';
import type { WritingCategory } from '../shared/types';

interface WritingPanelProps {
  isOpen: boolean;
  writingEngine: WritingEngine;
  conversationManager: ConversationManager;
  onOpenInWorkspace: (codeContent: string, suggestedFilename: string) => void;
  onClose: () => void;
}

const CATEGORY_OPTIONS: Array<{ value: WritingCategory; label: string }> = [
  { value: 'auto', label: 'Auto detect' },
  { value: 'email', label: 'Email' },
  { value: 'story', label: 'Story' },
  { value: 'script', label: 'Script' },
  { value: 'application', label: 'Application' },
  { value: 'prompt', label: 'Prompt' },
  { value: 'document', label: 'Document' },
  { value: 'message', label: 'Message' },
  { value: 'code', label: 'Code' },
];

const QUICK_FOLLOW_UPS = [
  'Make it shorter',
  'Add more features',
  'Fix the errors',
  'Write in natural Bengali',
  'Make it sound more human',
];

export function WritingPanel({
  isOpen,
  writingEngine,
  conversationManager,
  onOpenInWorkspace,
  onClose,
}: WritingPanelProps) {
  const [doc, setDoc] = useState<WritingDocumentState>(() =>
    writingEngine.getState(),
  );
  const [prompt, setPrompt] = useState('');
  const [selectedCategory, setSelectedCategory] =
    useState<WritingCategory>('auto');
  const [draftAction, setDraftAction] = useState<'auto' | 'new' | 'refine'>(
    'auto',
  );
  const [copiedFlag, setCopiedFlag] = useState(false);

  const intelligence = useMemo(() => new IntelligenceEngine(), []);
  const stats = useMemo(
    () => computeDocumentStats(doc.content),
    [doc.content],
  );

  useEffect(() => {
    return writingEngine.subscribe(setDoc);
  }, [writingEngine]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const hasContent = doc.content.trim().length > 0;

  const runPrompt = async (instruction: string, forceFollowUp?: boolean) => {
    const trimmed = instruction.trim();
    if (!trimmed || doc.isStreaming) return;

    const analysis = intelligence.analyzeUserText(trimmed);
    conversationManager.setLanguagePreference(analysis.languagePreference);
    conversationManager.setActiveIntent('writing');

    const looksLikeFollowUp =
      hasContent &&
      (forceFollowUp === true ||
        draftAction === 'refine' ||
        (draftAction === 'auto' &&
          /\b(shorter|longer|expand|add more|fix|errors|translate|bengali|bangla|formal|casual|rewrite|update|change|improve|make it)\b|ছোট করো|আরো|ঠিক করো/i.test(
            trimmed,
          )));

    try {
      await writingEngine.streamGenerate({
        prompt: trimmed,
        category: selectedCategory,
        responseLanguage: analysis.languagePreference,
        conversationSummary: conversationManager.getContextSummary(),
        isFollowUp: looksLikeFollowUp,
      });
      const latest = writingEngine.getState();
      conversationManager.setActiveDocumentSummary(
        `${latest.category}: ${latest.title}`,
      );
      conversationManager.recordEvent(
        'writing',
        `${looksLikeFollowUp ? 'Refined' : 'Wrote'} ${latest.category}: ${latest.title}`,
      );
    } catch {
      // Error stored in doc.error
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const current = prompt;
    if (!current.trim()) return;
    setPrompt('');
    void runPrompt(current);
  };

  const handleRegenerate = () => {
    if (!doc.lastInstruction || doc.isStreaming) return;
    void runPrompt(doc.lastInstruction, false);
  };

  const handleCopy = async () => {
    if (!doc.content) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(doc.content);
        setCopiedFlag(true);
        setTimeout(() => setCopiedFlag(false), 1600);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    if (!doc.content) return;
    const filename = inferDownloadFilename(doc.title, doc.category, doc.content);
    const blob = new Blob([doc.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSendToIde = () => {
    if (!doc.content.trim()) return;
    const filename = inferDownloadFilename(doc.title, 'code', doc.content);
    onOpenInWorkspace(doc.content, filename);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Writing Studio"
      className="fixed inset-0 z-40 flex flex-col bg-[#050811]/95 text-slate-100 backdrop-blur-2xl"
    >
      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#0a0f1c]/90 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-300">
            <PenLine className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={doc.title}
              onChange={(e) => writingEngine.setTitle(e.target.value)}
              aria-label="Document title"
              className="font-display w-full max-w-md truncate bg-transparent text-sm font-semibold tracking-wide text-slate-100 outline-none focus:text-cyan-200 sm:text-base"
            />
            <p className="truncate text-xs text-slate-400">
              {doc.isStreaming
                ? 'Writing live...'
                : `${doc.category.toUpperCase()} · Editable output`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {doc.category === 'code' && hasContent && (
            <button
              type="button"
              onClick={handleSendToIde}
              aria-label="Open code in Coding Workspace"
              className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Open IDE</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRegenerate}
            disabled={!doc.lastInstruction || doc.isStreaming}
            aria-label="Regenerate content"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RefreshCw className="h-3.5 w-3.5 text-slate-300" />
            <span className="hidden sm:inline">Regenerate</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!hasContent}
            aria-label="Copy generated content"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {copiedFlag ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-300" />
            )}
            <span className="hidden sm:inline">
              {copiedFlag ? 'Copied' : 'Copy'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            disabled={!hasContent}
            aria-label="Download generated content"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5 text-slate-300" />
            <span className="hidden sm:inline">Download</span>
          </button>

          <button
            type="button"
            onClick={() => writingEngine.clear()}
            disabled={!hasContent && !doc.isStreaming}
            aria-label="Clear draft"
            className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-rose-500/15 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close writing studio"
            className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Command & Smart Context Bar */}
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2 border-b border-white/10 bg-[#080d19]/90 px-4 py-3 sm:px-6"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) =>
                setSelectedCategory(e.target.value as WritingCategory)
              }
              aria-label="Content category"
              className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={draftAction}
              onChange={(e) =>
                setDraftAction(e.target.value as 'auto' | 'new' | 'refine')
              }
              aria-label="Draft action mode"
              className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
            >
              <option value="auto">Smart Context</option>
              <option value="new">New Draft</option>
              <option value="refine">Edit Current</option>
            </select>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Write an email, story, script, Python code, or follow-up (English / বাংলা)..."
              aria-label="Writing instruction"
              className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1424] px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />

            {doc.isStreaming ? (
              <button
                type="button"
                onClick={() => writingEngine.cancelStream()}
                className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-4 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/30"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!prompt.trim()}
                className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-fuchsia-400/40 bg-fuchsia-500/20 px-4 text-xs font-semibold text-fuchsia-100 transition-colors hover:bg-fuchsia-500/30 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Write</span>
              </button>
            )}
          </div>
        </div>

        {/* Smart Follow-Up Action Buttons */}
        {hasContent && !doc.isStreaming && (
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pt-0.5 sm:flex-wrap sm:overflow-visible">
            <span className="mr-1 shrink-0 text-[11px] text-slate-500">
              Follow-ups:
            </span>
            {QUICK_FOLLOW_UPS.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => void runPrompt(label, true)}
                className="min-h-[30px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-white/10 bg-white/5 px-2.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-cyan-400/35 hover:bg-cyan-500/15 hover:text-cyan-100"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Main Editable Writing Canvas */}
      <main className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col px-4 py-4 sm:px-6 sm:py-6">
        {doc.error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-950/50 p-3 text-xs text-rose-100"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{doc.error}</span>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#080d18]/90 shadow-2xl">
          <textarea
            value={doc.content}
            onChange={(e) => writingEngine.setContent(e.target.value)}
            placeholder="Ask ULTRON by voice or type a command above — generated emails, stories, scripts, Bengali writing, and code appear here live and stay fully editable."
            aria-label="Generated writing output"
            spellCheck={doc.category !== 'code'}
            className={`min-h-0 w-full flex-1 resize-none bg-transparent p-5 outline-none placeholder:text-slate-600 sm:p-7 ${
              doc.category === 'code'
                ? 'font-mono-tabular text-[13px] leading-6 text-cyan-100'
                : 'text-[15px] leading-7 text-slate-100'
            }`}
          />

          <footer className="flex items-center justify-between border-t border-white/8 bg-[#070b14] px-5 py-2 text-[11px] text-slate-400">
            <span className="font-mono-tabular">
              {stats.words} words · {stats.lines} lines · {stats.chars} chars
            </span>
            <span>
              {doc.isStreaming ? 'Streaming live from ULTRON' : 'Ready to edit'}
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
