import type {
  CameraPermissionState,
  OcrEngineChoice,
  OcrExtractionResult,
  VisionAnalysisMode,
  VisionAnalysisResponse,
  VisionAttachment,
  VisionDocumentAnalysisResponse,
  VisionHistoryEntry,
  VisionSourceKind,
  VisionTab,
} from '../shared/types';
import {
  MAX_VISION_DOCUMENT_BYTES,
  MAX_VISION_IMAGE_BYTES,
  validateVisionDocumentInput,
} from './VisionLogic';

export interface ActiveVisionDocument {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64?: string;
  rawText?: string;
}

export interface VisionEngineState {
  activeTab: VisionTab;
  activeImage: VisionAttachment | null;
  imageSourceKind: VisionSourceKind;
  activeDocument: ActiveVisionDocument | null;
  cameraPermission: CameraPermissionState;
  cameraActive: boolean;
  screenConsentPending: boolean;
  isAnalyzing: boolean;
  isExtractingOcr: boolean;
  isAnalyzingDocument: boolean;
  isCapturingScreen: boolean;
  analysisResult: VisionAnalysisResponse | null;
  ocrResult: OcrExtractionResult | null;
  documentResult: VisionDocumentAnalysisResponse | null;
  history: VisionHistoryEntry[];
  error: string | null;
  statusNotice: string | null;
}

export type VisionEngineListener = (state: VisionEngineState) => void;

export class VisionEngine {
  private state: VisionEngineState = {
    activeTab: 'overview',
    activeImage: null,
    imageSourceKind: 'upload',
    activeDocument: null,
    cameraPermission: 'prompt',
    cameraActive: false,
    screenConsentPending: false,
    isAnalyzing: false,
    isExtractingOcr: false,
    isAnalyzingDocument: false,
    isCapturingScreen: false,
    analysisResult: null,
    ocrResult: null,
    documentResult: null,
    history: [],
    error: null,
    statusNotice: null,
  };

  private listeners = new Set<VisionEngineListener>();

  public getState(): VisionEngineState {
    return {
      ...this.state,
      history: [...this.state.history],
    };
  }

  public subscribe(listener: VisionEngineListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setTab(tab: VisionTab): void {
    if (this.state.activeTab === tab) return;
    this.patch({ activeTab: tab, error: null });
  }

  public setCameraStatus(params: {
    cameraActive?: boolean;
    cameraPermission?: CameraPermissionState;
  }): void {
    this.patch({
      ...(params.cameraActive !== undefined ? { cameraActive: params.cameraActive } : {}),
      ...(params.cameraPermission !== undefined
        ? { cameraPermission: params.cameraPermission }
        : {}),
    });
  }

  public setScreenConsentPending(pending: boolean): void {
    this.patch({ screenConsentPending: pending, error: null });
  }

  public setCapturingScreen(capturing: boolean): void {
    this.patch({ isCapturingScreen: capturing });
  }

  public setActiveImage(
    attachment: VisionAttachment | null,
    sourceKind: VisionSourceKind = 'upload',
  ): void {
    this.patch({
      activeImage: attachment,
      imageSourceKind: attachment ? sourceKind : 'upload',
      error: null,
    });
  }

  public clearError(): void {
    this.patch({ error: null, statusNotice: null });
  }

  public async loadImageFile(file: File): Promise<VisionAttachment> {
    if (!file.type.startsWith('image/')) {
      const msg = 'Unsupported image file. Please select PNG, JPEG, WebP, or GIF.';
      this.patch({ error: msg });
      throw new Error(msg);
    }
    if (file.size > MAX_VISION_IMAGE_BYTES) {
      const msg = `Image exceeds maximum size (${Math.round(MAX_VISION_IMAGE_BYTES / (1024 * 1024))} MB).`;
      this.patch({ error: msg });
      throw new Error(msg);
    }

    const dataUrl = await readAsDataUrl(file);
    const base64Jpeg = dataUrl.split(',')[1] ?? '';
    const attachment: VisionAttachment = {
      id: `vimg-${Date.now()}`,
      dataUrl,
      base64Jpeg,
      label: file.name || 'Uploaded image',
      source: 'upload',
      timestamp: Date.now(),
    };
    this.patch({
      activeImage: attachment,
      imageSourceKind: 'upload',
      analysisResult: null,
      ocrResult: null,
      error: null,
      statusNotice: `Loaded "${attachment.label}" ready for inspection.`,
    });
    return attachment;
  }

  public async loadDocumentFile(file: File): Promise<ActiveVisionDocument> {
    const check = validateVisionDocumentInput({
      filename: file.name,
      mimeType: file.type,
      byteSize: file.size,
    });
    if (!check.ok) {
      this.patch({ error: check.error ?? 'Unsupported document.' });
      throw new Error(check.error ?? 'Unsupported document.');
    }
    if (file.size > MAX_VISION_DOCUMENT_BYTES) {
      const msg = `Document exceeds ${Math.round(MAX_VISION_DOCUMENT_BYTES / (1024 * 1024))} MB limit.`;
      this.patch({ error: msg });
      throw new Error(msg);
    }

    const isTextNative =
      check.documentKind === 'txt' ||
      check.documentKind === 'markdown' ||
      check.documentKind === 'csv';

    let doc: ActiveVisionDocument;
    if (isTextNative) {
      const rawText = await file.text();
      doc = {
        filename: file.name,
        mimeType: file.type || 'text/plain',
        sizeBytes: file.size,
        rawText,
      };
    } else {
      const dataUrl = await readAsDataUrl(file);
      const contentBase64 = dataUrl.split(',')[1] ?? '';
      doc = {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        contentBase64,
      };
    }

    this.patch({
      activeDocument: doc,
      documentResult: null,
      error: null,
      statusNotice: `Loaded document "${doc.filename}".`,
    });
    return doc;
  }

  public setActiveDocumentDirect(doc: ActiveVisionDocument): void {
    this.patch({
      activeDocument: doc,
      documentResult: null,
      error: null,
    });
  }

  public async analyzeActiveImage(params: {
    mode?: VisionAnalysisMode;
    question?: string;
    responseLanguage?: string;
  }): Promise<VisionAnalysisResponse> {
    const img = this.state.activeImage;
    if (!img) {
      const msg =
        'No image, screenshot, or camera frame is loaded yet. Upload an image, capture a camera frame, or share your screen first.';
      this.patch({ error: msg });
      throw new Error(msg);
    }

    this.patch({ isAnalyzing: true, error: null, statusNotice: null });
    try {
      const res = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrlOrBase64: img.dataUrl,
          mode: params.mode ?? 'general',
          source: this.state.imageSourceKind,
          label: img.label,
          question: params.question?.trim() || undefined,
          responseLanguage: params.responseLanguage,
        }),
      });
      const json = (await res.json()) as VisionAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Vision analysis failed (${res.status}).`);
      }

      this.patch({
        analysisResult: json,
        isAnalyzing: false,
        statusNotice:
          params.mode === 'objects'
            ? `Detected ${json.objects.length} object(s).`
            : 'Visual analysis updated.',
      });
      void this.refreshHistory();
      return json;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Visual analysis failed.';
      this.patch({ isAnalyzing: false, error: msg });
      throw err;
    }
  }

  public async extractOcrFromActiveImage(params?: {
    engine?: OcrEngineChoice;
    languageHint?: string;
  }): Promise<OcrExtractionResult> {
    const img = this.state.activeImage;
    if (!img) {
      const msg =
        'No image or screenshot is loaded yet. Upload an image or capture your screen before extracting text.';
      this.patch({ error: msg });
      throw new Error(msg);
    }

    this.patch({ isExtractingOcr: true, error: null, statusNotice: null });
    try {
      const res = await fetch('/api/vision/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrlOrBase64: img.dataUrl,
          label: img.label,
          engine: params?.engine ?? 'auto',
          languageHint: params?.languageHint,
        }),
      });
      const json = (await res.json()) as OcrExtractionResult & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `OCR failed (${res.status}).`);
      }

      this.patch({
        ocrResult: json,
        isExtractingOcr: false,
        statusNotice: json.fullText
          ? `Extracted ${json.fullText.length} characters (${json.languageDetected}).`
          : 'No legible text found in this image.',
      });
      void this.refreshHistory();
      return json;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR extraction failed.';
      this.patch({ isExtractingOcr: false, error: msg });
      throw err;
    }
  }

  public async analyzeActiveDocument(params?: {
    question?: string;
    sectionQuery?: string;
    responseLanguage?: string;
  }): Promise<VisionDocumentAnalysisResponse> {
    const doc = this.state.activeDocument;
    if (!doc) {
      const msg =
        'No document is uploaded yet. Upload a PDF, DOCX, TXT, Markdown, CSV, or XLSX file first.';
      this.patch({ error: msg });
      throw new Error(msg);
    }

    this.patch({ isAnalyzingDocument: true, error: null, statusNotice: null });
    try {
      const res = await fetch('/api/vision/document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: doc.filename,
          mimeType: doc.mimeType,
          contentBase64: doc.contentBase64,
          rawText: doc.rawText,
          question: params?.question?.trim() || undefined,
          sectionQuery: params?.sectionQuery?.trim() || undefined,
          responseLanguage: params?.responseLanguage,
        }),
      });
      const json = (await res.json()) as VisionDocumentAnalysisResponse & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || `Document analysis failed (${res.status}).`);
      }

      this.patch({
        documentResult: json,
        isAnalyzingDocument: false,
        statusNotice: `Analyzed "${json.filename}" (${json.sections.length} section(s), ${json.tables.length} table(s)).`,
      });
      void this.refreshHistory();
      return json;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Document analysis failed.';
      this.patch({ isAnalyzingDocument: false, error: msg });
      throw err;
    }
  }

  public async refreshHistory(limit = 40): Promise<VisionHistoryEntry[]> {
    try {
      const res = await fetch(`/api/vision/history?limit=${limit}`);
      if (!res.ok) return this.state.history;
      const json = (await res.json()) as { history?: VisionHistoryEntry[] };
      const list = Array.isArray(json.history) ? json.history : [];
      this.patch({ history: list });
      return list;
    } catch {
      return this.state.history;
    }
  }

  public async deleteHistoryItem(id: string): Promise<void> {
    const res = await fetch(`/api/vision/history/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const json = (await res.json()) as { history?: VisionHistoryEntry[] };
      this.patch({ history: Array.isArray(json.history) ? json.history : [] });
    }
  }

  public async clearHistory(): Promise<void> {
    const res = await fetch('/api/vision/history', { method: 'DELETE' });
    if (res.ok) {
      this.patch({ history: [] });
    }
  }

  private patch(next: Partial<VisionEngineState>): void {
    this.state = {
      ...this.state,
      ...next,
    };
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
