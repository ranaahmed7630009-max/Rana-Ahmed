export function downsampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number,
): Float32Array {
  if (sourceRate === targetRate || sourceRate <= 0 || targetRate <= 0) {
    return input;
  }
  if (sourceRate < targetRate) {
    return input;
  }

  const ratio = sourceRate / targetRate;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    const current = input[index] ?? 0;
    const next = input[Math.min(index + 1, input.length - 1)] ?? current;
    output[i] = current + (next - current) * fraction;
  }

  return output;
}

export function float32ToInt16Pcm(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] ?? 0));
    pcm[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return pcm;
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / samples.length);
  return Math.min(1, rms * 3.5);
}

export function detectSpeechActivity(
  rmsLevel: number,
  threshold = 0.16,
): boolean {
  return rmsLevel >= threshold;
}

const WORKLET_PROCESSOR_SOURCE = `
class UltronPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Float32Array(1024);
    this._offset = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this._buffer[this._offset++] = channel[i];
      if (this._offset >= this._buffer.length) {
        const copy = new Float32Array(this._buffer);
        this.port.postMessage(copy.buffer, [copy.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('ultron-pcm-capture', UltronPcmCaptureProcessor);
`;

export interface AudioStreamerCallbacks {
  onAudioChunk: (base64Pcm16: string) => void;
  onLevel: (level: number) => void;
  onSpeechStart?: () => void;
}

export class AudioStreamer {
  private audioCtx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;
  private workletBlobUrl: string | null = null;
  private muted = false;
  private running = false;

  public async start(callbacks: AudioStreamerCallbacks): Promise<void> {
    if (this.running) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access is not supported in this browser.');
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;

    this.audioCtx = new AudioCtx({ sampleRate: 16000 });
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume();
    }

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;

    this.muteGain = this.audioCtx.createGain();
    this.muteGain.gain.value = 0;

    this.sourceNode.connect(this.analyser);

    let speechStreak = 0;
    let lastSpeechEmitAt = 0;

    const handleFrame = (samples: Float32Array) => {
      if (!this.running || this.muted) {
        speechStreak = 0;
        callbacks.onLevel(0);
        return;
      }
      const level = computeRmsLevel(samples);
      callbacks.onLevel(level);

      if (detectSpeechActivity(level)) {
        speechStreak += 1;
        const now = Date.now();
        if (speechStreak === 3 && now - lastSpeechEmitAt > 600) {
          lastSpeechEmitAt = now;
          callbacks.onSpeechStart?.();
        }
      } else {
        speechStreak = 0;
      }

      const resampled = downsampleFloat32(
        samples,
        this.audioCtx?.sampleRate ?? 16000,
        16000,
      );
      const pcm16 = float32ToInt16Pcm(resampled);
      const base64 = int16ToBase64(pcm16);
      callbacks.onAudioChunk(base64);
    };

    this.running = true;

    if (this.audioCtx.audioWorklet && typeof Blob !== 'undefined') {
      try {
        const blob = new Blob([WORKLET_PROCESSOR_SOURCE], {
          type: 'application/javascript',
        });
        this.workletBlobUrl = URL.createObjectURL(blob);
        await this.audioCtx.audioWorklet.addModule(this.workletBlobUrl);
        this.workletNode = new AudioWorkletNode(
          this.audioCtx,
          'ultron-pcm-capture',
        );
        this.workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          handleFrame(new Float32Array(event.data));
        };
        this.sourceNode.connect(this.workletNode);
        this.workletNode.connect(this.muteGain);
        this.muteGain.connect(this.audioCtx.destination);
        return;
      } catch {
        // Fallback to ScriptProcessorNode below
      }
    }

    this.scriptProcessor = this.audioCtx.createScriptProcessor(2048, 1, 1);
    this.scriptProcessor.onaudioprocess = (event) => {
      const channel = event.inputBuffer.getChannelData(0);
      handleFrame(new Float32Array(channel));
    };
    this.sourceNode.connect(this.scriptProcessor);
    this.scriptProcessor.connect(this.muteGain);
    this.muteGain.connect(this.audioCtx.destination);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.running || this.muted) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public getTimeDomainData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.running || this.muted) return false;
    this.analyser.getByteTimeDomainData(target);
    return true;
  }

  public async stop(): Promise<void> {
    this.running = false;
    this.muted = false;

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }

    if (this.scriptProcessor) {
      this.scriptProcessor.onaudioprocess = null;
      this.scriptProcessor.disconnect();
      this.scriptProcessor = null;
    }

    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }

    if (this.analyser) {
      this.analyser.disconnect();
      this.analyser = null;
    }

    if (this.muteGain) {
      this.muteGain.disconnect();
      this.muteGain = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.audioCtx) {
      const ctx = this.audioCtx;
      this.audioCtx = null;
      if (ctx.state !== 'closed') {
        await ctx.close().catch(() => {});
      }
    }
  }
}
