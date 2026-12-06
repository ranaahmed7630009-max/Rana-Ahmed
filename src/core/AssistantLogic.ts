import type {
  AlarmSoundId,
  AssistantAlarm,
  AssistantCalendarEvent,
  AssistantNote,
  AssistantOverviewSnapshot,
  AssistantProject,
  AssistantReminder,
  AssistantTask,
  CalendarViewMode,
  ConversationSummaryItem,
  DailyBriefingPlan,
  RecurrenceRule,
  TaskPriority,
  TaskStatus,
} from '../shared/types.ts';

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const ALARM_SOUND_LABELS: Record<AlarmSoundId, string> = {
  pulse: 'Neural Pulse',
  chime: 'Cyan Chime',
  amber: 'Amber Bell',
  zen: 'Soft Horizon',
};

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeIndicDigits(text: string): string {
  return text.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

export function normalizeRecurrence(raw: unknown): RecurrenceRule {
  if (typeof raw !== 'string') return 'none';
  const v = raw.trim().toLowerCase();
  if (v === 'daily' || v === 'every day' || v === 'everyday' || v === 'প্রতিদিন') return 'daily';
  if (v === 'weekdays' || v === 'weekday' || v === 'workdays') return 'weekdays';
  if (v === 'weekly' || v === 'every week' || v === 'প্রতি সপ্তাহ') return 'weekly';
  if (v === 'monthly' || v === 'every month' || v === 'প্রতি মাস') return 'monthly';
  return 'none';
}

export function normalizeTaskPriority(raw: unknown): TaskPriority {
  if (typeof raw !== 'string') return 'medium';
  const v = raw.trim().toLowerCase();
  if (v === 'urgent' || v === 'critical' || v === 'জরুরি') return 'urgent';
  if (v === 'high' || v === 'important' || v === 'বেশি' || v === 'উচ্চ') return 'high';
  if (v === 'low' || v === 'কম') return 'low';
  return 'medium';
}

export function normalizeTaskStatus(raw: unknown): TaskStatus {
  if (typeof raw !== 'string') return 'pending';
  const v = raw.trim().toLowerCase();
  if (v === 'completed' || v === 'done' || v === 'সম্পন্ন') return 'completed';
  if (v === 'in_progress' || v === 'active' || v === 'doing' || v === 'চলমান') return 'in_progress';
  return 'pending';
}

export function normalizeAlarmSound(raw: unknown): AlarmSoundId {
  if (raw === 'chime' || raw === 'amber' || raw === 'zen') return raw;
  return 'pulse';
}

export function getLocalDateKey(tsOrDate: number | Date): string {
  const d = tsOrDate instanceof Date ? tsOrDate : new Date(tsOrDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isSameLocalDay(tsA: number, tsB: number): boolean {
  return getLocalDateKey(tsA) === getLocalDateKey(tsB);
}

export function parseTimeHhmm(raw: string): string | null {
  const cleaned = normalizeIndicDigits(raw).trim();
  const hhmm24 = cleaned.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (hhmm24) {
    return `${String(Number(hhmm24[1])).padStart(2, '0')}:${hhmm24[2]}`;
  }
  const ampm = cleaned.match(/\b(1[0-2]|0?\d)(?::([0-5]\d))?\s*(am|pm)\b/i);
  if (ampm) {
    let h = Number(ampm[1]);
    const min = Number(ampm[2] ?? '0');
    const suffix = ampm[3]!.toLowerCase();
    if (suffix === 'pm' && h < 12) h += 12;
    if (suffix === 'am' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  // Bengali period hints e.g. "সকাল 6" / "সন্ধ্যা 7টা" / "রাত 10:30"
  const bnMatch = cleaned.match(
    /(সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত)?\s*(1?\d|2[0-3])(?::([0-5]\d))?\s*(?:টা|টায়|মিনিট)?/,
  );
  if (bnMatch && (bnMatch[1] || /টা/.test(cleaned))) {
    const period = bnMatch[1] ?? '';
    let h = Number(bnMatch[2]);
    const min = Number(bnMatch[3] ?? '0');
    if ((period === 'বিকাল' || period === 'বিকেল' || period === 'সন্ধ্যা' || period === 'রাত') && h < 12) {
      h += 12;
    } else if (period === 'দুপুর' && h < 11) {
      h += 12;
    } else if (period === 'সকাল' && h === 12) {
      h = 0;
    }
    if (h >= 0 && h <= 23) {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }
  return null;
}

export interface ParsedDateTimeResult {
  timestampMs: number;
  recurrence: RecurrenceRule;
  matchedPhrase: string | null;
}

/**
 * Parses English and Bengali natural-language date/time expressions into local epoch ms.
 */
export function parseNaturalDateTime(
  rawInput: string | number,
  referenceNow = Date.now(),
): ParsedDateTimeResult {
  if (typeof rawInput === 'number' && Number.isFinite(rawInput)) {
    return { timestampMs: rawInput, recurrence: 'none', matchedPhrase: null };
  }

  const raw = String(rawInput ?? '').trim();
  if (!raw) {
    return {
      timestampMs: referenceNow + 60 * 60 * 1000,
      recurrence: 'none',
      matchedPhrase: null,
    };
  }

  // Direct ISO or YYYY-MM-DD HH:mm
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2})/.test(raw)) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      return { timestampMs: parsed, recurrence: 'none', matchedPhrase: raw };
    }
  }

  const normalized = normalizeIndicDigits(raw);
  const lower = normalized.toLowerCase();

  let recurrence: RecurrenceRule = 'none';
  if (/\b(every\s*day|daily|each day)\b|প্রতিদিন/i.test(lower)) {
    recurrence = 'daily';
  } else if (/\b(weekdays?|workdays?|mon-fri)\b/i.test(lower)) {
    recurrence = 'weekdays';
  } else if (/\b(every\s*week|weekly)\b|প্রতি\s*সপ্তাহে?/i.test(lower)) {
    recurrence = 'weekly';
  } else if (/\b(every\s*month|monthly)\b|প্রতি\s*মাসে?/i.test(lower)) {
    recurrence = 'monthly';
  }

  // Relative offsets: "in 20 minutes", "in 2 hours", "২০ মিনিট পর"
  const relMatch = lower.match(
    /\b(?:in|after)\s+(\d+)\s*(minute|minutes|min|mins|hour|hours|hr|hrs|day|days)\b/,
  );
  if (relMatch) {
    const qty = Number(relMatch[1]);
    const unit = relMatch[2]!;
    const mult = unit.startsWith('min')
      ? 60_000
      : unit.startsWith('h')
        ? 3_600_000
        : 86_400_000;
    return {
      timestampMs: referenceNow + qty * mult,
      recurrence,
      matchedPhrase: relMatch[0],
    };
  }

  const target = new Date(referenceNow);
  let dayShift = 0;
  let explicitDate = false;

  const ymd = normalized.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (ymd) {
    target.setFullYear(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    explicitDate = true;
  } else if (/\b(day after tomorrow)\b|পরশু/i.test(lower)) {
    dayShift = 2;
    explicitDate = true;
  } else if (/\b(tomorrow|tmrw|tommorow)\b|আগামীকাল|কালকে?/i.test(lower)) {
    dayShift = 1;
    explicitDate = true;
  } else if (/\b(next\s+week)\b|আগামী\s*সপ্তাহ/i.test(lower)) {
    dayShift = 7;
    explicitDate = true;
  } else if (/\b(today|tonight)\b|আজকে?/i.test(lower)) {
    dayShift = 0;
    explicitDate = true;
  }

  if (dayShift !== 0) {
    target.setDate(target.getDate() + dayShift);
  }

  const parsedTime = parseTimeHhmm(normalized);
  if (parsedTime) {
    const [hh, mm] = parsedTime.split(':').map(Number);
    target.setHours(hh!, mm!, 0, 0);
    // If user didn't explicitly say today and that clock time already passed today, move to tomorrow
    if (!explicitDate && target.getTime() <= referenceNow) {
      target.setDate(target.getDate() + 1);
    }
    return {
      timestampMs: target.getTime(),
      recurrence,
      matchedPhrase: parsedTime,
    };
  }

  if (explicitDate) {
    target.setHours(9, 0, 0, 0);
    return {
      timestampMs: target.getTime(),
      recurrence,
      matchedPhrase: normalized,
    };
  }

  // Fallback: 1 hour from now
  return {
    timestampMs: referenceNow + 60 * 60 * 1000,
    recurrence,
    matchedPhrase: null,
  };
}

export function computeNextOccurrence(
  baseTimestampMs: number,
  recurrence: RecurrenceRule,
  afterMs = Date.now(),
): number | null {
  if (recurrence === 'none') return null;
  const cursor = new Date(baseTimestampMs);
  let safety = 0;
  while (cursor.getTime() <= afterMs && safety < 400) {
    safety += 1;
    if (recurrence === 'daily') {
      cursor.setDate(cursor.getDate() + 1);
    } else if (recurrence === 'weekdays') {
      do {
        cursor.setDate(cursor.getDate() + 1);
      } while (cursor.getDay() === 0 || cursor.getDay() === 6);
    } else if (recurrence === 'weekly') {
      cursor.setDate(cursor.getDate() + 7);
    } else if (recurrence === 'monthly') {
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }
  return cursor.getTime();
}

export function isTaskOverdue(
  task: Pick<AssistantTask, 'status' | 'deadlineAt'>,
  nowMs = Date.now(),
): boolean {
  if (task.status === 'completed') return false;
  if (task.deadlineAt === null || task.deadlineAt === undefined) return false;
  return task.deadlineAt < nowMs;
}

export function computeProjectProgress(
  project: AssistantProject,
  tasks: AssistantTask[],
  nowMs = Date.now(),
): AssistantProject {
  const owned = tasks.filter((t) => t.projectId === project.id);
  const totalTasks = owned.length;
  const completedTasks = owned.filter((t) => t.status === 'completed').length;
  const pendingTasks = totalTasks - completedTasks;
  const overdueTasks = owned.filter((t) => isTaskOverdue(t, nowMs)).length;
  const progressPercent =
    totalTasks > 0
      ? Math.round((completedTasks / totalTasks) * 100)
      : project.status === 'completed'
        ? 100
        : 0;

  return {
    ...project,
    totalTasks,
    completedTasks,
    pendingTasks,
    overdueTasks,
    progressPercent,
  };
}

export function enrichProjectsWithProgress(
  projects: AssistantProject[],
  tasks: AssistantTask[],
  nowMs = Date.now(),
): AssistantProject[] {
  return projects.map((p) => computeProjectProgress(p, tasks, nowMs));
}

export interface CalendarGridCell {
  dateKey: string;
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;
  startOfDayMs: number;
  endOfDayMs: number;
}

export function buildCalendarGrid(
  anchorMs: number,
  viewMode: CalendarViewMode,
  nowMs = Date.now(),
): CalendarGridCell[] {
  const anchor = new Date(anchorMs);
  const todayKey = getLocalDateKey(nowMs);
  const cells: CalendarGridCell[] = [];

  const pushDay = (d: Date, currentMonth: number) => {
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
    const dateKey = getLocalDateKey(start);
    cells.push({
      dateKey,
      dayNumber: start.getDate(),
      isCurrentMonth: start.getMonth() === currentMonth,
      isToday: dateKey === todayKey,
      startOfDayMs: start.getTime(),
      endOfDayMs: end.getTime(),
    });
  };

  if (viewMode === 'day') {
    pushDay(anchor, anchor.getMonth());
    return cells;
  }

  if (viewMode === 'week') {
    const startOfWeek = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      pushDay(d, anchor.getMonth());
    }
    return cells;
  }

  // Monthly grid (always full weeks Sun-Sat covering the whole month)
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(1 - firstOfMonth.getDay());

  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const totalDaysNeeded = firstOfMonth.getDay() + lastOfMonth.getDate();
  const totalCells = totalDaysNeeded <= 35 ? 35 : 42;

  for (let i = 0; i < totalCells; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    pushDay(d, anchor.getMonth());
  }
  return cells;
}

export function evaluateAlarmTriggers(
  alarms: AssistantAlarm[],
  nowDate = new Date(),
): AssistantAlarm[] {
  const nowMs = nowDate.getTime();
  const hhmm = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
  const dayName = WEEKDAY_NAMES[nowDate.getDay()]!;
  const todayKey = getLocalDateKey(nowDate);

  return alarms.filter((alarm) => {
    if (!alarm.enabled) return false;
    if (alarm.snoozedUntil !== null && nowMs >= alarm.snoozedUntil) {
      return true;
    }
    if (alarm.timeHhmm !== hhmm) return false;
    if (alarm.lastTriggeredDate === todayKey) return false;
    if (alarm.repeatDays.length > 0 && !alarm.repeatDays.includes(dayName)) {
      return false;
    }
    return true;
  });
}

export function evaluateReminderTriggers(
  reminders: AssistantReminder[],
  nowMs = Date.now(),
): AssistantReminder[] {
  return reminders.filter((rem) => {
    if (rem.status !== 'pending') return false;
    const targetMs = rem.snoozedUntil !== null ? rem.snoozedUntil : rem.remindAt;
    return targetMs <= nowMs;
  });
}

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function buildDeterministicDailyPlan(params: {
  nowMs?: number;
  timezone?: string;
  events: AssistantCalendarEvent[];
  reminders: AssistantReminder[];
  tasks: AssistantTask[];
  projects: AssistantProject[];
  notes: AssistantNote[];
}): DailyBriefingPlan {
  const nowMs = params.nowMs ?? Date.now();
  const timezone =
    params.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  const now = new Date(nowMs);
  const hour = now.getHours();
  const periodLabel: DailyBriefingPlan['periodLabel'] =
    hour < 12 ? 'Morning Briefing' : hour < 18 ? 'Afternoon Check-in' : 'Evening Review';

  const todayEvents = params.events
    .filter((ev) => isSameLocalDay(ev.startAt, nowMs))
    .sort((a, b) => a.startAt - b.startAt);

  const todayReminders = params.reminders
    .filter((r) => r.status === 'pending' && (isSameLocalDay(r.remindAt, nowMs) || r.remindAt <= nowMs))
    .sort((a, b) => a.remindAt - b.remindAt);

  const pendingTasks = params.tasks.filter((t) => t.status !== 'completed');
  const completedTodayCount = params.tasks.filter(
    (t) => t.status === 'completed' && t.completedAt && isSameLocalDay(t.completedAt, nowMs),
  ).length;
  const overdueTasks = pendingTasks.filter((t) => isTaskOverdue(t, nowMs));
  const dueSoonTasks = pendingTasks.filter(
    (t) => t.deadlineAt !== null && t.deadlineAt >= nowMs && t.deadlineAt <= nowMs + 48 * 3_600_000,
  );

  const prioritized = [...pendingTasks]
    .sort((a, b) => {
      const aOverdue = isTaskOverdue(a, nowMs) ? 1 : 0;
      const bOverdue = isTaskOverdue(b, nowMs) ? 1 : 0;
      if (aOverdue !== bOverdue) return bOverdue - aOverdue;
      const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
      if (pDiff !== 0) return pDiff;
      return (a.deadlineAt ?? Number.MAX_SAFE_INTEGER) - (b.deadlineAt ?? Number.MAX_SAFE_INTEGER);
    })
    .slice(0, 5);

  const prioritySuggestions = prioritized.map((t) => ({
    taskId: t.id,
    title: t.title,
    priority: t.priority,
    reason: isTaskOverdue(t, nowMs)
      ? 'Overdue deadline — tackle first to clear backlog.'
      : t.deadlineAt && isSameLocalDay(t.deadlineAt, nowMs)
        ? 'Due today — allocate dedicated focus time.'
        : `${t.priority.toUpperCase()} priority (${t.category})`,
  }));

  const todayScheduleSummary = [
    ...todayEvents.map((ev) => {
      const tStr = ev.allDay
        ? 'All Day'
        : new Date(ev.startAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `${tStr} — ${ev.title}${ev.location ? ` (${ev.location})` : ''}`;
    }),
    ...todayReminders.map((r) => {
      const tStr = new Date(r.remindAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return `Reminder ${tStr} — ${r.title}`;
    }),
  ];

  // Calculate available daytime slots (08:00 to 21:00) around non-all-day events
  const freeTimeWindows = computeFreeTimeWindows(todayEvents, nowMs);

  const deadlineAlerts = [
    ...overdueTasks.map((t) => `Overdue: "${t.title}" (${t.priority})`),
    ...dueSoonTasks.map((t) => {
      const d = new Date(t.deadlineAt!).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
      return `Due soon (${d}): "${t.title}"`;
    }),
  ].slice(0, 6);

  const activeProjects = enrichProjectsWithProgress(
    params.projects.filter((p) => p.status === 'active'),
    params.tasks,
    nowMs,
  );

  const dateDisplay = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const headline = `${dateDisplay} · ${todayEvents.length} event${todayEvents.length === 1 ? '' : 's'}, ${pendingTasks.length} pending task${pendingTasks.length === 1 ? '' : 's'}`;

  const morningBriefing =
    todayEvents.length === 0 && todayReminders.length === 0 && pendingTasks.length === 0
      ? `Your schedule for ${dateDisplay} is completely clear right now. Add events, reminders, or tasks to build your day plan.`
      : `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}. You have ${todayEvents.length} scheduled event(s), ${todayReminders.length} pending reminder(s), and ${pendingTasks.length} open task(s) across ${activeProjects.length} active project(s).`;

  const totalRelevantTasks = pendingTasks.length + completedTodayCount;
  const dailyProgressSummary =
    totalRelevantTasks === 0
      ? 'No tasks tracked yet today.'
      : `${completedTodayCount} task(s) completed today; ${pendingTasks.length} still remaining (${overdueTasks.length} overdue).`;

  const eveningReview =
    completedTodayCount > 0 || pendingTasks.length > 0
      ? `Today you finished ${completedTodayCount} task(s). ${
          pendingTasks.length > 0
            ? `Top carryover item to queue for tomorrow: "${prioritized[0]?.title ?? pendingTasks[0]!.title}".`
            : 'All tracked tasks are clear!'
        }`
      : 'No tasks completed or scheduled today yet—add notes or tomorrow’s priorities whenever ready.';

  return {
    generatedAt: nowMs,
    timezone,
    periodLabel,
    headline,
    morningBriefing,
    todayScheduleSummary,
    prioritySuggestions,
    freeTimeWindows,
    deadlineAlerts,
    dailyProgressSummary,
    eveningReview,
    usedAi: false,
  };
}

function computeFreeTimeWindows(events: AssistantCalendarEvent[], nowMs: number): string[] {
  const base = new Date(nowMs);
  const startOfDay = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 8, 0, 0, 0).getTime();
  const endOfDay = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 21, 0, 0, 0).getTime();

  const busy = events
    .filter((e) => !e.allDay && e.endAt > startOfDay && e.startAt < endOfDay)
    .map((e) => ({
      start: Math.max(startOfDay, e.startAt),
      end: Math.min(endOfDay, Math.max(e.startAt + 15 * 60_000, e.endAt)),
    }))
    .sort((a, b) => a.start - b.start);

  const windows: string[] = [];
  let cursor = startOfDay;
  for (const block of busy) {
    if (block.start - cursor >= 30 * 60_000) {
      windows.push(`${formatShortTime(cursor)} – ${formatShortTime(block.start)}`);
    }
    cursor = Math.max(cursor, block.end);
  }
  if (endOfDay - cursor >= 30 * 60_000) {
    windows.push(`${formatShortTime(cursor)} – ${formatShortTime(endOfDay)}`);
  }
  return windows.slice(0, 4);
}

function formatShortTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function groupConversationsByDate(
  conversations: ConversationSummaryItem[],
  nowMs = Date.now(),
): Array<{ groupLabel: string; items: ConversationSummaryItem[] }> {
  const todayKey = getLocalDateKey(nowMs);
  const yesterdayKey = getLocalDateKey(nowMs - 86_400_000);
  const weekAgoMs = nowMs - 7 * 86_400_000;

  const groups: Record<string, ConversationSummaryItem[]> = {
    Today: [],
    Yesterday: [],
    'Last 7 Days': [],
    Earlier: [],
  };

  for (const conv of conversations) {
    const key = getLocalDateKey(conv.lastMessageAt || conv.startedAt);
    if (key === todayKey) {
      groups['Today']!.push(conv);
    } else if (key === yesterdayKey) {
      groups['Yesterday']!.push(conv);
    } else if ((conv.lastMessageAt || conv.startedAt) >= weekAgoMs) {
      groups['Last 7 Days']!.push(conv);
    } else {
      groups['Earlier']!.push(conv);
    }
  }

  return Object.entries(groups)
    .filter(([, items]) => items.length > 0)
    .map(([groupLabel, items]) => ({ groupLabel, items }));
}

export function formatAssistantExportJson(snapshot: AssistantOverviewSnapshot): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      timezone: snapshot.timezone,
      reminders: snapshot.reminders,
      events: snapshot.events,
      tasks: snapshot.tasks,
      projects: snapshot.projects,
      alarms: snapshot.alarms,
      notes: snapshot.notes,
    },
    null,
    2,
  );
}
