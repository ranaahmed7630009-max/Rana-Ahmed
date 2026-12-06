import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  BellRing,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  DatabaseBackup,
  Download,
  Edit3,
  FolderKanban,
  History,
  Info,
  ListTodo,
  LogOut,
  MessageSquare,
  NotebookPen,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AssistantEngine,
  AssistantEngineState,
} from '../core/AssistantEngine';
import {
  ALARM_SOUND_LABELS,
  buildCalendarGrid,
  getLocalDateKey,
  groupConversationsByDate,
  isSameLocalDay,
  isTaskOverdue,
  parseNaturalDateTime,
  WEEKDAY_NAMES,
} from '../core/AssistantLogic';
import type {
  AlarmSoundId,
  AssistantAlarm,
  AssistantCalendarEvent,
  AssistantNote,
  AssistantReminder,
  AssistantTab,
  AssistantTask,
  CalendarViewMode,
  RecurrenceRule,
  TaskPriority,
} from '../shared/types';

interface PersonalAssistantModalProps {
  isOpen: boolean;
  assistantEngine: AssistantEngine;
  onClose: () => void;
}

const TABS: Array<{ id: AssistantTab; label: string; icon: typeof Clock }> = [
  { id: 'overview', label: 'Daily Hub', icon: Sparkles },
  { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'tasks', label: 'Tasks & Projects', icon: FolderKanban },
  { id: 'alarms', label: 'Alarms', icon: AlarmClock },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
  { id: 'history', label: 'History', icon: History },
];

const PRIORITY_BADGES: Record<TaskPriority, string> = {
  urgent: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
  high: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  medium: 'border-sky-400/35 bg-sky-500/15 text-sky-200',
  low: 'border-slate-400/30 bg-slate-500/15 text-slate-300',
};

function GoogleGIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function toDatetimeLocalValue(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${h}:${min}`;
}

export function PersonalAssistantModal({
  isOpen,
  assistantEngine,
  onClose,
}: PersonalAssistantModalProps) {
  const [state, setState] = useState<AssistantEngineState>(() =>
    assistantEngine.getState(),
  );
  const [clockNow, setClockNow] = useState<number>(() => Date.now());

  // Reminders state
  const [remTitle, setRemTitle] = useState('');
  const [remWhen, setRemWhen] = useState('');
  const [remRecurrence, setRemRecurrence] = useState<RecurrenceRule>('none');
  const [remNotes, setRemNotes] = useState('');
  const [editingRemId, setEditingRemId] = useState<string | null>(null);

  // Calendar state
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() =>
    getLocalDateKey(Date.now()),
  );
  const [evtTitle, setEvtTitle] = useState('');
  const [evtStart, setEvtStart] = useState(() =>
    toDatetimeLocalValue(Date.now() + 3_600_000),
  );
  const [evtEnd, setEvtEnd] = useState(() =>
    toDatetimeLocalValue(Date.now() + 7_200_000),
  );
  const [evtLocation, setEvtLocation] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtSyncGoogle, setEvtSyncGoogle] = useState(false);
  const [pendingGoogleCreateConfirm, setPendingGoogleCreateConfirm] = useState<{
    title: string;
    description: string;
    location: string;
    startAt: number;
    endAt: number;
    confirmToken: string;
    question: string;
  } | null>(null);

  // Tasks & Projects state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskCategory, setTaskCategory] = useState('General');
  const [taskDeadline, setTaskDeadline] = useState('');
  const [taskProjectId, setTaskProjectId] = useState('');
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed'>(
    'pending',
  );
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [projectDeadline, setProjectDeadline] = useState('');
  const [projectAutoSubtasks, setProjectAutoSubtasks] = useState(true);

  // Alarms state
  const [alarmTime, setAlarmTime] = useState('07:00');
  const [alarmLabel, setAlarmLabel] = useState('Morning Focus');
  const [alarmDays, setAlarmDays] = useState<string[]>([
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
  ]);
  const [alarmSound, setAlarmSound] = useState<AlarmSoundId>('pulse');
  const [alarmSnooze, setAlarmSnooze] = useState(5);

  // Notes state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteFolder, setNoteFolder] = useState('General');
  const [noteContent, setNoteContent] = useState('');
  const [notePinned, setNotePinned] = useState(false);
  const [noteFolderFilter, setNoteFolderFilter] = useState('All');
  const [noteSearch, setNoteSearch] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);

  // Conversation History state
  const [convQuery, setConvQuery] = useState('');
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  useEffect(() => assistantEngine.subscribe(setState), [assistantEngine]);

  useEffect(() => {
    if (!isOpen) return;
    setClockNow(Date.now());
    void assistantEngine.refreshAll();
    void assistantEngine.loadConversations(state.conversationSearchQuery);

    const tick = setInterval(() => setClockNow(Date.now()), 1000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(tick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, assistantEngine, onClose]);

  const calendarCells = useMemo(
    () =>
      buildCalendarGrid(state.calendarAnchorMs, state.calendarView, clockNow),
    [state.calendarAnchorMs, state.calendarView, clockNow],
  );

  const groupedConversations = useMemo(
    () => groupConversationsByDate(state.conversations, clockNow),
    [state.conversations, clockNow],
  );

  if (!isOpen) return null;

  const localTimeStr = new Date(clockNow).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const localDateStr = new Date(clockNow).toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const handleExportJson = () => {
    const json = assistantEngine.buildExportJsonString();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ultron-assistant-export-${getLocalDateKey(Date.now())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Reminders handlers
  const handleSaveReminder = async (e: FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    const parsed = parseNaturalDateTime(remWhen || 'in 1 hour');
    const recurrence =
      remRecurrence !== 'none' ? remRecurrence : parsed.recurrence;
    if (editingRemId) {
      await assistantEngine.updateReminder(editingRemId, {
        title: remTitle.trim(),
        notes: remNotes.trim(),
        remindAt: parsed.timestampMs,
        recurrence,
      });
      setEditingRemId(null);
    } else {
      await assistantEngine.createReminder({
        title: remTitle.trim(),
        notes: remNotes.trim(),
        remindAt: parsed.timestampMs,
        recurrence,
      });
    }
    setRemTitle('');
    setRemWhen('');
    setRemNotes('');
    setRemRecurrence('none');
  };

  // Calendar handlers
  const handleAddEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!evtTitle.trim()) return;
    const startAt = Date.parse(evtStart) || Date.now() + 3_600_000;
    const endAt = Math.max(startAt + 1_800_000, Date.parse(evtEnd) || startAt + 3_600_000);

    if (evtSyncGoogle && state.googleCalendar.connected) {
      const out = await assistantEngine.createGoogleCalendarEvent({
        title: evtTitle.trim(),
        description: evtDesc.trim(),
        location: evtLocation.trim(),
        startAt,
        endAt,
      });
      if (out.challenge) {
        setPendingGoogleCreateConfirm({
          title: evtTitle.trim(),
          description: evtDesc.trim(),
          location: evtLocation.trim(),
          startAt,
          endAt,
          confirmToken: out.challenge.confirmToken,
          question: out.challenge.question,
        });
        return;
      }
    } else {
      await assistantEngine.createEvent({
        title: evtTitle.trim(),
        description: evtDesc.trim(),
        location: evtLocation.trim(),
        startAt,
        endAt,
      });
    }
    setEvtTitle('');
    setEvtDesc('');
    setEvtLocation('');
  };

  const handleConfirmGoogleCreate = async () => {
    if (!pendingGoogleCreateConfirm) return;
    await assistantEngine.createGoogleCalendarEvent(
      {
        title: pendingGoogleCreateConfirm.title,
        description: pendingGoogleCreateConfirm.description,
        location: pendingGoogleCreateConfirm.location,
        startAt: pendingGoogleCreateConfirm.startAt,
        endAt: pendingGoogleCreateConfirm.endAt,
      },
      pendingGoogleCreateConfirm.confirmToken,
    );
    setPendingGoogleCreateConfirm(null);
    setEvtTitle('');
    setEvtDesc('');
    setEvtLocation('');
  };

  const shiftCalendarAnchor = (direction: -1 | 1) => {
    const d = new Date(state.calendarAnchorMs);
    if (state.calendarView === 'day') d.setDate(d.getDate() + direction);
    else if (state.calendarView === 'week') d.setDate(d.getDate() + direction * 7);
    else d.setMonth(d.getMonth() + direction);
    assistantEngine.setCalendarAnchorMs(d.getTime());
  };

  // Tasks & Projects handlers
  const handleAddTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const deadlineAt = taskDeadline ? Date.parse(taskDeadline) : null;
    await assistantEngine.createTask({
      title: taskTitle.trim(),
      priority: taskPriority,
      category: taskCategory.trim() || 'General',
      deadlineAt: Number.isFinite(deadlineAt) ? deadlineAt : null,
      projectId: taskProjectId || null,
    });
    setTaskTitle('');
    setTaskDeadline('');
  };

  const handleAddProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;
    const deadlineAt = projectDeadline ? Date.parse(projectDeadline) : null;
    await assistantEngine.createProject({
      name: projectName.trim(),
      description: projectDesc.trim(),
      deadlineAt: Number.isFinite(deadlineAt) ? deadlineAt : null,
      autoSuggestSubtasks: projectAutoSubtasks,
    });
    setProjectName('');
    setProjectDesc('');
    setProjectDeadline('');
  };

  // Alarms handlers
  const handleAddAlarm = async (e: FormEvent) => {
    e.preventDefault();
    await assistantEngine.createAlarm({
      label: alarmLabel.trim() || 'ULTRON Alarm',
      timeHhmm: alarmTime,
      repeatDays: alarmDays,
      soundId: alarmSound,
      snoozeMinutes: alarmSnooze,
    });
  };

  const toggleRepeatDay = (day: string) => {
    setAlarmDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  };

  // Notes handlers
  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim() && !noteTitle.trim()) return;
    if (editingNoteId) {
      await assistantEngine.updateNote(editingNoteId, {
        title: noteTitle.trim() || undefined,
        content: noteContent.trim(),
        folder: noteFolder.trim() || 'General',
        pinned: notePinned,
      });
      setEditingNoteId(null);
    } else {
      await assistantEngine.createNote({
        title: noteTitle.trim() || undefined,
        content: noteContent.trim(),
        folder: noteFolder.trim() || 'General',
        pinned: notePinned,
      });
    }
    setNoteTitle('');
    setNoteContent('');
    setNotePinned(false);
  };

  // Derived lists
  const pendingReminders = state.reminders.filter((r) => r.status !== 'completed');
  const todayEvents = state.events.filter((e) => isSameLocalDay(e.startAt, clockNow));
  const pendingTasks = state.tasks.filter((t) => t.status !== 'completed');
  const completedTasksCount = state.tasks.filter(
    (t) => t.status === 'completed',
  ).length;
  const visibleTasks = state.tasks.filter((t) =>
    taskFilter === 'all'
      ? true
      : taskFilter === 'completed'
        ? t.status === 'completed'
        : t.status !== 'completed',
  );
  const noteFolders = [
    'All',
    ...Array.from(new Set(state.notes.map((n) => n.folder || 'General'))),
  ];
  const filteredNotes = state.notes.filter((n) => {
    const matchesFolder =
      noteFolderFilter === 'All' || n.folder === noteFolderFilter;
    const q = noteSearch.trim().toLowerCase();
    const matchesSearch =
      !q ||
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q);
    return matchesFolder && matchesSearch;
  });
  const selectedDayEvents = state.events.filter(
    (e) => getLocalDateKey(e.startAt) === selectedDayKey,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Personal Assistant Dashboard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-4"
    >
      <div className="relative flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-cyan-400/25 bg-[#070b14]/95 text-slate-100 shadow-[0_0_65px_rgba(34,211,238,0.18)]">
        {/* Header with Live Digital Clock & Local Date/Timezone */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0a101f]/90 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
              <Clock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="font-display text-base font-semibold tracking-wide text-white sm:text-lg">
                  Personal Assistant
                </h2>
                <span
                  data-testid="assistant-live-clock"
                  className="font-mono-tabular rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-xs font-semibold text-cyan-200"
                >
                  {localTimeStr}
                </span>
              </div>
              <p className="truncate text-xs text-slate-400">
                {localDateStr} · {state.timezone}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void assistantEngine.requestNotificationPermission()}
              className={`flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                state.notificationPermission === 'granted'
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>
                {state.notificationPermission === 'granted'
                  ? 'Alerts Active'
                  : 'Enable Alerts'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void assistantEngine.createBackup()}
              className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <DatabaseBackup className="h-3.5 w-3.5 text-sky-300" />
              <span className="hidden sm:inline">Backup DB</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5 text-cyan-300" />
              <span className="hidden sm:inline">Export JSON</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Personal Assistant"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Tab Bar */}
        <nav
          aria-label="Personal Assistant sections"
          className="flex items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-[#080d19] px-4 py-2 sm:px-6"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = state.activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`assistant-tab-${t.id}`}
                onClick={() => {
                  assistantEngine.setTab(t.id);
                  if (t.id === 'history') {
                    void assistantEngine.loadConversations(
                      state.conversationSearchQuery,
                    );
                  }
                }}
                className={`flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border border-cyan-400/40 bg-cyan-500/20 text-white'
                    : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Banners: Active Ringing Alert, Error, Notice, Confirmation Challenge */}
        {(state.activeAlert ||
          state.error ||
          state.notice ||
          state.pendingChallenge ||
          pendingGoogleCreateConfirm) && (
          <div className="space-y-2 border-b border-white/10 bg-[#090f1d] px-4 py-2.5 sm:px-6">
            {state.activeAlert && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-amber-500/15 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <BellRing className="h-4 w-4 animate-pulse text-amber-300" />
                  <div>
                    <p className="text-xs font-semibold text-amber-100">
                      {state.activeAlert.title}
                    </p>
                    <p className="text-[11px] text-amber-200/80">
                      {state.activeAlert.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      state.activeAlert!.kind === 'alarm'
                        ? void assistantEngine.snoozeAlarm(state.activeAlert!.id, 5)
                        : void assistantEngine.snoozeReminder(state.activeAlert!.id, 10)
                    }
                    className="cursor-pointer rounded-lg border border-amber-300/40 bg-amber-400/20 px-2.5 py-1 text-xs font-medium text-amber-100 hover:bg-amber-400/30"
                  >
                    Snooze
                  </button>
                  <button
                    type="button"
                    onClick={() => assistantEngine.dismissActiveAlert()}
                    className="cursor-pointer rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {state.pendingChallenge && (
              <div
                data-testid="assistant-confirm-challenge"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/40 bg-rose-950/55 px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
                  <p className="text-xs font-medium text-rose-100">
                    {state.pendingChallenge.question}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="confirm-delete-btn"
                    onClick={() => void assistantEngine.confirmPendingChallenge()}
                    className="cursor-pointer rounded-lg border border-rose-400/50 bg-rose-500/25 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/35"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => assistantEngine.clearPendingChallenge()}
                    className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {pendingGoogleCreateConfirm && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/40 bg-sky-950/60 px-3.5 py-2.5">
                <p className="text-xs font-medium text-sky-100">
                  {pendingGoogleCreateConfirm.question}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleConfirmGoogleCreate()}
                    className="cursor-pointer rounded-lg border border-sky-400/50 bg-sky-500/25 px-3 py-1 text-xs font-semibold text-sky-100 hover:bg-sky-500/35"
                  >
                    Yes, Add to Google Calendar
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingGoogleCreateConfirm(null)}
                    className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {state.error && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
                <span>{state.error}</span>
                <button
                  type="button"
                  onClick={() => assistantEngine.clearErrorAndNotice()}
                  className="cursor-pointer text-rose-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {state.notice && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-1.5 text-xs text-cyan-200">
                <span>{state.notice}</span>
                <button
                  type="button"
                  onClick={() => assistantEngine.clearErrorAndNotice()}
                  className="cursor-pointer text-cyan-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {/* OVERVIEW / DAILY BRIEFING */}
          {state.activeTab === 'overview' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-cyan-400/25 bg-gradient-to-br from-cyan-950/35 via-[#0b1222] to-indigo-950/30 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold tracking-wider text-cyan-300 uppercase">
                      {state.briefing?.periodLabel || 'Daily Planner'}
                    </p>
                    <h3 className="mt-1 text-base font-semibold text-white sm:text-lg">
                      {state.briefing?.headline || 'Preparing your daily briefing...'}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                      {state.briefing?.morningBriefing}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void assistantEngine.generateBriefing()}
                    disabled={state.isLoading}
                    className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${state.isLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh AI Plan</span>
                  </button>
                </div>

                {state.briefing && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
                      <p className="text-[11px] font-medium text-slate-400">
                        Available Focus Windows
                      </p>
                      <ul className="mt-1.5 space-y-1 text-xs text-slate-200">
                        {state.briefing.freeTimeWindows.length > 0 ? (
                          state.briefing.freeTimeWindows.map((w, i) => (
                            <li key={i}>• {w}</li>
                          ))
                        ) : (
                          <li className="text-slate-400">Schedule packed today</li>
                        )}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
                      <p className="text-[11px] font-medium text-slate-400">
                        Daily Progress
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                        {state.briefing.dailyProgressSummary}
                      </p>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
                      <p className="text-[11px] font-medium text-slate-400">
                        Evening Review
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                        {state.briefing.eveningReview}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Dashboard Metric Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => assistantEngine.setTab('calendar')}
                  className="cursor-pointer rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left hover:border-cyan-400/35"
                >
                  <p className="text-xs text-slate-400">Today’s Events</p>
                  <p className="font-mono-tabular mt-1 text-2xl font-semibold text-white">
                    {todayEvents.length}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => assistantEngine.setTab('reminders')}
                  className="cursor-pointer rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left hover:border-cyan-400/35"
                >
                  <p className="text-xs text-slate-400">Upcoming Reminders</p>
                  <p className="font-mono-tabular mt-1 text-2xl font-semibold text-amber-200">
                    {pendingReminders.length}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => assistantEngine.setTab('tasks')}
                  className="cursor-pointer rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left hover:border-cyan-400/35"
                >
                  <p className="text-xs text-slate-400">Pending Tasks</p>
                  <p className="font-mono-tabular mt-1 text-2xl font-semibold text-sky-200">
                    {pendingTasks.length}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => assistantEngine.setTab('alarms')}
                  className="cursor-pointer rounded-2xl border border-white/10 bg-white/[0.03] p-3.5 text-left hover:border-cyan-400/35"
                >
                  <p className="text-xs text-slate-400">Active Alarms</p>
                  <p className="font-mono-tabular mt-1 text-2xl font-semibold text-emerald-200">
                    {state.alarms.filter((a) => a.enabled).length}
                  </p>
                </button>
              </div>

              {/* Two-column Overview Cards */}
              <div className="grid gap-4 lg:grid-cols-2">
                <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-white">
                      Priority Task Suggestions & Deadlines
                    </h4>
                    <button
                      type="button"
                      onClick={() => assistantEngine.setTab('tasks')}
                      className="cursor-pointer text-xs text-cyan-300 hover:underline"
                    >
                      Open Tasks
                    </button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {state.briefing &&
                    state.briefing.prioritySuggestions.length > 0 ? (
                      state.briefing.prioritySuggestions.map((s, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2"
                        >
                          <div>
                            <p className="text-xs font-medium text-slate-100">
                              {s.title}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {s.reason}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium uppercase ${PRIORITY_BADGES[s.priority]}`}
                          >
                            {s.priority}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-400">
                        No pending tasks right now.
                      </p>
                    )}

                    {state.briefing &&
                      state.briefing.deadlineAlerts.length > 0 && (
                        <div className="mt-3 rounded-xl border border-rose-400/25 bg-rose-500/10 p-2.5">
                          <p className="text-[11px] font-semibold text-rose-200">
                            Deadline Alerts
                          </p>
                          <ul className="mt-1 space-y-1 text-xs text-rose-100/90">
                            {state.briefing.deadlineAlerts.map((d, idx) => (
                              <li key={idx}>• {d}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </div>
                </section>

                <section className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold text-white">
                      Pinned Notes & Project Progress
                    </h4>
                    <button
                      type="button"
                      onClick={() => assistantEngine.setTab('notes')}
                      className="cursor-pointer text-xs text-cyan-300 hover:underline"
                    >
                      Open Notes
                    </button>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    {state.projects.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl border border-white/10 bg-black/25 p-2.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-100">
                            {p.name}
                          </span>
                          <span className="font-mono-tabular text-cyan-300">
                            {p.progressPercent ?? 0}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-cyan-400 transition-all"
                            style={{ width: `${p.progressPercent ?? 0}%` }}
                          />
                        </div>
                      </div>
                    ))}

                    {state.notes
                      .filter((n) => n.pinned)
                      .slice(0, 3)
                      .map((n) => (
                        <div
                          key={n.id}
                          className="rounded-xl border border-amber-400/20 bg-amber-500/5 px-3 py-2"
                        >
                          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-200">
                            <Pin className="h-3 w-3" />
                            <span>{n.title}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-300">
                            {n.content}
                          </p>
                        </div>
                      ))}

                    {state.projects.length === 0 &&
                      state.notes.filter((n) => n.pinned).length === 0 && (
                        <p className="text-xs text-slate-400">
                          Pin important notes or create a project to track milestones here.
                        </p>
                      )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* CALENDAR TAB (Daily / Weekly / Monthly + Google Calendar OAuth) */}
          {state.activeTab === 'calendar' && (
            <div className="space-y-4">
              {/* Google Calendar Integration Card */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-white">
                    Google Calendar Sync (Optional)
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {state.googleCalendar.connected
                      ? `Connected as ${state.googleCalendar.userEmail || 'Google User'}${
                          state.googleCalendar.lastSyncedAt
                            ? ` · Last synced ${new Date(
                                state.googleCalendar.lastSyncedAt,
                              ).toLocaleTimeString()}`
                            : ''
                        }`
                      : 'Sign in with Google to view or optionally sync calendar events with your permission.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!state.googleCalendar.connected ? (
                    <button
                      type="button"
                      data-testid="google-signin-btn"
                      onClick={() => void assistantEngine.signInWithGoogleCalendar()}
                      disabled={state.googleCalendar.isSigningIn}
                      className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-100 disabled:opacity-60"
                    >
                      <GoogleGIcon />
                      <span>
                        {state.googleCalendar.isSigningIn
                          ? 'Connecting...'
                          : 'Sign in with Google'}
                      </span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void assistantEngine.syncGoogleCalendar()}
                        disabled={state.googleCalendar.isSyncing}
                        className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            state.googleCalendar.isSyncing ? 'animate-spin' : ''
                          }`}
                        />
                        <span>Sync Events</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void assistantEngine.signOutGoogleCalendar()}
                        className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {/* Calendar Grid (2 cols) */}
                <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.025] p-4 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => shiftCalendarAnchor(-1)}
                        aria-label="Previous period"
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <h3 className="text-sm font-semibold text-white">
                        {new Date(state.calendarAnchorMs).toLocaleDateString([], {
                          month: 'long',
                          year: 'numeric',
                          ...(state.calendarView === 'day' ? { day: 'numeric' } : {}),
                        })}
                      </h3>
                      <button
                        type="button"
                        onClick={() => shiftCalendarAnchor(1)}
                        aria-label="Next period"
                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
                      {(['day', 'week', 'month'] as CalendarViewMode[]).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => assistantEngine.setCalendarView(v)}
                          className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium capitalize ${
                            state.calendarView === v
                              ? 'bg-cyan-500/25 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  {state.calendarView !== 'day' && (
                    <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400">
                      {WEEKDAY_NAMES.map((w) => (
                        <div key={w} className="py-1">
                          {w}
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    className={`grid gap-1.5 ${
                      state.calendarView === 'day' ? 'grid-cols-1' : 'grid-cols-7'
                    }`}
                  >
                    {calendarCells.map((cell) => {
                      const dayEvents = state.events.filter(
                        (ev) => getLocalDateKey(ev.startAt) === cell.dateKey,
                      );
                      const isSelected = selectedDayKey === cell.dateKey;
                      return (
                        <button
                          key={cell.dateKey}
                          type="button"
                          onClick={() => setSelectedDayKey(cell.dateKey)}
                          className={`flex min-h-[76px] cursor-pointer flex-col items-start rounded-xl border p-1.5 text-left transition-colors ${
                            isSelected
                              ? 'border-cyan-400/60 bg-cyan-500/15'
                              : cell.isToday
                                ? 'border-sky-400/35 bg-sky-500/10'
                                : 'border-white/10 bg-black/25 hover:border-white/20'
                          } ${!cell.isCurrentMonth && state.calendarView === 'month' ? 'opacity-45' : ''}`}
                        >
                          <span className="font-mono-tabular text-[11px] font-semibold text-slate-200">
                            {cell.dayNumber}
                          </span>
                          <div className="mt-1 w-full space-y-0.5">
                            {dayEvents.slice(0, 2).map((ev) => (
                              <div
                                key={ev.id}
                                className={`truncate rounded px-1 py-0.5 text-[10px] ${
                                  ev.source === 'google'
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : 'bg-sky-500/20 text-sky-200'
                                }`}
                              >
                                {ev.title}
                              </div>
                            ))}
                            {dayEvents.length > 2 && (
                              <div className="text-[10px] text-slate-400">
                                +{dayEvents.length - 2} more
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Create Event + Selected Day Agenda */}
                <div className="space-y-4">
                  <form
                    onSubmit={(e) => void handleAddEvent(e)}
                    className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
                  >
                    <h4 className="text-sm font-semibold text-white">
                      Add Calendar Event
                    </h4>
                    <input
                      type="text"
                      value={evtTitle}
                      onChange={(e) => setEvtTitle(e.target.value)}
                      placeholder="Event title (e.g. Team sync)"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-slate-400">
                        Start
                      </label>
                      <input
                        type="datetime-local"
                        value={evtStart}
                        onChange={(e) => setEvtStart(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-slate-400">
                        End
                      </label>
                      <input
                        type="datetime-local"
                        value={evtEnd}
                        onChange={(e) => setEvtEnd(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                      />
                    </div>
                    <input
                      type="text"
                      value={evtLocation}
                      onChange={(e) => setEvtLocation(e.target.value)}
                      placeholder="Location (optional)"
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    <textarea
                      rows={2}
                      value={evtDesc}
                      onChange={(e) => setEvtDesc(e.target.value)}
                      placeholder="Description..."
                      className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                    {state.googleCalendar.connected && (
                      <label className="flex items-center gap-2 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={evtSyncGoogle}
                          onChange={(e) => setEvtSyncGoogle(e.target.checked)}
                        />
                        <span>Also add to Google Calendar (asks confirm)</span>
                      </label>
                    )}
                    <button
                      type="submit"
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500/25 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Save Event</span>
                    </button>
                  </form>

                  <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
                    <h4 className="text-xs font-semibold text-slate-300">
                      Events on {selectedDayKey}
                    </h4>
                    <div className="mt-2.5 space-y-2">
                      {selectedDayEvents.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No events scheduled on this date.
                        </p>
                      ) : (
                        selectedDayEvents.map((ev: AssistantCalendarEvent) => (
                          <div
                            key={ev.id}
                            className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/30 p-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-white">
                                {ev.title}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {new Date(ev.startAt).toLocaleTimeString([], {
                                  hour: 'numeric',
                                  minute: '2-digit',
                                })}
                                {ev.location ? ` · ${ev.location}` : ''}
                              </p>
                              {ev.description && (
                                <p className="mt-1 text-[11px] text-slate-400">
                                  {ev.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => void assistantEngine.deleteEvent(ev.id)}
                              aria-label={`Delete event ${ev.title}`}
                              className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* REMINDERS TAB */}
          {state.activeTab === 'reminders' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <form
                onSubmit={(e) => void handleSaveReminder(e)}
                className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
              >
                <h3 className="text-sm font-semibold text-white">
                  {editingRemId ? 'Edit Reminder' : 'Create Reminder'}
                </h3>
                <input
                  type="text"
                  value={remTitle}
                  onChange={(e) => setRemTitle(e.target.value)}
                  placeholder="What should I remind you about?"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <input
                  type="text"
                  value={remWhen}
                  onChange={(e) => setRemWhen(e.target.value)}
                  placeholder='When? e.g. "today 7 PM", "tomorrow 8 AM", "সন্ধ্যা ৭টা"'
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <select
                  value={remRecurrence}
                  onChange={(e) =>
                    setRemRecurrence(e.target.value as RecurrenceRule)
                  }
                  className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value="none">One-time</option>
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays (Mon–Fri)</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
                <textarea
                  rows={2}
                  value={remNotes}
                  onChange={(e) => setRemNotes(e.target.value)}
                  placeholder="Notes (optional)"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500/25 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{editingRemId ? 'Update' : 'Set Reminder'}</span>
                  </button>
                  {editingRemId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRemId(null);
                        setRemTitle('');
                        setRemWhen('');
                        setRemNotes('');
                      }}
                      className="cursor-pointer rounded-xl border border-white/15 px-3 py-2 text-xs text-slate-300"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="space-y-2.5 lg:col-span-2">
                {state.reminders.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                    No reminders yet. Say “ULTRON, remind me to study at 7 PM” or create one on the left.
                  </div>
                ) : (
                  state.reminders.map((r: AssistantReminder) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-medium ${
                              r.status === 'completed'
                                ? 'text-slate-500 line-through'
                                : 'text-white'
                            }`}
                          >
                            {r.title}
                          </span>
                          {r.recurrence !== 'none' && (
                            <span className="rounded-md border border-cyan-400/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-200 uppercase">
                              {r.recurrence}
                            </span>
                          )}
                          <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {r.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          {new Date(r.snoozedUntil || r.remindAt).toLocaleString()}
                          {r.notes ? ` · ${r.notes}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {r.status !== 'completed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void assistantEngine.completeReminder(r.id)}
                              title="Complete reminder"
                              className="cursor-pointer rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-500/25"
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void assistantEngine.snoozeReminder(r.id, 10)
                              }
                              className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
                            >
                              +10m
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRemId(r.id);
                            setRemTitle(r.title);
                            setRemNotes(r.notes);
                            setRemRecurrence(r.recurrence);
                            setRemWhen(new Date(r.remindAt).toISOString().slice(0, 16));
                          }}
                          aria-label={`Edit ${r.title}`}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void assistantEngine.deleteReminder(r.id)}
                          aria-label={`Delete ${r.title}`}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TASKS & PROJECTS TAB */}
          {state.activeTab === 'tasks' && (
            <div className="grid gap-5 lg:grid-cols-2">
              {/* To-Do Column */}
              <div className="space-y-3">
                <form
                  onSubmit={(e) => void handleAddTask(e)}
                  className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                      <ListTodo className="h-4 w-4 text-cyan-300" />
                      <span>To-do List</span>
                    </h3>
                    <span className="text-xs text-slate-400">
                      {completedTasksCount}/{state.tasks.length} completed
                    </span>
                  </div>
                  <input
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="Add a task..."
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={taskPriority}
                      onChange={(e) =>
                        setTaskPriority(e.target.value as TaskPriority)
                      }
                      className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="low">Low Priority</option>
                      <option value="medium">Medium Priority</option>
                      <option value="high">High Priority</option>
                      <option value="urgent">Urgent Priority</option>
                    </select>
                    <input
                      type="text"
                      value={taskCategory}
                      onChange={(e) => setTaskCategory(e.target.value)}
                      placeholder="Category"
                      className="rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="datetime-local"
                      value={taskDeadline}
                      onChange={(e) => setTaskDeadline(e.target.value)}
                      className="rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                    />
                    <select
                      value={taskProjectId}
                      onChange={(e) => setTaskProjectId(e.target.value)}
                      className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">No project</option>
                      {state.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500/25 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Task</span>
                  </button>
                </form>

                <div className="flex items-center gap-1.5">
                  {(['pending', 'completed', 'all'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTaskFilter(f)}
                      className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs capitalize ${
                        taskFilter === f
                          ? 'bg-cyan-500/25 text-white'
                          : 'bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  {visibleTasks.map((t: AssistantTask) => {
                    const overdue = isTaskOverdue(t, clockNow);
                    return (
                      <div
                        key={t.id}
                        className="flex items-start justify-between gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void assistantEngine.updateTask(t.id, {
                              status:
                                t.status === 'completed' ? 'pending' : 'completed',
                            })
                          }
                          aria-label={`Toggle ${t.title}`}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border ${
                            t.status === 'completed'
                              ? 'border-emerald-400 bg-emerald-500/30 text-emerald-200'
                              : 'border-white/25 bg-black/40 hover:border-cyan-400'
                          }`}
                        >
                          {t.status === 'completed' && (
                            <Check className="h-3 w-3" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-xs font-medium ${
                                t.status === 'completed'
                                  ? 'text-slate-500 line-through'
                                  : 'text-white'
                              }`}
                            >
                              {t.title}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${PRIORITY_BADGES[t.priority]}`}
                            >
                              {t.priority}
                            </span>
                            {overdue && (
                              <span className="rounded border border-rose-400/40 bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                                Overdue
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {t.category}
                            {t.deadlineAt
                              ? ` · Due ${new Date(t.deadlineAt).toLocaleString()}`
                              : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void assistantEngine.deleteTask(t.id)}
                          aria-label={`Delete task ${t.title}`}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  {visibleTasks.length === 0 && (
                    <p className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-center text-xs text-slate-500">
                      No tasks match this filter.
                    </p>
                  )}
                </div>
              </div>

              {/* Projects Column */}
              <div className="space-y-3">
                <form
                  onSubmit={(e) => void handleAddProject(e)}
                  className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
                >
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                    <FolderKanban className="h-4 w-4 text-indigo-300" />
                    <span>Project Tracker</span>
                  </h3>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="Project name (e.g. Portfolio Launch)"
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={projectDesc}
                    onChange={(e) => setProjectDesc(e.target.value)}
                    placeholder="Project goal or notes..."
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <input
                    type="datetime-local"
                    value={projectDeadline}
                    onChange={(e) => setProjectDeadline(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={projectAutoSubtasks}
                      onChange={(e) => setProjectAutoSubtasks(e.target.checked)}
                    />
                    <span>Automatically divide into starter subtasks</span>
                  </label>
                  <button
                    type="submit"
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-indigo-500/25 py-2 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create Project</span>
                  </button>
                </form>

                <div className="space-y-2.5">
                  {state.projects.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-white/10 bg-white/[0.03] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold text-white">
                            {p.name}
                          </h4>
                          {p.description && (
                            <p className="mt-0.5 text-xs text-slate-400">
                              {p.description}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void assistantEngine.deleteProject(p.id)}
                          aria-label={`Delete project ${p.name}`}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs">
                        <span className="text-slate-300">
                          {p.completedTasks ?? 0}/{p.totalTasks ?? 0} tasks done
                          {(p.overdueTasks ?? 0) > 0 && (
                            <span className="ml-2 text-rose-300">
                              · {p.overdueTasks} overdue
                            </span>
                          )}
                        </span>
                        <span className="font-mono-tabular font-semibold text-cyan-300">
                          {p.progressPercent ?? 0}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-indigo-400 transition-all"
                          style={{ width: `${p.progressPercent ?? 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                  {state.projects.length === 0 && (
                    <p className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 text-center text-xs text-slate-500">
                      Create a project to divide milestones and track completion.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ALARMS TAB */}
          {state.activeTab === 'alarms' && (
            <div className="space-y-4">
              {/* Honest Browser & Sleep Limitations Disclosure */}
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div>
                  <p className="font-semibold">
                    Browser & Device Scheduling Notice
                  </p>
                  <p className="mt-0.5 text-amber-100/85">
                    Alarms chime with Web Audio and Desktop Notifications while ULTRON stays open in your browser or desktop window. A web browser tab cannot wake a sleeping computer or ring if the browser is closed.
                  </p>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <form
                  onSubmit={(e) => void handleAddAlarm(e)}
                  className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
                >
                  <h3 className="text-sm font-semibold text-white">
                    Set New Alarm
                  </h3>
                  <input
                    type="time"
                    value={alarmTime}
                    onChange={(e) => setAlarmTime(e.target.value)}
                    className="font-mono-tabular w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base font-semibold text-cyan-200 focus:border-cyan-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={alarmLabel}
                    onChange={(e) => setAlarmLabel(e.target.value)}
                    placeholder="Alarm label"
                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white"
                  />
                  <div>
                    <p className="mb-1.5 text-[11px] text-slate-400">
                      Repeat Days (leave empty for one-time)
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {WEEKDAY_NAMES.map((day) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleRepeatDay(day)}
                          className={`cursor-pointer rounded-lg border px-2 py-1 text-[11px] ${
                            alarmDays.includes(day)
                              ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                              : 'border-white/10 bg-white/5 text-slate-400'
                          }`}
                        >
                          {day}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={alarmSound}
                      onChange={(e) =>
                        setAlarmSound(e.target.value as AlarmSoundId)
                      }
                      className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                    >
                      {(Object.keys(ALARM_SOUND_LABELS) as AlarmSoundId[]).map(
                        (sid) => (
                          <option key={sid} value={sid}>
                            {ALARM_SOUND_LABELS[sid]}
                          </option>
                        ),
                      )}
                    </select>
                    <button
                      type="button"
                      onClick={() => assistantEngine.playAlarmSound(alarmSound, false)}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-white/10"
                    >
                      <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
                      <span>Preview</span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Snooze duration (min)</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={alarmSnooze}
                      onChange={(e) => setAlarmSnooze(Number(e.target.value || 5))}
                      className="w-16 rounded-lg border border-white/15 bg-black/40 px-2 py-1 text-center text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500/25 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Save Alarm</span>
                  </button>
                </form>

                <div className="space-y-2.5 lg:col-span-2">
                  {state.alarms.map((a: AssistantAlarm) => (
                    <div
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3"
                    >
                      <div>
                        <div className="flex items-baseline gap-2.5">
                          <span className="font-mono-tabular text-xl font-semibold text-white">
                            {a.timeHhmm}
                          </span>
                          <span className="text-sm font-medium text-slate-200">
                            {a.label}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          {a.repeatDays.length > 0
                            ? a.repeatDays.join(', ')
                            : 'One-time'}{' '}
                          · {ALARM_SOUND_LABELS[a.soundId]} · Snooze {a.snoozeMinutes}m
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void assistantEngine.snoozeAlarm(a.id)}
                          className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
                        >
                          Snooze
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void assistantEngine.updateAlarm(a.id, {
                              enabled: !a.enabled,
                            })
                          }
                          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            a.enabled
                              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                              : 'border-white/15 bg-white/5 text-slate-400'
                          }`}
                        >
                          {a.enabled ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void assistantEngine.deleteAlarm(a.id)}
                          aria-label={`Delete alarm ${a.label}`}
                          className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {state.alarms.length === 0 && (
                    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-6 text-center text-xs text-slate-400">
                      No alarms set yet. Say “ULTRON, set an alarm for 6:30 AM” or create one here.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* NOTES TAB */}
          {state.activeTab === 'notes' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <form
                onSubmit={(e) => void handleSaveNote(e)}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
              >
                <h3 className="text-sm font-semibold text-white">
                  {editingNoteId ? 'Edit Note' : 'New Note'}
                </h3>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Note title"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
                <input
                  type="text"
                  value={noteFolder}
                  onChange={(e) => setNoteFolder(e.target.value)}
                  placeholder="Folder (General, Study, Work, Ideas)"
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
                <textarea
                  rows={5}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write or dictate your note..."
                  className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder-slate-500"
                />
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={notePinned}
                    onChange={(e) => setNotePinned(e.target.checked)}
                  />
                  <span>Pin this important note</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-cyan-500/25 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/35"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{editingNoteId ? 'Update Note' : 'Save Note'}</span>
                  </button>
                  {editingNoteId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setNoteTitle('');
                        setNoteContent('');
                        setNotePinned(false);
                      }}
                      className="cursor-pointer rounded-xl border border-white/15 px-3 py-2 text-xs text-slate-300"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              <div className="space-y-3 lg:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[180px] flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={noteSearch}
                      onChange={(e) => setNoteSearch(e.target.value)}
                      placeholder="Search notes..."
                      className="w-full rounded-xl border border-white/15 bg-black/40 py-2 pr-3 pl-8 text-xs text-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {noteFolders.map((folder) => (
                      <button
                        key={folder}
                        type="button"
                        onClick={() => setNoteFolderFilter(folder)}
                        className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs ${
                          noteFolderFilter === folder
                            ? 'bg-cyan-500/25 text-white'
                            : 'bg-white/5 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {folder}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {filteredNotes.map((n: AssistantNote) => (
                    <div
                      key={n.id}
                      className={`flex flex-col justify-between rounded-2xl border p-3.5 ${
                        n.pinned
                          ? 'border-amber-400/35 bg-amber-500/5'
                          : 'border-white/10 bg-white/[0.03]'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-semibold text-white">
                              {n.title}
                            </h4>
                            <span className="text-[10px] text-cyan-300">
                              {n.folder}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                void assistantEngine.updateNote(n.id, {
                                  pinned: !n.pinned,
                                })
                              }
                              aria-label={n.pinned ? 'Unpin note' : 'Pin note'}
                              className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-amber-300"
                            >
                              {n.pinned ? (
                                <PinOff className="h-3.5 w-3.5 text-amber-300" />
                              ) : (
                                <Pin className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(n.id);
                                setNoteTitle(n.title);
                                setNoteFolder(n.folder);
                                setNoteContent(n.content);
                                setNotePinned(n.pinned);
                              }}
                              aria-label={`Edit note ${n.title}`}
                              className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void assistantEngine.deleteNote(n.id)}
                              aria-label={`Delete note ${n.title}`}
                              className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
                          {n.content}
                        </p>
                      </div>
                      <p className="mt-3 text-[10px] text-slate-500">
                        Updated {new Date(n.updatedAt).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
                {filteredNotes.length === 0 && (
                  <p className="rounded-2xl border border-white/10 bg-white/[0.02] p-6 text-center text-xs text-slate-500">
                    No notes found in this folder.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* CONVERSATION HISTORY TAB */}
          {state.activeTab === 'history' && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-2xl border border-sky-400/25 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-100">
                <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                <p>
                  Verbatim past voice conversation transcripts live here organized by date—distinct from synthesized Long-Term Memories inside the Memory Vault.
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {/* Conversation List */}
                <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.025] p-3.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void assistantEngine.loadConversations(convQuery);
                    }}
                    className="relative flex items-center gap-2"
                  >
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={convQuery}
                      onChange={(e) => {
                        setConvQuery(e.target.value);
                        void assistantEngine.loadConversations(e.target.value);
                      }}
                      placeholder="Search transcripts..."
                      className="w-full rounded-xl border border-white/15 bg-black/40 py-2 pr-3 pl-8 text-xs text-white"
                    />
                  </form>

                  <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                    {groupedConversations.map((group) => (
                      <div key={group.groupLabel} className="space-y-1.5">
                        <p className="px-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                          {group.groupLabel}
                        </p>
                        {group.items.map((conv) => {
                          const isSelected =
                            state.selectedConversation?.conversation.id === conv.id;
                          return (
                            <div
                              key={conv.id}
                              className={`rounded-xl border p-2.5 transition-colors ${
                                isSelected
                                  ? 'border-cyan-400/50 bg-cyan-500/15'
                                  : 'border-white/10 bg-black/30 hover:border-white/20'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  void assistantEngine.selectConversation(conv.id)
                                }
                                className="w-full cursor-pointer text-left"
                              >
                                <p className="truncate text-xs font-semibold text-white">
                                  {conv.title}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] text-slate-400">
                                  {conv.turnCount} turns ·{' '}
                                  {new Date(conv.lastMessageAt).toLocaleTimeString([], {
                                    hour: 'numeric',
                                    minute: '2-digit',
                                  })}
                                </p>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                    {groupedConversations.length === 0 && (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No saved conversation transcripts yet.
                      </p>
                    )}
                  </div>
                </div>

                {/* Transcript Reader */}
                <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4 lg:col-span-2">
                  {state.selectedConversation ? (
                    <div className="flex h-full flex-col justify-between gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                        {renamingConvId ===
                        state.selectedConversation.conversation.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void assistantEngine
                                .renameConversation(
                                  state.selectedConversation!.conversation.id,
                                  renameText,
                                )
                                .then(() => setRenamingConvId(null));
                            }}
                            className="flex flex-1 items-center gap-2"
                          >
                            <input
                              type="text"
                              value={renameText}
                              onChange={(e) => setRenameText(e.target.value)}
                              className="flex-1 rounded-lg border border-cyan-400/40 bg-black/50 px-2.5 py-1 text-xs text-white"
                            />
                            <button
                              type="submit"
                              className="cursor-pointer rounded-lg bg-cyan-500/25 px-2.5 py-1 text-xs text-cyan-100"
                            >
                              Save
                            </button>
                          </form>
                        ) : (
                          <div>
                            <h3 className="text-sm font-semibold text-white">
                              {state.selectedConversation.conversation.title}
                            </h3>
                            <p className="text-[11px] text-slate-400">
                              Started{' '}
                              {new Date(
                                state.selectedConversation.conversation.startedAt,
                              ).toLocaleString()}
                            </p>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void assistantEngine.continueConversation(
                                state.selectedConversation!.conversation.id,
                              )
                            }
                            className="flex cursor-pointer items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25"
                          >
                            <Play className="h-3 w-3" />
                            <span>Continue</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingConvId(
                                state.selectedConversation!.conversation.id,
                              );
                              setRenameText(
                                state.selectedConversation!.conversation.title,
                              );
                            }}
                            className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs text-slate-200 hover:bg-white/10"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void assistantEngine.deleteConversation(
                                state.selectedConversation!.conversation.id,
                              )
                            }
                            className="cursor-pointer rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-xs text-rose-200 hover:bg-rose-500/25"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
                        {state.selectedConversation.turns.map((turn) => (
                          <div
                            key={turn.id}
                            className={`rounded-xl border px-3 py-2 text-xs ${
                              turn.role === 'user'
                                ? 'border-sky-400/25 bg-sky-500/10 text-slate-100'
                                : 'border-white/10 bg-black/35 text-slate-200'
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
                              <span className="font-semibold uppercase">
                                {turn.role === 'user' ? 'You' : 'ULTRON'}
                              </span>
                              <span>
                                {new Date(turn.createdAt).toLocaleTimeString()}
                              </span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed">
                              {turn.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-full min-h-[240px] flex-col items-center justify-center text-center text-xs text-slate-500">
                      <CheckCircle2 className="mb-2 h-6 w-6 text-slate-600" />
                      Select a conversation on the left to read its full transcript, rename it, or continue with full context.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
