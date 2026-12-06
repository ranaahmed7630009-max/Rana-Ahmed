import type {
  GeneratedImageResult,
  ImageAspectRatio,
  ImageGenerationRequest,
  ImageProviderId,
  ImageProviderStatus,
  ImageQualityTier,
  ImageStudioMode,
  ImageStylePreset,
} from '../shared/types.ts';

export const IMAGE_STYLE_LABELS: Record<ImageStylePreset, string> = {
  natural: 'Natural',
  realistic: 'Realistic',
  cinematic: 'Cinematic',
  anime: 'Anime',
  '3d': '3D Render',
  fantasy: 'Fantasy',
  artistic: 'Artistic',
  cartoon: 'Cartoon',
};

export const IMAGE_ASPECT_RATIOS: ImageAspectRatio[] = [
  '1:1',
  '3:4',
  '4:3',
  '9:16',
  '16:9',
];

export const IMAGE_QUALITY_LABELS: Record<ImageQualityTier, string> = {
  standard: 'Standard 1K',
  '2k': 'High 2K',
  '4k': 'Ultra 4K',
};

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const FILLER_PREFIXES = [
  /^(please\s+)?(can you\s+|could you\s+|ultron[,:\s]+)?(generate|create|make|draw|render|design)\s+(me\s+)?(an?\s+)?(high[- ]quality\s+)?(image|picture|photo|artwork|illustration)\s+(of|showing|with)\s+/i,
  /^(দয়া করে\s+)?(আমাকে\s+)?(একটা|একটি)\s+(সুন্দর\s+)?/i,
];

const BENGALI_VISUAL_HINTS: Array<[RegExp, string]> = [
  [/ছবি বানাও|ছবি তৈরি করো|ছবি আঁকো|আঁকো/gi, ''],
  [/ব্যাকগ্রাউন্ড পরিবর্তন করো|ব্যাকগ্রাউন্ড বদলাও|ব্যাকগ্রাউন্ড চেঞ্জ করো/gi, 'replace background:'],
  [/অ্যানিমে স্টাইলে|অ্যানিমে স্টাইল/gi, 'anime cel-shaded'],
  [/বাস্তবসম্মত|রিয়ালিস্টিক/gi, 'photorealistic'],
  [/সিনেম্যাটিক/gi, 'cinematic film lighting'],
  [/ফ্যান্টাসি/gi, 'epic fantasy art'],
  [/ত্রিমাত্রিক|থ্রিডি/gi, '3D CGI render'],
  [/উন্নত করো|ক্লিয়ার করো|এইচডি করো/gi, 'enhance sharpness, lighting, clarity'],
  [/পোশাকের রঙ|জামার রঙ/gi, 'clothing color'],
];

export function normalizeImageStyle(raw: unknown): ImageStylePreset {
  if (typeof raw !== 'string') return 'natural';
  const val = raw.trim().toLowerCase();
  if (
    val === 'realistic' ||
    val === 'photo' ||
    val === 'photorealistic' ||
    val === 'বাস্তবসম্মত'
  ) {
    return 'realistic';
  }
  if (val === 'cinematic' || val === 'film' || val === 'movie' || val === 'সিনেম্যাটিক') {
    return 'cinematic';
  }
  if (val === 'anime' || val === 'manga' || val === 'অ্যানিমে') return 'anime';
  if (val === '3d' || val === '3d render' || val === 'pixar' || val === 'থ্রিডি') {
    return '3d';
  }
  if (val === 'fantasy' || val === 'mythical' || val === 'ফ্যান্টাসি') {
    return 'fantasy';
  }
  if (val === 'cartoon' || val === 'comic') return 'cartoon';
  if (
    val === 'artistic' ||
    val === 'painting' ||
    val === 'illustration' ||
    val === 'শৈল্পিক'
  ) {
    return 'artistic';
  }
  return 'natural';
}

export function normalizeAspectRatio(raw: unknown): ImageAspectRatio {
  if (
    raw === '1:1' ||
    raw === '3:4' ||
    raw === '4:3' ||
    raw === '9:16' ||
    raw === '16:9'
  ) {
    return raw;
  }
  return '1:1';
}

export function normalizeQualityTier(raw: unknown): ImageQualityTier {
  if (raw === '4k' || raw === '4K' || raw === 'ultra') return '4k';
  if (raw === '2k' || raw === '2K' || raw === 'high') return '2k';
  return 'standard';
}

export function normalizeImageProvider(raw: unknown): ImageProviderId {
  if (
    raw === 'gemini' ||
    raw === 'openai' ||
    raw === 'stability' ||
    raw === 'huggingface'
  ) {
    return raw;
  }
  return 'auto';
}

export function estimateRoughTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

export function optimizeImagePrompt(rawPrompt: string): {
  optimized: string;
  savedTokens: number;
} {
  let text = rawPrompt.trim().replace(/\s+/g, ' ');
  const beforeTokens = estimateRoughTokens(text);

  for (const pattern of FILLER_PREFIXES) {
    text = text.replace(pattern, '');
  }

  for (const [pattern, replacement] of BENGALI_VISUAL_HINTS) {
    text = text.replace(pattern, replacement);
  }

  text = text
    .replace(/\b(very|really|extremely|ultra|super)\s+(very|really|extremely|ultra|super)\b/gi, '$1')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\s]+|[,.\s]+$/g, '')
    .trim();

  if (!text) {
    text = rawPrompt.trim().replace(/\s+/g, ' ');
  }

  const afterTokens = estimateRoughTokens(text);
  return {
    optimized: text,
    savedTokens: Math.max(0, beforeTokens - afterTokens),
  };
}

export function buildStyledImagePrompt(params: {
  mode: ImageStudioMode;
  prompt: string;
  style: ImageStylePreset;
  quality?: ImageQualityTier;
  preserveIdentity?: boolean;
}): { compiledPrompt: string; optimizedPrompt: string; savedTokens: number } {
  const { optimized, savedTokens } = optimizeImagePrompt(params.prompt);

  const compactStyleTags: Record<ImageStylePreset, string> = {
    natural: '',
    realistic: 'photorealistic, natural lighting, sharp lens detail',
    cinematic: 'cinematic film still, dramatic lighting, shallow DOF, rich grade',
    anime: 'anime illustration, crisp linework, vibrant cel shading',
    '3d': '3D CGI render, volumetric studio light, PBR materials',
    fantasy: 'epic fantasy art, atmospheric glow, intricate worldbuilding',
    artistic: 'expressive painterly artwork, rich texture and composition',
    cartoon: 'stylized cartoon, bold clean outlines, vivid colors',
  };

  const segments: string[] = [];

  if (params.mode === 'edit') {
    segments.push(`Edit reference: ${optimized}`);
    if (params.preserveIdentity !== false) {
      segments.push('preserve subject identity and facial likeness');
    }
  } else if (params.mode === 'enhance') {
    segments.push(
      `Enhance reference clarity, lighting, sharpness, and color balance: ${optimized || 'natural high-definition restoration'}`,
    );
    if (params.preserveIdentity !== false) {
      segments.push('preserve original subject and composition');
    }
  } else if (params.mode === 'variation') {
    segments.push(
      `Create fresh visual variation with distinct lighting/framing while keeping core subject: ${optimized}`,
    );
  } else {
    segments.push(optimized);
  }

  const styleTag = compactStyleTags[params.style];
  if (styleTag && !optimized.toLowerCase().includes(params.style)) {
    segments.push(styleTag);
  }

  if (params.quality === '4k') {
    segments.push('ultra-crisp 4K fine detail');
  }

  return {
    compiledPrompt: segments.join(', '),
    optimizedPrompt: optimized,
    savedTokens,
  };
}

export function parseDataUrlParts(
  dataUrl: string,
): { mimeType: string; base64Data: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    dataUrl.trim(),
  );
  if (!match) return null;
  const mimeType = match[1]!.toLowerCase();
  const base64Data = match[2] ?? '';
  if (!ALLOWED_IMAGE_MIMES.has(mimeType) || base64Data.length === 0) {
    return null;
  }
  return { mimeType, base64Data };
}

export function inferImageDownloadFilename(
  prompt: string,
  mimeType: string,
): string {
  const slug =
    prompt
      .toLowerCase()
      .replace(/[^a-z0-9\u0980-\u09FF]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'ultron-image';
  const ext =
    mimeType === 'image/jpeg'
      ? 'jpg'
      : mimeType === 'image/webp'
        ? 'webp'
        : 'png';
  return `${slug}.${ext}`;
}

export interface ImageEngineState {
  mode: ImageStudioMode;
  prompt: string;
  style: ImageStylePreset;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  provider: ImageProviderId;
  preserveIdentity: boolean;
  referenceImageDataUrl: string | null;
  referenceImageLabel: string | null;
  currentResult: GeneratedImageResult | null;
  history: GeneratedImageResult[];
  providers: ImageProviderStatus[];
  isGenerating: boolean;
  progressLabel: string | null;
  error: string | null;
}

export type ImageEngineListener = (state: ImageEngineState) => void;

export class ImageEngine {
  private state: ImageEngineState = {
    mode: 'generate',
    prompt: '',
    style: 'cinematic',
    aspectRatio: '1:1',
    quality: 'standard',
    provider: 'auto',
    preserveIdentity: true,
    referenceImageDataUrl: null,
    referenceImageLabel: null,
    currentResult: null,
    history: [],
    providers: [],
    isGenerating: false,
    progressLabel: null,
    error: null,
  };

  private listeners = new Set<ImageEngineListener>();

  public getState(): ImageEngineState {
    return {
      ...this.state,
      history: [...this.state.history],
      providers: [...this.state.providers],
    };
  }

  public subscribe(listener: ImageEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setMode(mode: ImageStudioMode): void {
    if (this.state.mode === mode) return;
    this.state = { ...this.state, mode, error: null };
    this.emit();
  }

  public setPrompt(prompt: string): void {
    this.state = { ...this.state, prompt };
    this.emit();
  }

  public setStyle(style: ImageStylePreset): void {
    this.state = { ...this.state, style };
    this.emit();
  }

  public setAspectRatio(aspectRatio: ImageAspectRatio): void {
    this.state = { ...this.state, aspectRatio };
    this.emit();
  }

  public setQuality(quality: ImageQualityTier): void {
    this.state = { ...this.state, quality };
    this.emit();
  }

  public setProvider(provider: ImageProviderId): void {
    this.state = { ...this.state, provider };
    this.emit();
  }

  public setPreserveIdentity(preserveIdentity: boolean): void {
    this.state = { ...this.state, preserveIdentity };
    this.emit();
  }

  public setReferenceFromDataUrl(dataUrl: string, label = 'Reference photo'): void {
    if (!parseDataUrlParts(dataUrl)) {
      this.state = {
        ...this.state,
        error: 'Reference image must be a valid PNG, JPEG, or WebP image.',
      };
      this.emit();
      return;
    }
    this.state = {
      ...this.state,
      mode: this.state.mode === 'generate' ? 'edit' : this.state.mode,
      referenceImageDataUrl: dataUrl,
      referenceImageLabel: label,
      error: null,
    };
    this.emit();
  }

  public clearReferenceImage(): void {
    this.state = {
      ...this.state,
      referenceImageDataUrl: null,
      referenceImageLabel: null,
    };
    this.emit();
  }

  public selectHistoryItem(id: string): void {
    const found = this.state.history.find((item) => item.id === id);
    if (!found) return;
    this.state = {
      ...this.state,
      currentResult: found,
      error: null,
    };
    this.emit();
  }

  public useGeneratedAsReference(): void {
    if (!this.state.currentResult) return;
    this.setReferenceFromDataUrl(
      this.state.currentResult.imageDataUrl,
      `Generated (${this.state.currentResult.style})`,
    );
  }

  public clearError(): void {
    if (!this.state.error) return;
    this.state = { ...this.state, error: null };
    this.emit();
  }

  public async refreshProviders(): Promise<ImageProviderStatus[]> {
    try {
      const res = await fetch('/api/image/providers');
      if (!res.ok) return this.state.providers;
      const data = (await res.json()) as { providers?: ImageProviderStatus[] };
      if (Array.isArray(data.providers)) {
        this.state = { ...this.state, providers: data.providers };
        this.emit();
      }
      return this.state.providers;
    } catch {
      return this.state.providers;
    }
  }

  public async loadReferenceFile(file: File): Promise<void> {
    if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
      throw new Error('Please upload a PNG, JPEG, or WebP photo.');
    }
    const rawDataUrl = await readFileAsDataUrl(file);
    const normalized = await normalizeReferenceImage(rawDataUrl, 1280);
    this.setReferenceFromDataUrl(normalized, file.name || 'Uploaded photo');
  }

  public async generateOrEdit(override?: {
    mode?: ImageStudioMode;
    prompt?: string;
    style?: ImageStylePreset;
    aspectRatio?: ImageAspectRatio;
    quality?: ImageQualityTier;
    provider?: ImageProviderId;
    preserveIdentity?: boolean;
    referenceImageDataUrl?: string | null;
  }): Promise<GeneratedImageResult> {
    const mode = override?.mode ?? this.state.mode;
    const rawPrompt = (override?.prompt ?? this.state.prompt).trim();
    const prompt =
      mode === 'enhance' && !rawPrompt
        ? 'Enhance clarity, sharpness, lighting, and balanced color'
        : rawPrompt;
    const style = override?.style ?? this.state.style;
    const aspectRatio = override?.aspectRatio ?? this.state.aspectRatio;
    const quality = override?.quality ?? this.state.quality;
    const provider = override?.provider ?? this.state.provider;
    const preserveIdentity =
      override?.preserveIdentity ?? this.state.preserveIdentity;
    const referenceDataUrl =
      override?.referenceImageDataUrl !== undefined
        ? override.referenceImageDataUrl
        : this.state.referenceImageDataUrl;

    if (!prompt) {
      throw new Error('Please describe the image or edit instruction first.');
    }

    const requiresRef = mode === 'edit' || mode === 'enhance';
    let refParts: { mimeType: string; base64Data: string } | null = null;
    if (requiresRef || (mode === 'variation' && referenceDataUrl)) {
      if (!referenceDataUrl) {
        throw new Error(
          mode === 'enhance'
            ? 'Please upload a reference photo first to enhance it.'
            : 'Please upload a reference photo first to edit an image.',
        );
      }
      refParts = parseDataUrlParts(referenceDataUrl);
      if (!refParts) {
        throw new Error('Reference photo must be PNG, JPEG, or WebP.');
      }
    }

    const progressMap: Record<ImageStudioMode, string> = {
      generate: `Generating ${quality === '4k' ? '4K ' : ''}image...`,
      edit: 'Applying AI photo transformation...',
      enhance: 'Enhancing detail, lighting, and sharpness...',
      variation: 'Creating fresh visual variation...',
    };

    this.state = {
      ...this.state,
      mode,
      prompt: rawPrompt || prompt,
      style,
      aspectRatio,
      quality,
      provider,
      preserveIdentity,
      referenceImageDataUrl: referenceDataUrl,
      isGenerating: true,
      progressLabel: progressMap[mode],
      error: null,
    };
    this.emit();

    const body: ImageGenerationRequest = {
      mode,
      prompt,
      style,
      aspectRatio,
      quality,
      provider,
      preserveIdentity,
      referenceImageBase64: refParts?.base64Data,
      referenceMimeType: refParts?.mimeType,
    };

    try {
      const response = await fetch('/api/image/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const payload = (await response.json()) as {
        result?: GeneratedImageResult;
        providers?: ImageProviderStatus[];
        error?: string;
      };

      if (Array.isArray(payload.providers)) {
        this.state = { ...this.state, providers: payload.providers };
      }

      if (!response.ok || !payload.result?.imageDataUrl) {
        throw new Error(
          payload.error || 'Image generation service returned no image.',
        );
      }

      const result = payload.result;
      this.state = {
        ...this.state,
        currentResult: result,
        history: [result, ...this.state.history].slice(0, 12),
        isGenerating: false,
        progressLabel: null,
        error: null,
      };
      this.emit();
      return result;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to generate image.';
      this.state = {
        ...this.state,
        isGenerating: false,
        progressLabel: null,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public async regenerate(): Promise<GeneratedImageResult> {
    if (!this.state.currentResult) {
      return this.generateOrEdit();
    }
    return this.generateOrEdit({
      mode: this.state.currentResult.mode,
      prompt: this.state.currentResult.prompt,
      style: this.state.currentResult.style,
      aspectRatio: this.state.currentResult.aspectRatio,
      quality: this.state.currentResult.quality,
    });
  }

  public async createVariation(): Promise<GeneratedImageResult> {
    const baseResult = this.state.currentResult;
    const basePrompt = (baseResult?.prompt ?? this.state.prompt).trim();
    if (!basePrompt) {
      throw new Error('Generate or describe an image first to create a variation.');
    }
    const refUrl =
      baseResult?.imageDataUrl ?? this.state.referenceImageDataUrl ?? null;
    return this.generateOrEdit({
      mode: 'variation',
      prompt: basePrompt,
      style: baseResult?.style ?? this.state.style,
      aspectRatio: baseResult?.aspectRatio ?? this.state.aspectRatio,
      quality: baseResult?.quality ?? this.state.quality,
      referenceImageDataUrl: refUrl,
    });
  }

  private emit(): void {
    const snap = this.getState();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read uploaded photo.'));
    reader.readAsDataURL(file);
  });
}

function normalizeReferenceImage(
  sourceDataUrl: string,
  maxEdge: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const longest = Math.max(img.width, img.height);
      const scale = longest > maxEdge ? maxEdge / longest : 1;
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('Could not decode selected photo.'));
    img.src = sourceDataUrl;
  });
}
