import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Box,
  Camera,
  CameraOff,
  Check,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  ImagePlus,
  Loader2,
  Monitor,
  ScanText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { PerceptionEngine } from '../core/PerceptionEngine';
import type { VisionEngine, VisionEngineState } from '../core/VisionEngine';
import { formatVisionAnalysisExport } from '../core/VisionLogic';
import type {
  DetectedObjectBox,
  OcrEngineChoice,
  VisionTab,
} from '../shared/types';

interface VisionModalProps {
  isOpen: boolean;
  visionEngine: VisionEngine;
  perceptionEngine: PerceptionEngine;
  onClose: () => void;
}

const VISION_TABS: Array<{ id: VisionTab; label: string }> = [
  { id: 'overview', label: 'Image & VQA' },
  { id: 'objects', label: 'Objects & Boxes' },
  { id: 'ocr', label: 'OCR (EN / BN)' },
  { id: 'screen', label: 'Screen & Camera' },
  { id: 'document', label: 'Documents' },
  { id: 'history', label: 'History' },
];

const BOX_COLORS = {
  high: {
    border: 'border-cyan-400',
    bg: 'bg-cyan-400/12',
    badge: 'bg-cyan-500 text-slate-950',
  },
  medium: {
    border: 'border-amber-400',
    bg: 'bg-amber-400/12',
    badge: 'bg-amber-400 text-slate-950',
  },
  low: {
    border: 'border-rose-400 border-dashed',
    bg: 'bg-rose-400/12',
    badge: 'bg-rose-400 text-slate-950',
  },
} as const;

export function VisionModal({
  isOpen,
  visionEngine,
  perceptionEngine,
  onClose,
}: VisionModalProps) {
  const [state, setState] = useState<VisionEngineState>(() =>
    visionEngine.getState(),
  );
  const [questionInput, setQuestionInput] = useState('');
  const [ocrEngine, setOcrEngine] = useState<OcrEngineChoice>('auto');
  const [ocrLangHint, setOcrLangHint] = useState('English and Bengali');
  const [docQuestion, setDocQuestion] = useState('');
  const [docSectionQuery, setDocSectionQuery] = useState('');
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  const [copiedOcr, setCopiedOcr] = useState(false);

  const modalVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const unsub = visionEngine.subscribe(setState);
    return unsub;
  }, [visionEngine]);

  useEffect(() => {
    if (!isOpen) return;
    void visionEngine.refreshHistory();
    void perceptionEngine.getCameraPermissionState().then((perm) => {
      visionEngine.setCameraStatus({
        cameraPermission: perm,
        cameraActive: perceptionEngine.isCameraActive(),
      });
    });
  }, [isOpen, visionEngine, perceptionEngine]);

  useEffect(() => {
    if (isOpen && state.cameraActive && modalVideoRef.current) {
      perceptionEngine.attachVideoElement(modalVideoRef.current);
    }
  }, [isOpen, state.cameraActive, state.activeTab, perceptionEngine]);

  if (!isOpen) return null;

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const attachment = await visionEngine.loadImageFile(file);
      perceptionEngine.setSharedVision(attachment);
    } catch {
      // Error surfaced cleanly via state.error
    }
  };

  const handleDocumentFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await visionEngine.loadDocumentFile(file);
      await visionEngine.analyzeActiveDocument({
        question: docQuestion.trim() || undefined,
        sectionQuery: docSectionQuery.trim() || undefined,
      });
    } catch {
      // Error surfaced via state.error
    }
  };

  const handleAnalyzeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!state.activeImage) {
      visionEngine.clearError();
    }
    try {
      const q = questionInput.trim();
      await visionEngine.analyzeActiveImage({
        mode:
          state.activeTab === 'objects'
            ? 'objects'
            : state.imageSourceKind === 'screen'
              ? 'screenshot'
              : q
                ? 'vqa'
                : 'general',
        question: q || undefined,
      });
    } catch {
      // Handled in engine state
    }
  };

  const handleDiagnoseScreenshot = async () => {
    try {
      await visionEngine.analyzeActiveImage({
        mode: 'screenshot',
        question:
          questionInput.trim() ||
          'Analyze this screenshot, read visible errors or UI elements, explain what is happening, and guide troubleshooting.',
      });
    } catch {
      // Handled in engine state
    }
  };

  const handleDetectObjects = async () => {
    try {
      visionEngine.setTab('objects');
      await visionEngine.analyzeActiveImage({
        mode: 'objects',
        question:
          questionInput.trim() ||
          'Detect, localize with bounding boxes, and count all clearly distinguishable objects.',
      });
    } catch {
      // Handled in engine state
    }
  };

  const handleRunOcr = async () => {
    try {
      await visionEngine.extractOcrFromActiveImage({
        engine: ocrEngine,
        languageHint: ocrLangHint.trim() || undefined,
      });
    } catch {
      // Handled in engine state
    }
  };

  const handleCopyOcr = async () => {
    if (!state.ocrResult?.fullText) return;
    try {
      await navigator.clipboard.writeText(state.ocrResult.fullText);
      setCopiedOcr(true);
      setTimeout(() => setCopiedOcr(false), 1800);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleExportTxt = (content: string, baseName: string) => {
    if (!content.trim()) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName.replace(/[^a-z0-9._-]+/gi, '-').toLowerCase()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleStartCamera = async () => {
    try {
      await perceptionEngine.startCamera(modalVideoRef.current);
      const perm = await perceptionEngine.getCameraPermissionState();
      visionEngine.setCameraStatus({ cameraActive: true, cameraPermission: perm });
    } catch {
      const perm = await perceptionEngine.getCameraPermissionState();
      visionEngine.setCameraStatus({ cameraActive: false, cameraPermission: perm });
    }
  };

  const handleStopCamera = () => {
    perceptionEngine.stopCamera();
    visionEngine.setCameraStatus({ cameraActive: false });
  };

  const handleCaptureCameraFrame = async (analyzeAfter: boolean) => {
    try {
      const snap = await perceptionEngine.captureCameraSnapshot(modalVideoRef.current);
      visionEngine.setActiveImage(snap, 'camera');
      if (analyzeAfter) {
        visionEngine.setTab('overview');
        await visionEngine.analyzeActiveImage({
          mode: questionInput.trim() ? 'vqa' : 'general',
          question: questionInput.trim() || undefined,
        });
      }
    } catch {
      // Handled gracefully
    }
  };

  const handleApprovedScreenCapture = async () => {
    visionEngine.setCapturingScreen(true);
    visionEngine.setScreenConsentPending(false);
    try {
      const snap = await perceptionEngine.captureScreenSnapshotWithPermission();
      visionEngine.setActiveImage(snap, 'screen');
      visionEngine.setCapturingScreen(false);
      visionEngine.setTab('overview');
      await visionEngine.analyzeActiveImage({
        mode: 'screenshot',
        question:
          questionInput.trim() ||
          'Look at my screen and explain what is happening, identify UI controls, and help troubleshoot any visible issues.',
      });
    } catch {
      visionEngine.setCapturingScreen(false);
    }
  };

  const handleAnalyzeDocumentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await visionEngine.analyzeActiveDocument({
        question: docQuestion.trim() || undefined,
        sectionQuery: docSectionQuery.trim() || undefined,
      });
    } catch {
      // Handled in engine state
    }
  };

  const exportBundle = formatVisionAnalysisExport({
    vision: state.analysisResult,
    ocr: state.ocrResult,
    document: state.documentResult,
  });

  const activeBoxes: DetectedObjectBox[] = state.analysisResult?.objects ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Visual Intelligence"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 backdrop-blur-md sm:p-5"
    >
      <div className="flex h-[92dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-cyan-400/25 bg-[#070b14] text-slate-100 shadow-[0_0_80px_rgba(34,211,238,0.16)]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0a101d] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
              <Eye className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold tracking-wide text-white sm:text-base">
                ULTRON Visual Intelligence
              </h2>
              <p className="text-[11px] text-slate-400">
                Screen, image, bounding-box detection, EN/BN OCR, documents & explicit-consent camera
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {state.cameraActive && (
              <span className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
                <Camera className="h-3.5 w-3.5" />
                LIVE CAMERA ON
              </span>
            )}
            {exportBundle && (
              <button
                type="button"
                onClick={() =>
                  handleExportTxt(exportBundle, state.analysisResult?.label || 'ultron-vision')
                }
                className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                <Download className="h-3.5 w-3.5 text-cyan-300" />
                <span className="hidden sm:inline">Export Report</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Visual Intelligence"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-[#080d18] px-4 py-2 sm:px-6">
          {VISION_TABS.map((tab) => {
            const active = state.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => visionEngine.setTab(tab.id)}
                className={`min-h-[36px] shrink-0 cursor-pointer rounded-xl px-3.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border border-cyan-400/45 bg-cyan-500/20 text-cyan-100'
                    : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Alerts */}
        {(state.error || state.statusNotice) && (
          <div className="space-y-2 border-b border-white/10 bg-[#0a101d]/70 px-4 py-2.5 sm:px-6">
            {state.error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-xl border border-rose-400/35 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-100"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span>{state.error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => visionEngine.clearError()}
                  className="shrink-0 cursor-pointer text-rose-200 hover:text-white"
                >
                  Dismiss
                </button>
              </div>
            )}
            {state.statusNotice && !state.error && (
              <div className="flex items-center gap-2 rounded-xl border border-cyan-400/25 bg-cyan-950/35 px-3.5 py-2 text-xs text-cyan-100">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                <span>{state.statusNotice}</span>
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Quick Visual Action Bar for visual tabs */}
          {(state.activeTab === 'overview' ||
            state.activeTab === 'objects' ||
            state.activeTab === 'ocr') && (
            <div className="mb-5 rounded-2xl border border-white/10 bg-[#0b1120] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25">
                    <ImagePlus className="h-4 w-4 text-cyan-300" />
                    <span>Upload Image / Screenshot</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleImageFileChange}
                      className="sr-only"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      visionEngine.setTab('screen');
                      visionEngine.setScreenConsentPending(true);
                    }}
                    className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-indigo-400/35 bg-indigo-500/15 px-3.5 text-xs font-medium text-indigo-100 hover:bg-indigo-500/25"
                  >
                    <Monitor className="h-4 w-4 text-indigo-300" />
                    <span>Analyze Screen</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => visionEngine.setTab('screen')}
                    className="flex min-h-[38px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                  >
                    <Camera className="h-4 w-4 text-emerald-300" />
                    <span>{state.cameraActive ? 'Camera Active' : 'Camera Feed'}</span>
                  </button>
                </div>

                {state.activeImage && (
                  <span className="text-xs text-slate-400">
                    Active: <strong className="text-slate-200">{state.activeImage.label}</strong>
                  </span>
                )}
              </div>

              {state.activeTab !== 'ocr' && (
                <form
                  onSubmit={handleAnalyzeSubmit}
                  className="mt-3 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    value={questionInput}
                    onChange={(e) => setQuestionInput(e.target.value)}
                    placeholder="Ask ULTRON about this image, UI, objects, errors, or troubleshooting..."
                    className="min-h-[42px] flex-1 rounded-xl border border-white/15 bg-[#060a13] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={state.isAnalyzing}
                      className="flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {state.isAnalyzing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      <span>Analyze / Ask</span>
                    </button>
                    <button
                      type="button"
                      disabled={state.isAnalyzing}
                      onClick={handleDiagnoseScreenshot}
                      className="flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/15 px-3.5 text-xs font-medium text-fuchsia-100 hover:bg-fuchsia-500/25 disabled:opacity-50"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      <span>Troubleshoot UI</span>
                    </button>
                    <button
                      type="button"
                      disabled={state.isAnalyzing}
                      onClick={handleDetectObjects}
                      className="flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      <Box className="h-3.5 w-3.5" />
                      <span>Detect Objects</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 1: IMAGE & VQA */}
          {state.activeTab === 'overview' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Active Visual Input
                  </h3>
                  {state.activeImage ? (
                    <div className="space-y-3">
                      <img
                        src={state.activeImage.dataUrl}
                        alt={state.activeImage.label}
                        className="max-h-[380px] w-full rounded-xl border border-white/10 bg-black/50 object-contain"
                      />
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span className="truncate">{state.activeImage.label}</span>
                        <span className="uppercase text-cyan-300">{state.imageSourceKind}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#070b14] p-6 text-center">
                      <ImagePlus className="mb-3 h-8 w-8 text-slate-500" />
                      <p className="text-sm font-medium text-slate-200">
                        No visual input provided yet
                      </p>
                      <p className="mt-1 max-w-xs text-xs text-slate-400">
                        Upload an image or screenshot, request screen capture, or capture a camera frame above. ULTRON never claims to see unprovided inputs.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 lg:col-span-7">
                {state.analysisResult ? (
                  <>
                    <div className="rounded-2xl border border-cyan-400/25 bg-[#0b1120] p-4">
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                          Visual Answer & Summary
                        </h3>
                        <span className="text-[11px] uppercase text-slate-400">
                          Mode: {state.analysisResult.mode}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                        {state.analysisResult.answer || state.analysisResult.summary}
                      </p>
                      {state.analysisResult.sceneDescription &&
                        state.analysisResult.sceneDescription !== state.analysisResult.answer && (
                          <p className="mt-2.5 border-t border-white/10 pt-2.5 text-xs leading-relaxed text-slate-300">
                            {state.analysisResult.sceneDescription}
                          </p>
                        )}
                      {state.analysisResult.appContext && (
                        <p className="mt-2 text-xs text-cyan-200">
                          Detected Interface: {state.analysisResult.appContext}
                        </p>
                      )}
                    </div>

                    {state.analysisResult.uncertaintyNotes.length > 0 && (
                      <div className="rounded-2xl border border-amber-400/30 bg-amber-950/25 p-4">
                        <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                          <ShieldAlert className="h-4 w-4" />
                          Honesty & Uncertainty Notes
                        </h4>
                        <ul className="list-disc space-y-1 pl-4 text-xs text-amber-100/90">
                          {state.analysisResult.uncertaintyNotes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(state.analysisResult.errorsDetected.length > 0 ||
                      state.analysisResult.troubleshootingSteps.length > 0) && (
                      <div className="rounded-2xl border border-rose-400/25 bg-[#120c18] p-4 space-y-3">
                        {state.analysisResult.errorsDetected.length > 0 && (
                          <div>
                            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-rose-300">
                              Errors & Issues Found
                            </h4>
                            <ul className="list-disc space-y-1 pl-4 text-xs text-rose-100">
                              {state.analysisResult.errorsDetected.map((err, idx) => (
                                <li key={idx}>{err}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {state.analysisResult.troubleshootingSteps.length > 0 && (
                          <div>
                            <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                              Troubleshooting Guidance
                            </h4>
                            <ol className="list-decimal space-y-1 pl-4 text-xs text-slate-200">
                              {state.analysisResult.troubleshootingSteps.map((step, idx) => (
                                <li key={idx}>{step}</li>
                              ))}
                            </ol>
                          </div>
                        )}
                      </div>
                    )}

                    {state.analysisResult.uiElements.length > 0 && (
                      <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                        <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                          Visible UI Controls & Elements
                        </h4>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {state.analysisResult.uiElements.map((el, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-white/10 bg-[#070b14] p-2.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-cyan-200">
                                  {el.label}
                                </span>
                                <span className="text-[10px] uppercase text-slate-400">
                                  {el.elementType}
                                </span>
                              </div>
                              <p className="mt-1 text-slate-300">{el.purpose}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {(state.analysisResult.colorsAndShapes.length > 0 ||
                      state.analysisResult.visualDetails.length > 0) && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        {state.analysisResult.colorsAndShapes.length > 0 && (
                          <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                              Colors & Shapes
                            </h4>
                            <ul className="space-y-1 text-xs text-slate-200">
                              {state.analysisResult.colorsAndShapes.map((c, idx) => (
                                <li key={idx}>• {c}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {state.analysisResult.visualDetails.length > 0 && (
                          <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                              Visual Details
                            </h4>
                            <ul className="space-y-1 text-xs text-slate-200">
                              {state.analysisResult.visualDetails.map((d, idx) => (
                                <li key={idx}>• {d}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex min-h-[240px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0b1120] p-6 text-center">
                    <Eye className="mb-2.5 h-7 w-7 text-cyan-400/70" />
                    <p className="text-sm font-medium text-slate-200">
                      Ready to Inspect Images, Screenshots & UIs
                    </p>
                    <p className="mt-1 max-w-md text-xs text-slate-400">
                      Load an image above and click Analyze / Ask, Troubleshoot UI, or Detect Objects.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: OBJECTS & BOUNDING BOXES */}
          {state.activeTab === 'objects' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Bounding Box Overlay ([ymin, xmin, ymax, xmax] normalized)
                    </h3>
                    <button
                      type="button"
                      onClick={handleDetectObjects}
                      disabled={!state.activeImage || state.isAnalyzing}
                      className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                    >
                      {state.isAnalyzing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Box className="h-3.5 w-3.5" />
                      )}
                      <span>Run Detection</span>
                    </button>
                  </div>

                  {state.activeImage ? (
                    <div className="relative mx-auto inline-block w-full overflow-hidden rounded-xl border border-white/10 bg-black">
                      <img
                        src={state.activeImage.dataUrl}
                        alt={state.activeImage.label}
                        className="block h-auto w-full object-contain"
                      />
                      {activeBoxes.map((obj) => {
                        const [ymin, xmin, ymax, xmax] = obj.box2d;
                        const top = `${ymin / 10}%`;
                        const left = `${xmin / 10}%`;
                        const height = `${Math.max(1, ymax - ymin) / 10}%`;
                        const width = `${Math.max(1, xmax - xmin) / 10}%`;
                        const palette = BOX_COLORS[obj.confidenceLevel];
                        const isSelected = selectedBoxId === obj.id;
                        return (
                          <button
                            key={obj.id}
                            type="button"
                            onClick={() => setSelectedBoxId(obj.id)}
                            style={{ top, left, width, height }}
                            className={`absolute cursor-pointer border-2 transition-all ${palette.border} ${palette.bg} ${
                              isSelected ? 'ring-2 ring-white' : ''
                            }`}
                          >
                            <span
                              className={`absolute -top-5 left-0 truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold shadow ${palette.badge}`}
                            >
                              {obj.label} ({Math.round(obj.confidence * 100)}%)
                              {obj.uncertain ? ' ?' : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#070b14] p-6 text-xs text-slate-400">
                      Upload an image or capture a frame to inspect object bounding boxes.
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                  <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    Object Counts ({activeBoxes.length} total)
                  </h4>
                  {state.analysisResult?.objectCounts?.length ? (
                    <div className="grid grid-cols-2 gap-2">
                      {state.analysisResult.objectCounts.map((item) => (
                        <div
                          key={item.label}
                          className="flex items-center justify-between rounded-xl border border-white/10 bg-[#070b14] px-3 py-2 text-xs"
                        >
                          <span className="capitalize text-slate-200">{item.label}</span>
                          <span className="font-mono-tabular font-semibold text-cyan-300">
                            {item.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Click “Detect Objects” or “Run Detection” to localize and count objects.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                  <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Detected Items & Confidence
                  </h4>
                  <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
                    {activeBoxes.map((obj) => (
                      <div
                        key={obj.id}
                        onClick={() => setSelectedBoxId(obj.id)}
                        className={`cursor-pointer rounded-xl border p-2.5 text-xs transition-colors ${
                          selectedBoxId === obj.id
                            ? 'border-cyan-400/60 bg-cyan-500/15'
                            : 'border-white/10 bg-[#070b14] hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{obj.label}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              obj.confidenceLevel === 'high'
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : obj.confidenceLevel === 'medium'
                                  ? 'bg-amber-500/20 text-amber-200'
                                  : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {Math.round(obj.confidence * 100)}% {obj.confidenceLevel}
                          </span>
                        </div>
                        <p className="font-mono-tabular mt-1 text-[11px] text-slate-400">
                          Box: [{obj.box2d.join(', ')}]
                        </p>
                        {obj.uncertain && (
                          <p className="mt-1 text-[11px] text-amber-300">
                            Uncertain / partially occluded{obj.note ? `: ${obj.note}` : ''}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: OCR (ENGLISH & BENGALI) */}
          {state.activeTab === 'ocr' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-5">
                <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4 space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                    OCR Extraction Settings
                  </h3>
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">
                      OCR Engine
                    </label>
                    <select
                      value={ocrEngine}
                      onChange={(e) => setOcrEngine(e.target.value as OcrEngineChoice)}
                      className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#070b14] px-3 text-xs text-white focus:border-cyan-400/50 focus:outline-none"
                    >
                      <option value="auto">Auto (Gemini Vision + Tesseract Fallback)</option>
                      <option value="gemini">Gemini Multimodal Vision OCR</option>
                      <option value="tesseract">Tesseract Local WASM OCR</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-300">
                      Language Hint (supports English & বাংলা)
                    </label>
                    <input
                      type="text"
                      value={ocrLangHint}
                      onChange={(e) => setOcrLangHint(e.target.value)}
                      placeholder="English and Bengali"
                      className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#070b14] px-3 text-xs text-white focus:border-cyan-400/50 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!state.activeImage || state.isExtractingOcr}
                    onClick={handleRunOcr}
                    className="flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {state.isExtractingOcr ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ScanText className="h-4 w-4" />
                    )}
                    <span>Extract English / বাংলা Text</span>
                  </button>
                </div>

                {state.activeImage && (
                  <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-3">
                    <img
                      src={state.activeImage.dataUrl}
                      alt={state.activeImage.label}
                      className="max-h-[260px] w-full rounded-xl object-contain"
                    />
                  </div>
                )}
              </div>

              <div className="lg:col-span-7">
                <div className="flex h-full flex-col rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                        Extracted Text Output
                      </h3>
                      {state.ocrResult && (
                        <p className="text-[11px] text-slate-400">
                          Engine: {state.ocrResult.engineUsed} · Language:{' '}
                          {state.ocrResult.languageDetected}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!state.ocrResult?.fullText}
                        onClick={handleCopyOcr}
                        className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-40"
                      >
                        {copiedOcr ? (
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedOcr ? 'Copied' : 'Copy Text'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={!state.ocrResult?.fullText}
                        onClick={() =>
                          handleExportTxt(
                            state.ocrResult?.fullText || '',
                            `${state.ocrResult?.label || 'ocr'}-text`,
                          )
                        }
                        className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3 text-xs text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export .txt</span>
                      </button>
                    </div>
                  </div>

                  <textarea
                    readOnly
                    value={
                      state.ocrResult?.fullText ||
                      'No OCR text extracted yet. Never invented—upload an image or screenshot with text and click Extract English / বাংলা Text.'
                    }
                    className="min-h-[300px] w-full flex-1 resize-none rounded-xl border border-white/10 bg-[#060a13] p-3.5 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none"
                  />

                  {state.ocrResult?.uncertainSegments?.length ? (
                    <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-950/30 p-3 text-xs text-amber-100">
                      <strong>Uncertain / Illegible Regions:</strong>{' '}
                      {state.ocrResult.uncertainSegments.join('; ')}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SCREEN & CAMERA (EXPLICIT PERMISSION GATES) */}
          {state.activeTab === 'screen' && (
            <div className="grid gap-5 md:grid-cols-2">
              {/* Screen Sharing Explicit Consent Card */}
              <div
                className={`rounded-2xl border p-5 space-y-4 ${
                  state.screenConsentPending
                    ? 'border-cyan-400/55 bg-cyan-950/20'
                    : 'border-white/10 bg-[#0b1120]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
                    <Monitor className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Screen Understanding (Explicit Permission)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      ULTRON never watches your screen secretly. Clicking below opens your browser’s explicit screen-selection prompt, captures one frame in memory, stops sharing immediately, and analyzes visible UIs or errors.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#070b14] p-3 text-xs text-slate-300">
                  <div className="flex items-center gap-2 font-medium text-cyan-200">
                    <ShieldCheck className="h-4 w-4 text-emerald-300" />
                    <span>Zero Background Recording</span>
                  </div>
                  <p className="mt-1 text-slate-400">
                    Raw screen captures stay in memory only for the current session and are never written to disk.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={state.isCapturingScreen}
                    onClick={handleApprovedScreenCapture}
                    className="flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50"
                  >
                    {state.isCapturingScreen ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Monitor className="h-4 w-4" />
                    )}
                    <span>Allow ULTRON to capture a single frame</span>
                  </button>

                  {state.screenConsentPending && (
                    <button
                      type="button"
                      onClick={() => visionEngine.setScreenConsentPending(false)}
                      className="min-h-[42px] cursor-pointer rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-slate-300 hover:bg-white/10"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Camera Explicit Permission Card */}
              <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                      <Camera className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Camera Vision (Manual Toggle Only)
                      </h3>
                      <p className="mt-1 text-xs text-slate-300">
                        Camera Permission:{' '}
                        <span className="font-semibold uppercase text-cyan-200">
                          {state.cameraPermission}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#060a13]">
                  {state.cameraActive ? (
                    <video
                      ref={modalVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-52 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-52 flex-col items-center justify-center p-4 text-center">
                      <CameraOff className="mb-2 h-7 w-7 text-slate-500" />
                      <p className="text-xs font-medium text-slate-300">
                        Camera is OFF
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        ULTRON cannot see your camera until you explicitly click Start Camera.
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!state.cameraActive ? (
                    <button
                      type="button"
                      onClick={handleStartCamera}
                      className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-4 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30"
                    >
                      <Camera className="h-4 w-4" />
                      <span>Start Camera</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleStopCamera}
                        className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
                      >
                        <CameraOff className="h-4 w-4" />
                        <span>Stop Camera</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCaptureCameraFrame(false)}
                        className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-medium text-slate-100 hover:bg-white/10"
                      >
                        <Camera className="h-4 w-4 text-cyan-300" />
                        <span>Capture Frame</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCaptureCameraFrame(true)}
                        className="flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>Capture & Analyze</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: DOCUMENTS (.PDF, .DOCX, .TXT, .MD, .CSV, .XLSX) */}
          {state.activeTab === 'document' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30">
                    <Upload className="h-4 w-4 text-cyan-300" />
                    <span>Upload Document (PDF, DOCX, TXT, MD, CSV, XLSX)</span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt,.md,.markdown,.csv,.xlsx"
                      onChange={handleDocumentFileChange}
                      className="sr-only"
                    />
                  </label>
                  {state.activeDocument && (
                    <div className="flex items-center gap-2 text-xs text-slate-300">
                      <FileText className="h-4 w-4 text-cyan-300" />
                      <span>{state.activeDocument.filename}</span>
                      <span className="text-slate-500">
                        ({Math.max(1, Math.round(state.activeDocument.sizeBytes / 1024))} KB)
                      </span>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleAnalyzeDocumentSubmit}
                  className="mt-3 grid gap-2.5 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    value={docQuestion}
                    onChange={(e) => setDocQuestion(e.target.value)}
                    placeholder="Ask a question about this document (or leave empty to summarize)..."
                    className="min-h-[42px] rounded-xl border border-white/15 bg-[#060a13] px-3.5 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none sm:col-span-6"
                  />
                  <div className="relative sm:col-span-4">
                    <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      value={docSectionQuery}
                      onChange={(e) => setDocSectionQuery(e.target.value)}
                      placeholder="Search sections / keywords..."
                      className="min-h-[42px] w-full rounded-xl border border-white/15 bg-[#060a13] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={!state.activeDocument || state.isAnalyzingDocument}
                    className="flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2"
                  >
                    {state.isAnalyzingDocument ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                    <span>Analyze</span>
                  </button>
                </form>
              </div>

              {state.documentResult ? (
                <div className="space-y-4">
                  {state.documentResult.missingInfoNotice && (
                    <div className="flex items-start gap-2 rounded-xl border border-amber-400/35 bg-amber-950/35 p-3.5 text-xs text-amber-100">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <span>{state.documentResult.missingInfoNotice}</span>
                    </div>
                  )}

                  <div className="rounded-2xl border border-cyan-400/25 bg-[#0b1120] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                        {state.documentResult.filename} ({state.documentResult.documentKind.toUpperCase()})
                      </h3>
                      <span className="text-[11px] text-slate-400">
                        {state.documentResult.totalCharacters.toLocaleString()} chars ·{' '}
                        {state.documentResult.sections.length} section(s) ·{' '}
                        {state.documentResult.tables.length} table(s)
                        {state.documentResult.usedVisualPdfScan ? ' · Scanned PDF OCR' : ''}
                      </span>
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-100">
                      {state.documentResult.summary}
                    </p>
                    {state.documentResult.answer && (
                      <div className="mt-3 rounded-xl border border-cyan-400/20 bg-[#070b14] p-3">
                        <h4 className="mb-1 text-xs font-semibold text-cyan-200">
                          Answer
                        </h4>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                          {state.documentResult.answer}
                        </p>
                      </div>
                    )}
                  </div>

                  {(state.documentResult.keyInformation.length > 0 ||
                    state.documentResult.complexExplanations.length > 0) && (
                    <div className="grid gap-4 md:grid-cols-2">
                      {state.documentResult.keyInformation.length > 0 && (
                        <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                            Key Information
                          </h4>
                          <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-200">
                            {state.documentResult.keyInformation.map((k, idx) => (
                              <li key={idx}>{k}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {state.documentResult.complexExplanations.length > 0 && (
                        <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                            Complex Parts Explained Simply
                          </h4>
                          <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-200">
                            {state.documentResult.complexExplanations.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {state.documentResult.matchingSections.length > 0 && (
                    <div className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                      <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                        Matching Sections
                      </h4>
                      <div className="space-y-2.5">
                        {state.documentResult.matchingSections.map((sec, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl border border-white/10 bg-[#070b14] p-3 text-xs"
                          >
                            <p className="font-semibold text-white">{sec.heading}</p>
                            <p className="mt-1 whitespace-pre-wrap text-slate-300">
                              {sec.excerpt}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {state.documentResult.tables.length > 0 && (
                    <div className="space-y-3">
                      {state.documentResult.tables.map((tbl, idx) => (
                        <div
                          key={idx}
                          className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b1120] p-4"
                        >
                          <h4 className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                            <FileSpreadsheet className="h-4 w-4" />
                            <span>{tbl.title}</span>
                          </h4>
                          <div className="overflow-x-auto rounded-xl border border-white/10">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead className="bg-white/5 text-slate-200">
                                <tr>
                                  {tbl.headers.map((h, hIdx) => (
                                    <th
                                      key={hIdx}
                                      className="border-b border-white/10 px-3 py-2 font-semibold"
                                    >
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/10 text-slate-300">
                                {tbl.rows.slice(0, 50).map((row, rIdx) => (
                                  <tr key={rIdx} className="hover:bg-white/[0.03]">
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx} className="px-3 py-2">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {state.documentResult.extractedTextPreview && (
                    <details className="rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                      <summary className="cursor-pointer text-xs font-semibold text-slate-300">
                        View Extracted Document Text Preview
                      </summary>
                      <pre className="mt-3 max-h-[260px] overflow-auto whitespace-pre-wrap rounded-xl bg-[#060a13] p-3 font-mono text-[11px] text-slate-300">
                        {state.documentResult.extractedTextPreview}
                      </pre>
                    </details>
                  )}
                </div>
              ) : (
                <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0b1120] p-6 text-center">
                  <FileText className="mb-2.5 h-7 w-7 text-slate-500" />
                  <p className="text-sm font-medium text-slate-200">
                    No document analyzed yet
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-400">
                    Upload a PDF (text or scanned), DOCX, TXT, Markdown, CSV, or XLSX file to summarize, extract tables, search sections, and ask grounded questions.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: PRIVACY-SAFE HISTORY */}
          {state.activeTab === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1120] p-4">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  <p className="text-xs text-slate-300">
                    Privacy guarantee: only redacted text summaries are saved here—raw uploaded images, screenshots, and documents are never stored on disk.
                  </p>
                </div>
                {state.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void visionEngine.clearHistory()}
                    className="flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 text-xs font-medium text-rose-200 hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear All</span>
                  </button>
                )}
              </div>

              {state.history.length > 0 ? (
                <div className="space-y-2.5">
                  {state.history.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1120] p-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-cyan-200">
                            {item.kind}
                          </span>
                          <span className="truncate text-xs font-semibold text-white">
                            {item.label}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {item.question && (
                          <p className="text-xs text-cyan-200">Q: {item.question}</p>
                        )}
                        <p className="text-xs leading-relaxed text-slate-300">
                          {item.summary}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void visionEngine.deleteHistoryItem(item.id)}
                        aria-label={`Delete history item ${item.label}`}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[200px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#0b1120] p-6 text-center">
                  <History className="mb-2 h-7 w-7 text-slate-500" />
                  <p className="text-xs text-slate-400">No Vision history recorded yet.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
