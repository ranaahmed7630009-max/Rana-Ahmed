import type {
  CodeDiagnostic,
  DevErrorAnalysisResult,
  DevStackTemplateId,
  DevWorkflowStep,
  ProjectFile,
} from '../shared/types.ts';

export function explainTerminalCommandDeterministic(rawCommand: string): {
  command: string;
  shellTypes: string[];
  summary: string;
  breakdown: string[];
  safetyNote: string;
} {
  const cmd = rawCommand.trim();
  const lower = cmd.toLowerCase();

  if (lower.startsWith('npm install') || lower.startsWith('npm i ')) {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell', 'Bash'],
      summary: 'Installs Node.js packages listed or specified and updates node_modules/package.json.',
      breakdown: [
        '`npm` invokes the Node Package Manager.',
        '`install` (or `i`) downloads specified libraries from the npm registry.',
        'Verify package names carefully before approving installation.',
      ],
      safetyNote: 'Modifies project dependencies; requires explicit confirmation before running.',
    };
  }
  if (lower === 'npm run lint' || lower.includes('tsc --noemit')) {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell', 'Bash'],
      summary: 'Runs the TypeScript compiler in check-only mode without emitting JS files.',
      breakdown: [
        '`tsc` invokes the TypeScript compiler.',
        '`--noEmit` verifies types, imports, and syntax across the whole project safely without modifying files.',
      ],
      safetyNote: 'Read-only static validation check; safe to execute.',
    };
  }
  if (lower === 'npm run build' || lower.includes('vite build')) {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell', 'Bash'],
      summary: 'Bundles the frontend React/TypeScript application for production using Vite.',
      breakdown: [
        '`vite build` compiles TypeScript/JSX and optimizes CSS/assets into `dist/`.',
      ],
      safetyNote: 'Writes build output to dist/; asks user confirmation before running.',
    };
  }
  if (lower.includes('tsx --test') || lower === 'npm test') {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell', 'Bash'],
      summary: 'Executes Node.js unit tests cleanly with TypeScript support via tsx.',
      breakdown: [
        '`tsx --test` executes `node:test` suites on `.ts` files and reports actual pass/fail counts.',
      ],
      safetyNote: 'Runs test code; requires confirmation before executing project tests.',
    };
  }
  if (lower.includes('py_compile')) {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell', 'Bash'],
      summary: 'Checks a Python file for syntax errors without running its top-level side effects.',
      breakdown: [
        '`python -m py_compile <file>` parses and compiles bytecode to detect syntax errors.',
      ],
      safetyNote: 'Safe syntax validation step for Python files.',
    };
  }
  if (lower.includes('electron-builder')) {
    return {
      command: cmd,
      shellTypes: ['CMD', 'PowerShell'],
      summary: 'Packages an Electron desktop application into a Windows `.exe` installer or unpacked binary.',
      breakdown: [
        '`electron-builder` reads `package.json` build config (`win.target: nsis`) and bundles Electron + `dist/` into an executable.',
      ],
      safetyNote: 'Requires Windows/macOS packaging dependencies and explicit confirmation.',
    };
  }
  if (lower.startsWith('get-') || lower.startsWith('set-')) {
    return {
      command: cmd,
      shellTypes: ['PowerShell'],
      summary: 'Windows PowerShell cmdlet following Verb-Noun syntax.',
      breakdown: [
        '`Get-*` cmdlets inspect state cleanly; `Set-*` / `Remove-*` cmdlets mutate state and require caution.',
      ],
      safetyNote: 'Only validated allowlisted commands may run inside ULTRON Developer Mode.',
    };
  }

  return {
    command: cmd,
    shellTypes: ['CMD', 'PowerShell', 'Bash'],
    summary: `Terminal command breakdown for: ${cmd}`,
    breakdown: [
      `Executable / prefix: \`${cmd.split(/\s+/)[0] || cmd}\``,
      'Check flags and target paths before running any command that writes files or installs dependencies.',
    ],
    safetyNote: 'Arbitrary shell execution is blocked; only allowlisted dev/validation commands run with authorization.',
  };
}

export function analyzeErrorLogDeterministic(logText: string): DevErrorAnalysisResult {
  const raw = logText.trim();
  if (!raw) {
    return {
      errorType: 'No Error Provided',
      rootCause: 'No terminal error output, compiler message, or stack trace was provided.',
      missingDependencies: [],
      affectedFiles: [],
      stepByStepFixes: ['Paste a terminal error, compiler output, or stack trace to diagnose.'],
      usedAi: false,
    };
  }

  const missingDependencies: string[] = [];
  const affectedFiles: Array<{ path: string; line?: number; reason: string }> = [];
  const fixes: string[] = [];
  let errorType = 'Runtime / Build Issue';
  let rootCause = 'Detected an error in the provided terminal or compiler output.';
  let suggestedCommand: string | undefined;

  const moduleNotFoundMatches = [
    ...raw.matchAll(/Cannot find module ['"]([^'"]+)['"]/gi),
    ...raw.matchAll(/Failed to resolve import ['"]([^'"]+)['"]/gi),
    ...raw.matchAll(/No module named ['"]([^'"]+)['"]/gi),
  ];
  for (const m of moduleNotFoundMatches) {
    const mod = (m[1] ?? '').trim();
    if (mod && !missingDependencies.includes(mod)) {
      missingDependencies.push(mod);
    }
  }

  const tsMatches = [
    ...raw.matchAll(/([A-Za-z0-9_./\\-]+\.[tj]sx?)\((\d+),\d+\):\s*error\s+(TS\d+):\s*(.+)/gi),
    ...raw.matchAll(/([A-Za-z0-9_./\\-]+\.[tj]sx?):(\d+):\d+\s*-\s*error\s+(TS\d+):\s*(.+)/gi),
  ];
  for (const m of tsMatches) {
    affectedFiles.push({
      path: m[1]!,
      line: Number(m[2]),
      reason: `${m[3]}: ${(m[4] ?? '').trim()}`,
    });
  }

  const pyMatches = [...raw.matchAll(/File "([^"]+\.py)", line (\d+)/gi)];
  for (const m of pyMatches) {
    affectedFiles.push({
      path: m[1]!,
      line: Number(m[2]),
      reason: 'Python traceback frame',
    });
  }

  if (tsMatches.length > 0 || /\bTS\d{4}\b/.test(raw)) {
    errorType = 'TypeScript Compiler Error';
    rootCause =
      affectedFiles[0]?.reason ||
      'Type mismatch, missing symbol, or invalid TypeScript import detected.';
    fixes.push('Check the symbol/type definition and imports at the reported line numbers.');
    fixes.push('Run `npm run lint` after editing to verify zero remaining type errors.');
    suggestedCommand = 'npm run lint';
  } else if (/ModuleNotFoundError|No module named/i.test(raw)) {
    errorType = 'Missing Python Dependency';
    const pkg = missingDependencies[0] || '<package>';
    rootCause = `Python cannot import module "${pkg}" in the active environment.`;
    fixes.push(`Install the missing package cleanly: \`pip install ${pkg}\` (after verifying package name).`);
    fixes.push('Ensure your active virtual environment matches the terminal running the script.');
  } else if (/Cannot find module|Failed to resolve import|ERR_MODULE_NOT_FOUND/i.test(raw)) {
    errorType = 'Missing Dependency or Broken Import Path';
    const dep = missingDependencies[0] || '';
    rootCause = dep
      ? `The bundler/runtime cannot resolve "${dep}". Either the package is not installed or a relative path is misspelled.`
      : 'Unresolved module import detected.';
    if (dep && !dep.startsWith('.')) {
      fixes.push(`Install the dependency: \`npm install ${dep}\`.`);
      suggestedCommand = `npm install ${dep}`;
    } else {
      fixes.push('Verify the relative file path, extension, and casing match the file on disk.');
    }
  } else if (/SyntaxError|IndentationError|Unexpected token/i.test(raw)) {
    errorType = 'Syntax / Indentation Error';
    rootCause = 'Invalid syntax, unclosed bracket/quote, or inconsistent indentation broke parsing.';
    fixes.push('Inspect the reported line and the preceding line for missing colons, brackets, or quotes.');
  } else if (/ERESOLVE|peer dependency|conflict/i.test(raw)) {
    errorType = 'Dependency Version Conflict';
    rootCause = 'Two packages require incompatible peer dependency versions.';
    fixes.push('Check `package.json` version ranges for the conflicting packages and align compatible major versions.');
  } else if (/EADDRINUSE|port \d+ already in use/i.test(raw)) {
    errorType = 'Port Conflict (EADDRINUSE)';
    rootCause = 'Another running process is already bound to the target network port.';
    fixes.push('Stop the duplicate server process or launch on a free PORT.');
  } else {
    fixes.push('Inspect the first error message in the trace (ignore cascading errors below it).');
    fixes.push('Use AI Error Diagnosis to generate a targeted code fix.');
  }

  return {
    errorType,
    rootCause,
    missingDependencies,
    affectedFiles,
    stepByStepFixes: fixes,
    suggestedCommand,
    usedAi: false,
  };
}

export function runStaticDevDiagnostics(files: ProjectFile[]): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];

  for (const file of files) {
    if (!file.content.trim()) {
      diagnostics.push({
        id: `empty-${file.path}`,
        severity: 'warning',
        filePath: file.path,
        message: 'File is currently empty.',
        suggestion: 'Write code or ask ULTRON AI Chat to populate this file.',
      });
      continue;
    }

    const lang = file.language.toLowerCase();
    if (lang === 'python' || file.path.toLowerCase().endsWith('.py')) {
      const lines = file.content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const trimmed = (lines[i] ?? '').trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        if (
          /^(def\s+[a-zA-Z_][a-zA-Z0-9_]*\s*\([^)]*\)|class\s+[a-zA-Z_][a-zA-Z0-9_]*(?:\([^)]*\))?)\s*$/.test(
            trimmed,
          )
        ) {
          diagnostics.push({
            id: `py-colon-${file.path}-${i + 1}`,
            severity: 'error',
            filePath: file.path,
            line: i + 1,
            message: 'Missing trailing ":" on Python function or class definition.',
            suggestion: `Add ":" at the end of line ${i + 1}.`,
          });
        }
        if (/^except\s*:\s*$/.test(trimmed)) {
          diagnostics.push({
            id: `py-bare-except-${file.path}-${i + 1}`,
            severity: 'warning',
            filePath: file.path,
            line: i + 1,
            message: 'Bare "except:" catches system exits and keyboard interrupts.',
            suggestion: 'Catch a specific exception type like `except Exception as err:`.',
          });
        }
      }
    }

    if (lang === 'json' || file.path.toLowerCase().endsWith('.json')) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        diagnostics.push({
          id: `json-${file.path}`,
          severity: 'error',
          filePath: file.path,
          message: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
        });
      }
    }
  }

  return diagnostics;
}

export function buildInitialDevWorkflow(params: {
  prompt: string;
  activeStep?: number;
  tested?: boolean;
  hasError?: boolean;
}): DevWorkflowStep[] {
  const stepNum = params.activeStep ?? 9;
  const tested = Boolean(params.tested);
  const steps: Array<{ step: number; title: string; detail: string }> = [
    { step: 1, title: 'Understand request', detail: params.prompt.slice(0, 72) || 'Analyze engineering goal' },
    { step: 2, title: 'Inspect structure', detail: 'Review workspace & disk project tree' },
    { step: 3, title: 'Identify files', detail: 'Map target source & config files' },
    { step: 4, title: 'Create plan', detail: 'Design safe changes preserving existing features' },
    { step: 5, title: 'Generate / edit code', detail: 'Produce modular TypeScript, React, Python, or Web code' },
    { step: 6, title: 'Validate changes', detail: 'Run static syntax & type checks' },
    {
      step: 7,
      title: 'Run tests',
      detail: tested ? 'Executed real test suite' : 'Pending explicit test run (not claimed tested)',
    },
    { step: 8, title: 'Analyze & fix errors', detail: 'Resolve compiler or runtime issues' },
    { step: 9, title: 'Report completed work', detail: 'Summarize verified results honestly' },
  ];

  return steps.map((item) => {
    if (params.hasError && item.step === stepNum) {
      return { ...item, status: 'failed' };
    }
    if (item.step < stepNum) {
      return {
        ...item,
        status: item.step === 7 && !tested ? 'pending' : 'done',
      };
    }
    if (item.step === stepNum) {
      return {
        ...item,
        status: item.step === 9 ? 'done' : 'active',
      };
    }
    return { ...item, status: 'pending' };
  });
}

export function getDevStackTemplate(
  templateId: DevStackTemplateId,
  projectName = 'ultron-app',
): {
  summary: string;
  setupInstructions: string[];
  files: ProjectFile[];
} {
  const safeName =
    projectName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'ultron-app';

  switch (templateId) {
    case 'python_app':
      return {
        summary: `Python Automation & API Starter (${safeName})`,
        setupInstructions: [
          'Validate syntax cleanly with `python3 -m py_compile main.py` or `python -m py_compile main.py`.',
          'Run `python main.py` locally to execute the CLI workflow or install Flask/FastAPI for HTTP serving.',
        ],
        files: [
          {
            path: 'main.py',
            language: 'python',
            content: `from dataclasses import dataclass
from datetime import datetime, timezone
import json


@dataclass
class TaskItem:
    title: str
    priority: str
    created_at: str


def build_summary(tasks: list[TaskItem]) -> str:
    payload = [
        {"title": t.title, "priority": t.priority, "created_at": t.created_at}
        for t in tasks
    ]
    return json.dumps({"count": len(payload), "tasks": payload}, indent=2)


if __name__ == "__main__":
    sample = [
        TaskItem("Initialize ULTRON Python module", "high", datetime.now(timezone.utc).isoformat()),
    ]
    print(build_summary(sample))
`,
          },
          {
            path: 'requirements.txt',
            language: 'plaintext',
            content: `# Add Python packages only as needed\nfastapi>=0.115.0\nuvicorn>=0.32.0\n`,
          },
          {
            path: 'README.md',
            language: 'markdown',
            content: `# ${safeName}\n\nPython application generated via ULTRON Developer Mode.\n\n## Validate Syntax\n\`\`\`bash\npython3 -m py_compile main.py\n\`\`\`\n`,
          },
        ],
      };

    case 'react_ts':
      return {
        summary: `React + TypeScript + Vite Starter (${safeName})`,
        setupInstructions: [
          'Run `npm install` then `npm run dev` to launch the Vite development server.',
          'Run `npm run lint` to verify TypeScript interfaces cleanly.',
        ],
        files: [
          {
            path: 'src/types.ts',
            language: 'typescript',
            content: `export interface FeatureCard {
  id: string;
  title: string;
  description: string;
  status: 'ready' | 'building' | 'verified';
}
`,
          },
          {
            path: 'src/App.tsx',
            language: 'tsx',
            content: `import { useState } from 'react';
import type { FeatureCard } from './types';

const INITIAL_ITEMS: FeatureCard[] = [
  { id: '1', title: 'Modular State', description: 'Strongly typed hooks and components.', status: 'ready' },
];

export default function App() {
  const [items, setItems] = useState<FeatureCard[]>(INITIAL_ITEMS);
  const [title, setTitle] = useState('');

  const addItem = () => {
    const clean = title.trim();
    if (!clean) return;
    setItems((prev) => [
      ...prev,
      { id: String(Date.now()), title: clean, description: 'Added via React workspace.', status: 'ready' },
    ]);
    setTitle('');
  };

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <h1 className="text-xl font-semibold">${safeName}</h1>
      <div className="mt-4 flex gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New task..."
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
        />
        <button type="button" onClick={addItem} className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-medium">
          Add
        </button>
      </div>
      <ul className="mt-4 space-y-2">
        {items.map((item) => (
          <li key={item.id} className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm">
            {item.title}
          </li>
        ))}
      </ul>
    </main>
  );
}
`,
          },
          {
            path: 'package.json',
            language: 'json',
            content: JSON.stringify(
              {
                name: safeName,
                private: true,
                version: '0.1.0',
                type: 'module',
                scripts: { dev: 'vite', build: 'vite build', lint: 'tsc --noEmit' },
                dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
                devDependencies: { typescript: '^5.7.0', vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.0' },
              },
              null,
              2,
            ),
          },
          {
            path: 'README.md',
            language: 'markdown',
            content: `# ${safeName}\n\nReact + TypeScript + Vite project template.\n`,
          },
        ],
      };

    case 'node_api':
      return {
        summary: `Node.js Express REST API (${safeName})`,
        setupInstructions: [
          'Run `npm install express` then `node server.js` to start the API on port 3001.',
        ],
        files: [
          {
            path: 'server.js',
            language: 'javascript',
            content: `import express from 'express';

const app = express();
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: '${safeName}' });
});

const port = Number(process.env.PORT || 3001);
app.listen(port, () => {
  console.log(\`API running on http://localhost:\${port}\`);
});
`,
          },
          {
            path: 'package.json',
            language: 'json',
            content: JSON.stringify(
              {
                name: safeName,
                version: '0.1.0',
                type: 'module',
                scripts: { start: 'node server.js' },
                dependencies: { express: '^4.21.2' },
              },
              null,
              2,
            ),
          },
          {
            path: 'README.md',
            language: 'markdown',
            content: `# ${safeName}\n\nNode.js Express backend service.\n`,
          },
        ],
      };

    case 'electron_win':
      return {
        summary: `Electron Desktop & Windows EXE Packager (${safeName})`,
        setupInstructions: [
          'Install dependencies: `npm install --save-dev electron electron-builder`.',
          'Run `npm run dist:win` on Windows to generate the NSIS `.exe` installer.',
        ],
        files: [
          {
            path: 'electron/main.js',
            language: 'javascript',
            content: `import { app, BrowserWindow } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    backgroundColor: '#05070c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'index.html'));
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
`,
          },
          {
            path: 'electron/preload.js',
            language: 'javascript',
            content: `import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('desktopInfo', {
  platform: process.platform,
});
`,
          },
          {
            path: 'index.html',
            language: 'html',
            content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${safeName} Desktop</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #05070c; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; }
    .panel { padding: 32px; border-radius: 16px; border: 1px solid rgba(56,189,248,0.28); background: #0b1120; text-align: center; }
  </style>
</head>
<body>
  <div class="panel">
    <h1>${safeName}</h1>
    <p>Secure Electron desktop shell with contextIsolation & NSIS Windows EXE target.</p>
  </div>
</body>
</html>`,
          },
          {
            path: 'package.json',
            language: 'json',
            content: JSON.stringify(
              {
                name: safeName,
                version: '1.0.0',
                main: 'electron/main.js',
                scripts: {
                  start: 'electron .',
                  'dist:win': 'electron-builder --win nsis',
                },
                build: {
                  appId: `com.ultron.${safeName}`,
                  productName: safeName,
                  win: { target: 'nsis' },
                },
                devDependencies: {
                  electron: '^33.0.0',
                  'electron-builder': '^25.0.0',
                },
              },
              null,
              2,
            ),
          },
          {
            path: 'README.md',
            language: 'markdown',
            content: `# ${safeName}\n\nElectron desktop app configured for Windows \`.exe\` packaging via \`electron-builder\`.\n`,
          },
        ],
      };

    case 'html_web':
    default:
      return {
        summary: `Modern Responsive HTML / CSS / JS App (${safeName})`,
        setupInstructions: ['Preview renders live inside the Preview panel.'],
        files: [
          {
            path: 'index.html',
            language: 'html',
            content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="shell">
    <h1>${safeName}</h1>
    <p id="status">Interactive web component ready.</p>
    <button id="pingBtn" type="button">Run Action</button>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
          },
          {
            path: 'styles.css',
            language: 'css',
            content: `body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #050811; color: #f1f5f9; font-family: system-ui, sans-serif; }
.shell { max-width: 440px; padding: 28px; border-radius: 18px; border: 1px solid rgba(56,189,248,0.28); background: #0b1120; text-align: center; }
button { margin-top: 12px; padding: 10px 18px; border-radius: 10px; border: 1px solid rgba(34,211,238,0.5); background: rgba(14,165,233,0.2); color: #fff; cursor: pointer; }`,
          },
          {
            path: 'app.js',
            language: 'javascript',
            content: `const btn = document.getElementById('pingBtn');
const statusEl = document.getElementById('status');
let clicks = 0;
if (btn && statusEl) {
  btn.addEventListener('click', () => {
    clicks += 1;
    statusEl.textContent = \`Executed \${clicks} time\${clicks === 1 ? '' : 's'}.\`;
  });
}`,
          },
        ],
      };
  }
}
