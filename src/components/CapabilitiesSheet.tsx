import { useEffect } from 'react';
import {
  Brain,
  Bug,
  Clock,
  Code2,
  Copy,
  Eye,
  Globe,
  PenLine,
  Search,
  Timer,
  Wand2,
  X,
} from 'lucide-react';
import { ULTRON_CAPABILITIES_CATALOG } from '../shared/tools';

interface CapabilitiesSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

const TOOL_ICONS: Record<string, typeof Globe> = {
  recallMemories: Brain,
  generateWrittenContent: PenLine,
  generateCodeProject: Code2,
  debugOrFixCode: Bug,
  generateImage: Wand2,
  visionInspect: Eye,
  openWebsite: Globe,
  searchWeb: Search,
  setCountdownTimer: Timer,
  getCurrentTime: Clock,
  copyToClipboard: Copy,
};

export function CapabilitiesSheet({ isOpen, onClose }: CapabilitiesSheetProps) {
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

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capabilities-title"
    >
      <div
        className="w-full max-w-lg rounded-t-3xl border border-white/10 bg-[#0d1320]/90 p-6 shadow-2xl backdrop-blur-2xl sm:rounded-3xl"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-white/15 sm:hidden"
        />

        <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <h2
              id="capabilities-title"
              className="font-display text-lg font-semibold tracking-tight text-slate-100"
            >
              Voice capabilities
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Ask ULTRON naturally by voice—she runs browser actions and replies
              in real time.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice capabilities"
            className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ul className="mt-4 divide-y divide-white/8">
          {ULTRON_CAPABILITIES_CATALOG.map((item) => {
            const Icon = TOOL_ICONS[item.name] ?? Globe;
            return (
              <li key={item.name} className="flex items-start gap-3.5 py-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-cyan-300">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-100">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {item.exampleVoicePrompt}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
