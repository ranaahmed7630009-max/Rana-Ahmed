import type { CameraPermissionState, VisionAttachment } from '../shared/types';

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge = 768,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    return { width: maxEdge, height: maxEdge };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function canEmitVideoFrame(
  lastSentAtMs: number,
  nowMs: number,
  minIntervalMs = 1000,
): boolean {
  return nowMs - lastSentAtMs >= minIntervalMs;
}

export class PerceptionEngine {
  private cameraStream: MediaStream | null = null;
  private frameInterval: ReturnType<typeof setInterval> | null = null;
  private lastFrameSentAt = 0;
  private sharedVision: VisionAttachment | null = null;
  private onCameraFrame?: (base64Jpeg: string) => void;
  private onVisionChange?: (attachment: VisionAttachment | null) => void;
  private onCameraStateChange?: (enabled: boolean, stream: MediaStream | null) => void;

  public configure(handlers: {
    onCameraFrame?: (base64Jpeg: string) => void;
    onVisionChange?: (attachment: VisionAttachment | null) => void;
    onCameraStateChange?: (enabled: boolean, stream: MediaStream | null) => void;
  }): void {
    this.onCameraFrame = handlers.onCameraFrame;
    this.onVisionChange = handlers.onVisionChange;
    this.onCameraStateChange = handlers.onCameraStateChange;
  }

  public getSharedVision(): VisionAttachment | null {
    return this.sharedVision;
  }

  public setSharedVision(attachment: VisionAttachment | null): void {
    this.sharedVision = attachment;
    this.onVisionChange?.(attachment);
  }

  public getCameraStream(): MediaStream | null {
    return this.cameraStream;
  }

  public isCameraActive(): boolean {
    return this.cameraStream !== null;
  }

  public async getCameraPermissionState(): Promise<CameraPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unsupported';
    }
    try {
      if (navigator.permissions?.query) {
        const res = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        if (
          res.state === 'granted' ||
          res.state === 'denied' ||
          res.state === 'prompt'
        ) {
          return res.state;
        }
      }
    } catch {
      // Some browsers reject querying camera permissions cleanly
    }
    return this.cameraStream ? 'granted' : 'prompt';
  }

  public async startCamera(videoElement?: HTMLVideoElement | null): Promise<MediaStream> {
    if (this.cameraStream) {
      return this.cameraStream;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera capture is not supported in this browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'environment',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    this.cameraStream = stream;
    if (videoElement) {
      videoElement.srcObject = stream;
      await videoElement.play().catch(() => {});
    }

    this.onCameraStateChange?.(true, stream);
    this.startFramePump(videoElement ?? null);
    return stream;
  }

  public attachVideoElement(videoElement: HTMLVideoElement | null): void {
    if (!videoElement || !this.cameraStream) return;
    if (videoElement.srcObject !== this.cameraStream) {
      videoElement.srcObject = this.cameraStream;
      void videoElement.play().catch(() => {});
    }
    this.startFramePump(videoElement);
  }

  public stopCamera(): void {
    if (this.frameInterval !== null) {
      clearInterval(this.frameInterval);
      this.frameInterval = null;
    }

    if (this.cameraStream) {
      for (const track of this.cameraStream.getTracks()) {
        track.stop();
      }
      this.cameraStream = null;
    }

    this.onCameraStateChange?.(false, null);
  }

  public async captureCameraSnapshot(
    videoElement?: HTMLVideoElement | null,
  ): Promise<VisionAttachment> {
    if (!this.cameraStream) {
      throw new Error(
        'Camera is currently off. Turn on your camera with explicit permission before capturing a frame.',
      );
    }

    const video = videoElement ?? (await createTempVideoFromStream(this.cameraStream));
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    const scaled = computeScaledDimensions(width, height, 1280);
    const canvas = document.createElement('canvas');
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable for camera capture.');
    }
    ctx.drawImage(video, 0, 0, scaled.width, scaled.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64Jpeg = dataUrl.split(',')[1] ?? '';
    if (!base64Jpeg) {
      throw new Error('Could not capture frame from active camera feed.');
    }

    const attachment: VisionAttachment = {
      id: `cam-${Date.now()}`,
      dataUrl,
      base64Jpeg,
      label: `Camera snapshot (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
      source: 'camera',
      timestamp: Date.now(),
    };
    this.sharedVision = attachment;
    this.onVisionChange?.(attachment);
    return attachment;
  }

  public async captureScreenSnapshotWithPermission(): Promise<VisionAttachment> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getDisplayMedia
    ) {
      throw new Error(
        'Screen sharing is unavailable in this browser. Upload a screenshot image or capture via PC Control instead.',
      );
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
      audio: false,
    });

    try {
      const video = await createTempVideoFromStream(stream);
      const scaled = computeScaledDimensions(
        video.videoWidth || 1280,
        video.videoHeight || 720,
        1440,
      );
      const canvas = document.createElement('canvas');
      canvas.width = scaled.width;
      canvas.height = scaled.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas context unavailable for screen capture.');
      }
      ctx.drawImage(video, 0, 0, scaled.width, scaled.height);
      const dataUrl = canvas.toDataURL('image/png');
      const base64Jpeg = dataUrl.split(',')[1] ?? '';
      const attachment: VisionAttachment = {
        id: `screen-${Date.now()}`,
        dataUrl,
        base64Jpeg,
        label: `Screen Capture (${scaled.width}×${scaled.height})`,
        source: 'upload',
        timestamp: Date.now(),
      };
      this.sharedVision = attachment;
      this.onVisionChange?.(attachment);
      return attachment;
    } finally {
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
  }

  public async ingestImageFile(file: File): Promise<VisionAttachment> {
    if (!file.type.startsWith('image/')) {
      throw new Error('Please choose a valid image or screenshot file.');
    }

    const dataUrl = await readFileAsDataUrl(file);
    const { jpegDataUrl, base64Jpeg } = await normalizeImageToJpeg(dataUrl, 1280);

    const attachment: VisionAttachment = {
      id: `vision-${Date.now()}`,
      dataUrl: jpegDataUrl,
      base64Jpeg,
      label: file.name || 'Shared screenshot',
      source: 'upload',
      timestamp: Date.now(),
    };

    this.sharedVision = attachment;
    this.onVisionChange?.(attachment);
    return attachment;
  }

  public clearSharedVision(): void {
    if (!this.sharedVision) return;
    this.sharedVision = null;
    this.onVisionChange?.(null);
  }

  private startFramePump(videoElement: HTMLVideoElement | null): void {
    if (this.frameInterval !== null) {
      clearInterval(this.frameInterval);
      this.frameInterval = null;
    }
    if (!videoElement) return;

    this.frameInterval = setInterval(() => {
      if (!this.cameraStream || videoElement.readyState < 2) return;
      const now = Date.now();
      if (!canEmitVideoFrame(this.lastFrameSentAt, now, 1000)) return;

      const scaled = computeScaledDimensions(
        videoElement.videoWidth || 640,
        videoElement.videoHeight || 480,
        640,
      );
      const canvas = document.createElement('canvas');
      canvas.width = scaled.width;
      canvas.height = scaled.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoElement, 0, 0, scaled.width, scaled.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      const base64Jpeg = dataUrl.split(',')[1] ?? '';
      if (base64Jpeg) {
        this.lastFrameSentAt = now;
        this.onCameraFrame?.(base64Jpeg);
      }
    }, 1050);
  }

  public dispose(): void {
    this.stopCamera();
    this.clearSharedVision();
  }
}

function createTempVideoFromStream(stream: MediaStream): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    const onReady = () => {
      void video.play().catch(() => {});
      resolve(video);
    };
    if (video.readyState >= 2) {
      onReady();
      return;
    }
    video.onloadedmetadata = onReady;
    video.onerror = () => reject(new Error('Unable to read video stream frames.'));
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function normalizeImageToJpeg(
  sourceDataUrl: string,
  maxEdge: number,
): Promise<{ jpegDataUrl: string; base64Jpeg: string }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scaled = computeScaledDimensions(img.width, img.height, maxEdge);
      const canvas = document.createElement('canvas');
      canvas.width = scaled.width;
      canvas.height = scaled.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable for image encoding.'));
        return;
      }
      ctx.drawImage(img, 0, 0, scaled.width, scaled.height);
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64Jpeg = jpegDataUrl.split(',')[1] ?? '';
      resolve({ jpegDataUrl, base64Jpeg });
    };
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = sourceDataUrl;
  });
}
