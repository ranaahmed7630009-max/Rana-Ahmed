import type {
  ActionPortalItem,
  ActiveTimerState,
  AssistantState,
  TaskIntent,
  VisionAttachment,
} from '../shared/types';

export type WorkspaceTab = 'editor' | 'debug' | 'preview';

export interface StateSnapshot {
  assistantState: AssistantState;
  isMuted: boolean;
  errorMessage: string | null;
  inputLevel: number;
  outputLevel: number;
  sessionSeconds: number;
  recentAction: ActionPortalItem | null;
  activeTimer: ActiveTimerState | null;
  cameraEnabled: boolean;
  sharedVision: VisionAttachment | null;
  isWorkspaceOpen: boolean;
  isWritingPanelOpen: boolean;
  isMemoryVaultOpen: boolean;
  isImageStudioOpen: boolean;
  isPcControlOpen: boolean;
  isResearchCenterOpen: boolean;
  isVisionDashboardOpen: boolean;
  isAssistantDashboardOpen: boolean;
  quietMode: boolean;
  spontaneousTalkEnabled: boolean;
  activeWorkspaceTab: WorkspaceTab;
  activeIntent: TaskIntent;
}

export type StateListener = (snapshot: StateSnapshot) => void;

const ALLOWED_TRANSITIONS: Record<AssistantState, readonly AssistantState[]> = {
  disconnected: ['connecting', 'disconnected'],
  connecting: ['listening', 'speaking', 'disconnected'],
  listening: ['speaking', 'disconnected', 'listening'],
  speaking: ['listening', 'disconnected', 'speaking'],
};

export function canTransitionState(
  from: AssistantState,
  to: AssistantState,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export class StateManager {
  private state: StateSnapshot = {
    assistantState: 'disconnected',
    isMuted: false,
    errorMessage: null,
    inputLevel: 0,
    outputLevel: 0,
    sessionSeconds: 0,
    recentAction: null,
    activeTimer: null,
    cameraEnabled: false,
    sharedVision: null,
    isWorkspaceOpen: false,
    isWritingPanelOpen: false,
    isMemoryVaultOpen: false,
    isImageStudioOpen: false,
    isPcControlOpen: false,
    isResearchCenterOpen: false,
    isVisionDashboardOpen: false,
    isAssistantDashboardOpen: false,
    quietMode: false,
    spontaneousTalkEnabled: true,
    activeWorkspaceTab: 'editor',
    activeIntent: 'voice_chat',
  };

  private listeners = new Set<StateListener>();
  private sessionTicker: ReturnType<typeof setInterval> | null = null;
  private countdownTicker: ReturnType<typeof setInterval> | null = null;

  public getSnapshot(): StateSnapshot {
    return { ...this.state };
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setAssistantState(next: AssistantState): boolean {
    const current = this.state.assistantState;
    if (!canTransitionState(current, next)) {
      return false;
    }

    if (current === next) {
      return true;
    }

    this.state = {
      ...this.state,
      assistantState: next,
      errorMessage: next === 'connecting' ? null : this.state.errorMessage,
      inputLevel: next === 'disconnected' ? 0 : this.state.inputLevel,
      outputLevel:
        next === 'disconnected' || next === 'listening'
          ? 0
          : this.state.outputLevel,
    };

    if (
      (next === 'listening' || next === 'speaking') &&
      this.sessionTicker === null
    ) {
      this.startSessionClock();
    } else if (next === 'disconnected') {
      this.stopSessionClock();
      this.state = {
        ...this.state,
        isMuted: false,
        sessionSeconds: 0,
        inputLevel: 0,
        outputLevel: 0,
      };
    }

    this.emit();
    return true;
  }

  public handleInterruption(): void {
    if (this.state.assistantState === 'speaking') {
      this.state = {
        ...this.state,
        assistantState: 'listening',
        outputLevel: 0,
      };
      this.emit();
    }
  }

  public setMuted(isMuted: boolean): void {
    if (this.state.isMuted === isMuted) {
      return;
    }
    this.state = {
      ...this.state,
      isMuted,
      inputLevel: isMuted ? 0 : this.state.inputLevel,
    };
    this.emit();
  }

  public setLevels(levels: { inputLevel?: number; outputLevel?: number }): void {
    const nextInput =
      levels.inputLevel !== undefined
        ? clampUnit(levels.inputLevel)
        : this.state.inputLevel;
    const nextOutput =
      levels.outputLevel !== undefined
        ? clampUnit(levels.outputLevel)
        : this.state.outputLevel;

    if (
      Math.abs(nextInput - this.state.inputLevel) < 0.005 &&
      Math.abs(nextOutput - this.state.outputLevel) < 0.005
    ) {
      return;
    }

    this.state = {
      ...this.state,
      inputLevel: nextInput,
      outputLevel: nextOutput,
    };
    this.emit();
  }

  public setError(message: string | null): void {
    this.state = {
      ...this.state,
      errorMessage: message,
    };
    this.emit();
  }

  public setRecentAction(action: ActionPortalItem | null): void {
    this.state = {
      ...this.state,
      recentAction: action,
    };
    this.emit();
  }

  public setCameraEnabled(enabled: boolean): void {
    if (this.state.cameraEnabled === enabled) return;
    this.state = { ...this.state, cameraEnabled: enabled };
    this.emit();
  }

  public setSharedVision(attachment: VisionAttachment | null): void {
    this.state = { ...this.state, sharedVision: attachment };
    this.emit();
  }

  public setWorkspaceOpen(open: boolean, tab?: WorkspaceTab): void {
    this.state = {
      ...this.state,
      isWorkspaceOpen: open,
      activeWorkspaceTab: tab ?? this.state.activeWorkspaceTab,
    };
    this.emit();
  }

  public setWorkspaceTab(tab: WorkspaceTab): void {
    if (this.state.activeWorkspaceTab === tab) return;
    this.state = { ...this.state, activeWorkspaceTab: tab };
    this.emit();
  }

  public setWritingPanelOpen(open: boolean): void {
    if (this.state.isWritingPanelOpen === open) return;
    this.state = { ...this.state, isWritingPanelOpen: open };
    this.emit();
  }

  public setMemoryVaultOpen(open: boolean): void {
    if (this.state.isMemoryVaultOpen === open) return;
    this.state = { ...this.state, isMemoryVaultOpen: open };
    this.emit();
  }

  public setImageStudioOpen(open: boolean): void {
    if (this.state.isImageStudioOpen === open) return;
    this.state = { ...this.state, isImageStudioOpen: open };
    this.emit();
  }

  public setPcControlOpen(open: boolean): void {
    if (this.state.isPcControlOpen === open) return;
    this.state = { ...this.state, isPcControlOpen: open };
    this.emit();
  }

  public setResearchCenterOpen(open: boolean): void {
    if (this.state.isResearchCenterOpen === open) return;
    this.state = { ...this.state, isResearchCenterOpen: open };
    this.emit();
  }

  public setVisionDashboardOpen(open: boolean): void {
    if (this.state.isVisionDashboardOpen === open) return;
    this.state = { ...this.state, isVisionDashboardOpen: open };
    this.emit();
  }

  public setAssistantDashboardOpen(open: boolean): void {
    if (this.state.isAssistantDashboardOpen === open) return;
    this.state = { ...this.state, isAssistantDashboardOpen: open };
    this.emit();
  }

  public setQuietMode(quiet: boolean): void {
    if (this.state.quietMode === quiet) return;
    this.state = { ...this.state, quietMode: quiet };
    this.emit();
  }

  public setSpontaneousTalkEnabled(enabled: boolean): void {
    if (this.state.spontaneousTalkEnabled === enabled) return;
    this.state = {
      ...this.state,
      spontaneousTalkEnabled: enabled,
      quietMode: enabled ? this.state.quietMode : true,
    };
    this.emit();
  }

  public setActiveIntent(intent: TaskIntent): void {
    if (this.state.activeIntent === intent) return;
    this.state = { ...this.state, activeIntent: intent };
    this.emit();
  }

  public startCountdownTimer(label: string, totalSeconds: number): ActiveTimerState {
    this.stopCountdownTicker();
    const clampedSeconds = Math.max(1, Math.min(86400, Math.round(totalSeconds)));
    const timer: ActiveTimerState = {
      id: `timer-${Date.now()}`,
      label: label.trim() || 'Timer',
      totalSeconds: clampedSeconds,
      remainingSeconds: clampedSeconds,
      isCompleted: false,
    };
    this.state = {
      ...this.state,
      activeTimer: timer,
    };
    this.emit();

    this.countdownTicker = setInterval(() => {
      const currentTimer = this.state.activeTimer;
      if (!currentTimer) {
        this.stopCountdownTicker();
        return;
      }
      if (currentTimer.remainingSeconds <= 1) {
        this.state = {
          ...this.state,
          activeTimer: {
            ...currentTimer,
            remainingSeconds: 0,
            isCompleted: true,
          },
        };
        this.stopCountdownTicker();
        this.emit();
        return;
      }
      this.state = {
        ...this.state,
        activeTimer: {
          ...currentTimer,
          remainingSeconds: currentTimer.remainingSeconds - 1,
        },
      };
      this.emit();
    }, 1000);

    return timer;
  }

  public clearCountdownTimer(): void {
    this.stopCountdownTicker();
    if (this.state.activeTimer === null) {
      return;
    }
    this.state = {
      ...this.state,
      activeTimer: null,
    };
    this.emit();
  }

  public reset(): void {
    this.stopSessionClock();
    this.stopCountdownTicker();
    this.state = {
      assistantState: 'disconnected',
      isMuted: false,
      errorMessage: null,
      inputLevel: 0,
      outputLevel: 0,
      sessionSeconds: 0,
      recentAction: null,
      activeTimer: null,
      cameraEnabled: false,
      sharedVision: null,
      isWorkspaceOpen: false,
      isWritingPanelOpen: false,
      isMemoryVaultOpen: false,
      isImageStudioOpen: false,
      isPcControlOpen: false,
      isResearchCenterOpen: false,
      isVisionDashboardOpen: false,
      isAssistantDashboardOpen: false,
      quietMode: false,
      spontaneousTalkEnabled: true,
      activeWorkspaceTab: 'editor',
      activeIntent: 'voice_chat',
    };
    this.emit();
  }

  private startSessionClock(): void {
    this.stopSessionClock();
    this.sessionTicker = setInterval(() => {
      if (
        this.state.assistantState === 'listening' ||
        this.state.assistantState === 'speaking'
      ) {
        this.state = {
          ...this.state,
          sessionSeconds: this.state.sessionSeconds + 1,
        };
        this.emit();
      }
    }, 1000);
  }

  private stopSessionClock(): void {
    if (this.sessionTicker !== null) {
      clearInterval(this.sessionTicker);
      this.sessionTicker = null;
    }
  }

  private stopCountdownTicker(): void {
    if (this.countdownTicker !== null) {
      clearInterval(this.countdownTicker);
      this.countdownTicker = null;
    }
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

function clampUnit(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
