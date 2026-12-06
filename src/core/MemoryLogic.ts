import type {
  MemoryCategory,
  MemoryEntry,
  MemorySearchResult,
  MemoryStatus,
} from '../shared/types.ts';

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  personal_info: 'Personal Info',
  preferences: 'User Preferences',
  important_conversations: 'Important Conversations',
  projects_tasks: 'Projects & Tasks',
  previous_instructions: 'Previous Instructions',
  goals_plans: 'Goals & Plans',
  important_dates: 'Important Dates & Events',
  past_decisions: 'Past Decisions',
  frequent_topics: 'Frequent Topics',
};

export interface TemporalWindow {
  startMs: number | null;
  endMs: number | null;
  label: string | null;
  sortOrder: 'relevance' | 'oldest_first';
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  এক: 1,
  দুই: 2,
  তিন: 3,
  চার: 4,
  পাঁচ: 5,
  ছয়: 6,
  সাত: 7,
  আট: 8,
  নয়: 9,
  দশ: 10,
  এগারো: 11,
  বারো: 12,
};

const STOP_WORDS = new Set([
  'the', 'is', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with',
  'about', 'what', 'did', 'do', 'you', 'i', 'me', 'my', 'we', 'us', 'remember',
  'tell', 'told', 'said', 'say', 'ask', 'asked', 'was', 'were', 'have', 'has',
  'had', 'that', 'this', 'those', 'these', 'from', 'ago', 'last', 'yesterday',
  'today', 'week', 'weeks', 'month', 'months', 'year', 'years', 'day', 'days',
  'time', 'first', 'earlier', 'ultron', 'please', 'can', 'could', 'would',
  'কী', 'কি', 'আমি', 'তুমি', 'আমার', 'তোমার', 'বলেছিলাম', 'মনে', 'আছে', 'গত', 'আগে',
]);

const MEMORY_QUERY_PATTERN =
  /\b(do you remember|remember when|remember what|what did i (tell|say|ask|mention)|did i (tell|say|mention)|earlier we|last (week|month|year)|yesterday|\d+\s+(day|days|week|weeks|month|months|year|years)\s+ago|(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|days|week|weeks|month|months|year|years)\s+ago|first time we talked|saved memor|my memories|what do you know about me)\b|মনে আছে|কী বলেছিলাম|গতকাল|গত সপ্তাহ|গত মাস|আগে বলেছিলাম|প্রথমবার|স্মৃতি/i;

const CORRECTION_PATTERN =
  /\b(actually|update|updated|correction|instead|not\s+\w+\s+anymore|no longer|changed to|switched to|moved to|replace that)\b|আসলে|এখন আর|বদলেছে|আপডেট করো/i;

export function isMemoryRecallQuery(text: string): boolean {
  return MEMORY_QUERY_PATTERN.test(text.trim());
}

export function isCorrectionInstruction(text: string): boolean {
  return CORRECTION_PATTERN.test(text.trim());
}

export function parseNaturalCount(raw: string): number {
  const lower = raw.trim().toLowerCase();
  if (/^\d+$/.test(lower)) {
    return Math.max(1, Math.min(120, Number(lower)));
  }
  return NUMBER_WORDS[lower] ?? 1;
}

export function parseTemporalReference(
  query: string,
  now = Date.now(),
): TemporalWindow {
  const text = query.trim().toLowerCase();
  const DAY_MS = 24 * 60 * 60 * 1000;

  if (/\b(first time|very first|earliest)\b|প্রথমবার/i.test(text)) {
    return {
      startMs: null,
      endMs: null,
      label: 'earliest conversation',
      sortOrder: 'oldest_first',
    };
  }

  if (/\byesterday\b|গতকাল/i.test(text)) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfYesterday = startOfToday.getTime() - DAY_MS;
    const endOfYesterday = startOfToday.getTime() - 1;
    return {
      startMs: startOfYesterday,
      endMs: endOfYesterday,
      label: 'yesterday',
      sortOrder: 'relevance',
    };
  }

  if (/\btoday\b|আজ/i.test(text)) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    return {
      startMs: startOfToday.getTime(),
      endMs: now,
      label: 'today',
      sortOrder: 'relevance',
    };
  }

  // Match "N days/weeks/months/years ago" in English or digits + Bengali units
  const agoMatch = text.match(
    /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|days|week|weeks|month|months|year|years)\s+ago\b/i,
  );
  if (agoMatch) {
    const count = parseNaturalCount(agoMatch[1] ?? '1');
    const unit = (agoMatch[2] ?? 'days').toLowerCase();
    const unitDays = unit.startsWith('year')
      ? 365
      : unit.startsWith('month')
        ? 30
        : unit.startsWith('week')
          ? 7
          : 1;
    const centerAgoMs = count * unitDays * DAY_MS;
    const marginMs = Math.max(2 * DAY_MS, Math.round(centerAgoMs * 0.45));
    return {
      startMs: now - centerAgoMs - marginMs,
      endMs: now - Math.max(0, centerAgoMs - marginMs),
      label: `${count} ${unit} ago`,
      sortOrder: 'relevance',
    };
  }

  const bnAgoMatch = text.match(
    /(\d+|এক|দুই|তিন|চার|পাঁচ|ছয়|সাত|আট|নয়|দশ|এগারো|বারো)\s*(দিন|সপ্তাহ|মাস|বছর)\s*আগে/,
  );
  if (bnAgoMatch) {
    const count = parseNaturalCount(bnAgoMatch[1] ?? '1');
    const unit = bnAgoMatch[2] ?? 'দিন';
    const unitDays =
      unit === 'বছর' ? 365 : unit === 'মাস' ? 30 : unit === 'সপ্তাহ' ? 7 : 1;
    const centerAgoMs = count * unitDays * DAY_MS;
    const marginMs = Math.max(2 * DAY_MS, Math.round(centerAgoMs * 0.45));
    return {
      startMs: now - centerAgoMs - marginMs,
      endMs: now - Math.max(0, centerAgoMs - marginMs),
      label: `${count} ${unit} আগে`,
      sortOrder: 'relevance',
    };
  }

  if (/\b(last week|past week)\b|গত সপ্তাহ/i.test(text)) {
    return {
      startMs: now - 14 * DAY_MS,
      endMs: now - 3 * DAY_MS,
      label: 'last week',
      sortOrder: 'relevance',
    };
  }

  if (/\b(last month|past month)\b|গত মাস/i.test(text)) {
    return {
      startMs: now - 62 * DAY_MS,
      endMs: now - 15 * DAY_MS,
      label: 'last month',
      sortOrder: 'relevance',
    };
  }

  if (/\b(last year|past year)\b|গত বছর/i.test(text)) {
    const currentYear = new Date(now).getFullYear();
    const start = new Date(currentYear - 1, 0, 1, 0, 0, 0, 0).getTime();
    const end = new Date(currentYear - 1, 11, 31, 23, 59, 59, 999).getTime();
    return {
      startMs: start,
      endMs: end,
      label: 'last year',
      sortOrder: 'relevance',
    };
  }

  return {
    startMs: null,
    endMs: null,
    label: null,
    sortOrder: 'relevance',
  };
}

export function stripTemporalPhrases(query: string): string {
  return query
    .replace(
      /\b(do you remember|remember when|remember what|what did i tell you|what did i say|did i tell you|yesterday|today|last week|last month|last year|first time we talked|about)\b/gi,
      ' ',
    )
    .replace(
      /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|days|week|weeks|month|months|year|years)\s+ago\b/gi,
      ' ',
    )
    .replace(/মনে আছে|কী বলেছিলাম|গতকাল|গত সপ্তাহ|গত মাস|গত বছর/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeForMemory(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(cleaned));
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

export function computeLexicalScore(
  queryTokens: readonly string[],
  candidateText: string,
  keywords: readonly string[] = [],
  relatedProject?: string | null,
): number {
  if (queryTokens.length === 0) return 0;
  const targetTokens = new Set([
    ...tokenizeForMemory(candidateText),
    ...keywords.flatMap((k) => tokenizeForMemory(k)),
    ...(relatedProject ? tokenizeForMemory(relatedProject) : []),
  ]);
  if (targetTokens.size === 0) return 0;

  let hits = 0;
  for (const qt of queryTokens) {
    if (targetTokens.has(qt)) {
      hits += 1;
      continue;
    }
    for (const tt of targetTokens) {
      if (tt.includes(qt) || qt.includes(tt)) {
        hits += 0.7;
        break;
      }
    }
  }
  return Math.min(1, hits / Math.max(1, queryTokens.length));
}

export function normalizeMemoryCategory(raw: unknown): MemoryCategory {
  if (typeof raw !== 'string') return 'important_conversations';
  const val = raw.trim().toLowerCase();
  const valid: MemoryCategory[] = [
    'personal_info',
    'preferences',
    'important_conversations',
    'projects_tasks',
    'previous_instructions',
    'goals_plans',
    'important_dates',
    'past_decisions',
    'frequent_topics',
  ];
  if (valid.includes(val as MemoryCategory)) {
    return val as MemoryCategory;
  }
  if (val.includes('personal') || val.includes('name') || val.includes('bio')) {
    return 'personal_info';
  }
  if (val.includes('pref') || val.includes('like') || val.includes('style')) {
    return 'preferences';
  }
  if (val.includes('project') || val.includes('task') || val.includes('work')) {
    return 'projects_tasks';
  }
  if (val.includes('instruct') || val.includes('rule')) {
    return 'previous_instructions';
  }
  if (val.includes('goal') || val.includes('plan')) {
    return 'goals_plans';
  }
  if (val.includes('date') || val.includes('event') || val.includes('birthday')) {
    return 'important_dates';
  }
  if (val.includes('decis') || val.includes('chose')) {
    return 'past_decisions';
  }
  if (val.includes('topic') || val.includes('frequent')) {
    return 'frequent_topics';
  }
  return 'important_conversations';
}

export function inferCategoryDeterministically(text: string): MemoryCategory {
  const lower = text.toLowerCase();
  if (/\b(my name is|i live in|i am a|birthday|age|family|brother|sister|phone|email|আমার নাম|আমি থাকি)\b/i.test(lower)) {
    return 'personal_info';
  }
  if (/\b(i prefer|i like|i love|i hate|favorite|favourite|always use|dark mode|পছন্দ|ভালোবাসি)\b/i.test(lower)) {
    return 'preferences';
  }
  if (/\b(always respond|whenever i ask|don't ever|rule:|instruction:|মনে রেখো সবসময়)\b/i.test(lower)) {
    return 'previous_instructions';
  }
  if (/\b(project|building|app|bug|deadline|task|todo|repo|প্রজেক্ট|কাজ)\b/i.test(lower)) {
    return 'projects_tasks';
  }
  if (/\b(goal|plan|want to learn|next year|aim to|লক্ষ্য|পরিকল্পনা)\b/i.test(lower)) {
    return 'goals_plans';
  }
  if (/\b(meeting|anniversary|appointment|exam|trip|on\s+\w+\s+\d+|তারিখ|পরীক্ষা|জন্মদিন)\b/i.test(lower)) {
    return 'important_dates';
  }
  if (/\b(decided|decision|chose|going with|সিদ্ধান্ত)\b/i.test(lower)) {
    return 'past_decisions';
  }
  return 'important_conversations';
}

export function detectDuplicateOrConflict(
  incomingSummary: string,
  incomingUserMessage: string,
  incomingCategory: MemoryCategory,
  incomingRelatedProject: string | null,
  existingMemories: readonly MemoryEntry[],
  incomingEmbedding?: readonly number[] | null,
  existingEmbeddings?: Map<string, number[]>,
): {
  duplicateOf: MemoryEntry | null;
  supersededIds: string[];
  relatedIds: string[];
} {
  const incomingTokens = tokenizeForMemory(
    `${incomingSummary} ${incomingUserMessage}`,
  );
  const explicitCorrection = isCorrectionInstruction(incomingUserMessage);
  let duplicateOf: MemoryEntry | null = null;
  const supersededIds: string[] = [];
  const relatedIds: string[] = [];

  for (const existing of existingMemories) {
    if (existing.status === 'historical') continue;

    const lexical = computeLexicalScore(
      incomingTokens,
      `${existing.summary} ${existing.userMessage}`,
      existing.keywords,
      existing.relatedProject,
    );
    const vec = existingEmbeddings?.get(existing.id);
    const semantic =
      incomingEmbedding && vec ? cosineSimilarity(incomingEmbedding, vec) : 0;

    const sameProject = Boolean(
      incomingRelatedProject &&
        existing.relatedProject &&
        incomingRelatedProject.toLowerCase() ===
          existing.relatedProject.toLowerCase(),
    );
    const sameCategory = existing.category === incomingCategory;

    const exactNormalizedSame =
      existing.summary.trim().toLowerCase() ===
      incomingSummary.trim().toLowerCase();

    if (
      !explicitCorrection &&
      (exactNormalizedSame ||
        (sameCategory && lexical >= 0.84) ||
        (sameCategory && semantic >= 0.94 && lexical >= 0.55))
    ) {
      duplicateOf = existing;
      break;
    }

    if (
      explicitCorrection &&
      sameCategory &&
      (sameProject || lexical >= 0.45 || semantic >= 0.8)
    ) {
      supersededIds.push(existing.id);
      relatedIds.push(existing.id);
      continue;
    }

    if (sameProject || lexical >= 0.35 || semantic >= 0.76) {
      relatedIds.push(existing.id);
    }
  }

  return {
    duplicateOf,
    supersededIds,
    relatedIds: Array.from(new Set(relatedIds)).slice(0, 6),
  };
}

export function scoreMemoryResults(
  query: string,
  memories: readonly MemoryEntry[],
  options: {
    now?: number;
    queryEmbedding?: readonly number[] | null;
    memoryEmbeddings?: Map<string, number[]>;
    categoryFilter?: MemoryCategory;
    includeHistorical?: boolean;
  } = {},
): {
  temporal: TemporalWindow;
  results: MemorySearchResult[];
} {
  const now = options.now ?? Date.now();
  const temporal = parseTemporalReference(query, now);
  const topicText = stripTemporalPhrases(query);
  const topicTokens = tokenizeForMemory(topicText);

  const filtered = memories.filter((m) => {
    if (!options.includeHistorical && m.status === 'historical' && !temporal.label) {
      return false;
    }
    if (options.categoryFilter && m.category !== options.categoryFilter) {
      return false;
    }
    if (temporal.startMs !== null && m.createdAt < temporal.startMs) {
      return false;
    }
    if (temporal.endMs !== null && m.createdAt > temporal.endMs) {
      return false;
    }
    return true;
  });

  const scored: MemorySearchResult[] = [];
  for (const m of filtered) {
    const lexical =
      topicTokens.length > 0
        ? computeLexicalScore(
            topicTokens,
            `${m.summary} ${m.userMessage} ${m.ultronResponse}`,
            m.keywords,
            m.relatedProject,
          )
        : 0;
    const vec = options.memoryEmbeddings?.get(m.id);
    const semantic =
      options.queryEmbedding && vec
        ? cosineSimilarity(options.queryEmbedding, vec)
        : 0;

    // If user explicitly queried a time range without extra topic keywords (e.g. "What did I tell you yesterday?"), allow temporal matches cleanly
    const timeOnlyQuery = topicTokens.length === 0 && temporal.label !== null;
    const combinedScore = timeOnlyQuery
      ? 0.72 + m.importance * 0.04
      : semantic > 0
        ? semantic * 0.58 + lexical * 0.34 + (m.importance / 5) * 0.08
        : lexical * 0.85 + (m.importance / 5) * 0.15;

    const passesRelevance =
      timeOnlyQuery ||
      lexical >= 0.2 ||
      semantic >= 0.68 ||
      (temporal.label !== null && (lexical > 0.1 || semantic >= 0.58));

    if (!passesRelevance) continue;

    const reasons: string[] = [];
    if (temporal.label) reasons.push(`Time match: ${temporal.label}`);
    if (semantic >= 0.68) reasons.push('Semantic meaning match');
    if (lexical >= 0.2) reasons.push('Keyword/topic match');
    if (m.status === 'unfinished') reasons.push('Unfinished task');
    if (m.status === 'historical') reasons.push('Historical record');

    scored.push({
      ...m,
      score: Number(combinedScore.toFixed(3)),
      matchReason: reasons.join(' · ') || 'Stored memory match',
    });
  }

  scored.sort((a, b) => {
    if (temporal.sortOrder === 'oldest_first') {
      return a.createdAt - b.createdAt;
    }
    return b.score - a.score || b.updatedAt - a.updatedAt;
  });

  return {
    temporal,
    results: scored,
  };
}

export function formatRelativeMemoryAge(
  timestampMs: number,
  now = Date.now(),
): string {
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 5) return `${diffWeeks}w ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears}y ago`;
}

export function normalizeMemoryStatus(raw: unknown): MemoryStatus {
  if (raw === 'historical' || raw === 'unfinished' || raw === 'active') {
    return raw;
  }
  return 'active';
}
