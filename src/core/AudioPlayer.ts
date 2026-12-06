export function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const byteLength = binary.length;
  const evenLength = byteLength - (byteLength % 2);
  const bytes = new Uint8Array(evenLength);
  for (let i = 0; i < evenLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function int16ToFloat32(pcm: Int16Array): Float32Array {
  const float32 = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const sample = pcm[i] ?? 0;
    float32[i] = sample < 0 ? sample / 0x8000 : sample / 0x7fff;
  }
  return float32;
}

export class AudioPlayer {
  private audioCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isPlaying = false;
  private onPlaybackStateChange?: (playing: boolean) => void;
  private levelRafId: number | null = null;
  private onLevel?: (level: number) => void;

  public async initialize(options?: {
    onPlaybackStateChange?: (playing: boolean) => void;
    onLevel?: (level: number) => void;
  }): Promise<void> {
    this.onPlaybackStateChange = options?.onPlaybackStateChange;
    this.onLevel = options?.onLevel;

    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      this.audioCtx = new AudioCtx({ sampleRate: 24000 });
      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = 1;

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.72;

      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.startLevelMonitor();
  }

  public enqueuePcm24k(base64Pcm16: string): void {
    if (!this.audioCtx || !this.gainNode) return;
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }

    const int16 = base64ToInt16Array(base64Pcm16);
    if (int16.length === 0) return;

    const float32 = int16ToFloat32(int16);
    const audioBuffer = this.audioCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const source = this.audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.gainNode);

    const now = this.audioCtx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    if (!this.isPlaying) {
      this.isPlaying = true;
      this.onPlaybackStateChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.isPlaying = false;
        this.nextStartTime = 0;
        this.onLevel?.(0);
        this.onPlaybackStateChange?.(false);
      }
    };

    source.start(startAt);
  }

  public interrupt(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Source may already be stopped
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;

    if (this.isPlaying) {
      this.isPlaying = false;
      this.onLevel?.(0);
      this.onPlaybackStateChange?.(false);
    }
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public getTimeDomainData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying) return false;
    this.analyser.getByteTimeDomainData(target);
    return true;
  }

  public async dispose(): Promise<void> {
    this.interrupt();
    this.stopLevelMonitor();

    if (this.gainNode) {
      this.gainNode.disconnect();
      this.gainNode = null;
    }

    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }

    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      if (ctx.state !== 'closed') {
        await ctx.close().catch(() => {});
      }
    }
  }

  private startLevelMonitor(): void {
    this.stopLevelMonitor();
    if (typeof requestAnimationFrame === 'undefined') return;

    const buffer = new Uint8Array(64);
    const tick = () => {
      if (this.analyser && this.isPlaying) {
        this.analyser.getByteFrequencyData(buffer);
        let total = 0;
        for (let i = 0; i < buffer.length; i++) {
          total += buffer[i] ?? 0;
        }
        const normalized = Math.min(1, total / (buffer.length * 140));
        this.onLevel?.(normalized);
      }
      this.levelRafId = requestAnimationFrame(tick);
    };
    this.levelRafId = requestAnimationFrame(tick);
  }

  private stopLevelMonitor(): void {
    if (this.levelRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.levelRafId);
      this.levelRafId = null;
    }
  }
}
