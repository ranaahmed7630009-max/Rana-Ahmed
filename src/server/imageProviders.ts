import { GoogleGenAI } from '@google/genai';
import type {
  GeneratedImageResult,
  ImageAspectRatio,
  ImageProviderId,
  ImageProviderStatus,
  ImageQualityTier,
  ImageStudioMode,
  ImageStylePreset,
} from '../shared/types.ts';
import { buildStyledImagePrompt } from '../core/ImageEngine.ts';

type ConcreteProviderId = Exclude<ImageProviderId, 'auto'>;

export interface ServerImageRequest {
  mode: ImageStudioMode;
  prompt: string;
  style: ImageStylePreset;
  aspectRatio: ImageAspectRatio;
  quality: ImageQualityTier;
  provider: ImageProviderId;
  preserveIdentity: boolean;
  referenceImageBase64?: string;
  referenceMimeType?: string;
}

export class ProviderRateLimitError extends Error {
  public readonly statusCode: number;
  public readonly retryAfterSec: number;
  public readonly isBillingOrQuota: boolean;

  constructor(
    message: string,
    opts: { statusCode: number; retryAfterSec?: number; isBillingOrQuota?: boolean },
  ) {
    super(message);
    this.statusCode = opts.statusCode;
    this.retryAfterSec = opts.retryAfterSec ?? 45;
    this.isBillingOrQuota = Boolean(opts.isBillingOrQuota);
  }
}

interface ProviderExecutionResult {
  imageBase64: string;
  mimeType: string;
  caption?: string;
  resolutionLabel: string;
}

function getEnvKey(name: string, placeholder?: string): string | null {
  const val = process.env[name]?.trim();
  if (!val || (placeholder && val === placeholder)) {
    return null;
  }
  return val;
}

export function extractCleanApiError(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : 'Image generation request failed.';
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string };
      message?: string;
    };
    return parsed?.error?.message || parsed?.message || raw;
  } catch {
    return raw;
  }
}

export function parseRetryAfterSeconds(headerValue: string | null): number {
  if (!headerValue) return 30;
  const numeric = Number(headerValue);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(300, Math.ceil(numeric));
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000);
    return Math.max(5, Math.min(300, diff));
  }
  return 30;
}

export class ImageProviderRouter {
  private cooldownUntil = new Map<ConcreteProviderId, number>();
  private inFlight = new Map<string, Promise<GeneratedImageResult>>();

  public getProviderStatuses(now = Date.now()): ImageProviderStatus[] {
    const configs: Array<{
      id: ConcreteProviderId;
      label: string;
      configured: boolean;
      supportsEdit: boolean;
      supports4k: boolean;
      quotaNote: string;
    }> = [
      {
        id: 'gemini',
        label: 'Gemini Imagen',
        configured: Boolean(getEnvKey('GEMINI_API_KEY', 'MY_GEMINI_API_KEY')),
        supportsEdit: true,
        supports4k: true,
        quotaNote: 'Subject to Gemini API billing tier and per-minute quotas.',
      },
      {
        id: 'openai',
        label: 'OpenAI Image',
        configured: Boolean(getEnvKey('OPENAI_API_KEY')),
        supportsEdit: true,
        supports4k: false,
        quotaNote: 'Subject to OpenAI account credits and RPM limits (up to HD).',
      },
      {
        id: 'stability',
        label: 'Stability AI',
        configured: Boolean(getEnvKey('STABILITY_API_KEY')),
        supportsEdit: true,
        supports4k: false,
        quotaNote: 'Subject to Stability AI credit balance and rate limits.',
      },
      {
        id: 'huggingface',
        label: 'Hugging Face FLUX',
        configured: Boolean(getEnvKey('HUGGINGFACE_API_KEY')),
        supportsEdit: false,
        supports4k: false,
        quotaNote: 'Text-to-image only; subject to HF Inference rate limits.',
      },
    ];

    return configs.map((c) => {
      const until = this.cooldownUntil.get(c.id) ?? 0;
      const remaining = until > now ? Math.ceil((until - now) / 1000) : 0;
      return {
        ...c,
        cooldownRemainingSec: remaining,
      };
    });
  }

  public markCooldown(
    provider: ConcreteProviderId,
    seconds: number,
    now = Date.now(),
  ): void {
    const clamped = Math.max(5, Math.min(300, seconds));
    this.cooldownUntil.set(provider, now + clamped * 1000);
  }

  public selectCandidateProviders(
    requested: ImageProviderId,
    hasReferenceImage: boolean,
    quality: ImageQualityTier,
    now = Date.now(),
  ): ConcreteProviderId[] {
    const statuses = this.getProviderStatuses(now);
    const byId = new Map(statuses.map((s) => [s.id, s]));

    if (requested !== 'auto') {
      const target = byId.get(requested);
      return target && target.configured ? [requested] : [];
    }

    const configured = statuses.filter(
      (s) => s.configured && (!hasReferenceImage || s.supportsEdit),
    );

    // Prioritize: healthy (not cooling down) first, then 4K-capable if 4K requested,
    // then standard priority order: gemini -> openai -> stability -> huggingface.
    const priorityOrder: Record<ConcreteProviderId, number> = {
      gemini: 0,
      openai: 1,
      stability: 2,
      huggingface: 3,
    };

    const sorted = [...configured].sort((a, b) => {
      const aHealthy = a.cooldownRemainingSec === 0 ? 0 : 1;
      const bHealthy = b.cooldownRemainingSec === 0 ? 0 : 1;
      if (aHealthy !== bHealthy) return aHealthy - bHealthy;

      if (quality === '4k') {
        const a4k = a.supports4k ? 0 : 1;
        const b4k = b.supports4k ? 0 : 1;
        if (a4k !== b4k) return a4k - b4k;
      }

      return priorityOrder[a.id] - priorityOrder[b.id];
    });

    return sorted.map((s) => s.id);
  }

  public async generate(req: ServerImageRequest): Promise<GeneratedImageResult> {
    const hasRef = Boolean(req.referenceImageBase64);
    const { compiledPrompt, optimizedPrompt, savedTokens } =
      buildStyledImagePrompt({
        mode: req.mode,
        prompt: req.prompt,
        style: req.style,
        quality: req.quality,
        preserveIdentity: req.preserveIdentity,
      });

    const dedupeKey = JSON.stringify([
      req.mode,
      compiledPrompt,
      req.aspectRatio,
      req.quality,
      req.provider,
      req.referenceImageBase64?.slice(0, 64) ?? '',
    ]);

    const existing = this.inFlight.get(dedupeKey);
    if (existing && req.mode !== 'variation') {
      return existing;
    }

    const runPromise = this.executeWithFailover(
      req,
      compiledPrompt,
      optimizedPrompt,
      savedTokens,
      hasRef,
    );

    if (req.mode !== 'variation') {
      this.inFlight.set(dedupeKey, runPromise);
    }

    try {
      return await runPromise;
    } finally {
      if (req.mode !== 'variation') {
        this.inFlight.delete(dedupeKey);
      }
    }
  }

  private async executeWithFailover(
    req: ServerImageRequest,
    compiledPrompt: string,
    optimizedPrompt: string,
    savedTokens: number,
    hasRef: boolean,
  ): Promise<GeneratedImageResult> {
    const candidates = this.selectCandidateProviders(
      req.provider,
      hasRef,
      req.quality,
    );

    if (candidates.length === 0) {
      if (req.provider !== 'auto') {
        throw new ProviderRateLimitError(
          `Selected provider "${req.provider}" is not configured. Add its API key in Settings > Secrets or choose Auto Failover.`,
          { statusCode: 503 },
        );
      }
      throw new ProviderRateLimitError(
        hasRef
          ? 'No configured image-editing provider is available. Add GEMINI_API_KEY, OPENAI_API_KEY, or STABILITY_API_KEY in Settings > Secrets.'
          : 'No image provider API key is configured. Add GEMINI_API_KEY (or OPENAI_API_KEY / STABILITY_API_KEY / HUGGINGFACE_API_KEY) in Settings > Secrets.',
        { statusCode: 503 },
      );
    }

    const errors: Array<{ provider: ConcreteProviderId; err: Error }> = [];

    for (const providerId of candidates) {
      try {
        const output = await this.invokeWithRetry(
          providerId,
          req,
          compiledPrompt,
        );
        return {
          id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          mode: req.mode,
          prompt: req.prompt,
          optimizedPrompt,
          savedPromptTokens: savedTokens,
          style: req.style,
          aspectRatio: req.aspectRatio,
          quality: req.quality,
          resolutionLabel: output.resolutionLabel,
          providerUsed: providerId,
          imageDataUrl: `data:${output.mimeType};base64,${output.imageBase64}`,
          mimeType: output.mimeType,
          caption: output.caption,
          createdAt: Date.now(),
        };
      } catch (err) {
        const normalized =
          err instanceof Error ? err : new Error(extractCleanApiError(err));
        errors.push({ provider: providerId, err: normalized });

        if (err instanceof ProviderRateLimitError) {
          this.markCooldown(
            providerId,
            err.isBillingOrQuota ? 180 : err.retryAfterSec,
          );
        }
      }
    }

    const last = errors[errors.length - 1]!;
    if (last.err instanceof ProviderRateLimitError) {
      throw last.err;
    }
    throw new Error(
      errors.map((e) => `${e.provider}: ${e.err.message}`).join(' | '),
    );
  }

  private async invokeWithRetry(
    providerId: ConcreteProviderId,
    req: ServerImageRequest,
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    let attempt = 0;
    while (attempt < 2) {
      try {
        return await this.callSingleProvider(providerId, req, compiledPrompt);
      } catch (err) {
        attempt++;
        const isShortTransient =
          err instanceof ProviderRateLimitError &&
          !err.isBillingOrQuota &&
          err.retryAfterSec <= 2;
        const isTransientHttp =
          !(err instanceof ProviderRateLimitError) &&
          err instanceof Error &&
          (err.message.includes('503') || err.message.includes('UNAVAILABLE'));

        if (attempt < 2 && (isShortTransient || isTransientHttp)) {
          const delayMs = isShortTransient
            ? err.retryAfterSec * 1000
            : 450 + Math.floor(Math.random() * 250);
          await new Promise((r) => setTimeout(r, delayMs));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Provider retry exhausted.');
  }

  private async callSingleProvider(
    providerId: ConcreteProviderId,
    req: ServerImageRequest,
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    if (providerId === 'gemini') {
      return this.callGemini(req, compiledPrompt);
    }
    if (providerId === 'openai') {
      return this.callOpenAi(req, compiledPrompt);
    }
    if (providerId === 'stability') {
      return this.callStability(req, compiledPrompt);
    }
    return this.callHuggingFace(compiledPrompt);
  }

  private async callGemini(
    req: ServerImageRequest,
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    const apiKey = getEnvKey('GEMINI_API_KEY', 'MY_GEMINI_API_KEY');
    if (!apiKey) {
      throw new ProviderRateLimitError('Gemini API key is missing.', {
        statusCode: 503,
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const isHighRes = req.quality === '2k' || req.quality === '4k';
    const model = isHighRes
      ? 'gemini-nano-banana-2.1'
      : 'gemini-3.1-flash-lite-image';
    const imageSize =
      req.quality === '4k' ? '4K' : req.quality === '2k' ? '2K' : undefined;

    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [];

    if (req.referenceImageBase64 && req.referenceMimeType) {
      parts.push({
        inlineData: {
          data: req.referenceImageBase64,
          mimeType: req.referenceMimeType,
        },
      });
    }
    parts.push({ text: compiledPrompt });

    try {
      const response = await ai.models.generateContent({
        model,
        contents: { parts },
        config: {
          imageConfig: {
            aspectRatio: req.aspectRatio,
            ...(imageSize ? { imageSize } : {}),
          },
        },
      });

      let outputBase64 = '';
      let outputMime = 'image/png';
      let caption = '';

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data && !outputBase64) {
          outputBase64 = part.inlineData.data;
          outputMime = part.inlineData.mimeType ?? 'image/png';
        } else if (part.text) {
          caption = caption ? `${caption}\n${part.text}` : part.text;
        }
      }

      if (!outputBase64) {
        throw new Error(
          'Gemini did not return an image. Please refine your prompt or check API key permissions.',
        );
      }

      return {
        imageBase64: outputBase64,
        mimeType: outputMime,
        caption: caption.trim() || undefined,
        resolutionLabel: imageSize ?? '1K',
      };
    } catch (error) {
      const msg = extractCleanApiError(error);
      const lower = msg.toLowerCase();
      if (
        lower.includes('429') ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota') ||
        lower.includes('rate limit')
      ) {
        throw new ProviderRateLimitError(
          'Gemini image quota or rate limit reached. Configure a billing-enabled GEMINI_API_KEY (or another image provider key) in Settings > Secrets and retry.',
          { statusCode: 429, retryAfterSec: 60, isBillingOrQuota: true },
        );
      }
      if (
        lower.includes('403') ||
        lower.includes('permission_denied') ||
        lower.includes('billing') ||
        lower.includes('paid') ||
        lower.includes('not allowed')
      ) {
        throw new ProviderRateLimitError(
          'This Gemini API key does not currently have image-model billing enabled. Add a billing-enabled GEMINI_API_KEY or backup provider key in Settings > Secrets.',
          { statusCode: 402, retryAfterSec: 180, isBillingOrQuota: true },
        );
      }
      throw new Error(msg);
    }
  }

  private async callOpenAi(
    req: ServerImageRequest,
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    const apiKey = getEnvKey('OPENAI_API_KEY');
    if (!apiKey) {
      throw new ProviderRateLimitError('OpenAI API key is missing.', {
        statusCode: 503,
      });
    }

    const size =
      req.aspectRatio === '3:4' || req.aspectRatio === '9:16'
        ? '1024x1536'
        : req.aspectRatio === '4:3' || req.aspectRatio === '16:9'
          ? '1536x1024'
          : '1024x1024';
    const quality = req.quality === 'standard' ? 'medium' : 'high';
    const resolutionLabel =
      req.quality === '4k' ? 'HD (OpenAI max)' : req.quality === '2k' ? 'HD' : '1K';

    let response: Response;
    if (req.referenceImageBase64 && req.referenceMimeType) {
      const form = new FormData();
      const buffer = Buffer.from(req.referenceImageBase64, 'base64');
      const blob = new Blob([buffer], { type: req.referenceMimeType });
      form.append('model', 'gpt-image-1');
      form.append('prompt', compiledPrompt);
      form.append('size', size);
      form.append('quality', quality);
      form.append('image', blob, 'reference.png');

      response = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });
    } else {
      response = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-image-1',
          prompt: compiledPrompt,
          size,
          quality,
        }),
      });
    }

    if (response.status === 429 || response.status === 402) {
      const retrySec = parseRetryAfterSeconds(response.headers.get('retry-after'));
      throw new ProviderRateLimitError(
        'OpenAI image rate limit or credit limit reached. Check OPENAI_API_KEY credits or try another provider.',
        {
          statusCode: response.status,
          retryAfterSec: retrySec,
          isBillingOrQuota: response.status === 402,
        },
      );
    }

    const json = (await response.json()) as {
      data?: Array<{ b64_json?: string; url?: string }>;
      error?: { message?: string };
    };
    if (!response.ok || !json.data?.[0]?.b64_json) {
      throw new Error(
        json.error?.message || `OpenAI image error (${response.status}).`,
      );
    }

    return {
      imageBase64: json.data[0].b64_json,
      mimeType: 'image/png',
      resolutionLabel,
    };
  }

  private async callStability(
    req: ServerImageRequest,
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    const apiKey = getEnvKey('STABILITY_API_KEY');
    if (!apiKey) {
      throw new ProviderRateLimitError('Stability API key is missing.', {
        statusCode: 503,
      });
    }

    const form = new FormData();
    form.append('prompt', compiledPrompt);
    form.append('output_format', 'png');

    let endpoint = 'https://api.stability.ai/v2beta/stable-image/generate/core';
    if (req.referenceImageBase64 && req.referenceMimeType) {
      endpoint = 'https://api.stability.ai/v2beta/stable-image/generate/sd3';
      const buffer = Buffer.from(req.referenceImageBase64, 'base64');
      form.append(
        'image',
        new Blob([buffer], { type: req.referenceMimeType }),
        'reference.png',
      );
      form.append('mode', 'image-to-image');
      form.append('strength', req.mode === 'enhance' ? '0.35' : '0.68');
    } else {
      form.append('aspect_ratio', req.aspectRatio);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      body: form,
    });

    if (response.status === 429 || response.status === 402) {
      const retrySec = parseRetryAfterSeconds(response.headers.get('retry-after'));
      throw new ProviderRateLimitError(
        'Stability AI rate limit or credits reached.',
        {
          statusCode: response.status,
          retryAfterSec: retrySec,
          isBillingOrQuota: response.status === 402,
        },
      );
    }

    const json = (await response.json()) as {
      image?: string;
      errors?: string[];
      message?: string;
    };
    if (!response.ok || !json.image) {
      throw new Error(
        json.errors?.[0] ||
          json.message ||
          `Stability AI error (${response.status}).`,
      );
    }

    return {
      imageBase64: json.image,
      mimeType: 'image/png',
      resolutionLabel: req.quality === 'standard' ? '1K' : 'HD (Stability)',
    };
  }

  private async callHuggingFace(
    compiledPrompt: string,
  ): Promise<ProviderExecutionResult> {
    const apiKey = getEnvKey('HUGGINGFACE_API_KEY');
    if (!apiKey) {
      throw new ProviderRateLimitError('Hugging Face API key is missing.', {
        statusCode: 503,
      });
    }

    const response = await fetch(
      'https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ inputs: compiledPrompt }),
      },
    );

    if (response.status === 429 || response.status === 402) {
      const retrySec = parseRetryAfterSeconds(response.headers.get('retry-after'));
      throw new ProviderRateLimitError(
        'Hugging Face Inference rate limit reached.',
        { statusCode: response.status, retryAfterSec: retrySec },
      );
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(
        errText.slice(0, 200) || `Hugging Face error (${response.status}).`,
      );
    }

    const mimeType = response.headers.get('content-type')?.split(';')[0] || 'image/png';
    const arrayBuffer = await response.arrayBuffer();
    const imageBase64 = Buffer.from(arrayBuffer).toString('base64');

    return {
      imageBase64,
      mimeType,
      resolutionLabel: '1K (FLUX)',
    };
  }
}
