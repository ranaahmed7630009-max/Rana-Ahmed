import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  Columns2,
  Copy,
  Download,
  ImagePlus,
  Layers,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  IMAGE_ASPECT_RATIOS,
  IMAGE_QUALITY_LABELS,
  IMAGE_STYLE_LABELS,
  inferImageDownloadFilename,
  normalizeImageProvider,
  type ImageEngine,
  type ImageEngineState,
} from '../core/ImageEngine';
import type {
  ImageAspectRatio,
  ImageProviderId,
  ImageProviderStatus,
  ImageQualityTier,
  ImageStudioMode,
  ImageStylePreset,
  VisionAttachment,
} from '../shared/types';

interface ImageStudioModalProps {
  isOpen: boolean;
  imageEngine: ImageEngine;
  sharedVision: VisionAttachment | null;
  onClose: () => void;
}

const STYLE_KEYS = Object.keys(IMAGE_STYLE_LABELS) as ImageStylePreset[];
const QUALITY_TIERS: Array<{ id: ImageQualityTier; shortLabel: string }> = [
  { id: 'standard', shortLabel: '1K' },
  { id: '2k', shortLabel: '2K' },
  { id: '4k', shortLabel: '4K' },
];

const DEFAULT_PROVIDER_LIST: ImageProviderStatus[] = [
  {
    id: 'gemini',
    label: 'Gemini Imagen',
    configured: false,
    supportsEdit: true,
    supports4k: true,
    cooldownRemainingSec: 0,
    quotaNote: 'Subject to Gemini API quotas.',
  },
  {
    id: 'openai',
    label: 'OpenAI Image',
    configured: false,
    supportsEdit: true,
    supports4k: false,
    cooldownRemainingSec: 0,
    quotaNote: 'Subject to OpenAI limits.',
  },
  {
    id: 'stability',
    label: 'Stability AI',
    configured: false,
    supportsEdit: true,
    supports4k: false,
    cooldownRemainingSec: 0,
    quotaNote: 'Subject to Stability AI credits.',
  },
  {
    id: 'huggingface',
    label: 'Hugging Face FLUX',
    configured: false,
    supportsEdit: false,
    supports4k: false,
    cooldownRemainingSec: 0,
    quotaNote: 'Text-to-image only.',
  },
];

const QUICK_CHIPS_BY_MODE: Record<ImageStudioMode, string[]> = {
  generate: ['বাস্তবসম্মত গ্রাম', 'Orbital sunset city', 'Fantasy dragon 4K'],
  edit: ['Anime cel-shaded style', 'Neon Tokyo background', 'পোশাকের রঙ নীল করো'],
  enhance: ['ছবি উন্নত করো HD', 'Sharpen portrait lighting', 'Restore clarity & color'],
  variation: ['Golden hour variation', 'Cyberpunk mood remix', 'Soft studio lighting'],
};

const PROVIDER_DISPLAY_NAMES: Record<Exclude<ImageProviderId, 'auto'>, string> = {
  gemini: 'Gemini Imagen',
  openai: 'OpenAI Image',
  stability: 'Stability AI',
  huggingface: 'Hugging Face FLUX',
};

export function ImageStudioModal({
  isOpen,
  imageEngine,
  sharedVision,
  onClose,
}: ImageStudioModalProps) {
  const [studio, setStudio] = useState<ImageEngineState>(() =>
    imageEngine.getState(),
  );
  const [localValidationError, setLocalValidationError] = useState<string | null>(
    null,
  );
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [compareBeforeAfter, setCompareBeforeAfter] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return imageEngine.subscribe(setStudio);
  }, [imageEngine]);

  useEffect(() => {
    if (isOpen) {
      void imageEngine.refreshProviders();
    } else {
      setIsFullscreenPreview(false);
      setCompareBeforeAfter(false);
    }
  }, [isOpen, imageEngine]);

  useEffect(() => {
    if ((studio.isGenerating || studio.currentResult) && previewContainerRef.current) {
      previewContainerRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [studio.isGenerating, studio.currentResult]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isFullscreenPreview) {
          setIsFullscreenPreview(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isFullscreenPreview, onClose]);

  if (!isOpen) return null;

  const activeError = localValidationError || studio.error;
  const providerList =
    studio.providers.length > 0 ? studio.providers : DEFAULT_PROVIDER_LIST;

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLocalValidationError(null);
    imageEngine.clearError();
    try {
      await imageEngine.loadReferenceFile(file);
    } catch (err) {
      setLocalValidationError(
        err instanceof Error ? err.message : 'Could not load uploaded photo.',
      );
    }
  };

  const handleRunSubmit = async (
    targetMode: ImageStudioMode,
    overridePrompt?: string,
  ) => {
    setLocalValidationError(null);
    imageEngine.clearError();
    const promptToUse = (overridePrompt ?? studio.prompt).trim();

    if (targetMode !== 'enhance' && !promptToUse) {
      setLocalValidationError(
        targetMode === 'edit'
          ? 'Please enter an edit instruction (for example: "Convert to anime style").'
          : targetMode === 'variation'
            ? 'Please enter a prompt or generate an image first to create a variation.'
            : 'Please describe the image you want ULTRON to generate.',
      );
      return;
    }

    if (
      (targetMode === 'edit' || targetMode === 'enhance') &&
      !studio.referenceImageDataUrl
    ) {
      setLocalValidationError(
        targetMode === 'enhance'
          ? 'Please upload a photo first so ULTRON can enhance it.'
          : 'Please upload a photo first so ULTRON can edit it.',
      );
      return;
    }

    try {
      await imageEngine.generateOrEdit({
        mode: targetMode,
        prompt: promptToUse,
      });
    } catch {
      // Error state is stored cleanly inside ImageEngine and rendered in the alert banner.
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    void handleRunSubmit(studio.mode);
  };

  const handleRegenerate = async () => {
    setLocalValidationError(null);
    imageEngine.clearError();
    try {
      await imageEngine.regenerate();
    } catch {
      // Error rendered via ImageEngine state
    }
  };

  const handleVariation = async () => {
    setLocalValidationError(null);
    imageEngine.clearError();
    try {
      await imageEngine.createVariation();
    } catch (err) {
      setLocalValidationError(
        err instanceof Error ? err.message : 'Could not create image variation.',
      );
    }
  };

  const handleUseSharedVision = () => {
    if (!sharedVision) return;
    setLocalValidationError(null);
    imageEngine.clearError();
    imageEngine.setReferenceFromDataUrl(
      sharedVision.dataUrl,
      sharedVision.label || 'Shared photo',
    );
  };

  const handleCopyPrompt = async () => {
    if (!studio.currentResult) return;
    const text =
      studio.currentResult.optimizedPrompt || studio.currentResult.prompt;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const quickChips = QUICK_CHIPS_BY_MODE[studio.mode];

  const downloadFilename = studio.currentResult
    ? inferImageDownloadFilename(
        studio.currentResult.prompt,
        studio.currentResult.mimeType,
      )
    : 'ultron-image.png';

  const canCompare = Boolean(
    studio.referenceImageDataUrl &&
      studio.currentResult &&
      studio.currentResult.mode !== 'generate',
  );

  const promptLabel =
    studio.mode === 'edit'
      ? 'Edit Instruction (EN / বাংলা)'
      : studio.mode === 'enhance'
        ? 'Enhancement Notes (optional)'
        : studio.mode === 'variation'
          ? 'Variation Direction (EN / বাংলা)'
          : 'Image Prompt (EN / বাংলা)';

  const promptPlaceholder =
    studio.mode === 'edit'
      ? 'e.g. Convert to anime style, replace background with Tokyo neon, or বাংলা...'
      : studio.mode === 'enhance'
        ? 'e.g. Sharpen face, fix low-light grain, natural studio balance...'
        : studio.mode === 'variation'
          ? 'e.g. Golden sunset rim lighting, wider cinematic framing...'
          : 'e.g. 4K realistic Bengal village at sunrise, or sleek cyber android...';

  return (
    <div
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-studio-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-2 sm:p-5"
    >
      <div className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-cyan-400/25 bg-[#080d18]/98 shadow-[0_0_50px_rgba(34,211,238,0.14)]">
        {/* Top Studio Bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15 text-cyan-300">
              <Wand2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="image-studio-title"
                className="font-display truncate text-base font-semibold tracking-tight text-slate-100 sm:text-lg"
              >
                ULTRON Image Studio
              </h2>
              <p className="truncate text-xs text-slate-400">
                4K multi-provider image generation, editing, enhancement &amp; variations
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close image studio"
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-cyan-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Compact Alert Banner (always visible on both desktop and mobile) */}
        {activeError && (
          <div className="mx-4 mt-2.5 shrink-0 rounded-xl border border-rose-400/30 bg-rose-950/55 px-3.5 py-2 sm:mx-5">
            <div
              role="alert"
              className="flex items-start gap-2.5 text-xs text-rose-100"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <p className="flex-1 leading-relaxed">{activeError}</p>
              <button
                type="button"
                onClick={() => {
                  setLocalValidationError(null);
                  imageEngine.clearError();
                }}
                aria-label="Dismiss image studio error"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-rose-200 hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-3.5 sm:p-4 lg:grid-cols-12">
          {/* Left Column: Controls */}
          <form
            onSubmit={handleFormSubmit}
            className="flex flex-col gap-2 lg:col-span-5"
          >
            {/* 4 Mode Tabs */}
            <div
              role="tablist"
              aria-label="Image studio mode"
              className="grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studio.mode === 'generate'}
                onClick={() => {
                  setLocalValidationError(null);
                  imageEngine.setMode('generate');
                }}
                className={`flex min-h-[34px] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
                  studio.mode === 'generate'
                    ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-400/40'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Generate</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studio.mode === 'edit'}
                onClick={() => {
                  setLocalValidationError(null);
                  imageEngine.setMode('edit');
                }}
                className={`flex min-h-[34px] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
                  studio.mode === 'edit'
                    ? 'bg-fuchsia-500/20 text-fuchsia-100 ring-1 ring-fuchsia-400/40'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <ImagePlus className="h-3.5 w-3.5 shrink-0" />
                <span>Edit Photo</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studio.mode === 'enhance'}
                onClick={() => {
                  setLocalValidationError(null);
                  imageEngine.setMode('enhance');
                }}
                className={`flex min-h-[34px] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
                  studio.mode === 'enhance'
                    ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>Enhance</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studio.mode === 'variation'}
                onClick={() => {
                  setLocalValidationError(null);
                  imageEngine.setMode('variation');
                }}
                className={`flex min-h-[34px] cursor-pointer items-center justify-center gap-1 rounded-xl px-1.5 text-[11px] font-semibold transition-colors ${
                  studio.mode === 'variation'
                    ? 'bg-amber-500/20 text-amber-100 ring-1 ring-amber-400/40'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Variation</span>
              </button>
            </div>

            {/* Reference Photo Upload Box */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-200">
                  Reference Photo
                  {studio.mode === 'edit' || studio.mode === 'enhance'
                    ? ' (required)'
                    : ' (optional)'}
                </span>
                <div className="flex items-center gap-2">
                  {sharedVision && !studio.referenceImageDataUrl && (
                    <button
                      type="button"
                      onClick={handleUseSharedVision}
                      className="cursor-pointer rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20"
                    >
                      Use Dock Photo
                    </button>
                  )}
                  <label className="flex min-h-[30px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10 focus-within:outline-2 focus-within:outline-cyan-400">
                    <ImagePlus className="h-3.5 w-3.5 text-cyan-300" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handlePhotoUpload}
                      aria-label="Upload reference photo"
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {studio.referenceImageDataUrl ? (
                <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0b1222]/80 p-1.5">
                  <img
                    src={studio.referenceImageDataUrl}
                    alt={studio.referenceImageLabel || 'Reference photo'}
                    className="h-11 w-11 shrink-0 rounded-lg border border-white/10 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-100">
                      {studio.referenceImageLabel || 'Uploaded photo'}
                    </p>
                    <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={studio.preserveIdentity}
                        onChange={(e) =>
                          imageEngine.setPreserveIdentity(e.target.checked)
                        }
                        className="h-3.5 w-3.5 rounded accent-cyan-400"
                      />
                      <ShieldCheck className="h-3.5 w-3.5 text-cyan-300" />
                      <span>Preserve person&apos;s identity</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => imageEngine.clearReferenceImage()}
                    aria-label="Clear reference photo"
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/10 hover:text-rose-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-slate-400">
                  Upload PNG/JPEG/WebP to restyle, swap backgrounds, or enhance clarity.
                </p>
              )}
            </div>

            {/* Prompt Input */}
            <div className="space-y-1">
              <label
                htmlFor="image-studio-prompt"
                className="block text-xs font-medium text-slate-200"
              >
                {promptLabel}
              </label>
              <textarea
                id="image-studio-prompt"
                rows={2}
                value={studio.prompt}
                onChange={(e) => {
                  setLocalValidationError(null);
                  imageEngine.setPrompt(e.target.value);
                }}
                placeholder={promptPlaceholder}
                className="w-full resize-none rounded-2xl border border-white/15 bg-[#0b1222]/85 px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-cyan-400/60 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {quickChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setLocalValidationError(null);
                      imageEngine.setPrompt(chip);
                    }}
                    className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-slate-300 transition-colors hover:border-cyan-400/35 hover:bg-cyan-500/10 hover:text-cyan-100"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Style Preset Grid (8 presets) */}
            <div className="space-y-1">
              <span className="block text-xs font-medium text-slate-200">
                Visual Style
              </span>
              <div className="grid grid-cols-4 gap-1">
                {STYLE_KEYS.map((key) => {
                  const selected = studio.style === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => imageEngine.setStyle(key)}
                      className={`min-h-[30px] cursor-pointer truncate rounded-lg border px-1.5 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {IMAGE_STYLE_LABELS[key]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-1">
              <span className="block text-xs font-medium text-slate-200">
                Aspect Ratio
              </span>
              <div className="grid grid-cols-5 gap-1">
                {IMAGE_ASPECT_RATIOS.map((ratio: ImageAspectRatio) => {
                  const selected = studio.aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => imageEngine.setAspectRatio(ratio)}
                      className={`min-h-[30px] cursor-pointer rounded-lg border px-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-fuchsia-400/50 bg-fuchsia-500/20 text-fuchsia-100'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {ratio}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution (1K / 2K / 4K) & Provider Selection */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="block text-xs font-medium text-slate-200">
                  Resolution
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {QUALITY_TIERS.map(({ id, shortLabel }) => {
                    const selected = studio.quality === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        title={IMAGE_QUALITY_LABELS[id]}
                        onClick={() => imageEngine.setQuality(id)}
                        className={`min-h-[32px] cursor-pointer rounded-lg border px-1.5 text-xs font-semibold transition-colors ${
                          selected
                            ? id === '4k'
                              ? 'border-amber-400/60 bg-amber-500/20 text-amber-100'
                              : 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="image-studio-provider"
                  className="block text-xs font-medium text-slate-200"
                >
                  Provider
                </label>
                <select
                  id="image-studio-provider"
                  aria-label="Image provider"
                  value={studio.provider}
                  onChange={(e) =>
                    imageEngine.setProvider(normalizeImageProvider(e.target.value))
                  }
                  className="h-[32px] w-full cursor-pointer rounded-lg border border-white/15 bg-[#0b1222] px-2 text-xs text-slate-100 focus:border-cyan-400/60 focus:outline-none"
                >
                  <option value="auto">Auto Failover</option>
                  {providerList.map((p) => {
                    const statusSuffix = !p.configured
                      ? ' (needs key)'
                      : p.cooldownRemainingSec > 0
                        ? ` (cooling ${p.cooldownRemainingSec}s)`
                        : '';
                    return (
                      <option key={p.id} value={p.id}>
                        {p.label}
                        {statusSuffix}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* Primary Submit Button */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="submit"
                disabled={studio.isGenerating}
                className="flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-cyan-400/50 bg-cyan-500/25 px-4 text-sm font-semibold text-white shadow-[0_0_24px_rgba(34,211,238,0.2)] transition-colors hover:bg-cyan-500/35 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {studio.isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Working...</span>
                  </>
                ) : studio.mode === 'edit' ? (
                  <>
                    <Wand2 className="h-4 w-4" />
                    <span>Apply Edit</span>
                  </>
                ) : studio.mode === 'enhance' ? (
                  <>
                    <SlidersHorizontal className="h-4 w-4" />
                    <span>Enhance Photo</span>
                  </>
                ) : studio.mode === 'variation' ? (
                  <>
                    <Layers className="h-4 w-4" />
                    <span>Create Variation</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Generate Image</span>
                  </>
                )}
              </button>

              {studio.mode === 'generate' && studio.referenceImageDataUrl && (
                <button
                  type="button"
                  disabled={studio.isGenerating}
                  onClick={() => void handleRunSubmit('edit')}
                  className="flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-fuchsia-400/40 bg-fuchsia-500/20 px-3.5 text-sm font-medium text-fuchsia-100 transition-colors hover:bg-fuchsia-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <ImagePlus className="h-4 w-4" />
                  <span>Edit Photo</span>
                </button>
              )}
            </div>
          </form>

          {/* Right Column: Live Canvas, Compare, Actions & History */}
          <div
            ref={previewContainerRef}
            className="flex flex-col gap-2.5 lg:col-span-7"
          >
            <div className="relative flex min-h-[260px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/12 bg-[radial-gradient(circle_at_50%_45%,rgba(14,165,233,0.08)_0%,rgba(5,8,17,1)_72%)] p-3.5 sm:min-h-[360px]">
              {canCompare && !studio.isGenerating && (
                <button
                  type="button"
                  aria-pressed={compareBeforeAfter}
                  onClick={() => setCompareBeforeAfter((prev) => !prev)}
                  className="absolute top-3 right-3 z-10 flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-[#0b1222]/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-100"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>{compareBeforeAfter ? 'Single View' : 'Compare'}</span>
                </button>
              )}

              {studio.isGenerating ? (
                <div
                  role="status"
                  className="flex flex-col items-center gap-3 text-center"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
                    <Loader2 className="h-7 w-7 animate-spin" />
                  </div>
                  <p className="text-sm font-medium text-slate-100">
                    {studio.progressLabel || 'Rendering visual with ULTRON...'}
                  </p>
                  <p className="text-xs text-slate-400">
                    {IMAGE_STYLE_LABELS[studio.style]} · {IMAGE_QUALITY_LABELS[studio.quality]} ·{' '}
                    {studio.aspectRatio}
                  </p>
                </div>
              ) : studio.currentResult ? (
                compareBeforeAfter && studio.referenceImageDataUrl ? (
                  <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-400">
                        Original Reference
                      </span>
                      <img
                        src={studio.referenceImageDataUrl}
                        alt={studio.referenceImageLabel || 'Original reference'}
                        className="max-h-[340px] w-auto max-w-full rounded-xl border border-white/10 object-contain"
                      />
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="text-[11px] font-medium text-cyan-300">
                        ULTRON Output
                      </span>
                      <img
                        src={studio.currentResult.imageDataUrl}
                        alt={studio.currentResult.prompt}
                        className="max-h-[340px] w-auto max-w-full rounded-xl border border-cyan-400/30 object-contain shadow-2xl"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex w-full flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setIsFullscreenPreview(true)}
                      aria-label="Open fullscreen image preview"
                      className="group relative cursor-zoom-in overflow-hidden rounded-xl border border-white/10 shadow-2xl focus-visible:outline-2 focus-visible:outline-cyan-400"
                    >
                      <img
                        src={studio.currentResult.imageDataUrl}
                        alt={studio.currentResult.prompt}
                        className="max-h-[390px] w-auto max-w-full object-contain"
                      />
                    </button>
                    {studio.currentResult.caption && (
                      <p className="max-w-xl text-center text-xs text-slate-300">
                        {studio.currentResult.caption}
                      </p>
                    )}
                  </div>
                )
              ) : (
                <div className="flex max-w-sm flex-col items-center gap-2 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-cyan-300">
                    <Wand2 className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-slate-200">
                    Ready to create, enhance, or transform visuals
                  </p>
                  <p className="text-xs leading-relaxed text-slate-400">
                    Type in English or বাংলা, choose up to 4K resolution, pick a style
                    preset, or speak to ULTRON by voice.
                  </p>
                </div>
              )}
            </div>

            {/* Result Action Controls */}
            {studio.currentResult && (
              <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-slate-100">
                      {studio.currentResult.prompt}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {PROVIDER_DISPLAY_NAMES[studio.currentResult.providerUsed]} ·{' '}
                      {studio.currentResult.resolutionLabel} ·{' '}
                      {IMAGE_STYLE_LABELS[studio.currentResult.style]} ·{' '}
                      {studio.currentResult.aspectRatio}
                      {(studio.currentResult.savedPromptTokens ?? 0) > 0
                        ? ` · Saved ~${studio.currentResult.savedPromptTokens} prompt tokens`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={studio.isGenerating}
                    onClick={() => void handleVariation()}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/15 px-2.5 text-xs font-medium text-amber-100 transition-colors hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>Variation</span>
                  </button>

                  <button
                    type="button"
                    disabled={studio.isGenerating}
                    onClick={() => void handleRegenerate()}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Regenerate</span>
                  </button>

                  <button
                    type="button"
                    disabled={studio.isGenerating}
                    onClick={() => imageEngine.useGeneratedAsReference()}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-fuchsia-400/30 bg-fuchsia-500/15 px-2.5 text-xs font-medium text-fuchsia-100 transition-colors hover:bg-fuchsia-500/25 disabled:opacity-50"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>Use as Reference</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsFullscreenPreview(true)}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>Preview</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 text-xs font-medium text-slate-100 transition-colors hover:bg-white/10"
                  >
                    {copiedPrompt ? (
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{copiedPrompt ? 'Copied' : 'Copy Prompt'}</span>
                  </button>

                  <a
                    href={studio.currentResult.imageDataUrl}
                    download={downloadFilename}
                    className="flex min-h-[34px] items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/30"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Save</span>
                  </a>
                </div>
              </div>
            )}

            {/* Session History Strip */}
            {studio.history.length > 0 && (
              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-400">
                  Recent Studio Creations
                </span>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {studio.history.map((item) => {
                    const isCurrent = studio.currentResult?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => imageEngine.selectHistoryItem(item.id)}
                        aria-label={`View generated image: ${item.prompt}`}
                        className={`h-13 w-13 shrink-0 cursor-pointer overflow-hidden rounded-xl border transition-all ${
                          isCurrent
                            ? 'border-cyan-400 ring-2 ring-cyan-400/40'
                            : 'border-white/15 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={item.imageDataUrl}
                          alt={item.prompt}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Transparent Quota Policy Footer */}
            <p className="text-[11px] text-slate-400">
              Requests are unlimited in ULTRON and subject to each provider&apos;s API
              limits &amp; quotas.
            </p>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Preview Lightbox */}
      {isFullscreenPreview && studio.currentResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen image preview"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsFullscreenPreview(false);
            }
          }}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-black/92 p-4"
        >
          <div className="flex w-full max-w-5xl items-center justify-between gap-3">
            <p className="truncate text-xs text-slate-300">
              {studio.currentResult.prompt} ({studio.currentResult.resolutionLabel})
            </p>
            <div className="flex items-center gap-2">
              <a
                href={studio.currentResult.imageDataUrl}
                download={downloadFilename}
                className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save Image</span>
              </a>
              <button
                type="button"
                onClick={() => setIsFullscreenPreview(false)}
                aria-label="Close fullscreen preview"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <img
            src={studio.currentResult.imageDataUrl}
            alt={studio.currentResult.prompt}
            className="max-h-[82dvh] w-auto max-w-full rounded-2xl border border-white/15 object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
