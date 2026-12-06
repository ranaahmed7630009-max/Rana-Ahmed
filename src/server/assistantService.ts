import { GoogleGenAI, Type } from '@google/genai';
import {
  buildDeterministicDailyPlan,
  normalizeTaskPriority,
} from '../core/AssistantLogic.ts';
import type {
  AssistantCalendarEvent,
  AssistantConfirmationChallenge,
  DailyBriefingPlan,
  TaskPriority,
} from '../shared/types.ts';
import type { AssistantStore } from './assistantStore.ts';

const PLANNER_MODEL = 'gemini-4-hydrogen';

interface GoogleEventApiItem {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: Array<{ email?: string }>;
}

export class AssistantService {
  private readonly store: AssistantStore;

  constructor(store: AssistantStore) {
    this.store = store;
  }

  private getAiClient(): GoogleGenAI | null {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key || key === 'MY_GEMINI_API_KEY') return null;
    return new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  public async generateDailyBriefing(params?: {
    timezone?: string;
    focusPrompt?: string;
  }): Promise<DailyBriefingPlan> {
    const snap = this.store.getOverviewSnapshot(params?.timezone);
    const deterministic = buildDeterministicDailyPlan({
      timezone: snap.timezone,
      events: snap.events,
      reminders: snap.reminders,
      tasks: snap.tasks,
      projects: snap.projects,
      notes: snap.notes,
    });

    const ai = this.getAiClient();
    if (!ai) {
      return deterministic;
    }

    const totalItems =
      snap.events.length +
      snap.reminders.length +
      snap.tasks.length +
      snap.projects.length;
    if (totalItems === 0 && !params?.focusPrompt?.trim()) {
      return deterministic;
    }

    try {
      const contextPayload = {
        nowIso: new Date().toISOString(),
        timezone: snap.timezone,
        userFocusPrompt: params?.focusPrompt?.trim() || null,
        deterministicSummary: deterministic,
        pinnedNotes: snap.notes
          .filter((n) => n.pinned)
          .slice(0, 4)
          .map((n) => ({ title: n.title, folder: n.folder })),
        activeProjects: snap.projects
          .filter((p) => p.status === 'active')
          .slice(0, 6)
          .map((p) => ({
            name: p.name,
            progressPercent: p.progressPercent,
            pendingTasks: p.pendingTasks,
            overdueTasks: p.overdueTasks,
          })),
      };

      const response = await Promise.race([
        ai.models.generateContent({
          model: PLANNER_MODEL,
          contents: `Real SQLite User Personal Assistant Snapshot:\n${JSON.stringify(contextPayload, null, 2)}`,
          config: {
            systemInstruction: `You are ULTRON's Daily Planner & Executive Briefing Engine.
Generate a sharp, encouraging, strictly factual daily briefing grounded ONLY in the provided SQLite schedule/tasks/reminders/projects.
NEVER invent fake meetings, fake tasks, or fake deadlines.
Keep tone crisp, practical, and natural.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: { type: Type.STRING },
                morningBriefing: { type: Type.STRING },
                dailyProgressSummary: { type: Type.STRING },
                eveningReview: { type: Type.STRING },
                prioritySuggestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      priority: { type: Type.STRING },
                    },
                    required: ['title', 'reason', 'priority'],
                  },
                },
              },
              required: [
                'headline',
                'morningBriefing',
                'dailyProgressSummary',
                'eveningReview',
              ],
            },
          },
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('Daily briefing timed out')), 12000),
        ),
      ]);

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<{
        headline: string;
        morningBriefing: string;
        dailyProgressSummary: string;
        eveningReview: string;
        prioritySuggestions: Array<{
          title: string;
          reason: string;
          priority: string;
        }>;
      }>;

      return {
        ...deterministic,
        headline: parsed.headline?.trim() || deterministic.headline,
        morningBriefing: parsed.morningBriefing?.trim() || deterministic.morningBriefing,
        dailyProgressSummary:
          parsed.dailyProgressSummary?.trim() || deterministic.dailyProgressSummary,
        eveningReview: parsed.eveningReview?.trim() || deterministic.eveningReview,
        prioritySuggestions:
          Array.isArray(parsed.prioritySuggestions) && parsed.prioritySuggestions.length > 0
            ? parsed.prioritySuggestions.slice(0, 5).map((s) => ({
                title: String(s.title || '').trim(),
                reason: String(s.reason || '').trim(),
                priority: normalizeTaskPriority(s.priority),
              }))
            : deterministic.prioritySuggestions,
        usedAi: true,
      };
    } catch {
      return deterministic;
    }
  }

  public async suggestProjectBreakdown(input: {
    projectName: string;
    description?: string;
    deadlineAt?: number | null;
  }): Promise<Array<{ title: string; priority: TaskPriority }>> {
    const cleanName = input.projectName.trim();
    if (!cleanName) return [];

    const fallback: Array<{ title: string; priority: TaskPriority }> = [
      { title: `Define scope & milestones for ${cleanName}`, priority: 'high' },
      { title: `Set up core foundation / environment for ${cleanName}`, priority: 'high' },
      { title: `Complete primary implementation & review deliverables`, priority: 'medium' },
      { title: `Test, verify quality, and finalize ${cleanName}`, priority: 'medium' },
    ];

    const ai = this.getAiClient();
    if (!ai) return fallback;

    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: PLANNER_MODEL,
          contents: `Project: ${cleanName}\nDescription: ${input.description || 'N/A'}\nDeadline: ${
            input.deadlineAt ? new Date(input.deadlineAt).toISOString() : 'None'
          }`,
          config: {
            systemInstruction:
              'Break this project down into 4 to 6 concrete, ordered, actionable subtasks with priority (urgent, high, medium, low).',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  priority: { type: Type.STRING },
                },
                required: ['title', 'priority'],
              },
            },
          },
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error('Project breakdown timed out')), 10000),
        ),
      ]);

      const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
        title?: string;
        priority?: string;
      }>;
      if (!Array.isArray(parsed) || parsed.length === 0) return fallback;
      return parsed
        .filter((x) => typeof x?.title === 'string' && x.title.trim())
        .slice(0, 7)
        .map((x) => ({
          title: x.title!.trim(),
          priority: normalizeTaskPriority(x.priority),
        }));
    } catch {
      return fallback;
    }
  }

  // -------------------------------------------------------------------------
  // Google Calendar API Integration (Ephemeral Bearer Token, Explicit Confirm)
  // -------------------------------------------------------------------------
  public async syncGoogleCalendarEvents(accessToken: string): Promise<{
    syncedCount: number;
    events: AssistantCalendarEvent[];
  }> {
    if (!accessToken.trim()) {
      throw new Error('Google Calendar access token is missing.');
    }
    const timeMin = new Date(Date.now() - 14 * 86_400_000).toISOString();
    const timeMax = new Date(Date.now() + 60 * 86_400_000).toISOString();
    const url =
      `https://www.googleapis.com/calendar/v3/calendars/primary/events` +
      `?singleEvents=true&orderBy=startTime&maxResults=100` +
      `&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`;

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        res.status === 401
          ? 'Google Calendar session expired. Please sign in with Google again.'
          : `Google Calendar sync failed (${res.status}): ${text.slice(0, 180)}`,
      );
    }

    const payload = (await res.json()) as { items?: GoogleEventApiItem[] };
    const items = Array.isArray(payload.items) ? payload.items : [];
    const normalized = items
      .filter((item) => item.id && (item.start?.dateTime || item.start?.date))
      .map((item) => {
        const allDay = Boolean(item.start?.date && !item.start?.dateTime);
        const startAt = Date.parse(item.start!.dateTime ?? `${item.start!.date}T00:00:00`);
        const rawEnd = item.end?.dateTime ?? (item.end?.date ? `${item.end.date}T00:00:00` : undefined);
        const endAt = rawEnd ? Date.parse(rawEnd) : startAt + 3_600_000;
        return {
          externalId: item.id!,
          title: item.summary?.trim() || 'Untitled Google Event',
          description: item.description?.trim() || '',
          startAt,
          endAt: Math.max(startAt, endAt),
          allDay,
          location: item.location?.trim() || '',
          attendees: (item.attendees ?? [])
            .map((a) => a.email || '')
            .filter(Boolean),
        };
      });

    const syncedCount = this.store.upsertGoogleEvents(normalized);
    return {
      syncedCount,
      events: this.store.listEvents({ source: 'google' }),
    };
  }

  public async createGoogleCalendarEvent(params: {
    accessToken: string;
    title: string;
    description?: string;
    location?: string;
    startAt: number;
    endAt: number;
    allDay?: boolean;
    confirmToken?: string;
  }): Promise<
    | { created: true; event: AssistantCalendarEvent }
    | { created: false; challenge: AssistantConfirmationChallenge }
  > {
    if (!params.accessToken.trim()) {
      throw new Error('Google Calendar access token is missing.');
    }
    const targetKey = `${params.title.trim()}:${params.startAt}`;
    if (
      !this.store.consumeConfirmationToken(
        params.confirmToken,
        'google_event',
        'google_create',
        targetKey,
      )
    ) {
      return {
        created: false,
        challenge: this.store.issueConfirmationChallenge({
          entityType: 'google_event',
          action: 'google_create',
          targetId: targetKey,
          question: `Create event "${params.title}" directly in your Google Calendar?`,
        }),
      };
    }

    const body = params.allDay
      ? {
          summary: params.title.trim(),
          description: params.description ?? '',
          location: params.location ?? '',
          start: { date: new Date(params.startAt).toISOString().slice(0, 10) },
          end: {
            date: new Date(Math.max(params.startAt + 86_400_000, params.endAt))
              .toISOString()
              .slice(0, 10),
          },
        }
      : {
          summary: params.title.trim(),
          description: params.description ?? '',
          location: params.location ?? '',
          start: { dateTime: new Date(params.startAt).toISOString() },
          end: { dateTime: new Date(Math.max(params.startAt + 1_800_000, params.endAt)).toISOString() },
        };

    const res = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Google Calendar event creation failed (${res.status}): ${errText.slice(0, 160)}`);
    }

    const createdItem = (await res.json()) as GoogleEventApiItem;
    const saved = this.store.createEvent({
      title: params.title.trim(),
      description: params.description ?? '',
      location: params.location ?? '',
      startAt: params.startAt,
      endAt: params.endAt,
      allDay: Boolean(params.allDay),
      source: 'google',
      externalId: createdItem.id ?? null,
    });
    return { created: true, event: saved };
  }

  public async deleteGoogleCalendarEvent(params: {
    accessToken: string;
    localEventId: string;
    confirmToken?: string;
  }): Promise<
    | { deleted: boolean; challenge?: AssistantConfirmationChallenge }
  > {
    const existing = this.store.getEventById(params.localEventId);
    if (!existing) return { deleted: false };
    if (
      !this.store.consumeConfirmationToken(
        params.confirmToken,
        'google_event',
        'google_delete',
        existing.id,
      )
    ) {
      return {
        deleted: false,
        challenge: this.store.issueConfirmationChallenge({
          entityType: 'google_event',
          action: 'google_delete',
          targetId: existing.id,
          question: `Remove "${existing.title}" from your Google Calendar as well?`,
        }),
      };
    }

    if (existing.source === 'google' && existing.externalId && params.accessToken.trim()) {
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
          existing.externalId,
        )}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${params.accessToken}` },
        },
      );
      if (!res.ok && res.status !== 404 && res.status !== 410) {
        throw new Error(`Google Calendar delete failed (${res.status}).`);
      }
    }

    const delChallenge = this.store.deleteEvent(existing.id);
    if (delChallenge.challenge) {
      this.store.deleteEvent(existing.id, delChallenge.challenge.confirmToken);
    }
    return { deleted: true };
  }
}
