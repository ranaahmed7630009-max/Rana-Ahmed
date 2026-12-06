import {
  buildDeterministicDailyPlan,
  evaluateAlarmTriggers,
  evaluateReminderTriggers,
  formatAssistantExportJson,
} from './AssistantLogic';
import type {
  AlarmSoundId,
  AssistantAlarm,
  AssistantBackupInfo,
  AssistantCalendarEvent,
  AssistantConfirmationChallenge,
  AssistantNote,
  AssistantOverviewSnapshot,
  AssistantProject,
  AssistantReminder,
  AssistantTab,
  AssistantTask,
  CalendarViewMode,
  ConversationDetail,
  ConversationSummaryItem,
  DailyBriefingPlan,
  RecurrenceRule,
  TaskPriority,
  TaskStatus,
} from '../shared/types';

export interface ActiveAssistantAlert {
  kind: 'alarm' | 'reminder';
  id: string;
  title: string;
  subtitle: string;
  soundId?: AlarmSoundId;
  triggeredAt: number;
}

export interface GoogleCalendarSessionState {
  connected: boolean;
  userEmail: string | null;
  userName: string | null;
  isSigningIn: boolean;
  isSyncing: boolean;
  lastSyncedAt: number | null;
}

export interface AssistantEngineState {
  activeTab: AssistantTab;
  calendarView: CalendarViewMode;
  calendarAnchorMs: number;
  timezone: string;
  isLoading: boolean;
  error: string | null;
  notice: string | null;
  reminders: AssistantReminder[];
  events: AssistantCalendarEvent[];
  tasks: AssistantTask[];
  projects: AssistantProject[];
  alarms: AssistantAlarm[];
  notes: AssistantNote[];
  backups: AssistantBackupInfo[];
  briefing: DailyBriefingPlan | null;
  conversations: ConversationSummaryItem[];
  selectedConversation: ConversationDetail | null;
  conversationSearchQuery: string;
  pendingChallenge: AssistantConfirmationChallenge | null;
  activeAlert: ActiveAssistantAlert | null;
  notificationPermission: NotificationPermission | 'unsupported';
  googleCalendar: GoogleCalendarSessionState;
}

export type AssistantEngineListener = (state: AssistantEngineState) => void;

export class AssistantEngine {
  private state: AssistantEngineState;
  private listeners = new Set<AssistantEngineListener>();
  // Ephemeral OAuth access token strictly in JS memory — NEVER persisted to localStorage/sessionStorage
  private googleAccessToken: string | null = null;
  private googleAuthUnsubscribe: (() => void) | null = null;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private alarmAudioCtx: AudioContext | null = null;
  private alarmAudioLoop: ReturnType<typeof setInterval> | null = null;
  private onContinueConversation?: (contextPrompt: string, title: string) => void;

  constructor(options?: {
    onContinueConversation?: (contextPrompt: string, title: string) => void;
  }) {
    this.onContinueConversation = options?.onContinueConversation;
    const timezone =
      typeof Intl !== 'undefined'
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local'
        : 'Local';
    const notifPerm: NotificationPermission | 'unsupported' =
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported';

    this.state = {
      activeTab: 'overview',
      calendarView: 'month',
      calendarAnchorMs: Date.now(),
      timezone,
      isLoading: false,
      error: null,
      notice: null,
      reminders: [],
      events: [],
      tasks: [],
      projects: [],
      alarms: [],
      notes: [],
      backups: [],
      briefing: null,
      conversations: [],
      selectedConversation: null,
      conversationSearchQuery: '',
      pendingChallenge: null,
      activeAlert: null,
      notificationPermission: notifPerm,
      googleCalendar: {
        connected: false,
        userEmail: null,
        userName: null,
        isSigningIn: false,
        isSyncing: false,
        lastSyncedAt: null,
      },
    };
  }

  public getState(): AssistantEngineState {
    return {
      ...this.state,
      googleCalendar: { ...this.state.googleCalendar },
    };
  }

  public subscribe(listener: AssistantEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setContinueHandler(
    fn: (contextPrompt: string, title: string) => void,
  ): void {
    this.onContinueConversation = fn;
  }

  public setTab(tab: AssistantTab): void {
    if (this.state.activeTab === tab) return;
    this.patch({ activeTab: tab, error: null });
  }

  public setCalendarView(view: CalendarViewMode): void {
    this.patch({ calendarView: view });
  }

  public setCalendarAnchorMs(anchorMs: number): void {
    this.patch({ calendarAnchorMs: anchorMs });
  }

  public clearErrorAndNotice(): void {
    this.patch({ error: null, notice: null });
  }

  public clearPendingChallenge(): void {
    this.patch({ pendingChallenge: null });
  }

  // -------------------------------------------------------------------------
  // Browser Notification & Alarm Audio Scheduler
  // -------------------------------------------------------------------------
  public startScheduler(): void {
    if (typeof window === 'undefined') return;
    if (this.schedulerTimer !== null) return;
    void this.initGoogleAuthStateListener();
    void this.refreshAll();
    this.schedulerTimer = setInterval(() => {
      void this.tickScheduler();
    }, 15_000);
  }

  public stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.stopAlarmAudio();
    if (this.googleAuthUnsubscribe) {
      this.googleAuthUnsubscribe();
      this.googleAuthUnsubscribe = null;
    }
  }

  public async requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      this.patch({ notificationPermission: 'unsupported' });
      return 'unsupported';
    }
    const perm = await Notification.requestPermission();
    this.patch({
      notificationPermission: perm,
      notice:
        perm === 'granted'
          ? 'Desktop notifications enabled for reminders and alarms.'
          : 'Notification permission not granted; ULTRON will show in-app alerts while open.',
    });
    return perm;
  }

  public async tickScheduler(nowDate = new Date()): Promise<void> {
    const dueAlarms = evaluateAlarmTriggers(this.state.alarms, nowDate);
    if (dueAlarms.length > 0) {
      const alarm = dueAlarms[0]!;
      this.triggerAlert({
        kind: 'alarm',
        id: alarm.id,
        title: alarm.label || 'ULTRON Alarm',
        subtitle: `Scheduled for ${alarm.timeHhmm} (${alarm.soundId} tone)`,
        soundId: alarm.soundId,
        triggeredAt: nowDate.getTime(),
      });
      await fetch(`/api/assistant/alarms/${encodeURIComponent(alarm.id)}/triggered`, {
        method: 'POST',
      }).catch(() => {});
      await this.refreshAll();
      return;
    }

    const dueReminders = evaluateReminderTriggers(
      this.state.reminders,
      nowDate.getTime(),
    );
    if (dueReminders.length > 0) {
      const rem = dueReminders[0]!;
      this.triggerAlert({
        kind: 'reminder',
        id: rem.id,
        title: rem.title,
        subtitle: rem.notes || 'Reminder due now',
        soundId: 'chime',
        triggeredAt: nowDate.getTime(),
      });
      await fetch(`/api/assistant/reminders/${encodeURIComponent(rem.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'notified',
          snoozedUntil: null,
          notifiedAt: nowDate.getTime(),
        }),
      }).catch(() => {});
      await this.refreshAll();
    }
  }

  private triggerAlert(alert: ActiveAssistantAlert): void {
    this.patch({ activeAlert: alert });
    this.playAlarmSound(alert.soundId ?? 'pulse', alert.kind === 'alarm');
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      try {
        new Notification(`ULTRON ${alert.kind === 'alarm' ? 'Alarm' : 'Reminder'}`, {
          body: `${alert.title}${alert.subtitle ? ` — ${alert.subtitle}` : ''}`,
        });
      } catch {
        // Ignore restricted notification context in iframe
      }
    }
  }

  public dismissActiveAlert(): void {
    this.stopAlarmAudio();
    this.patch({ activeAlert: null });
  }

  public playAlarmSound(soundId: AlarmSoundId, loop = false): void {
    if (typeof window === 'undefined') return;
    this.stopAlarmAudio();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const playBurst = () => {
      try {
        if (!this.alarmAudioCtx) {
          this.alarmAudioCtx = new AudioCtx();
        }
        const ctx = this.alarmAudioCtx;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const freqs =
          soundId === 'chime'
            ? [587.33, 880, 1174.66]
            : soundId === 'amber'
              ? [440, 554.37, 659.25]
              : soundId === 'zen'
                ? [392, 493.88, 587.33]
                : [523.25, 659.25, 783.99];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = soundId === 'pulse' ? 'triangle' : 'sine';
          osc.frequency.value = f;
          const start = ctx.currentTime + idx * 0.14;
          gain.gain.setValueAtTime(0.001, start);
          gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + 0.36);
        });
      } catch {
        // Ignore audio autoplay blocks cleanly
      }
    };

    playBurst();
    if (loop) {
      this.alarmAudioLoop = setInterval(playBurst, 2200);
    }
  }

  public stopAlarmAudio(): void {
    if (this.alarmAudioLoop !== null) {
      clearInterval(this.alarmAudioLoop);
      this.alarmAudioLoop = null;
    }
  }

  // -------------------------------------------------------------------------
  // Snapshot & Daily Briefing
  // -------------------------------------------------------------------------
  public async refreshAll(): Promise<AssistantOverviewSnapshot | null> {
    if (typeof fetch === 'undefined') return null;
    try {
      const tz = encodeURIComponent(this.state.timezone);
      const res = await fetch(`/api/assistant/overview?timezone=${tz}`);
      if (!res.ok) return null;
      const snap = (await res.json()) as AssistantOverviewSnapshot;
      const deterministic = buildDeterministicDailyPlan({
        timezone: snap.timezone,
        events: snap.events,
        reminders: snap.reminders,
        tasks: snap.tasks,
        projects: snap.projects,
        notes: snap.notes,
      });
      this.patch({
        timezone: snap.timezone,
        reminders: snap.reminders,
        events: snap.events,
        tasks: snap.tasks,
        projects: snap.projects,
        alarms: snap.alarms,
        notes: snap.notes,
        backups: snap.backups,
        briefing: this.state.briefing?.usedAi ? this.state.briefing : deterministic,
      });
      return snap;
    } catch {
      return null;
    }
  }

  public async generateBriefing(focusPrompt?: string): Promise<DailyBriefingPlan> {
    this.patch({ isLoading: true, error: null });
    try {
      const res = await fetch('/api/assistant/planner/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timezone: this.state.timezone,
          focusPrompt,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to generate daily plan.');
      }
      const briefing = data as DailyBriefingPlan;
      this.patch({ isLoading: false, briefing });
      return briefing;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate briefing.';
      this.patch({ isLoading: false, error: msg });
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // Reminders CRUD (confirmation-gated delete)
  // -------------------------------------------------------------------------
  public async createReminder(input: {
    title: string;
    notes?: string;
    remindAt: number;
    recurrence?: RecurrenceRule;
  }): Promise<AssistantReminder> {
    const res = await fetch('/api/assistant/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, timezone: this.state.timezone }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not create reminder.');
    await this.refreshAll();
    this.patch({ notice: `Reminder saved: "${data.reminder.title}"` });
    return data.reminder as AssistantReminder;
  }

  public async updateReminder(
    id: string,
    patch: Partial<{
      title: string;
      notes: string;
      remindAt: number;
      recurrence: RecurrenceRule;
    }>,
  ): Promise<AssistantReminder> {
    const res = await fetch(`/api/assistant/reminders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update reminder.');
    await this.refreshAll();
    return data.reminder as AssistantReminder;
  }

  public async completeReminder(id: string): Promise<void> {
    const res = await fetch(
      `/api/assistant/reminders/${encodeURIComponent(id)}/complete`,
      { method: 'POST' },
    );
    if (!res.ok) throw new Error('Failed to complete reminder.');
    this.dismissActiveAlert();
    await this.refreshAll();
  }

  public async snoozeReminder(id: string, minutes = 10): Promise<void> {
    const res = await fetch(
      `/api/assistant/reminders/${encodeURIComponent(id)}/snooze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes }),
      },
    );
    if (!res.ok) throw new Error('Failed to snooze reminder.');
    this.dismissActiveAlert();
    await this.refreshAll();
    this.patch({ notice: `Reminder snoozed for ${minutes} minutes.` });
  }

  public async deleteReminder(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/reminders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete reminder.');
    this.patch({ pendingChallenge: null, notice: 'Reminder deleted.' });
    await this.refreshAll();
    return { deleted: true };
  }

  // -------------------------------------------------------------------------
  // Calendar Events + Google Calendar OAuth Integration
  // -------------------------------------------------------------------------
  public async createEvent(input: {
    title: string;
    description?: string;
    startAt: number;
    endAt?: number;
    allDay?: boolean;
    location?: string;
    reminderMinutes?: number;
    recurrence?: RecurrenceRule;
  }): Promise<AssistantCalendarEvent> {
    const res = await fetch('/api/assistant/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not create calendar event.');
    await this.refreshAll();
    this.patch({ notice: `Event added: "${data.event.title}"` });
    return data.event as AssistantCalendarEvent;
  }

  public async updateEvent(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      startAt: number;
      endAt: number;
      allDay: boolean;
      location: string;
      reminderMinutes: number;
      recurrence: RecurrenceRule;
    }>,
  ): Promise<AssistantCalendarEvent> {
    const res = await fetch(`/api/assistant/events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update calendar event.');
    await this.refreshAll();
    return data.event as AssistantCalendarEvent;
  }

  public async deleteEvent(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/events/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete calendar event.');
    this.patch({ pendingChallenge: null, notice: 'Calendar event removed.' });
    await this.refreshAll();
    return { deleted: true };
  }

  private async getFirebaseAuthModule() {
    const [{ initializeApp, getApps }, authMod, cfgMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('../../firebase-applet-config.json'),
    ]);
    const firebaseConfig = cfgMod.default ?? cfgMod;
    const app = getApps().length ? getApps()[0]! : initializeApp(firebaseConfig);
    const auth = authMod.getAuth(app);
    return { auth, authMod };
  }

  public async initGoogleAuthStateListener(): Promise<void> {
    if (typeof window === 'undefined' || this.googleAuthUnsubscribe) return;
    try {
      const { auth, authMod } = await this.getFirebaseAuthModule();
      this.googleAuthUnsubscribe = authMod.onAuthStateChanged(auth, (user) => {
        if (!user) {
          this.googleAccessToken = null;
          this.patch({
            googleCalendar: {
              ...this.state.googleCalendar,
              connected: false,
              userEmail: null,
              userName: null,
            },
          });
        } else {
          this.patch({
            googleCalendar: {
              ...this.state.googleCalendar,
              userEmail: user.email,
              userName: user.displayName,
              connected: Boolean(this.googleAccessToken),
            },
          });
        }
      });
    } catch {
      // Optional integration; do not break local assistant if firebase init fails
    }
  }

  public async signInWithGoogleCalendar(): Promise<boolean> {
    this.patch({
      error: null,
      googleCalendar: { ...this.state.googleCalendar, isSigningIn: true },
    });
    try {
      const { auth, authMod } = await this.getFirebaseAuthModule();
      const provider = new authMod.GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/calendar.events');
      const result = await authMod.signInWithPopup(auth, provider);
      const credential = authMod.GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken ?? null;
      if (!token) {
        throw new Error('Google Calendar permission was not granted.');
      }
      this.googleAccessToken = token;
      this.patch({
        googleCalendar: {
          connected: true,
          userEmail: result.user.email,
          userName: result.user.displayName,
          isSigningIn: false,
          isSyncing: false,
          lastSyncedAt: this.state.googleCalendar.lastSyncedAt,
        },
        notice: `Connected to Google Calendar (${result.user.email || 'signed in'}).`,
      });
      await this.syncGoogleCalendar();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Calendar sign-in failed.';
      this.patch({
        error: msg,
        googleCalendar: { ...this.state.googleCalendar, isSigningIn: false },
      });
      return false;
    }
  }

  public async signOutGoogleCalendar(): Promise<void> {
    this.googleAccessToken = null;
    try {
      const { auth, authMod } = await this.getFirebaseAuthModule();
      await authMod.signOut(auth);
    } catch {
      // Ignore signout cleanup errors
    }
    this.patch({
      googleCalendar: {
        connected: false,
        userEmail: null,
        userName: null,
        isSigningIn: false,
        isSyncing: false,
        lastSyncedAt: null,
      },
      notice: 'Signed out of Google Calendar.',
    });
  }

  public async syncGoogleCalendar(): Promise<number> {
    if (!this.googleAccessToken) {
      throw new Error('Please sign in with Google Calendar first.');
    }
    this.patch({
      error: null,
      googleCalendar: { ...this.state.googleCalendar, isSyncing: true },
    });
    try {
      const res = await fetch('/api/assistant/google-calendar/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.googleAccessToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          this.googleAccessToken = null;
          this.patch({
            googleCalendar: {
              ...this.state.googleCalendar,
              connected: false,
              isSyncing: false,
            },
          });
        }
        throw new Error(data?.error || 'Google Calendar sync failed.');
      }
      await this.refreshAll();
      this.patch({
        googleCalendar: {
          ...this.state.googleCalendar,
          isSyncing: false,
          lastSyncedAt: Date.now(),
        },
        notice: `Synced ${data.syncedCount} Google Calendar event(s).`,
      });
      return Number(data.syncedCount || 0);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Calendar sync failed.';
      this.patch({
        error: msg,
        googleCalendar: { ...this.state.googleCalendar, isSyncing: false },
      });
      throw err;
    }
  }

  public async createGoogleCalendarEvent(
    input: {
      title: string;
      description?: string;
      location?: string;
      startAt: number;
      endAt?: number;
      allDay?: boolean;
    },
    confirmToken?: string,
  ): Promise<{ created: boolean; challenge?: AssistantConfirmationChallenge }> {
    if (!this.googleAccessToken) {
      throw new Error('Sign in with Google Calendar first to create external events.');
    }
    const res = await fetch('/api/assistant/google-calendar/events', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.googleAccessToken}`,
      },
      body: JSON.stringify({ ...input, confirmToken }),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      const challenge = data as AssistantConfirmationChallenge;
      this.patch({ pendingChallenge: challenge });
      return { created: false, challenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not create Google Calendar event.');
    this.patch({
      pendingChallenge: null,
      notice: `Synced new event "${input.title}" to Google Calendar.`,
    });
    await this.refreshAll();
    return { created: true };
  }

  // -------------------------------------------------------------------------
  // Tasks & Projects
  // -------------------------------------------------------------------------
  public async createTask(input: {
    title: string;
    description?: string;
    priority?: TaskPriority;
    category?: string;
    deadlineAt?: number | null;
    projectId?: string | null;
  }): Promise<AssistantTask> {
    const res = await fetch('/api/assistant/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not create task.');
    await this.refreshAll();
    this.patch({ notice: `Task added: "${data.task.title}"` });
    return data.task as AssistantTask;
  }

  public async updateTask(
    id: string,
    patch: Partial<{
      title: string;
      description: string;
      priority: TaskPriority;
      category: string;
      status: TaskStatus;
      deadlineAt: number | null;
      projectId: string | null;
    }>,
  ): Promise<AssistantTask> {
    const res = await fetch(`/api/assistant/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update task.');
    await this.refreshAll();
    return data.task as AssistantTask;
  }

  public async deleteTask(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/tasks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete task.');
    this.patch({ pendingChallenge: null, notice: 'Task deleted.' });
    await this.refreshAll();
    return { deleted: true };
  }

  public async createProject(input: {
    name: string;
    description?: string;
    deadlineAt?: number | null;
    autoSuggestSubtasks?: boolean;
  }): Promise<AssistantProject> {
    let subtasks: Array<{ title: string; priority: TaskPriority }> | undefined;
    if (input.autoSuggestSubtasks) {
      const sugRes = await fetch('/api/assistant/projects/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: input.name,
          description: input.description,
          deadlineAt: input.deadlineAt,
        }),
      });
      if (sugRes.ok) {
        const sugData = await sugRes.json();
        if (Array.isArray(sugData?.subtasks)) {
          subtasks = sugData.subtasks;
        }
      }
    }

    const res = await fetch('/api/assistant/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: input.name,
        description: input.description,
        deadlineAt: input.deadlineAt,
        subtasks,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not create project.');
    await this.refreshAll();
    this.patch({ notice: `Project created: "${data.project.name}"` });
    return data.project as AssistantProject;
  }

  public async deleteProject(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete project.');
    this.patch({ pendingChallenge: null, notice: 'Project removed.' });
    await this.refreshAll();
    return { deleted: true };
  }

  // -------------------------------------------------------------------------
  // Alarms
  // -------------------------------------------------------------------------
  public async createAlarm(input: {
    label: string;
    timeHhmm: string;
    repeatDays?: string[];
    soundId?: AlarmSoundId;
    snoozeMinutes?: number;
  }): Promise<AssistantAlarm> {
    const res = await fetch('/api/assistant/alarms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not set alarm.');
    await this.refreshAll();
    this.patch({ notice: `Alarm set for ${data.alarm.timeHhmm}` });
    return data.alarm as AssistantAlarm;
  }

  public async updateAlarm(
    id: string,
    patch: Partial<{
      label: string;
      timeHhmm: string;
      repeatDays: string[];
      enabled: boolean;
      soundId: AlarmSoundId;
      snoozeMinutes: number;
    }>,
  ): Promise<AssistantAlarm> {
    const res = await fetch(`/api/assistant/alarms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update alarm.');
    await this.refreshAll();
    return data.alarm as AssistantAlarm;
  }

  public async snoozeAlarm(id: string, minutes?: number): Promise<void> {
    const res = await fetch(
      `/api/assistant/alarms/${encodeURIComponent(id)}/snooze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes }),
      },
    );
    if (!res.ok) throw new Error('Could not snooze alarm.');
    this.dismissActiveAlert();
    await this.refreshAll();
    this.patch({ notice: `Alarm snoozed for ${minutes ?? 5} minutes.` });
  }

  public async deleteAlarm(id: string): Promise<void> {
    const res = await fetch(`/api/assistant/alarms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Could not delete alarm.');
    await this.refreshAll();
  }

  // -------------------------------------------------------------------------
  // Notes
  // -------------------------------------------------------------------------
  public async createNote(input: {
    title?: string;
    content: string;
    folder?: string;
    pinned?: boolean;
    tags?: string[];
  }): Promise<AssistantNote> {
    const res = await fetch('/api/assistant/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not save note.');
    await this.refreshAll();
    this.patch({ notice: `Note saved: "${data.note.title}"` });
    return data.note as AssistantNote;
  }

  public async updateNote(
    id: string,
    patch: Partial<{
      folder: string;
      title: string;
      content: string;
      pinned: boolean;
      tags: string[];
    }>,
  ): Promise<AssistantNote> {
    const res = await fetch(`/api/assistant/notes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not update note.');
    await this.refreshAll();
    return data.note as AssistantNote;
  }

  public async deleteNote(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete note.');
    this.patch({ pendingChallenge: null, notice: 'Note deleted.' });
    await this.refreshAll();
    return { deleted: true };
  }

  // -------------------------------------------------------------------------
  // Confirmation Helper for Pending UI Modal Challenge
  // -------------------------------------------------------------------------
  public async confirmPendingChallenge(): Promise<void> {
    const ch = this.state.pendingChallenge;
    if (!ch) return;
    if (ch.action === 'delete') {
      if (ch.entityType === 'reminder') {
        await this.deleteReminder(ch.targetId, ch.confirmToken);
      } else if (ch.entityType === 'event') {
        await this.deleteEvent(ch.targetId, ch.confirmToken);
      } else if (ch.entityType === 'task') {
        await this.deleteTask(ch.targetId, ch.confirmToken);
      } else if (ch.entityType === 'project') {
        await this.deleteProject(ch.targetId, ch.confirmToken);
      } else if (ch.entityType === 'note') {
        await this.deleteNote(ch.targetId, ch.confirmToken);
      } else if (ch.entityType === 'conversation') {
        await this.deleteConversation(ch.targetId, ch.confirmToken);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Persistent Conversation History
  // -------------------------------------------------------------------------
  public async loadConversations(query = ''): Promise<ConversationSummaryItem[]> {
    this.patch({ conversationSearchQuery: query });
    const res = await fetch(
      `/api/assistant/conversations?query=${encodeURIComponent(query)}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { conversations: ConversationSummaryItem[] };
    this.patch({ conversations: data.conversations });
    return data.conversations;
  }

  public async selectConversation(id: string): Promise<ConversationDetail | null> {
    const res = await fetch(`/api/assistant/conversations/${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const detail = (await res.json()) as ConversationDetail;
    this.patch({ selectedConversation: detail });
    return detail;
  }

  public async renameConversation(id: string, title: string): Promise<void> {
    const res = await fetch(`/api/assistant/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not rename conversation.');
    await this.loadConversations(this.state.conversationSearchQuery);
    if (this.state.selectedConversation?.conversation.id === id) {
      await this.selectConversation(id);
    }
    this.patch({ notice: 'Conversation renamed.' });
  }

  public async deleteConversation(
    id: string,
    confirmToken?: string,
  ): Promise<{ deleted: boolean; challenge?: AssistantConfirmationChallenge }> {
    const res = await fetch(`/api/assistant/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmToken ? { confirmToken } : {}),
    });
    const data = await res.json();
    if (res.status === 409 && data?.requiresConfirmation) {
      this.patch({ pendingChallenge: data as AssistantConfirmationChallenge });
      return { deleted: false, challenge: data as AssistantConfirmationChallenge };
    }
    if (!res.ok) throw new Error(data?.error || 'Could not delete conversation.');
    this.patch({
      pendingChallenge: null,
      selectedConversation:
        this.state.selectedConversation?.conversation.id === id
          ? null
          : this.state.selectedConversation,
      notice: 'Conversation transcript deleted (long-term memories untouched).',
    });
    await this.loadConversations(this.state.conversationSearchQuery);
    return { deleted: true };
  }

  public async continueConversation(id: string): Promise<string> {
    const res = await fetch(
      `/api/assistant/conversations/${encodeURIComponent(id)}/continue`,
      { method: 'POST' },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Could not load conversation.');
    const contextPrompt = String(data.contextPrompt || '');
    const title = String(data.conversation?.title || 'Previous session');
    this.onContinueConversation?.(contextPrompt, title);
    this.patch({
      notice: `Loaded "${title}" into live conversation context.`,
    });
    return contextPrompt;
  }

  // -------------------------------------------------------------------------
  // Backup & Export
  // -------------------------------------------------------------------------
  public async createBackup(): Promise<AssistantBackupInfo> {
    const res = await fetch('/api/assistant/backup', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Backup failed.');
    await this.refreshAll();
    this.patch({ notice: `Backup saved: ${data.backup.filename}` });
    return data.backup as AssistantBackupInfo;
  }

  public buildExportJsonString(): string {
    return formatAssistantExportJson({
      timezone: this.state.timezone,
      reminders: this.state.reminders,
      events: this.state.events,
      tasks: this.state.tasks,
      projects: this.state.projects,
      alarms: this.state.alarms,
      notes: this.state.notes,
      backups: this.state.backups,
    });
  }

  private patch(partial: Partial<AssistantEngineState>): void {
    this.state = {
      ...this.state,
      ...partial,
    };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
