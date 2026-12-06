import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  BellRing,
  Brain,
  CalendarClock,
  Camera,
  CameraOff,
  Code2,
  Eye,
  Globe,
  Hand,
  ImagePlus,
  Mic,
  MicOff,
  Monitor,
  PenLine,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { ActionPortalCard } from './components/ActionPortalCard';
import { CapabilitiesSheet } from './components/CapabilitiesSheet';
import { CodingWorkspace } from './components/CodingWorkspace';
import { CoreOrbButton } from './components/CoreOrbButton';
import { EqualizerStrip } from './components/EqualizerStrip';
import { ImageStudioModal } from './components/ImageStudioModal';
import { MemoryVaultModal } from './components/MemoryVaultModal';
import { PcControlModal } from './components/PcControlModal';
import { PersonalAssistantModal } from './components/PersonalAssistantModal';
import { ResearchModal } from './components/ResearchModal';
import { VisionModal } from './components/VisionModal';
import { WaveformVisualizer } from './components/WaveformVisualizer';
import { WritingPanel } from './components/WritingPanel';
import type { ActiveAssistantAlert } from './core/AssistantEngine';
import { LiveSession } from './core/LiveSession';
import type { StateSnapshot } from './core/StateManager';
import type { AssistantState } from './shared/types';

const STATE_LABELS: Record<AssistantState, string> = {
  disconnected: 'Standby',
  connecting: 'Connecting',
  listening: 'Listening',
  speaking: 'Speaking',
};

const STATE_HINTS: Record<AssistantState, string> = {
  disconnected: 'Tap the core or microphone to talk with ULTRON',
  connecting: 'Establishing real-time audio link',
  listening: 'Listening — speak naturally or pause anytime',
  speaking: 'ULTRON is speaking — interrupt or say “quiet” anytime',
};

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const session = useMemo(() => new LiveSession(), []);
  const [snapshot, setSnapshot] = useState<StateSnapshot>(() =>
    session.stateManager.getSnapshot(),
  );
  const [capabilitiesOpen, setCapabilitiesOpen] = useState(false);
  const [activeAssistantAlert, setActiveAssistantAlert] =
    useState<ActiveAssistantAlert | null>(
      () => session.assistantEngine.getState().activeAlert,
    );
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const unsubscribe = session.stateManager.subscribe(setSnapshot);
    session.assistantEngine.startScheduler();
    const unsubscribeAssistant = session.assistantEngine.subscribe((s) => {
      setActiveAssistantAlert(s.activeAlert);
    });
    return () => {
      unsubscribe();
      unsubscribeAssistant();
      session.assistantEngine.stopScheduler();
      void session.disconnect();
    };
  }, [session]);

  useEffect(() => {
    if (snapshot.cameraEnabled && cameraVideoRef.current) {
      session.perceptionEngine.attachVideoElement(cameraVideoRef.current);
    }
  }, [snapshot.cameraEnabled, session]);

  const {
    assistantState,
    isMuted,
    errorMessage,
    inputLevel,
    outputLevel,
    sessionSeconds,
    recentAction,
    activeTimer,
    cameraEnabled,
    sharedVision,
    isWorkspaceOpen,
    isWritingPanelOpen,
    isMemoryVaultOpen,
    isImageStudioOpen,
    isPcControlOpen,
    isResearchCenterOpen,
    isVisionDashboardOpen,
    isAssistantDashboardOpen,
    quietMode,
    spontaneousTalkEnabled,
    activeWorkspaceTab,
  } = snapshot;

  const isSessionActive = assistantState !== 'disconnected';

  const handleToggleSession = () => {
    if (isSessionActive) {
      void session.disconnect();
    } else {
      void session.connect();
    }
  };

  const handleToggleMute = () => {
    session.toggleMute();
  };

  const handleToggleCamera = () => {
    void session.toggleCamera(cameraVideoRef.current);
  };

  const handleImageUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void session.shareImageFile(file);
  };

  const handleOpenCodeInWorkspace = (
    codeContent: string,
    suggestedFilename: string,
  ) => {
    session.codingEngine.addFile(suggestedFilename);
    session.codingEngine.updateFileContent(suggestedFilename, codeContent);
    session.stateManager.setWritingPanelOpen(false);
    session.stateManager.setWorkspaceOpen(true, 'editor');
  };

  return (
    <div
      data-assistant-state={assistantState}
      className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#05070c] text-slate-100"
    >
      {/* Ambient electric-blue left and vivid-purple right plasma lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_0%_55%,rgba(14,165,233,0.26)_0%,transparent_48%),radial-gradient(ellipse_at_100%_55%,rgba(192,38,211,0.26)_0%,transparent_48%),radial-gradient(circle_at_50%_45%,rgba(15,23,42,0.45)_0%,rgba(5,7,12,1)_78%)]"
      />

      {/* Radial Spectrum Waveform Canvas locked around the ULTRON orb */}
      <WaveformVisualizer
        assistantState={assistantState}
        inputLevel={inputLevel}
        outputLevel={outputLevel}
        audioStreamer={session.audioStreamer}
        audioPlayer={session.audioPlayer}
      />

      {/* Minimal Top Bar (<15% mobile height) */}
      <header className="relative z-20 mx-auto flex min-h-14 w-full max-w-7xl flex-wrap items-center justify-between gap-x-2 gap-y-1.5 px-3 py-2 sm:h-14 sm:flex-nowrap sm:px-6 sm:py-0 lg:px-8">
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <span className="font-display shrink-0 text-base font-semibold tracking-wide text-slate-100 whitespace-nowrap sm:text-lg">
            ULTRON
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span
            data-testid="status-label"
            className="truncate text-xs font-medium tracking-wide text-slate-300 whitespace-nowrap"
          >
            {quietMode && isSessionActive ? 'Quiet' : STATE_LABELS[assistantState]}
            {isSessionActive && assistantState !== 'connecting' && (
              <span className="font-mono-tabular text-slate-400">
                {` · ${formatDuration(sessionSeconds)}`}
              </span>
            )}
          </span>
        </div>

        <div className="flex w-full shrink-0 items-center justify-between gap-1 sm:w-auto sm:justify-end sm:gap-1.5 lg:gap-2">
          <button
            type="button"
            onClick={() => session.stateManager.setAssistantDashboardOpen(true)}
            aria-label="Open personal assistant"
            title="Personal Assistant"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/12 px-2 text-xs font-medium text-amber-100 backdrop-blur-md transition-colors hover:bg-amber-500/22 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <CalendarClock className="h-4 w-4 text-amber-300" />
            <span className="hidden lg:inline">Assistant</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setVisionDashboardOpen(true)}
            aria-label="Open visual intelligence"
            title="Visual Intelligence"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2 text-xs font-medium text-sky-100 backdrop-blur-md transition-colors hover:bg-sky-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Eye className="h-4 w-4 text-sky-300" />
            <span className="hidden lg:inline">Vision</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setResearchCenterOpen(true)}
            aria-label="Open internet research"
            title="Internet Research"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-2 text-xs font-medium text-cyan-100 backdrop-blur-md transition-colors hover:bg-cyan-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Globe className="h-4 w-4 text-cyan-300" />
            <span className="hidden lg:inline">Research</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setPcControlOpen(true)}
            aria-label="Open PC control"
            title="PC Control"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-2 text-xs font-medium text-emerald-100 backdrop-blur-md transition-colors hover:bg-emerald-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-emerald-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Monitor className="h-4 w-4 text-emerald-300" />
            <span className="hidden lg:inline">PC</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setImageStudioOpen(true)}
            aria-label="Open image studio"
            title="Image Studio"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-2 text-xs font-medium text-indigo-100 backdrop-blur-md transition-colors hover:bg-indigo-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Wand2 className="h-4 w-4 text-indigo-300" />
            <span className="hidden lg:inline">Studio</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setMemoryVaultOpen(true)}
            aria-label="Open memory vault"
            title="Memory Vault"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2 text-xs font-medium text-sky-100 backdrop-blur-md transition-colors hover:bg-sky-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Brain className="h-4 w-4 text-sky-300" />
            <span className="hidden lg:inline">Memory</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setWritingPanelOpen(true)}
            aria-label="Open writing studio"
            title="Writing Studio"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-fuchsia-400/25 bg-fuchsia-500/10 px-2 text-xs font-medium text-fuchsia-100 backdrop-blur-md transition-colors hover:bg-fuchsia-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-fuchsia-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <PenLine className="h-4 w-4 text-fuchsia-300" />
            <span className="hidden lg:inline">Writer</span>
          </button>

          <button
            type="button"
            onClick={() => session.stateManager.setWorkspaceOpen(true)}
            aria-label="Open coding workspace"
            title="Developer Workspace"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-2 text-xs font-medium text-cyan-100 backdrop-blur-md transition-colors hover:bg-cyan-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <Code2 className="h-4 w-4 text-cyan-300" />
            <span className="hidden lg:inline">Workspace</span>
          </button>

          <button
            type="button"
            onClick={() => setCapabilitiesOpen(true)}
            aria-label="Open voice capabilities"
            title="Capabilities"
            className="flex h-9 w-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2 text-xs font-medium text-slate-200 backdrop-blur-md transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-400 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:min-w-[40px] sm:px-2.5 lg:min-h-[42px] lg:px-3"
          >
            <SlidersHorizontal className="h-4 w-4 text-slate-300" />
            <span className="hidden lg:inline">Capabilities</span>
          </button>
        </div>
      </header>

      {/* Main Voice Stage */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-6 pt-4 pb-28">
        <div className="flex flex-col items-center justify-center gap-7 text-center">
          <CoreOrbButton
            assistantState={assistantState}
            isMuted={isMuted}
            onToggleSession={handleToggleSession}
          />

          <div className="flex flex-col items-center gap-2">
            <EqualizerStrip
              assistantState={assistantState}
              inputLevel={inputLevel}
              outputLevel={outputLevel}
              audioStreamer={session.audioStreamer}
              audioPlayer={session.audioPlayer}
            />
            <p className="text-sm text-slate-400">
              {isMuted && assistantState === 'listening'
                ? 'Microphone muted — tap unmute below'
                : quietMode && isSessionActive
                  ? 'ULTRON is staying quiet — speak or tap resume'
                  : STATE_HINTS[assistantState]}
            </p>
            <div className="flex h-7 items-center justify-center">
              <button
                type="button"
                onClick={() =>
                  isSessionActive
                    ? session.toggleQuietMode()
                    : session.toggleSpontaneousTalk()
                }
                aria-pressed={isSessionActive ? quietMode : !spontaneousTalkEnabled}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200"
              >
                {quietMode || !spontaneousTalkEnabled ? (
                  <VolumeX className="h-3.5 w-3.5 text-amber-300" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
                )}
                <span>
                  {isSessionActive
                    ? quietMode
                      ? 'Quiet mode · Tap to talk'
                      : 'Human talk · Tap to hush'
                    : spontaneousTalkEnabled
                      ? 'Human talk · Auto'
                      : 'Human talk · Quiet'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Permission-gated floating camera PiP preview */}
        {cameraEnabled && (
          <div className="pointer-events-auto fixed right-4 bottom-28 z-30 overflow-hidden rounded-2xl border border-cyan-400/35 bg-[#0a0f1d]/90 shadow-2xl backdrop-blur-xl sm:right-6">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-2.5 py-1.5">
              <span className="text-[11px] font-medium text-cyan-200">
                Live Camera
              </span>
              <button
                type="button"
                onClick={handleToggleCamera}
                aria-label="Turn off camera preview"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <video
              ref={cameraVideoRef}
              autoPlay
              playsInline
              muted
              className="h-24 w-32 object-cover sm:h-28 sm:w-40"
            />
          </div>
        )}

        {(errorMessage ||
          recentAction ||
          activeTimer ||
          sharedVision ||
          (activeAssistantAlert && !isAssistantDashboardOpen)) && (
          <div className="pointer-events-none fixed inset-x-0 bottom-28 z-20 flex flex-col items-center gap-3 px-4">
            {activeAssistantAlert && !isAssistantDashboardOpen && (
              <div
                role="alert"
                className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-950/80 px-4 py-3 text-left shadow-xl backdrop-blur-xl"
              >
                <BellRing className="h-5 w-5 shrink-0 text-amber-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-amber-100">
                    {activeAssistantAlert.kind === 'alarm' ? 'Alarm: ' : 'Reminder: '}
                    {activeAssistantAlert.title}
                  </p>
                  <p className="truncate text-[11px] text-amber-200/80">
                    {activeAssistantAlert.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (activeAssistantAlert.kind === 'alarm') {
                      void session.assistantEngine.snoozeAlarm(activeAssistantAlert.id, 5);
                    } else {
                      void session.assistantEngine.snoozeReminder(activeAssistantAlert.id, 10);
                    }
                    session.assistantEngine.dismissActiveAlert();
                  }}
                  className="min-h-[34px] shrink-0 cursor-pointer rounded-lg border border-amber-400/35 bg-amber-500/20 px-2.5 text-[11px] font-medium text-amber-100 hover:bg-amber-500/30"
                >
                  Snooze
                </button>
                <button
                  type="button"
                  onClick={() => session.assistantEngine.dismissActiveAlert()}
                  className="min-h-[34px] shrink-0 cursor-pointer rounded-lg border border-white/15 bg-white/10 px-2.5 text-[11px] font-medium text-white hover:bg-white/20"
                >
                  Dismiss
                </button>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-rose-400/25 bg-rose-950/70 px-4 py-3 text-left shadow-xl backdrop-blur-xl"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div className="flex-1 space-y-2">
                  <p className="text-xs leading-relaxed text-rose-100">
                    {errorMessage}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleSession}
                      className="min-h-[36px] cursor-pointer rounded-lg bg-rose-400/20 px-3 text-xs font-medium text-rose-100 transition-colors hover:bg-rose-400/30 focus-visible:outline-2 focus-visible:outline-rose-300"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => session.stateManager.setError(null)}
                      className="min-h-[36px] cursor-pointer rounded-lg px-2.5 text-xs font-medium text-rose-200/80 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-rose-300"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            )}

            {sharedVision && (
              <div
                data-testid="shared-vision-chip"
                className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border border-cyan-400/25 bg-[#0b1222]/88 px-3 py-2 shadow-xl backdrop-blur-xl"
              >
                <img
                  src={sharedVision.dataUrl}
                  alt={sharedVision.label}
                  className="h-10 w-10 shrink-0 rounded-lg border border-white/10 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-100">
                    {sharedVision.label}
                  </p>
                  <p className="text-[11px] text-cyan-300/90">
                    Ready for inspection
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    session.imageEngine.setReferenceFromDataUrl(
                      sharedVision.dataUrl,
                      sharedVision.label,
                    );
                    session.stateManager.setImageStudioOpen(true);
                  }}
                  className="min-h-[34px] shrink-0 cursor-pointer rounded-lg border border-fuchsia-400/30 bg-fuchsia-500/15 px-2.5 text-[11px] font-medium text-fuchsia-100 hover:bg-fuchsia-500/25"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    session.visionEngine.setActiveImage(
                      sharedVision,
                      sharedVision.source === 'camera' ? 'camera' : 'upload',
                    );
                    session.visionEngine.setTab('overview');
                    session.stateManager.setVisionDashboardOpen(true);
                  }}
                  className="min-h-[34px] shrink-0 cursor-pointer rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-2.5 text-[11px] font-medium text-cyan-100 hover:bg-cyan-500/25"
                >
                  Inspect
                </button>
                <button
                  type="button"
                  onClick={() => session.perceptionEngine.clearSharedVision()}
                  aria-label="Remove shared image"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="pointer-events-auto flex w-full justify-center">
              <ActionPortalCard
                recentAction={recentAction}
                activeTimer={activeTimer}
                onDismissAction={() => session.stateManager.setRecentAction(null)}
                onDismissTimer={() => session.stateManager.clearCountdownTimer()}
              />
            </div>
          </div>
        )}
      </main>

      {/* Fixed Bottom Thumb-Zone Voice & Sensory Dock */}
      <footer className="pointer-events-none fixed inset-x-0 bottom-0 z-20 mx-auto flex w-full max-w-6xl items-center justify-center px-4 pb-6 pt-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-white/15 bg-[#0a0d17]/85 px-4 py-2.5 shadow-[0_0_40px_rgba(56,189,248,0.14)] backdrop-blur-2xl sm:gap-4 sm:px-5">
          <button
            type="button"
            onClick={handleToggleMute}
            disabled={!isSessionActive}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            aria-pressed={isMuted}
            className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
              !isSessionActive
                ? 'cursor-not-allowed border-white/10 bg-white/[0.03] text-slate-500'
                : isMuted
                  ? 'cursor-pointer border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                  : 'cursor-pointer border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {isMuted ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleCamera}
            aria-label={cameraEnabled ? 'Turn off camera' : 'Turn on camera'}
            aria-pressed={cameraEnabled}
            className={`flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-cyan-400 ${
              cameraEnabled
                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {cameraEnabled ? (
              <CameraOff className="h-4 w-4" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleSession}
            aria-label={
              isSessionActive
                ? 'Pause or end voice session'
                : 'Start voice session'
            }
            className={`flex h-14 w-14 cursor-pointer items-center justify-center rounded-full border transition-all duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 active:scale-95 ${
              isSessionActive
                ? 'border-cyan-300 bg-cyan-500/30 text-white shadow-[0_0_32px_rgba(34,211,238,0.6)]'
                : 'border-cyan-400/80 bg-sky-500/20 text-white shadow-[0_0_26px_rgba(34,211,238,0.4)] hover:bg-sky-500/30'
            }`}
          >
            <Mic className="h-6 w-6" />
          </button>

          <label className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 focus-within:outline-2 focus-within:outline-cyan-400">
            <ImagePlus className="h-4 w-4" />
            <span className="sr-only">Share screenshot or image</span>
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            onClick={() => void session.disconnect()}
            disabled={!isSessionActive}
            aria-label="End session"
            className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-fuchsia-400 ${
              isSessionActive
                ? 'cursor-pointer border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-200 hover:bg-fuchsia-500/25'
                : 'cursor-not-allowed border-white/10 bg-white/[0.03] text-slate-500'
            }`}
          >
            <Hand className="h-4 w-4" />
          </button>
        </div>
      </footer>

      <CapabilitiesSheet
        isOpen={capabilitiesOpen}
        onClose={() => setCapabilitiesOpen(false)}
      />

      <WritingPanel
        isOpen={isWritingPanelOpen}
        writingEngine={session.writingEngine}
        conversationManager={session.conversationManager}
        onOpenInWorkspace={handleOpenCodeInWorkspace}
        onClose={() => session.stateManager.setWritingPanelOpen(false)}
      />

      <MemoryVaultModal
        isOpen={isMemoryVaultOpen}
        memoryEngine={session.memoryEngine}
        onClose={() => session.stateManager.setMemoryVaultOpen(false)}
      />

      <CodingWorkspace
        isOpen={isWorkspaceOpen}
        activeTab={activeWorkspaceTab}
        codingEngine={session.codingEngine}
        conversationManager={session.conversationManager}
        sharedVision={sharedVision}
        onSelectTab={(tab) => session.stateManager.setWorkspaceTab(tab)}
        onClose={() => session.stateManager.setWorkspaceOpen(false)}
      />

      <ImageStudioModal
        isOpen={isImageStudioOpen}
        imageEngine={session.imageEngine}
        sharedVision={sharedVision}
        onClose={() => session.stateManager.setImageStudioOpen(false)}
      />

      <PcControlModal
        isOpen={isPcControlOpen}
        pcControlEngine={session.pcControlEngine}
        perceptionEngine={session.perceptionEngine}
        onClose={() => session.stateManager.setPcControlOpen(false)}
      />

      <ResearchModal
        isOpen={isResearchCenterOpen}
        researchEngine={session.researchEngine}
        onClose={() => session.stateManager.setResearchCenterOpen(false)}
      />

      <VisionModal
        isOpen={isVisionDashboardOpen}
        visionEngine={session.visionEngine}
        perceptionEngine={session.perceptionEngine}
        onClose={() => session.stateManager.setVisionDashboardOpen(false)}
      />

      <PersonalAssistantModal
        isOpen={isAssistantDashboardOpen}
        assistantEngine={session.assistantEngine}
        onClose={() => session.stateManager.setAssistantDashboardOpen(false)}
      />
    </div>
  );
}
