import path from 'path';
import type { DevTerminalCommandValidation } from '../shared/types.ts';
export {
  analyzeErrorLogDeterministic,
  buildInitialDevWorkflow,
  explainTerminalCommandDeterministic,
  getDevStackTemplate,
  runStaticDevDiagnostics,
} from './DeveloperBrowserLogic.ts';

const SENSITIVE_DEV_SEGMENTS = [
  /^\.env(\.|$)/i,
  /^\.ssh$/i,
  /^\.git$/i,
  /^node_modules$/i,
  /^\.gnupg$/i,
  /^\.npmrc$/i,
  /^credentials(\.|$)/i,
  /^secrets?(\.|$)/i,
];

const BLOCKED_WRITE_TARGETS = new Set([
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
  '.env',
  '.env.local',
]);

export function isSensitiveDevPath(candidatePath: string): boolean {
  const normalized = candidatePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) return false;
  const lower = normalized.toLowerCase();
  if (lower.startsWith('data/') && lower.endsWith('.db')) {
    return true;
  }
  const segments = lower.split('/').filter(Boolean);
  return segments.some((seg) =>
    SENSITIVE_DEV_SEGMENTS.some((rx) => rx.test(seg)),
  );
}

export function isProtectedSystemWritePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return BLOCKED_WRITE_TARGETS.has(normalized) || isSensitiveDevPath(normalized);
}

export function resolveSafeDevPath(
  baseDir: string,
  relativePath: string,
): { ok: true; fullPath: string; relativePath: string } | { ok: false; reason: string } {
  const root = path.resolve(baseDir);
  const cleaned = relativePath.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned) {
    return { ok: true, fullPath: root, relativePath: '.' };
  }
  if (cleaned.includes('\0')) {
    return { ok: false, reason: 'Invalid null byte in file path.' };
  }

  const resolved = path.resolve(root, cleaned);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return {
      ok: false,
      reason: 'Access denied: file path escapes the authorized workspace root.',
    };
  }

  const rel = path.relative(root, resolved).replace(/\\/g, '/');
  if (isSensitiveDevPath(rel)) {
    return {
      ok: false,
      reason: 'Access denied: protected environment, git, or secret paths cannot be accessed.',
    };
  }

  return {
    ok: true,
    fullPath: resolved,
    relativePath: rel || '.',
  };
}

const SHELL_INJECTION_REGEX = /[;&|`$<>!{}()[\]\r\n]/;
const SAFE_ARG_TOKEN_REGEX = /^[A-Za-z0-9@._:/\\+-]{1,140}$/;

function tokenizeSimpleCommand(raw: string): string[] | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 260) return null;
  if (SHELL_INJECTION_REGEX.test(trimmed)) return null;
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (!SAFE_ARG_TOKEN_REGEX.test(part) || part.includes('..')) {
      return null;
    }
  }
  return parts;
}

export function validateDevTerminalCommand(
  rawCommand: string,
): DevTerminalCommandValidation {
  const normalized = rawCommand.trim().replace(/\s+/g, ' ');
  const tokens = tokenizeSimpleCommand(normalized);

  if (!tokens) {
    return {
      allowed: false,
      requiresConfirmation: false,
      category: 'blocked',
      reason:
        'Blocked: command contains unsafe shell metacharacters (;, &&, |, >, $, backticks) or invalid characters.',
      normalizedCommand: normalized,
      executable: '',
      args: [],
      explanation: 'Shell chaining, piping, and traversal tokens are prohibited for security.',
    };
  }

  const lower = normalized.toLowerCase();
  const cmd0 = (tokens[0] ?? '').toLowerCase();

  if (lower === 'npm run lint') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'validation',
      normalizedCommand: 'npm run lint',
      executable: 'npm',
      args: ['run', 'lint'],
      explanation: 'Runs `tsc --noEmit` to validate TypeScript types cleanly.',
    };
  }

  if (lower === 'npx tsc --noemit' || lower === 'tsc --noemit') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'validation',
      normalizedCommand: 'npx tsc --noEmit',
      executable: 'npx',
      args: ['tsc', '--noEmit'],
      explanation: 'Typechecks the TypeScript project cleanly.',
    };
  }

  if (lower === 'node -v' || lower === 'node --version') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'validation',
      normalizedCommand: 'node --version',
      executable: 'node',
      args: ['--version'],
      explanation: 'Displays the active Node.js runtime version.',
    };
  }

  if (lower === 'npm -v' || lower === 'npm --version') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'validation',
      normalizedCommand: 'npm --version',
      executable: 'npm',
      args: ['--version'],
      explanation: 'Displays the active npm CLI version.',
    };
  }

  if (lower === 'python --version' || lower === 'python3 --version') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'python_check',
      normalizedCommand: normalized,
      executable: cmd0,
      args: ['--version'],
      explanation: 'Displays the installed Python runtime version.',
    };
  }

  if (lower === 'git status' || lower === 'git status -s') {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'git_readonly',
      normalizedCommand: normalized,
      executable: 'git',
      args: tokens.slice(1),
      explanation: 'Read-only check of modified workspace files.',
    };
  }

  if (
    (cmd0 === 'python' || cmd0 === 'python3') &&
    tokens[1] === '-m' &&
    tokens[2] === 'py_compile' &&
    tokens.length === 4 &&
    /\.py$/i.test(tokens[3] ?? '')
  ) {
    return {
      allowed: true,
      requiresConfirmation: false,
      category: 'python_check',
      normalizedCommand: normalized,
      executable: cmd0,
      args: ['-m', 'py_compile', tokens[3]!],
      explanation: `Syntax-checks Python file "${tokens[3]}" without executing top-level logic.`,
    };
  }

  if (lower === 'npm run build') {
    return {
      allowed: true,
      requiresConfirmation: true,
      category: 'build',
      normalizedCommand: 'npm run build',
      executable: 'npm',
      args: ['run', 'build'],
      explanation: 'Builds the Vite production bundle into dist/. Requires confirmation.',
    };
  }

  if (
    lower === 'npx tsx --test src/core/core.test.ts' ||
    lower === 'npx --yes tsx --test src/core/core.test.ts' ||
    lower === 'npm test'
  ) {
    return {
      allowed: true,
      requiresConfirmation: true,
      category: 'test',
      normalizedCommand: normalized,
      executable: cmd0,
      args: tokens.slice(1),
      explanation: 'Executes project unit test suite. Requires user confirmation.',
    };
  }

  if (
    cmd0 === 'npm' &&
    (tokens[1] === 'install' || tokens[1] === 'i') &&
    tokens.length >= 3 &&
    tokens.length <= 6 &&
    tokens.slice(2).every((pkg) => /^(@[a-z0-9-]+\/)?[a-z0-9._-]+(@[a-z0-9._-]+)?$/i.test(pkg))
  ) {
    return {
      allowed: true,
      requiresConfirmation: true,
      category: 'install',
      normalizedCommand: normalized,
      executable: 'npm',
      args: ['install', ...tokens.slice(2)],
      explanation: `Installs npm package(s): ${tokens.slice(2).join(', ')}. Requires explicit permission.`,
    };
  }

  return {
    allowed: false,
    requiresConfirmation: false,
    category: 'blocked',
    reason:
      `Command "${normalized}" is not in the ULTRON safe developer allowlist. Supported commands: "npm run lint", "npx tsc --noEmit", "npm run build", "npx tsx --test src/core/core.test.ts", "npm install <package>", "python3 -m py_compile <file.py>", "git status", "node --version".`,
    normalizedCommand: normalized,
    executable: '',
    args: [],
    explanation: 'Unlisted or potentially destructive commands cannot run automatically.',
  };
}
