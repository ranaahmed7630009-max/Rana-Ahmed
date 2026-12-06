import type {
  CodeDiagnostic,
  ProjectFile,
  SupportedLanguagePreference,
  TaskIntent,
} from '../shared/types';

export interface SyntaxToken {
  text: string;
  kind: 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'tag';
}

const BENGALI_SCRIPT_REGEX = /[\u0980-\u09FF]/;
const BANGLISH_HINTS =
  /\b(amar|tumi|tui|amake|korbo|koro|bolo|bujhao|ki|keno|kivabe|bhai|ektu|kotha|baniye|dao|likho|code ta|banglay|bangla)\b/i;

const DEBUG_HINTS =
  /\b(bug|error|fix|broken|crash|exception|undefined|null|syntax|debug|issue|fail|failing|not working|traceback|stack\s*trace|cannot find module|failed to resolve|dependency conflict|typescript error|compiler error)\b|ভুল|এরর|সমস্যা|ঠিক করো/i;
const EXPLAIN_HINTS =
  /\b(explain|why|how does|what is|understand|review|bojhaw|bujhao|line[- ]by[- ]line|architecture)\b|বোঝাও|ব্যাখ্যা/i;
const CODING_HINTS =
  /\b(code|build|create|website|app|application|api|database|schema|html|css|javascript|typescript|react|python|sql|refactor|optimize|component|function|electron|windows\s+app|windows\s+application|vite|fastapi|flask|scaffold|new\s+project|npm\s+install|terminal\s+command)\b|কোড|ওয়েবসাইট|অ্যাপ|বানাও|লিখো|প্রজেক্ট/i;
const VISION_HINTS =
  /\b(look at (this|my) (image|photo|picture|screen|camera)|analyze (this|my) (screen|screenshot|image|photo|picture|document|pdf|docx|spreadsheet|csv|xlsx)|read (this|the) (screenshot|document|pdf|text in)|extract text|ocr|detect objects|bounding box|count (the )?objects|what is in this picture|what am i looking at|open (my )?camera|open vision|visual intelligence|explain this (document|pdf|screenshot|image))\b|এই ছবিতে কী|স্ক্রিনশটটা দেখো|স্ক্রিনটা দেখো|স্ক্রিনের লেখা পড়ো|লেখা বের করো|ডকুমেন্টটা বোঝো|ক্যামেরা খোলো|ক্যামেরায় দেখো/i;
const BROWSER_ACTION_HINTS =
  /\b(open|website|launch|search|timer|time|clipboard|copy)\b/i;

const WRITING_HINTS =
  /\b(write|draft|compose|email|letter|story|script|application|prompt|document|essay|message|blog|poem|make it shorter|shorter|longer|rewrite|translate|likhe dao)\b|গল্প|ইমেইল|চিঠি|আবেদন|রচনা|মেসেজ|প্রম্পট|ডকুমেন্ট|লেখো|লিখে দাও|লিখো|ছোট করো/i;
const QUIET_HINTS =
  /\b(shut up|be quiet|stay quiet|stop talking|quiet please|hush|shhh|don't talk|chup|chup koro|chup thako|thamo|kotha bolo na)\b|চুপ|থামো|কথা বলো না/i;

const MEMORY_RECALL_HINTS =
  /\b(do you remember|remember when|remember what|what did i (tell|say|mention)|yesterday|last week|last month|last year|\d+\s+(day|days|week|weeks|month|months|year|years)\s+ago|(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(day|days|week|weeks|month|months|year|years)\s+ago|first time we talked)\b|মনে আছে|কী বলেছিলাম|গতকাল|গত সপ্তাহ|গত মাস|আগে বলেছিলাম|প্রথমবার/i;

const MEMORY_MANAGE_HINTS =
  /\b(remember this|forget this|forget that|show me my saved memories|saved memories|update this memory|delete memory)\b|মনে রেখো|ভুলে যাও|সেভ করা মেমোরি/i;

const IMAGE_STUDIO_HINTS =
  /\b(generate\s+(an?\s+)?(4k\s+|hd\s+)?(image|picture|photo|portrait|art|illustration|avatar|wallpaper|variation)|create\s+(an?\s+)?(4k\s+|hd\s+)?(image|picture|photo|portrait|art|illustration|avatar|wallpaper|3d\s+render|fantasy\s+art|variation)|draw\s+(me\s+)?(a|an)?|anime[- ]style|cinematic\s+portrait|fantasy\s+(art|landscape|portrait)|cartoon\s+style|change\s+(the\s+)?background|replace\s+(the\s+)?background|change\s+(the\s+)?clothing|clothing\s+color|edit\s+(this\s+)?(photo|image|picture)|enhance\s+(this\s+)?(photo|image|picture)|convert\s+(this\s+|the\s+)?(photo|image|picture)|image\s+variation)\b|ছবি বানাও|ছবি তৈরি|ছবি আঁকো|অ্যানিমে স্টাইল|ফ্যান্টাসি ছবি|বাস্তবসম্মত ছবি|ব্যাকগ্রাউন্ড (চেঞ্জ|বদলাও|পরিবর্তন)|পোশাকের রঙ|ছবি উন্নত করো/i;

const PC_CONTROL_HINTS =
  /\b((open|close|quit|kill|switch to|focus)\s+(google\s+chrome|chrome|edge|visual studio code|vs\s*code|notepad|calculator|file\s+explorer|terminal|powershell|spotify|vlc)|open\s+(my\s+)?(downloads|documents|desktop|pictures|screenshots|project)\s+folder|create\s+(a\s+)?(new\s+)?folder|rename\s+(file|folder)|delete\s+(file|folder)|(set|increase|decrease|turn\s+up|turn\s+down|mute|unmute)\s+(the\s+)?(pc|system|computer)?\s*volume|mute\s+(the\s+)?computer|(play|pause|resume|stop)\s+(the\s+)?(music|media|song|playback)|(next|previous)\s+track|(take|capture)\s+(a\s+)?(full\s+|desktop\s+|active\s+window\s+)?screenshot|run\s+(powershell|cmd)\s+command|(shutdown|shut\s+down|restart|reboot|cancel\s+shutdown)\s+(my\s+|the\s+)?(pc|computer)|pc\s+control)\b|কম্পিউটার\s*(বন্ধ|রিস্টার্ট|শাটডাউন)|ভলিউম\s*(বাড়াও|কমাও|মিউট)|ফোল্ডার\s*(খোলো|বানাও)|স্ক্রিনশট\s*(নাও|তুলো)/i;

const INTERNET_RESEARCH_HINTS =
  /\b(search\s+(the\s+)?(live\s+)?(internet|web)|look\s+up\s+online|(breaking|latest|today'?s|technology|tech|world|science|business)\s+news|what'?s\s+the\s+weather|weather\s+(in|for|today|tomorrow|forecast|report)|humidity|wind\s+speed|weekly\s+forecast|search\s+wikipedia|wikipedia|find\s+.+\s+on\s+youtube|youtube\s+(search|videos?|tutorials?)|summarize\s+(this\s+)?(website|webpage|article|page|url|https?:\/\/)|deep\s+research|research\s+(report|topic|about)|fact[- ]?check|verify\s+(this\s+)?claim|is\s+it\s+true\s+that|open\s+research\s+center)\b|ইন্টারনেটে?\s*(খুঁজো|সার্চ)|আজকের\s*খবর|সর্বশেষ\s*খবর|আবহাওয়া|উইকিপিডিয়া|ইউটিউবে?\s*(খুঁজো|সার্চ|টিউটোরিয়াল)|ওয়েবসাইট\s*সামারি|ফ্যাক্ট\s*চেক/i;

const PERSONAL_ASSISTANT_HINTS =
  /\b(remind me|set a reminder|my reminders|today'?s schedule|upcoming events|calendar|google calendar|create a (new )?(task|project|event|reminder|note)|to-?do list|pending tasks|overdue tasks|set an alarm|wake me up|snooze alarm|save this as a note|pinned notes|daily briefing|daily plan|evening review|personal assistant|conversation history|previous conversations|what did we discuss previously)\b|মনে করিয়ে দিও|রিমাইন্ডার|আজকের সিডিউল|আগামীকালের|টাস্ক|অ্যালার্ম|নোট (লিখো|সেভ করো)|দৈনিক পরিকল্পনা/i;

export function isQuietCommand(text: string): boolean {
  return QUIET_HINTS.test(text.trim());
}

export function detectLanguagePreference(
  text: string,
): SupportedLanguagePreference {
  const hasBengaliScript = BENGALI_SCRIPT_REGEX.test(text);
  const hasLatinWords = /[a-zA-Z]{2,}/.test(text);

  if (hasBengaliScript && hasLatinWords) {
    return 'mixed';
  }
  if (hasBengaliScript) {
    return 'bengali';
  }
  if (BANGLISH_HINTS.test(text)) {
    return 'mixed';
  }
  return 'english';
}

export function classifyTaskIntent(
  text: string,
  hasVisionInput = false,
): TaskIntent {
  const trimmed = text.trim();
  if (!trimmed) {
    return hasVisionInput ? 'vision_inspect' : 'voice_chat';
  }
  if (MEMORY_MANAGE_HINTS.test(trimmed)) {
    return 'memory_manage';
  }
  if (MEMORY_RECALL_HINTS.test(trimmed)) {
    return 'memory_recall';
  }
  if (IMAGE_STUDIO_HINTS.test(trimmed)) {
    return 'image_studio';
  }
  if (PC_CONTROL_HINTS.test(trimmed)) {
    return 'pc_control';
  }
  if (INTERNET_RESEARCH_HINTS.test(trimmed)) {
    return 'internet_research';
  }
  if (PERSONAL_ASSISTANT_HINTS.test(trimmed)) {
    return 'personal_assistant';
  }
  if (VISION_HINTS.test(trimmed)) {
    return 'vision_inspect';
  }
  if (DEBUG_HINTS.test(trimmed)) {
    return 'coding_debug';
  }
  if (
    EXPLAIN_HINTS.test(trimmed) &&
    /(code|function|api|bug|class|file|architecture|module|script|কোড|অ্যাপ)/i.test(trimmed)
  ) {
    return 'coding_explain';
  }
  if (
    WRITING_HINTS.test(trimmed) &&
    !/(website|web app|ui|dashboard|python|react|typescript|javascript|html|electron|windows\s+app|windows\s+application|code|কোড)/i.test(trimmed)
  ) {
    return 'writing';
  }
  if (CODING_HINTS.test(trimmed)) {
    return 'coding_build';
  }
  if (hasVisionInput) {
    return 'vision_inspect';
  }
  if (BROWSER_ACTION_HINTS.test(trimmed)) {
    return 'browser_action';
  }
  return 'voice_chat';
}

export function analyzeStaticCodeIssues(
  files: ProjectFile[],
): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];

  for (const file of files) {
    if (!file.content.trim()) {
      diagnostics.push({
        id: `empty-${file.path}`,
        severity: 'warning',
        filePath: file.path,
        message: 'File is currently empty.',
        suggestion: 'Add code or ask ULTRON to generate content for this file.',
      });
      continue;
    }

    const lang = file.language.toLowerCase();
    if (
      lang === 'javascript' ||
      lang === 'typescript' ||
      lang === 'tsx' ||
      lang === 'jsx' ||
      lang === 'css' ||
      lang === 'json'
    ) {
      const balance = checkDelimiterBalance(file.content);
      if (balance !== null) {
        diagnostics.push({
          id: `brace-${file.path}-${balance.line}`,
          severity: 'error',
          filePath: file.path,
          line: balance.line,
          message: balance.message,
          suggestion: 'Check opening and closing brackets around this line.',
        });
      }
    }

    if (lang === 'json') {
      try {
        JSON.parse(file.content);
      } catch (err) {
        diagnostics.push({
          id: `json-${file.path}`,
          severity: 'error',
          filePath: file.path,
          message:
            err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
        });
      }
    }
  }

  return diagnostics;
}

function checkDelimiterBalance(
  source: string,
): { line: number; message: string } | null {
  const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  const closing = new Set([')', '}', ']']);
  const stack: Array<{ char: string; line: number }> = [];

  const lines = source.split('\n');
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx] ?? '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i] ?? '';
      const prev = i > 0 ? line[i - 1] : '';
      const next = i + 1 < line.length ? line[i + 1] : '';

      if (!inSingle && !inDouble && !inBacktick && ch === '/' && next === '/') {
        break;
      }

      if (ch === "'" && !inDouble && !inBacktick && prev !== '\\') {
        inSingle = !inSingle;
        continue;
      }
      if (ch === '"' && !inSingle && !inBacktick && prev !== '\\') {
        inDouble = !inDouble;
        continue;
      }
      if (ch === '`' && !inSingle && !inDouble && prev !== '\\') {
        inBacktick = !inBacktick;
        continue;
      }

      if (inSingle || inDouble || inBacktick) continue;

      if (pairs[ch]) {
        stack.push({ char: ch, line: lineIdx + 1 });
      } else if (closing.has(ch)) {
        const top = stack.pop();
        if (!top || pairs[top.char] !== ch) {
          return {
            line: lineIdx + 1,
            message: `Unexpected closing "${ch}"`,
          };
        }
      }
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]!;
    return {
      line: unclosed.line,
      message: `Unclosed "${unclosed.char}" opened on line ${unclosed.line}`,
    };
  }

  return null;
}

const KEYWORD_PATTERN =
  /\b(import|export|from|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|default|class|interface|type|extends|implements|new|try|catch|finally|throw|def|elif|pass|True|False|None|SELECT|FROM|WHERE|INSERT|UPDATE|CREATE|TABLE)\b/;

export function tokenizeSyntaxLine(
  line: string,
  language: string,
): SyntaxToken[] {
  if (!line) return [{ text: ' ', kind: 'plain' }];

  const trimmed = line.trim();
  const lang = language.toLowerCase();

  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('<!--')
  ) {
    return [{ text: line, kind: 'comment' }];
  }

  const tokens: SyntaxToken[] = [];
  const regex =
    lang === 'html'
      ? /(<\/?[a-zA-Z0-9-]+|\/?>|"[^"]*"|'[^']*')/g
      : /("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`|\b\d+(?:\.\d+)?\b|\b(?:import|export|from|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|default|class|interface|type|extends|implements|new|try|catch|finally|throw|def|elif|pass|True|False|None|SELECT|FROM|WHERE|INSERT|UPDATE|CREATE|TABLE)\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        text: line.slice(lastIndex, match.index),
        kind: 'plain',
      });
    }
    const val = match[0];
    let kind: SyntaxToken['kind'] = 'plain';
    if (val.startsWith('<') || val === '>' || val === '/>') {
      kind = 'tag';
    } else if (
      val.startsWith('"') ||
      val.startsWith("'") ||
      val.startsWith('`')
    ) {
      kind = 'string';
    } else if (/^\d/.test(val)) {
      kind = 'number';
    } else if (KEYWORD_PATTERN.test(val)) {
      kind = 'keyword';
    }
    tokens.push({ text: val, kind });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: 'plain' });
  }

  return tokens;
}

export class IntelligenceEngine {
  public analyzeUserText(text: string, hasVisionInput = false) {
    return {
      intent: classifyTaskIntent(text, hasVisionInput),
      languagePreference: detectLanguagePreference(text),
    };
  }

  public inspectProject(files: ProjectFile[]): CodeDiagnostic[] {
    return analyzeStaticCodeIssues(files);
  }
}
