import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { backup, DatabaseSync } from 'node:sqlite';
import {
  computeNextOccurrence,
  enrichProjectsWithProgress,
  getLocalDateKey,
  normalizeAlarmSound,
  normalizeRecurrence,
  normalizeTaskPriority,
  normalizeTaskStatus,
} from '../core/AssistantLogic.ts';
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
  AssistantTask,
  CalendarEventSource,
  RecurrenceRule,
  ReminderStatus,
  TaskPriority,
  TaskStatus,
} from '../shared/types.ts';

interface PendingChallenge {
  entityType: AssistantConfirmationChallenge['entityType'];
  action: AssistantConfirmationChallenge['action'];
  targetId: string;
  question: string;
  expiresAt: number;
}

interface ReminderRow {
  id: string;
  title: string;
  notes: string;
  remind_at: number;
  recurrence: string;
  timezone: string;
  status: string;
  snoozed_until: number | null;
  notified_at: number | null;
  created_at: number;
  updated_at: number;
}

interface EventRow {
  id: string;
  title: string;
  description: string;
  start_at: number;
  end_at: number;
  all_day: number;
  location: string;
  reminder_minutes: number;
  recurrence: string;
  source: string;
  external_id: string | null;
  attendees_json: string;
  created_at: number;
  updated_at: number;
}

interface AlarmRow {
  id: string;
  label: string;
  time_hhmm: string;
  repeat_days_json: string;
  enabled: number;
  sound_id: string;
  snooze_minutes: number;
  snoozed_until: number | null;
  last_triggered_date: string | null;
  created_at: number;
  updated_at: number;
}

interface ProjectRow {
  id: string;
  name: string;
  description: string;
  status: string;
  deadline_at: number | null;
  created_at: number;
  updated_at: number;
}

interface TaskRow {
  id: string;
  project_id: string | null;
  title: string;
  description: string;
  priority: string;
  category: string;
  status: string;
  deadline_at: number | null;
  completed_at: number | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

interface NoteRow {
  id: string;
  folder: string;
  title: string;
  content: string;
  pinned: number;
  tags_json: string;
  created_at: number;
  updated_at: number;
}

export class AssistantStore {
  private readonly dbPath: string;
  private readonly backupDir: string;
  private readonly db: DatabaseSync;
  private readonly challenges = new Map<string, PendingChallenge>();

  constructor(options?: { dbPath?: string; backupDir?: string }) {
    const defaultDataDir = path.resolve(process.cwd(), 'data');
    this.dbPath = options?.dbPath
      ? path.resolve(options.dbPath)
      : process.env.ULTRON_ASSISTANT_DB_PATH
        ? path.resolve(process.env.ULTRON_ASSISTANT_DB_PATH)
        : path.join(defaultDataDir, 'ultron_assistant.db');

    this.backupDir = options?.backupDir
      ? path.resolve(options.backupDir)
      : path.join(path.dirname(this.dbPath), 'assistant_backups');

    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.initializeSchema();
  }

  public close(): void {
    this.db.close();
  }

  public getDatabasePath(): string {
    return this.dbPath;
  }

  private initializeSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        remind_at INTEGER NOT NULL,
        recurrence TEXT NOT NULL DEFAULT 'none',
        timezone TEXT NOT NULL DEFAULT 'Local',
        status TEXT NOT NULL DEFAULT 'pending',
        snoozed_until INTEGER,
        notified_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_reminders_time ON reminders(remind_at ASC);

      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_at INTEGER NOT NULL,
        end_at INTEGER NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        location TEXT NOT NULL DEFAULT '',
        reminder_minutes INTEGER NOT NULL DEFAULT 15,
        recurrence TEXT NOT NULL DEFAULT 'none',
        source TEXT NOT NULL DEFAULT 'local',
        external_id TEXT,
        attendees_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_start ON calendar_events(start_at ASC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_events_external
        ON calendar_events(source, external_id)
        WHERE external_id IS NOT NULL;

      CREATE TABLE IF NOT EXISTS alarms (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        time_hhmm TEXT NOT NULL,
        repeat_days_json TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        sound_id TEXT NOT NULL DEFAULT 'pulse',
        snooze_minutes INTEGER NOT NULL DEFAULT 5,
        snoozed_until INTEGER,
        last_triggered_date TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        deadline_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'medium',
        category TEXT NOT NULL DEFAULT 'General',
        status TEXT NOT NULL DEFAULT 'pending',
        deadline_at INTEGER,
        completed_at INTEGER,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, deadline_at);

      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        folder TEXT NOT NULL DEFAULT 'General',
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notes_pinned ON notes(pinned DESC, updated_at DESC);
    `);
  }

  public issueConfirmationChallenge(params: {
    entityType: AssistantConfirmationChallenge['entityType'];
    action: AssistantConfirmationChallenge['action'];
    targetId: string;
    question: string;
  }): AssistantConfirmationChallenge {
    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + 5 * 60_000;
    this.challenges.set(token, {
      entityType: params.entityType,
      action: params.action,
      targetId: params.targetId,
      question: params.question,
      expiresAt,
    });
    return {
      requiresConfirmation: true,
      confirmToken: token,
      entityType: params.entityType,
      action: params.action,
      targetId: params.targetId,
      question: params.question,
      expiresAt,
    };
  }

  public consumeConfirmationToken(
    token: string | undefined,
    entityType: AssistantConfirmationChallenge['entityType'],
    action: AssistantConfirmationChallenge['action'],
    targetId: string,
  ): boolean {
    if (!token) return false;
    const challenge = this.challenges.get(token);
    if (!challenge) return false;
    if (
      challenge.expiresAt < Date.now() ||
      challenge.entityType !== entityType ||
      challenge.action !== action ||
      challenge.targetId !== targetId
    ) {
      return false;
    }
    this.challenges.delete(token);
    return true;
  }

  // -------------------------------------------------------------------------
  // Reminders
  // -------------------------------------------------------------------------
  public listReminders(status?: ReminderStatus): AssistantReminder[] {
    const rows = status
      ? (this.db
          .prepare(`SELECT * FROM reminders WHERE status = ? ORDER BY remind_at ASC`)
          .all(status) as unknown as ReminderRow[])
      : (this.db
          .prepare(`SELECT * FROM reminders ORDER BY remind_at ASC`)
          .all() as unknown as ReminderRow[]);
    return rows.map((r) => this.rowToReminder(r));
  }

  public getReminderById(id: string): AssistantReminder | null {
    const row = this.db
      .prepare(`SELECT * FROM reminders WHERE id = ?`)
      .get(id) as unknown as ReminderRow | undefined;
    return row ? this.rowToReminder(row) : null;
  }

  public createReminder(input: {
    title: string;
    notes?: string;
    remindAt: number;
    recurrence?: RecurrenceRule;
    timezone?: string;
  }): AssistantReminder {
    const title = input.title.trim();
    if (!title) throw new Error('Reminder title is required.');
    const now = Date.now();
    const id = `rem-${now}-${crypto.randomUUID().slice(0, 8)}`;
    const recurrence = normalizeRecurrence(input.recurrence);
    const timezone =
      input.timezone?.trim() ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      'Local';

    this.db
      .prepare(
        `INSERT INTO reminders (
          id, title, notes, remind_at, recurrence, timezone, status,
          snoozed_until, notified_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, ?)`,
      )
      .run(id, title, (input.notes ?? '').trim(), input.remindAt, recurrence, timezone, now, now);

    return this.getReminderById(id)!;
  }

  public updateReminder(
    id: string,
    patch: Partial<{
      title: string;
      notes: string;
      remindAt: number;
      recurrence: RecurrenceRule;
      status: ReminderStatus;
      snoozedUntil: number | null;
      notifiedAt: number | null;
    }>,
  ): AssistantReminder | null {
    const existing = this.getReminderById(id);
    if (!existing) return null;
    const now = Date.now();
    const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const nextNotes = patch.notes !== undefined ? patch.notes.trim() : existing.notes;
    const nextRemindAt = patch.remindAt ?? existing.remindAt;
    const nextRecurrence =
      patch.recurrence !== undefined ? normalizeRecurrence(patch.recurrence) : existing.recurrence;
    const nextStatus = patch.status ?? existing.status;
    const nextSnoozedUntil =
      patch.snoozedUntil !== undefined ? patch.snoozedUntil : existing.snoozedUntil;
    const nextNotifiedAt =
      patch.notifiedAt !== undefined ? patch.notifiedAt : existing.notifiedAt;

    this.db
      .prepare(
        `UPDATE reminders
         SET title = ?, notes = ?, remind_at = ?, recurrence = ?, status = ?,
             snoozed_until = ?, notified_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTitle,
        nextNotes,
        nextRemindAt,
        nextRecurrence,
        nextStatus,
        nextSnoozedUntil,
        nextNotifiedAt,
        now,
        id,
      );

    return this.getReminderById(id);
  }

  public completeReminder(id: string): {
    completed: AssistantReminder;
    nextRecurring: AssistantReminder | null;
  } | null {
    const existing = this.getReminderById(id);
    if (!existing) return null;
    const completed = this.updateReminder(id, {
      status: 'completed',
      snoozedUntil: null,
    })!;

    let nextRecurring: AssistantReminder | null = null;
    if (existing.recurrence !== 'none') {
      const nextTime = computeNextOccurrence(
        existing.remindAt,
        existing.recurrence,
        Date.now(),
      );
      if (nextTime !== null) {
        nextRecurring = this.createReminder({
          title: existing.title,
          notes: existing.notes,
          remindAt: nextTime,
          recurrence: existing.recurrence,
          timezone: existing.timezone,
        });
      }
    }
    return { completed, nextRecurring };
  }

  public snoozeReminder(id: string, minutes = 10): AssistantReminder | null {
    const existing = this.getReminderById(id);
    if (!existing) return null;
    const clampedMins = Math.max(1, Math.min(1440, Math.round(minutes)));
    return this.updateReminder(id, {
      status: 'pending',
      snoozedUntil: Date.now() + clampedMins * 60_000,
    });
  }

  public deleteReminder(
    id: string,
    confirmToken?: string,
  ): { deleted: boolean; challenge?: AssistantConfirmationChallenge } {
    const existing = this.getReminderById(id);
    if (!existing) return { deleted: false };
    if (!this.consumeConfirmationToken(confirmToken, 'reminder', 'delete', id)) {
      return {
        deleted: false,
        challenge: this.issueConfirmationChallenge({
          entityType: 'reminder',
          action: 'delete',
          targetId: id,
          question: `Delete reminder "${existing.title}" permanently?`,
        }),
      };
    }
    const info = this.db.prepare(`DELETE FROM reminders WHERE id = ?`).run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  // -------------------------------------------------------------------------
  // Calendar Events
  // -------------------------------------------------------------------------
  public listEvents(options?: {
    startMs?: number;
    endMs?: number;
    source?: CalendarEventSource;
  }): AssistantCalendarEvent[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (options?.startMs !== undefined) {
      clauses.push('end_at >= ?');
      params.push(options.startMs);
    }
    if (options?.endMs !== undefined) {
      clauses.push('start_at <= ?');
      params.push(options.endMs);
    }
    if (options?.source) {
      clauses.push('source = ?');
      params.push(options.source);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM calendar_events ${whereSql} ORDER BY start_at ASC`)
      .all(...params) as unknown as EventRow[];
    return rows.map((r) => this.rowToEvent(r));
  }

  public getEventById(id: string): AssistantCalendarEvent | null {
    const row = this.db
      .prepare(`SELECT * FROM calendar_events WHERE id = ?`)
      .get(id) as unknown as EventRow | undefined;
    return row ? this.rowToEvent(row) : null;
  }

  public createEvent(input: {
    title: string;
    description?: string;
    startAt: number;
    endAt?: number;
    allDay?: boolean;
    location?: string;
    reminderMinutes?: number;
    recurrence?: RecurrenceRule;
    source?: CalendarEventSource;
    externalId?: string | null;
    attendees?: string[];
  }): AssistantCalendarEvent {
    const title = input.title.trim();
    if (!title) throw new Error('Event title is required.');
    const now = Date.now();
    const id = `evt-${now}-${crypto.randomUUID().slice(0, 8)}`;
    const startAt = input.startAt;
    const endAt =
      input.endAt && input.endAt >= startAt
        ? input.endAt
        : input.allDay
          ? startAt + 24 * 3_600_000 - 1
          : startAt + 60 * 60_000;
    const recurrence = normalizeRecurrence(input.recurrence);
    const source: CalendarEventSource = input.source === 'google' ? 'google' : 'local';

    this.db
      .prepare(
        `INSERT INTO calendar_events (
          id, title, description, start_at, end_at, all_day, location,
          reminder_minutes, recurrence, source, external_id, attendees_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        title,
        (input.description ?? '').trim(),
        startAt,
        endAt,
        input.allDay ? 1 : 0,
        (input.location ?? '').trim(),
        Math.max(0, Math.round(input.reminderMinutes ?? 15)),
        recurrence,
        source,
        input.externalId ?? null,
        JSON.stringify(input.attendees ?? []),
        now,
        now,
      );

    return this.getEventById(id)!;
  }

  public updateEvent(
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
      attendees: string[];
    }>,
  ): AssistantCalendarEvent | null {
    const existing = this.getEventById(id);
    if (!existing) return null;
    const now = Date.now();
    const startAt = patch.startAt ?? existing.startAt;
    const endAt =
      patch.endAt !== undefined
        ? Math.max(startAt, patch.endAt)
        : Math.max(startAt, existing.endAt);

    this.db
      .prepare(
        `UPDATE calendar_events
         SET title = ?, description = ?, start_at = ?, end_at = ?, all_day = ?,
             location = ?, reminder_minutes = ?, recurrence = ?, attendees_json = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        patch.description !== undefined ? patch.description.trim() : existing.description,
        startAt,
        endAt,
        patch.allDay !== undefined ? (patch.allDay ? 1 : 0) : existing.allDay ? 1 : 0,
        patch.location !== undefined ? patch.location.trim() : existing.location,
        patch.reminderMinutes ?? existing.reminderMinutes,
        patch.recurrence !== undefined ? normalizeRecurrence(patch.recurrence) : existing.recurrence,
        JSON.stringify(patch.attendees ?? existing.attendees),
        now,
        id,
      );

    return this.getEventById(id);
  }

  public upsertGoogleEvents(
    googleEvents: Array<{
      externalId: string;
      title: string;
      description?: string;
      startAt: number;
      endAt: number;
      allDay?: boolean;
      location?: string;
      attendees?: string[];
    }>,
  ): number {
    let count = 0;
    const now = Date.now();
    for (const item of googleEvents) {
      if (!item.externalId) continue;
      const existing = this.db
        .prepare(
          `SELECT id FROM calendar_events WHERE source = 'google' AND external_id = ?`,
        )
        .get(item.externalId) as { id?: string } | undefined;

      if (existing?.id) {
        this.updateEvent(existing.id, {
          title: item.title,
          description: item.description ?? '',
          startAt: item.startAt,
          endAt: item.endAt,
          allDay: Boolean(item.allDay),
          location: item.location ?? '',
          attendees: item.attendees ?? [],
        });
      } else {
        this.createEvent({
          title: item.title,
          description: item.description ?? '',
          startAt: item.startAt,
          endAt: Math.max(item.startAt, item.endAt),
          allDay: Boolean(item.allDay),
          location: item.location ?? '',
          source: 'google',
          externalId: item.externalId,
          attendees: item.attendees ?? [],
        });
      }
      count += 1;
    }
    if (count > 0) {
      this.db
        .prepare(`UPDATE calendar_events SET updated_at = ? WHERE source = 'google'`)
        .run(now);
    }
    return count;
  }

  public deleteEvent(
    id: string,
    confirmToken?: string,
  ): { deleted: boolean; challenge?: AssistantConfirmationChallenge } {
    const existing = this.getEventById(id);
    if (!existing) return { deleted: false };
    if (!this.consumeConfirmationToken(confirmToken, 'event', 'delete', id)) {
      return {
        deleted: false,
        challenge: this.issueConfirmationChallenge({
          entityType: 'event',
          action: 'delete',
          targetId: id,
          question: `Delete calendar event "${existing.title}" permanently?`,
        }),
      };
    }
    const info = this.db.prepare(`DELETE FROM calendar_events WHERE id = ?`).run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  // -------------------------------------------------------------------------
  // Alarms
  // -------------------------------------------------------------------------
  public listAlarms(): AssistantAlarm[] {
    const rows = this.db
      .prepare(`SELECT * FROM alarms ORDER BY time_hhmm ASC`)
      .all() as unknown as AlarmRow[];
    return rows.map((r) => this.rowToAlarm(r));
  }

  public getAlarmById(id: string): AssistantAlarm | null {
    const row = this.db
      .prepare(`SELECT * FROM alarms WHERE id = ?`)
      .get(id) as unknown as AlarmRow | undefined;
    return row ? this.rowToAlarm(row) : null;
  }

  public createAlarm(input: {
    label: string;
    timeHhmm: string;
    repeatDays?: string[];
    enabled?: boolean;
    soundId?: AlarmSoundId;
    snoozeMinutes?: number;
  }): AssistantAlarm {
    const timeHhmm = input.timeHhmm.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(timeHhmm)) {
      throw new Error('Alarm time must be in valid 24-hour HH:MM format.');
    }
    const now = Date.now();
    const id = `alm-${now}-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO alarms (
          id, label, time_hhmm, repeat_days_json, enabled, sound_id,
          snooze_minutes, snoozed_until, last_triggered_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run(
        id,
        input.label.trim() || 'ULTRON Alarm',
        timeHhmm,
        JSON.stringify(input.repeatDays ?? []),
        input.enabled !== false ? 1 : 0,
        normalizeAlarmSound(input.soundId),
        Math.max(1, Math.min(60, Math.round(input.snoozeMinutes ?? 5))),
        now,
        now,
      );
    return this.getAlarmById(id)!;
  }

  public updateAlarm(
    id: string,
    patch: Partial<{
      label: string;
      timeHhmm: string;
      repeatDays: string[];
      enabled: boolean;
      soundId: AlarmSoundId;
      snoozeMinutes: number;
      snoozedUntil: number | null;
      lastTriggeredDate: string | null;
    }>,
  ): AssistantAlarm | null {
    const existing = this.getAlarmById(id);
    if (!existing) return null;
    const nextTime = patch.timeHhmm?.trim() || existing.timeHhmm;
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(nextTime)) {
      throw new Error('Alarm time must be in valid 24-hour HH:MM format.');
    }
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE alarms
         SET label = ?, time_hhmm = ?, repeat_days_json = ?, enabled = ?,
             sound_id = ?, snooze_minutes = ?, snoozed_until = ?,
             last_triggered_date = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.label !== undefined ? patch.label.trim() || existing.label : existing.label,
        nextTime,
        JSON.stringify(patch.repeatDays ?? existing.repeatDays),
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        patch.soundId !== undefined ? normalizeAlarmSound(patch.soundId) : existing.soundId,
        patch.snoozeMinutes ?? existing.snoozeMinutes,
        patch.snoozedUntil !== undefined ? patch.snoozedUntil : existing.snoozedUntil,
        patch.lastTriggeredDate !== undefined
          ? patch.lastTriggeredDate
          : existing.lastTriggeredDate,
        now,
        id,
      );
    return this.getAlarmById(id);
  }

  public snoozeAlarm(id: string, minutes?: number): AssistantAlarm | null {
    const existing = this.getAlarmById(id);
    if (!existing) return null;
    const snoozeMins = Math.max(1, Math.min(60, Math.round(minutes ?? existing.snoozeMinutes)));
    return this.updateAlarm(id, {
      enabled: true,
      snoozedUntil: Date.now() + snoozeMins * 60_000,
    });
  }

  public markAlarmTriggered(id: string, nowDate = new Date()): AssistantAlarm | null {
    const existing = this.getAlarmById(id);
    if (!existing) return null;
    const todayKey = getLocalDateKey(nowDate);
    return this.updateAlarm(id, {
      snoozedUntil: null,
      lastTriggeredDate: todayKey,
      enabled: existing.repeatDays.length > 0 ? existing.enabled : false,
    });
  }

  public deleteAlarm(id: string): boolean {
    const info = this.db.prepare(`DELETE FROM alarms WHERE id = ?`).run(id);
    return Number(info.changes) > 0;
  }

  // -------------------------------------------------------------------------
  // Projects & Tasks (To-do List + Project Tracking)
  // -------------------------------------------------------------------------
  public listTasks(options?: {
    projectId?: string;
    status?: TaskStatus;
  }): AssistantTask[] {
    const clauses: string[] = [];
    const params: string[] = [];
    if (options?.projectId) {
      clauses.push('project_id = ?');
      params.push(options.projectId);
    }
    if (options?.status) {
      clauses.push('status = ?');
      params.push(options.status);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT * FROM tasks ${whereSql}
         ORDER BY
           CASE WHEN status = 'completed' THEN 1 ELSE 0 END ASC,
           sort_order ASC,
           created_at DESC`,
      )
      .all(...params) as unknown as TaskRow[];
    return rows.map((r) => this.rowToTask(r));
  }

  public getTaskById(id: string): AssistantTask | null {
    const row = this.db
      .prepare(`SELECT * FROM tasks WHERE id = ?`)
      .get(id) as unknown as TaskRow | undefined;
    return row ? this.rowToTask(row) : null;
  }

  public createTask(input: {
    title: string;
    description?: string;
    priority?: TaskPriority;
    category?: string;
    deadlineAt?: number | null;
    projectId?: string | null;
  }): AssistantTask {
    const title = input.title.trim();
    if (!title) throw new Error('Task title is required.');
    const now = Date.now();
    const id = `tsk-${now}-${crypto.randomUUID().slice(0, 8)}`;
    const projectId = input.projectId?.trim() || null;

    this.db
      .prepare(
        `INSERT INTO tasks (
          id, project_id, title, description, priority, category, status,
          deadline_at, completed_at, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, 0, ?, ?)`,
      )
      .run(
        id,
        projectId,
        title,
        (input.description ?? '').trim(),
        normalizeTaskPriority(input.priority),
        (input.category ?? 'General').trim() || 'General',
        input.deadlineAt ?? null,
        now,
        now,
      );
    return this.getTaskById(id)!;
  }

  public updateTask(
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
  ): AssistantTask | null {
    const existing = this.getTaskById(id);
    if (!existing) return null;
    const now = Date.now();
    const nextStatus =
      patch.status !== undefined ? normalizeTaskStatus(patch.status) : existing.status;
    const nextCompletedAt =
      nextStatus === 'completed'
        ? existing.completedAt ?? now
        : null;

    this.db
      .prepare(
        `UPDATE tasks
         SET project_id = ?, title = ?, description = ?, priority = ?,
             category = ?, status = ?, deadline_at = ?, completed_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.projectId !== undefined ? patch.projectId : existing.projectId,
        patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        patch.description !== undefined ? patch.description.trim() : existing.description,
        patch.priority !== undefined ? normalizeTaskPriority(patch.priority) : existing.priority,
        patch.category !== undefined ? patch.category.trim() || 'General' : existing.category,
        nextStatus,
        patch.deadlineAt !== undefined ? patch.deadlineAt : existing.deadlineAt,
        nextCompletedAt,
        now,
        id,
      );
    return this.getTaskById(id);
  }

  public deleteTask(
    id: string,
    confirmToken?: string,
  ): { deleted: boolean; challenge?: AssistantConfirmationChallenge } {
    const existing = this.getTaskById(id);
    if (!existing) return { deleted: false };
    if (!this.consumeConfirmationToken(confirmToken, 'task', 'delete', id)) {
      return {
        deleted: false,
        challenge: this.issueConfirmationChallenge({
          entityType: 'task',
          action: 'delete',
          targetId: id,
          question: `Delete task "${existing.title}" permanently?`,
        }),
      };
    }
    const info = this.db.prepare(`DELETE FROM tasks WHERE id = ?`).run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  public listProjects(): AssistantProject[] {
    const rows = this.db
      .prepare(`SELECT * FROM projects ORDER BY created_at DESC`)
      .all() as unknown as ProjectRow[];
    const base = rows.map((r) => this.rowToProject(r));
    const tasks = this.listTasks();
    return enrichProjectsWithProgress(base, tasks);
  }

  public getProjectById(id: string): AssistantProject | null {
    const row = this.db
      .prepare(`SELECT * FROM projects WHERE id = ?`)
      .get(id) as unknown as ProjectRow | undefined;
    if (!row) return null;
    const base = this.rowToProject(row);
    const tasks = this.listTasks({ projectId: id });
    return enrichProjectsWithProgress([base], tasks)[0] ?? null;
  }

  public createProject(input: {
    name: string;
    description?: string;
    deadlineAt?: number | null;
    subtasks?: Array<{ title: string; priority?: TaskPriority; deadlineAt?: number | null }>;
  }): AssistantProject {
    const name = input.name.trim();
    if (!name) throw new Error('Project name is required.');
    const now = Date.now();
    const id = `prj-${now}-${crypto.randomUUID().slice(0, 8)}`;

    this.db
      .prepare(
        `INSERT INTO projects (id, name, description, status, deadline_at, created_at, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?, ?)`,
      )
      .run(id, name, (input.description ?? '').trim(), input.deadlineAt ?? null, now, now);

    if (Array.isArray(input.subtasks)) {
      for (const sub of input.subtasks) {
        if (sub.title?.trim()) {
          this.createTask({
            projectId: id,
            title: sub.title.trim(),
            priority: sub.priority ?? 'medium',
            category: name,
            deadlineAt: sub.deadlineAt ?? input.deadlineAt ?? null,
          });
        }
      }
    }
    return this.getProjectById(id)!;
  }

  public updateProject(
    id: string,
    patch: Partial<{
      name: string;
      description: string;
      status: 'active' | 'completed' | 'archived';
      deadlineAt: number | null;
    }>,
  ): AssistantProject | null {
    const existing = this.getProjectById(id);
    if (!existing) return null;
    const now = Date.now();
    const status =
      patch.status === 'completed' || patch.status === 'archived'
        ? patch.status
        : patch.status === 'active'
          ? 'active'
          : existing.status;

    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, status = ?, deadline_at = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
        patch.description !== undefined ? patch.description.trim() : existing.description,
        status,
        patch.deadlineAt !== undefined ? patch.deadlineAt : existing.deadlineAt,
        now,
        id,
      );
    return this.getProjectById(id);
  }

  public deleteProject(
    id: string,
    confirmToken?: string,
  ): { deleted: boolean; challenge?: AssistantConfirmationChallenge } {
    const existing = this.getProjectById(id);
    if (!existing) return { deleted: false };
    if (!this.consumeConfirmationToken(confirmToken, 'project', 'delete', id)) {
      return {
        deleted: false,
        challenge: this.issueConfirmationChallenge({
          entityType: 'project',
          action: 'delete',
          targetId: id,
          question: `Delete project "${existing.name}"? (Tasks inside it will be kept unless deleted individually.)`,
        }),
      };
    }
    const info = this.db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  // -------------------------------------------------------------------------
  // Notes
  // -------------------------------------------------------------------------
  public listNotes(options?: {
    folder?: string;
    query?: string;
  }): AssistantNote[] {
    const rows = this.db
      .prepare(`SELECT * FROM notes ORDER BY pinned DESC, updated_at DESC`)
      .all() as unknown as NoteRow[];
    let notes = rows.map((r) => this.rowToNote(r));
    if (options?.folder && options.folder !== 'All') {
      const f = options.folder.trim().toLowerCase();
      notes = notes.filter((n) => n.folder.toLowerCase() === f);
    }
    if (options?.query && options.query.trim()) {
      const q = options.query.trim().toLowerCase();
      notes = notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.folder.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q)),
      );
    }
    return notes;
  }

  public getNoteById(id: string): AssistantNote | null {
    const row = this.db
      .prepare(`SELECT * FROM notes WHERE id = ?`)
      .get(id) as unknown as NoteRow | undefined;
    return row ? this.rowToNote(row) : null;
  }

  public createNote(input: {
    title?: string;
    content: string;
    folder?: string;
    pinned?: boolean;
    tags?: string[];
  }): AssistantNote {
    const content = input.content.trim();
    const title =
      input.title?.trim() ||
      (content.split('\n')[0] || 'Untitled Note').slice(0, 64);
    if (!title && !content) {
      throw new Error('Note title or content is required.');
    }
    const now = Date.now();
    const id = `not-${now}-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO notes (id, folder, title, content, pinned, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        (input.folder ?? 'General').trim() || 'General',
        title,
        content,
        input.pinned ? 1 : 0,
        JSON.stringify(input.tags ?? []),
        now,
        now,
      );
    return this.getNoteById(id)!;
  }

  public updateNote(
    id: string,
    patch: Partial<{
      folder: string;
      title: string;
      content: string;
      pinned: boolean;
      tags: string[];
    }>,
  ): AssistantNote | null {
    const existing = this.getNoteById(id);
    if (!existing) return null;
    const now = Date.now();
    this.db
      .prepare(
        `UPDATE notes
         SET folder = ?, title = ?, content = ?, pinned = ?, tags_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.folder !== undefined ? patch.folder.trim() || 'General' : existing.folder,
        patch.title !== undefined ? patch.title.trim() || existing.title : existing.title,
        patch.content !== undefined ? patch.content : existing.content,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0,
        JSON.stringify(patch.tags ?? existing.tags),
        now,
        id,
      );
    return this.getNoteById(id);
  }

  public deleteNote(
    id: string,
    confirmToken?: string,
  ): { deleted: boolean; challenge?: AssistantConfirmationChallenge } {
    const existing = this.getNoteById(id);
    if (!existing) return { deleted: false };
    if (!this.consumeConfirmationToken(confirmToken, 'note', 'delete', id)) {
      return {
        deleted: false,
        challenge: this.issueConfirmationChallenge({
          entityType: 'note',
          action: 'delete',
          targetId: id,
          question: `Delete note "${existing.title}" permanently?`,
        }),
      };
    }
    const info = this.db.prepare(`DELETE FROM notes WHERE id = ?`).run(id);
    return { deleted: Number(info.changes) > 0 };
  }

  // -------------------------------------------------------------------------
  // Snapshot, Backups & Recovery
  // -------------------------------------------------------------------------
  public getOverviewSnapshot(timezone?: string): AssistantOverviewSnapshot {
    const tz =
      timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    return {
      timezone: tz,
      reminders: this.listReminders(),
      events: this.listEvents(),
      tasks: this.listTasks(),
      projects: this.listProjects(),
      alarms: this.listAlarms(),
      notes: this.listNotes(),
      backups: this.listBackups(),
    };
  }

  public async createBackup(): Promise<AssistantBackupInfo> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `ultron_assistant_backup_${stamp}.db`;
    const resolvedTarget = path.resolve(this.backupDir, filename);
    if (!resolvedTarget.startsWith(this.backupDir + path.sep)) {
      throw new Error('Invalid backup target path.');
    }
    await backup(this.db, resolvedTarget);
    const stat = fs.statSync(resolvedTarget);
    return {
      filename,
      sizeBytes: stat.size,
      createdAt: stat.mtimeMs,
    };
  }

  public listBackups(): AssistantBackupInfo[] {
    if (!fs.existsSync(this.backupDir)) return [];
    const files = fs
      .readdirSync(this.backupDir)
      .filter((f) => f.endsWith('.db'))
      .map((filename) => {
        const stat = fs.statSync(path.resolve(this.backupDir, filename));
        return {
          filename,
          sizeBytes: stat.size,
          createdAt: stat.mtimeMs,
        };
      });
    files.sort((a, b) => b.createdAt - a.createdAt);
    return files;
  }

  // -------------------------------------------------------------------------
  // Row Mappers
  // -------------------------------------------------------------------------
  private rowToReminder(r: ReminderRow): AssistantReminder {
    const status: ReminderStatus =
      r.status === 'notified' || r.status === 'completed' || r.status === 'dismissed'
        ? r.status
        : 'pending';
    return {
      id: r.id,
      title: r.title,
      notes: r.notes,
      remindAt: r.remind_at,
      recurrence: normalizeRecurrence(r.recurrence),
      timezone: r.timezone,
      status,
      snoozedUntil: r.snoozed_until,
      notifiedAt: r.notified_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private rowToEvent(r: EventRow): AssistantCalendarEvent {
    let attendees: string[] = [];
    try {
      const parsed = JSON.parse(r.attendees_json);
      if (Array.isArray(parsed)) {
        attendees = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      attendees = [];
    }
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      startAt: r.start_at,
      endAt: r.end_at,
      allDay: Boolean(r.all_day),
      location: r.location,
      reminderMinutes: r.reminder_minutes,
      recurrence: normalizeRecurrence(r.recurrence),
      source: r.source === 'google' ? 'google' : 'local',
      externalId: r.external_id,
      attendees,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private rowToAlarm(r: AlarmRow): AssistantAlarm {
    let repeatDays: string[] = [];
    try {
      const parsed = JSON.parse(r.repeat_days_json);
      if (Array.isArray(parsed)) {
        repeatDays = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      repeatDays = [];
    }
    return {
      id: r.id,
      label: r.label,
      timeHhmm: r.time_hhmm,
      repeatDays,
      enabled: Boolean(r.enabled),
      soundId: normalizeAlarmSound(r.sound_id),
      snoozeMinutes: r.snooze_minutes,
      snoozedUntil: r.snoozed_until,
      lastTriggeredDate: r.last_triggered_date,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private rowToProject(r: ProjectRow): AssistantProject {
    const status =
      r.status === 'completed' || r.status === 'archived' ? r.status : 'active';
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      status,
      deadlineAt: r.deadline_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private rowToTask(r: TaskRow): AssistantTask {
    return {
      id: r.id,
      projectId: r.project_id,
      title: r.title,
      description: r.description,
      priority: normalizeTaskPriority(r.priority),
      category: r.category,
      status: normalizeTaskStatus(r.status),
      deadlineAt: r.deadline_at,
      completedAt: r.completed_at,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private rowToNote(r: NoteRow): AssistantNote {
    let tags: string[] = [];
    try {
      const parsed = JSON.parse(r.tags_json);
      if (Array.isArray(parsed)) {
        tags = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      tags = [];
    }
    return {
      id: r.id,
      folder: r.folder,
      title: r.title,
      content: r.content,
      pinned: Boolean(r.pinned),
      tags,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }
}
