import { Check, ExternalLink, Globe, Search, Timer, X } from 'lucide-react';
import type { ActionPortalItem, ActiveTimerState } from '../shared/types';

interface ActionPortalCardProps {
  recentAction: ActionPortalItem | null;
  activeTimer: ActiveTimerState | null;
  onDismissAction: () => void;
  onDismissTimer: () => void;
}

function formatTimerClock(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ActionPortalCard({
  recentAction,
  activeTimer,
  onDismissAction,
  onDismissTimer,
}: ActionPortalCardProps) {
  if (!recentAction && !activeTimer) {
    return null;
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-3 px-4">
      {activeTimer && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#101726]/75 px-4 py-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-cyan-300">
              <Timer className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-100">
                {activeTimer.label}
              </p>
              <p className="font-mono-tabular text-xs text-slate-400">
                {activeTimer.isCompleted
                  ? 'Completed'
                  : formatTimerClock(activeTimer.remainingSeconds)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissTimer}
            aria-label={`Dismiss ${activeTimer.label} timer`}
            className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {recentAction && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#101726]/75 px-4 py-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-cyan-300">
              {recentAction.toolName === 'searchWeb' ? (
                <Search className="h-4 w-4" />
              ) : recentAction.toolName === 'copyToClipboard' ? (
                <Check className="h-4 w-4" />
              ) : (
                <Globe className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-100">
                {recentAction.title}
              </p>
              <p className="truncate text-xs text-slate-400">
                {recentAction.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {recentAction.url && (
              <a
                href={recentAction.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cyan-400/25 bg-cyan-400/10 px-3 text-xs font-medium whitespace-nowrap text-cyan-200 transition-colors hover:bg-cyan-400/20 focus-visible:outline-2 focus-visible:outline-cyan-400"
              >
                <span>Open</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={onDismissAction}
              aria-label={`Dismiss ${recentAction.title}`}
              className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-cyan-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
