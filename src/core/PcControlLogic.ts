import path from 'path';
import type {
  PcAppInfo,
  PcCommandShell,
  PcCommandValidationResult,
  PcPowerAction,
} from '../shared/types.ts';

export interface ApprovedAppCatalogEntry {
  id: string;
  displayName: string;
  aliases: string[];
  winExecutable: string;
  winProcessName: string;
  linuxCommands: string[];
  category: PcAppInfo['category'];
}

export const APPROVED_APP_CATALOG: ApprovedAppCatalogEntry[] = [
  {
    id: 'chrome',
    displayName: 'Google Chrome',
    aliases: ['chrome', 'google chrome', 'browser', 'ক্রোম'],
    winExecutable: 'chrome.exe',
    winProcessName: 'chrome',
    linuxCommands: ['google-chrome', 'chromium', 'chromium-browser'],
    category: 'browser',
  },
  {
    id: 'edge',
    displayName: 'Microsoft Edge',
    aliases: ['edge', 'microsoft edge', 'msedge'],
    winExecutable: 'msedge.exe',
    winProcessName: 'msedge',
    linuxCommands: ['microsoft-edge'],
    category: 'browser',
  },
  {
    id: 'vscode',
    displayName: 'Visual Studio Code',
    aliases: ['vscode', 'vs code', 'visual studio code', 'code editor', 'ভিএস কোড'],
    winExecutable: 'Code.exe',
    winProcessName: 'Code',
    linuxCommands: ['code'],
    category: 'dev',
  },
  {
    id: 'notepad',
    displayName: 'Notepad',
    aliases: ['notepad', 'নোটপ্যাড'],
    winExecutable: 'notepad.exe',
    winProcessName: 'notepad',
    linuxCommands: ['gedit', 'mousepad', 'nano'],
    category: 'productivity',
  },
  {
    id: 'calc',
    displayName: 'Calculator',
    aliases: ['calculator', 'calc', 'ক্যালকুলেটর'],
    winExecutable: 'calc.exe',
    winProcessName: 'CalculatorApp',
    linuxCommands: ['gnome-calculator', 'kcalc'],
    category: 'system',
  },
  {
    id: 'explorer',
    displayName: 'File Explorer',
    aliases: ['explorer', 'file explorer', 'files', 'ফাইল এক্সপ্লোরার'],
    winExecutable: 'explorer.exe',
    winProcessName: 'explorer',
    linuxCommands: ['xdg-open', 'nautilus'],
    category: 'system',
  },
  {
    id: 'terminal',
    displayName: 'Windows Terminal',
    aliases: ['terminal', 'windows terminal', 'wt', 'টার্মিনাল'],
    winExecutable: 'wt.exe',
    winProcessName: 'WindowsTerminal',
    linuxCommands: ['x-terminal-emulator', 'gnome-terminal'],
    category: 'dev',
  },
  {
    id: 'powershell',
    displayName: 'PowerShell',
    aliases: ['powershell', 'pwsh', 'পাওয়ারশেল'],
    winExecutable: 'powershell.exe',
    winProcessName: 'powershell',
    linuxCommands: ['pwsh'],
    category: 'dev',
  },
  {
    id: 'spotify',
    displayName: 'Spotify',
    aliases: ['spotify', 'স্পটিফাই'],
    winExecutable: 'Spotify.exe',
    winProcessName: 'Spotify',
    linuxCommands: ['spotify'],
    category: 'media',
  },
  {
    id: 'vlc',
    displayName: 'VLC Media Player',
    aliases: ['vlc', 'vlc media player', 'ভিএলসি'],
    winExecutable: 'vlc.exe',
    winProcessName: 'vlc',
    linuxCommands: ['vlc'],
    category: 'media',
  },
];

export function resolveAppDescriptor(query: string): ApprovedAppCatalogEntry | null {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;
  for (const entry of APPROVED_APP_CATALOG) {
    if (
      entry.id === normalized ||
      entry.displayName.toLowerCase() === normalized ||
      entry.aliases.some((alias) => normalized === alias || normalized.includes(alias))
    ) {
      return entry;
    }
  }
  return null;
}

const PRIVATE_SEGMENT_PATTERNS = [
  /^\.env(\.|$)/i,
  /^\.ssh$/i,
  /^\.gnupg$/i,
  /^\.aws$/i,
  /^\.kube$/i,
  /^\.docker$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /^credentials(\.|$)/i,
  /^secrets?(\.|$)/i,
];

const PRIVATE_PATH_SUBSTRINGS = [
  '/appdata/local/google/chrome/user data',
  '/appdata/roaming/mozilla',
  '/windows/system32',
  '/windows/syswow64',
  '/program files',
  '/etc/shadow',
  '/etc/passwd',
  '/etc/sudoers',
  '/proc/',
  '/sys/',
  '/.git/config',
  '/.git/objects',
  '/node_modules/',
];

export function isPrivateOrSensitivePath(candidatePath: string): boolean {
  const forward = candidatePath.replace(/\\/g, '/').toLowerCase();
  for (const sub of PRIVATE_PATH_SUBSTRINGS) {
    if (forward.includes(sub)) {
      return true;
    }
  }
  const segments = forward.split('/').filter(Boolean);
  for (const seg of segments) {
    if (PRIVATE_SEGMENT_PATTERNS.some((rx) => rx.test(seg))) {
      return true;
    }
  }
  return false;
}

export function resolveSafePcPath(
  allowedRoots: Record<string, string>,
  rootKey: string,
  relativeSubPath = '',
): { ok: true; fullPath: string; rootDir: string; relativePath: string } | { ok: false; reason: string } {
  const baseDir = allowedRoots[rootKey];
  if (!baseDir) {
    return { ok: false, reason: `Unknown folder root "${rootKey}".` };
  }

  const normalizedRoot = path.resolve(baseDir);
  const cleanedInput = relativeSubPath.replace(/^[/\\]+/, '').trim();

  if (cleanedInput.includes('\0')) {
    return { ok: false, reason: 'Invalid null byte in path.' };
  }

  const resolved = cleanedInput
    ? path.resolve(normalizedRoot, cleanedInput)
    : normalizedRoot;

  if (
    resolved !== normalizedRoot &&
    !resolved.startsWith(normalizedRoot + path.sep)
  ) {
    return {
      ok: false,
      reason: 'Access denied: path escapes the authorized user directory.',
    };
  }

  if (isPrivateOrSensitivePath(resolved)) {
    return {
      ok: false,
      reason: 'Access denied: private credentials and protected system files cannot be accessed.',
    };
  }

  const relativePath = path.relative(normalizedRoot, resolved).replace(/\\/g, '/');
  return {
    ok: true,
    fullPath: resolved,
    rootDir: normalizedRoot,
    relativePath: relativePath || '.',
  };
}

export interface ApprovedCommandRule {
  canonical: string;
  shells: PcCommandShell[];
  description: string;
  tier: 'read_only' | 'network_probe';
  argValidator: (args: string[]) => boolean;
}

const SAFE_SIMPLE_ARG = /^[A-Za-z0-9._:/\\-]+$/;
const SAFE_HOSTNAME = /^[A-Za-z0-9.-]{1,120}$/;

export const APPROVED_PC_COMMANDS: Record<string, ApprovedCommandRule> = {
  whoami: {
    canonical: 'whoami',
    shells: ['cmd', 'powershell'],
    description: 'Show current OS user identity',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  hostname: {
    canonical: 'hostname',
    shells: ['cmd', 'powershell'],
    description: 'Show computer hostname',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  ver: {
    canonical: 'ver',
    shells: ['cmd', 'powershell'],
    description: 'Display OS version',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  systeminfo: {
    canonical: 'systeminfo',
    shells: ['cmd', 'powershell'],
    description: 'Display system configuration summary',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  ipconfig: {
    canonical: 'ipconfig',
    shells: ['cmd', 'powershell'],
    description: 'Inspect network adapter configuration',
    tier: 'read_only',
    argValidator: (args) =>
      args.length === 0 || (args.length === 1 && args[0] === '/all'),
  },
  tasklist: {
    canonical: 'tasklist',
    shells: ['cmd', 'powershell'],
    description: 'List active running processes',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  dir: {
    canonical: 'dir',
    shells: ['cmd', 'powershell'],
    description: 'List files in the authorized workspace directory',
    tier: 'read_only',
    argValidator: (args) =>
      args.length <= 1 && args.every((a) => SAFE_SIMPLE_ARG.test(a) && !a.includes('..')),
  },
  ping: {
    canonical: 'ping',
    shells: ['cmd', 'powershell'],
    description: 'Check network reachability to a host (1-4 packets)',
    tier: 'network_probe',
    argValidator: (args) =>
      args.length === 1 && SAFE_HOSTNAME.test(args[0] ?? ''),
  },
  'get-date': {
    canonical: 'Get-Date',
    shells: ['powershell'],
    description: 'Get current system date and time',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  'get-process': {
    canonical: 'Get-Process',
    shells: ['powershell'],
    description: 'List active processes via PowerShell',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  'get-service': {
    canonical: 'Get-Service',
    shells: ['powershell'],
    description: 'Inspect Windows service status',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  'get-childitem': {
    canonical: 'Get-ChildItem',
    shells: ['powershell'],
    description: 'List items in the workspace directory',
    tier: 'read_only',
    argValidator: (args) =>
      args.length <= 1 && args.every((a) => SAFE_SIMPLE_ARG.test(a) && !a.includes('..')),
  },
  'get-netipaddress': {
    canonical: 'Get-NetIPAddress',
    shells: ['powershell'],
    description: 'Inspect local IP addresses',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  'get-volume': {
    canonical: 'Get-Volume',
    shells: ['powershell'],
    description: 'Inspect disk volumes and free storage',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
  'get-computerinfo': {
    canonical: 'Get-ComputerInfo',
    shells: ['powershell'],
    description: 'Show Windows hardware and OS details',
    tier: 'read_only',
    argValidator: (args) => args.length === 0,
  },
};

const DANGEROUS_COMMAND_PATTERNS = [
  /[;&|`$<>]/,
  /[\r\n]/,
  /\b(rm|rmdir|rd|del|erase|format|diskpart|bcdedit|cipher|takeown|icacls|schtasks|reg|sc|net\s+user|net\s+localgroup|shutdown|restart-computer|stop-computer|remove-item|clear-content|set-executionpolicy|invoke-expression|iex|invoke-webrequest|iwr|start-bitstransfer|wmic|powershell\s+-e(nc|ncodedcommand)?)\b/i,
];

export function validatePcCommand(
  rawCommand: string,
  shell: PcCommandShell = 'powershell',
): PcCommandValidationResult {
  const trimmed = rawCommand.trim();
  if (!trimmed) {
    return {
      allowed: false,
      shell,
      normalizedCommand: '',
      args: [],
      riskLevel: 'blocked',
      reason: 'Command cannot be empty.',
    };
  }

  for (const pattern of DANGEROUS_COMMAND_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        shell,
        normalizedCommand: '',
        args: [],
        riskLevel: 'blocked',
        reason:
          'Blocked dangerous or unapproved shell operator/command. Only validated read-only diagnostic commands are permitted.',
      };
    }
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const head = (tokens[0] ?? '').toLowerCase();
  const args = tokens.slice(1);
  const rule = APPROVED_PC_COMMANDS[head];

  if (!rule) {
    return {
      allowed: false,
      shell,
      normalizedCommand: head,
      args,
      riskLevel: 'blocked',
      reason: `Command "${tokens[0]}" is not on the approved ULTRON command allowlist.`,
    };
  }

  if (!rule.shells.includes(shell)) {
    return {
      allowed: false,
      shell,
      normalizedCommand: rule.canonical,
      args,
      riskLevel: 'blocked',
      reason: `Command "${rule.canonical}" requires PowerShell mode.`,
    };
  }

  if (!rule.argValidator(args)) {
    return {
      allowed: false,
      shell,
      normalizedCommand: rule.canonical,
      args,
      riskLevel: 'blocked',
      reason: `Arguments for "${rule.canonical}" failed safety validation.`,
    };
  }

  return {
    allowed: true,
    shell,
    normalizedCommand: rule.canonical,
    args,
    riskLevel: rule.tier,
  };
}

export function getPowerConfirmationQuestion(action: PcPowerAction): string {
  if (action === 'restart') {
    return 'Are you sure you want to restart your computer?';
  }
  if (action === 'shutdown') {
    return 'Are you sure you want to shut down your computer?';
  }
  return 'Cancel any pending shutdown or restart timer?';
}

export function extractReadablePdfText(buffer: Buffer): string {
  const rawLatin = buffer.toString('latin1');
  if (!rawLatin.startsWith('%PDF-')) {
    return '';
  }

  // Extract literal PDF text strings inside (...) followed by Tj/TJ or array text operators
  const extracted: string[] = [];
  const literalRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*(?:Tj|'|")/g;
  let match: RegExpExecArray | null;
  while ((match = literalRegex.exec(rawLatin)) !== null) {
    const cleaned = unescapePdfLiteral(match[1] ?? '');
    if (cleaned.trim()) {
      extracted.push(cleaned);
    }
  }

  // Also check TJ arrays: [(Hello) -20 (World)] TJ
  const tjArrayRegex = /\[([^\]]+)\]\s*TJ/g;
  while ((match = tjArrayRegex.exec(rawLatin)) !== null) {
    const inner = match[1] ?? '';
    const innerParts: string[] = [];
    const subRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let sub: RegExpExecArray | null;
    while ((sub = subRegex.exec(inner)) !== null) {
      innerParts.push(unescapePdfLiteral(sub[1] ?? ''));
    }
    const joined = innerParts.join('').trim();
    if (joined) {
      extracted.push(joined);
    }
  }

  if (extracted.length > 0) {
    return extracted.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // Fallback for plain text runs if PDF strings used FlateDecode streams without uncompressed operators
  const printableRuns = rawLatin.match(/[A-Za-z0-9 ,.;:!?'"()\-_/]{12,}/g) ?? [];
  const filtered = printableRuns.filter(
    (s) =>
      !/^(obj|endobj|stream|endstream|xref|trailer|startxref|FlateDecode|FontDescriptor)/i.test(
        s.trim(),
      ),
  );
  return filtered.slice(0, 80).join('\n').trim();
}

function unescapePdfLiteral(input: string): string {
  return input
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

export function buildWebControlUrl(params: {
  action: 'open' | 'google_search' | 'youtube_open' | 'youtube_search';
  queryOrUrl?: string;
}): { ok: true; url: string; label: string } | { ok: false; error: string } {
  const raw = (params.queryOrUrl ?? '').trim();
  if (params.action === 'youtube_open') {
    return { ok: true, url: 'https://www.youtube.com/', label: 'YouTube' };
  }
  if (params.action === 'youtube_search') {
    if (!raw) {
      return { ok: false, error: 'YouTube search query is required.' };
    }
    return {
      ok: true,
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(raw)}`,
      label: `YouTube: ${raw}`,
    };
  }
  if (params.action === 'google_search') {
    if (!raw) {
      return { ok: false, error: 'Google search query is required.' };
    }
    return {
      ok: true,
      url: `https://www.google.com/search?q=${encodeURIComponent(raw)}`,
      label: `Google: ${raw}`,
    };
  }

  if (!raw) {
    return { ok: false, error: 'Website URL or domain is required.' };
  }
  const lower = raw.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return { ok: false, error: 'Only http:// and https:// URLs are permitted.' };
  }
  const normalized = /^https?:\/\//i.test(raw)
    ? raw
    : raw.includes('.')
      ? `https://${raw}`
      : `https://www.${raw.replace(/[^a-z0-9-]/gi, '')}.com`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Only http:// and https:// URLs are permitted.' };
    }
    return {
      ok: true,
      url: parsed.toString(),
      label: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return { ok: false, error: 'Invalid website URL.' };
  }
}
