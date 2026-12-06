import { AudioLines, Mic, MicOff, Radio } from 'lucide-react';
import type { AssistantState } from '../shared/types';

interface CoreOrbButtonProps {
  assistantState: AssistantState;
  isMuted: boolean;
  onToggleSession: () => void;
}

export function CoreOrbButton({
  assistantState,
  isMuted,
  onToggleSession,
}: CoreOrbButtonProps) {
  const isConnected = assistantState !== 'disconnected';

  const buttonLabel =
    assistantState === 'disconnected'
      ? 'Connect and speak with ULTRON'
      : assistantState === 'connecting'
        ? 'Connecting to ULTRON, tap to cancel'
        : 'End voice session with ULTRON';

  const ringGradient =
    assistantState === 'speaking'
      ? 'from-cyan-400 via-fuchsia-500 to-purple-500 shadow-[0_0_68px_rgba(217,70,239,0.52)]'
      : assistantState === 'listening'
        ? 'from-cyan-300 via-sky-500 to-fuchsia-500 shadow-[0_0_64px_rgba(34,211,238,0.5)]'
        : assistantState === 'connecting'
          ? 'from-sky-400 via-indigo-400 to-fuchsia-500 shadow-[0_0_54px_rgba(56,189,248,0.45)]'
          : 'from-cyan-400 via-blue-500 to-fuchsia-500 shadow-[0_0_52px_rgba(56,189,248,0.34)] hover:shadow-[0_0_64px_rgba(192,38,211,0.48)]';

  return (
    <div
      data-orb-anchor="true"
      className="relative flex items-center justify-center"
    >
      {/* Dual-sided plasma energy halo (cyan left, purple-magenta right) */}
      <span
        aria-hidden="true"
        className="animate-ultron-breathe pointer-events-none absolute -inset-3 rounded-full bg-gradient-to-r from-cyan-500/30 via-transparent to-fuchsia-500/30 blur-xl"
      />

      {/* Expanding acoustic pulse ring when actively listening or speaking */}
      {(assistantState === 'listening' || assistantState === 'speaking') && (
        <span
          aria-hidden="true"
          className={`animate-ultron-pulse-ring pointer-events-none absolute h-44 w-44 rounded-full border sm:h-52 sm:w-52 ${
            assistantState === 'speaking'
              ? 'border-fuchsia-400/50'
              : 'border-cyan-400/50'
          }`}
        />
      )}

      {/* Orbital spinner ring while connecting */}
      {assistantState === 'connecting' && (
        <span
          aria-hidden="true"
          className="animate-ultron-orbit pointer-events-none absolute h-48 w-48 rounded-full border-2 border-transparent border-t-cyan-400 border-r-fuchsia-500 sm:h-56 sm:w-56"
        />
      )}

      <button
        type="button"
        onClick={onToggleSession}
        aria-label={buttonLabel}
        className={`group relative flex h-40 w-40 cursor-pointer items-center justify-center rounded-full bg-gradient-to-r p-[3px] transition-transform duration-200 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400 active:scale-95 sm:h-48 sm:w-48 ${ringGradient}`}
      >
        <div className="relative h-full w-full overflow-hidden rounded-full bg-[#050814]">
          {/* User-provided ULTRON avatar image framed cleanly inside the orb */}
          <img
            src="/assets/aistudio/image_ec833b79.png"
            alt="ULTRON core avatar"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute top-1/2 left-1/2 h-[282%] w-[488%] max-w-none -translate-x-1/2 -translate-y-[34.2%] select-none transition-transform duration-300 group-hover:scale-[1.03]"
          />

          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_24px_rgba(4,7,18,0.65)]"
          />

          {assistantState === 'connecting' && (
            <span className="absolute inset-0 flex items-center justify-center bg-slate-950/45 backdrop-blur-[1px]">
              <Radio className="h-8 w-8 text-cyan-200" />
            </span>
          )}

          {isConnected && isMuted && assistantState !== 'connecting' && (
            <span className="absolute inset-0 flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px]">
              <MicOff className="h-8 w-8 text-amber-300" />
            </span>
          )}

          {assistantState === 'speaking' && !isMuted && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-fuchsia-300/45 bg-slate-950/70 backdrop-blur-md"
            >
              <AudioLines className="h-3.5 w-3.5 text-fuchsia-200" />
            </span>
          )}

          {assistantState === 'listening' && !isMuted && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 left-1/2 flex h-7 w-7 -translate-x-1/2 items-center justify-center rounded-full border border-cyan-300/45 bg-slate-950/70 backdrop-blur-md"
            >
              <Mic className="h-3.5 w-3.5 text-cyan-200" />
            </span>
          )}
        </div>
      </button>

      {/* Luminous cyan orbital node dot below the core */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-5 h-3.5 w-3.5 rounded-full border-2 border-cyan-100/80 shadow-[0_0_16px_rgba(34,211,238,0.95)] transition-colors duration-200 ${
          assistantState === 'speaking'
            ? 'bg-fuchsia-400'
            : assistantState === 'connecting'
              ? 'bg-sky-300'
              : 'bg-cyan-400'
        }`}
      />
    </div>
  );
}
