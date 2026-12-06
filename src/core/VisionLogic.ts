import type {
  DetectedObjectBox,
  VisionAnalysisMode,
  VisionAnalysisResponse,
  VisionConfidenceLevel,
  VisionDocumentAnalysisResponse,
  VisionDocumentKind,
  VisionDocumentSection,
  VisionDocumentTable,
  OcrExtractionResult,
} from '../shared/types';

export const MAX_VISION_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VISION_DOCUMENT_BYTES = 12 * 1024 * 1024; // 12 MB

export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const SUPPORTED_DOCUMENT_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.xlsx',
]);

export const BLOCKED_UNSAFE_DOCUMENT_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.sh',
  '.msi',
  '.dll',
  '.vbs',
  '.js',
  '.docm',
  '.xlsm',
]);

export interface FileValidationResult {
  ok: boolean;
  error?: string;
  normalizedMime?: string;
  documentKind?: VisionDocumentKind;
}

export function stripBase64DataUrlPrefix(raw: string): {
  mimeType: string | null;
  base64: string;
} {
  const trimmed = raw.trim();
  const match = /^data:([^;]+);base64,(.+)$/is.exec(trimmed);
  if (match) {
    return {
      mimeType: (match[1] ?? '').toLowerCase(),
      base64: (match[2] ?? '').replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: null,
    base64: trimmed.replace(/\s+/g, ''),
  };
}

export function estimateBase64ByteSize(base64: string): number {
  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned) return 0;
  let padding = 0;
  if (cleaned.endsWith('==')) padding = 2;
  else if (cleaned.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

export function hasMatchingImageMagicBytes(
  bytes: Uint8Array,
  mimeType: string,
): boolean {
  if (bytes.length < 4) return false;
  if (mimeType === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    );
  }
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/gif') {
    return (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    );
  }
  if (mimeType === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function decodeBase64PrefixBytes(base64: string, maxBytes = 16): Uint8Array {
  const sliceLen = Math.ceil((maxBytes * 4) / 3) + 4;
  const head = base64.slice(0, sliceLen);
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(head, 'base64');
    return new Uint8Array(buf.subarray(0, maxBytes));
  }
  const binary = atob(head);
  const out = new Uint8Array(Math.min(binary.length, maxBytes));
  for (let i = 0; i < out.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function validateVisionImageInput(params: {
  imageBase64OrDataUrl: string;
  mimeType?: string;
}): FileValidationResult {
  const parsed = stripBase64DataUrlPrefix(params.imageBase64OrDataUrl);
  const rawMime = (
    parsed.mimeType ||
    params.mimeType ||
    'image/jpeg'
  ).toLowerCase();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  if (!SUPPORTED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: `Unsupported image format "${normalizedMime}". Supported formats: PNG, JPEG, WebP, GIF.`,
    };
  }
  if (!parsed.base64 || parsed.base64.length < 8) {
    return {
      ok: false,
      error: 'Image payload is empty or invalid.',
    };
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(parsed.base64)) {
    return {
      ok: false,
      error: 'Image payload contains malformed base64 data.',
    };
  }
  const byteSize = estimateBase64ByteSize(parsed.base64);
  if (byteSize > MAX_VISION_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image exceeds the maximum allowed size of ${Math.round(MAX_VISION_IMAGE_BYTES / (1024 * 1024))} MB.`,
    };
  }
  try {
    const magic = decodeBase64PrefixBytes(parsed.base64, 16);
    if (!hasMatchingImageMagicBytes(magic, normalizedMime)) {
      return {
        ok: false,
        error: `Image binary header does not match declared type (${normalizedMime}).`,
      };
    }
  } catch {
    return {
      ok: false,
      error: 'Could not decode image data cleanly.',
    };
  }
  return { ok: true, normalizedMime };
}

export function getLowerExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx) : '';
}

export function detectDocumentKind(
  filename: string,
  mimeType?: string,
): VisionDocumentKind | null {
  const ext = getLowerExtension(filename);
  const mime = (mimeType ?? '').toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') return 'pdf';
  if (
    ext === '.docx' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    ext === '.xlsx' ||
    mime ===
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx';
  }
  if (ext === '.csv' || mime === 'text/csv') return 'csv';
  if (ext === '.md' || ext === '.markdown' || mime === 'text/markdown') {
    return 'markdown';
  }
  if (ext === '.txt' || ext === '.log' || ext === '.json' || mime === 'text/plain') {
    return 'txt';
  }
  return null;
}

export function validateVisionDocumentInput(params: {
  filename: string;
  mimeType?: string;
  byteSize: number;
}): FileValidationResult {
  const name = params.filename.trim();
  if (!name) {
    return { ok: false, error: 'Document filename is required.' };
  }
  const ext = getLowerExtension(name);
  if (BLOCKED_UNSAFE_DOCUMENT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `File type "${ext}" is blocked for security reasons. Use PDF, DOCX, TXT, Markdown, CSV, or XLSX.`,
    };
  }
  if (ext && !SUPPORTED_DOCUMENT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Unsupported document extension "${ext}". Supported formats: PDF, DOCX, TXT, MD, CSV, XLSX.`,
    };
  }
  if (params.byteSize <= 0) {
    return { ok: false, error: 'Uploaded document is empty.' };
  }
  if (params.byteSize > MAX_VISION_DOCUMENT_BYTES) {
    return {
      ok: false,
      error: `Document exceeds the maximum allowed size of ${Math.round(MAX_VISION_DOCUMENT_BYTES / (1024 * 1024))} MB.`,
    };
  }
  const kind = detectDocumentKind(name, params.mimeType);
  if (!kind) {
    return {
      ok: false,
      error:
        'Unsupported document format. Supported formats: PDF, DOCX, TXT, MD, CSV, XLSX.',
    };
  }
  return { ok: true, documentKind: kind };
}

export function parseCsvToTable(
  csvText: string,
  title = 'CSV Table',
  maxRows = 200,
): VisionDocumentTable {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i] ?? '';
    const next = normalized[i + 1] ?? '';

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
    if (rows.length >= maxRows + 1) {
      break;
    }
  }

  if (currentField !== '' || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell !== '')) {
      rows.push(currentRow);
    }
  }

  if (rows.length === 0) {
    return { title, headers: [], rows: [] };
  }

  const headers = rows[0] ?? [];
  const dataRows = rows.slice(1, maxRows + 1);
  return {
    title,
    headers,
    rows: dataRows,
  };
}

export function splitDocumentSections(text: string): VisionDocumentSection[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sections: VisionDocumentSection[] = [];
  let currentHeading = 'Document Overview';
  let currentStart = 1;
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').trim();
    if (!joined) return;
    sections.push({
      index: sections.length + 1,
      heading: currentHeading,
      contentPreview: joined.slice(0, 420),
      lineStart: currentStart,
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    const mdMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    const numMatch = /^(?:\d+\.)+\s+[A-Z\u0980-\u09FF].{2,80}$/.exec(trimmed);
    const capsMatch =
      trimmed.length >= 4 &&
      trimmed.length <= 64 &&
      /^[A-Z0-9\s:&/\-]+$/.test(trimmed) &&
      /[A-Z]{2,}/.test(trimmed);

    if (mdMatch || numMatch || capsMatch) {
      flush();
      currentHeading = (mdMatch?.[1] ?? trimmed).trim();
      currentStart = i + 1;
      buffer = [];
    } else {
      buffer.push(line);
      if (buffer.join('\n').length >= 1600) {
        flush();
        currentHeading = `${currentHeading} (cont.)`;
        currentStart = i + 2;
        buffer = [];
      }
    }
  }
  flush();

  if (sections.length === 0 && text.trim()) {
    sections.push({
      index: 1,
      heading: 'Full Content',
      contentPreview: text.trim().slice(0, 420),
      lineStart: 1,
    });
  }
  return sections;
}

export function searchDocumentSections(
  text: string,
  sections: VisionDocumentSection[],
  query: string,
  maxMatches = 4,
): Array<{ heading: string; excerpt: string }> {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];

  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const scored: Array<{ score: number; heading: string; excerpt: string }> = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i]!;
    const nextStart = sections[i + 1]?.lineStart ?? lines.length + 1;
    const chunkText = lines
      .slice(Math.max(0, sec.lineStart - 1), Math.max(sec.lineStart, nextStart - 1))
      .join('\n')
      .trim();
    const searchable = `${sec.heading}\n${chunkText}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (sec.heading.toLowerCase().includes(token)) score += 3;
      if (searchable.includes(token)) score += 1;
    }
    if (score > 0) {
      scored.push({
        score,
        heading: sec.heading,
        excerpt: (chunkText || sec.contentPreview).slice(0, 420),
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxMatches)
    .map(({ heading, excerpt }) => ({ heading, excerpt }));
}

export function normalizeBoundingBox(
  box: unknown,
): [number, number, number, number] | null {
  if (!Array.isArray(box) || box.length !== 4) return null;
  const nums = box.map((n) => Number(n));
  if (nums.some((n) => !Number.isFinite(n))) return null;

  const ymin = Math.max(0, Math.min(1000, Math.round(nums[0]!)));
  const xmin = Math.max(0, Math.min(1000, Math.round(nums[1]!)));
  const ymax = Math.max(0, Math.min(1000, Math.round(nums[2]!)));
  const xmax = Math.max(0, Math.min(1000, Math.round(nums[3]!)));

  if (ymax <= ymin || xmax <= xmin) return null;
  return [ymin, xmin, ymax, xmax];
}

export function computeConfidenceLevel(rawScore: unknown): {
  confidence: number;
  confidenceLevel: VisionConfidenceLevel;
} {
  let num = Number(rawScore);
  if (!Number.isFinite(num)) {
    return { confidence: 0.5, confidenceLevel: 'medium' };
  }
  if (num > 1 && num <= 100) {
    num = num / 100;
  }
  const clamped = Math.max(0.01, Math.min(0.99, Number(num.toFixed(2))));
  const confidenceLevel: VisionConfidenceLevel =
    clamped >= 0.78 ? 'high' : clamped >= 0.48 ? 'medium' : 'low';
  return { confidence: clamped, confidenceLevel };
}

export function aggregateObjectCounts(
  objects: DetectedObjectBox[],
): Array<{ label: string; count: number }> {
  const map = new Map<string, number>();
  for (const obj of objects) {
    const key = obj.label.trim().toLowerCase();
    if (!key) continue;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return Array.from(map.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function inferVisionAnalysisMode(prompt: string): VisionAnalysisMode {
  const lower = prompt.trim().toLowerCase();
  if (
    /\b(ocr|extract text|read text|transcribe|copy text|text from)\b|লেখা পড়ো|টেক্সট বের|লিখা/i.test(
      lower,
    )
  ) {
    return 'ocr';
  }
  if (
    /\b(detect|bounding box|count|how many|locate objects|find objects)\b|কয়টা|কতগুলো|অবজেক্ট/i.test(
      lower,
    )
  ) {
    return 'objects';
  }
  if (
    /\b(screenshot|screen|error|exception|stack trace|ui|button|menu|troubleshoot|fix the problem)\b|স্ক্রিন|এরর|সমস্যা/i.test(
      lower,
    )
  ) {
    return 'screenshot';
  }
  if (prompt.trim().endsWith('?') || /\b(what|where|why|how|who|which|is there)\b|কী|কোথায়|কেন/i.test(lower)) {
    return 'vqa';
  }
  return 'general';
}

export function formatVisionAnalysisExport(params: {
  vision?: VisionAnalysisResponse | null;
  ocr?: OcrExtractionResult | null;
  document?: VisionDocumentAnalysisResponse | null;
}): string {
  const parts: string[] = [];
  if (params.vision) {
    const v = params.vision;
    parts.push(`# ULTRON Visual Analysis: ${v.label}`);
    parts.push(`Mode: ${v.mode} · Source: ${v.source}`);
    if (v.question) parts.push(`Question: ${v.question}`);
    parts.push('', '## Summary', v.summary);
    if (v.answer && v.answer !== v.summary) {
      parts.push('', '## Answer', v.answer);
    }
    if (v.errorsDetected.length > 0) {
      parts.push('', '## Detected Errors', ...v.errorsDetected.map((e) => `- ${e}`));
    }
    if (v.troubleshootingSteps.length > 0) {
      parts.push('', '## Troubleshooting Steps', ...v.troubleshootingSteps.map((s, i) => `${i + 1}. ${s}`));
    }
    if (v.objects.length > 0) {
      parts.push(
        '',
        '## Detected Objects',
        ...v.objects.map(
          (o) =>
            `- ${o.label} (${Math.round(o.confidence * 100)}% ${o.confidenceLevel}) [${o.box2d.join(', ')}]`,
        ),
      );
    }
    if (v.uncertaintyNotes.length > 0) {
      parts.push('', '## Uncertainty Notes', ...v.uncertaintyNotes.map((u) => `- ${u}`));
    }
  }
  if (params.ocr) {
    const o = params.ocr;
    parts.push(`# ULTRON OCR Extraction: ${o.label}`);
    parts.push(`Engine: ${o.engineUsed} · Language: ${o.languageDetected}`);
    parts.push('', o.fullText || '(No text detected)');
  }
  if (params.document) {
    const d = params.document;
    parts.push(`# ULTRON Document Analysis: ${d.filename}`);
    parts.push(`Format: ${d.documentKind.toUpperCase()} · ${d.totalCharacters} characters`);
    if (d.question) parts.push(`Question: ${d.question}`);
    parts.push('', '## Summary', d.summary);
    if (d.answer) parts.push('', '## Answer', d.answer);
    if (d.keyInformation.length > 0) {
      parts.push('', '## Key Information', ...d.keyInformation.map((k) => `- ${k}`));
    }
  }
  return parts.join('\n').trim();
}
