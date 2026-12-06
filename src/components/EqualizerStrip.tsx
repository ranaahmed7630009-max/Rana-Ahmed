import { useEffect, useRef } from 'react';
import type { AudioPlayer } from '../core/AudioPlayer';
import type { AudioStreamer } from '../core/AudioStreamer';
import type { AssistantState } from '../shared/types';

interface EqualizerStripProps {
  assistantState: AssistantState;
  inputLevel: number;
  outputLevel: number;
  audioStreamer: AudioStreamer;
  audioPlayer: AudioPlayer;
}

export function EqualizerStrip({
  assistantState,
  inputLevel,
  outputLevel,
  audioStreamer,
  audioPlayer,
}: EqualizerStripProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ assistantState, inputLevel, outputLevel });

  useEffect(() => {
    stateRef.current = { assistantState, inputLevel, outputLevel };
  }, [assistantState, inputLevel, outputLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const freqBuffer = new Uint8Array(32);
    let smoothedLevel = 0;
    let phase = 0;
    let rafId = 0;

    const barCount = 19;

    let lastFrameTime = 0;

    const draw = (now = 0) => {
      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
      const minInterval = stateRef.current.assistantState === 'disconnected' ? 66 : 33;
      if (lastFrameTime !== 0 && now - lastFrameTime < minInterval) {
        return;
      }
      lastFrameTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = 220;
      const cssHeight = 32;
      const targetW = cssWidth * dpr;
      const targetH = cssHeight * dpr;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const {
        assistantState: currentState,
        inputLevel: inLvl,
        outputLevel: outLvl,
      } = stateRef.current;

      let hasLiveFreq = false;
      if (currentState === 'speaking') {
        hasLiveFreq = audioPlayer.getFrequencyData(freqBuffer);
      } else if (currentState === 'listening') {
        hasLiveFreq = audioStreamer.getFrequencyData(freqBuffer);
      }

      const targetLevel =
        currentState === 'speaking'
          ? outLvl
          : currentState === 'listening'
            ? inLvl
            : currentState === 'connecting'
              ? 0.25
              : 0.06;

      smoothedLevel += (targetLevel - smoothedLevel) * 0.22;
      if (!reducedMotion) {
        phase += currentState === 'speaking' ? 0.24 : 0.14;
      }

      ctx.clearRect(0, 0, targetW, targetH);

      const spacing = targetW / barCount;
      const barWidth = 3.2 * dpr;
      const centerY = targetH / 2;

      for (let i = 0; i < barCount; i++) {
        const norm = i / (barCount - 1);
        const centerWeight = Math.exp(-Math.pow((norm - 0.5) * 3.1, 2));
        const binIdx = Math.min(
          freqBuffer.length - 1,
          Math.floor(Math.abs(norm - 0.5) * 2 * 16),
        );
        const binEnergy = hasLiveFreq ? (freqBuffer[binIdx] ?? 0) / 255 : 0;

        const wave =
          0.35 +
          0.35 * Math.sin(i * 0.75 + phase) +
          0.2 * Math.cos(i * 1.15 - phase * 1.3);

        const amplitude =
          currentState === 'disconnected'
            ? 0.12 + 0.12 * wave
            : Math.min(1, (0.18 + smoothedLevel * 1.15) * wave + binEnergy * 0.85);

        const barHeight = Math.max(
          barWidth,
          barWidth + amplitude * centerWeight * (targetH - barWidth * 2),
        );

        const x = i * spacing + (spacing - barWidth) / 2;
        const y = centerY - barHeight / 2;

        const distFromCenter = Math.abs(norm - 0.5) * 2;
        const red = Math.round(34 + distFromCenter * (192 - 34));
        const green = Math.round(211 + distFromCenter * (38 - 211));
        const blue = Math.round(238 + distFromCenter * (211 - 238));
        const alpha =
          currentState === 'disconnected'
            ? 0.38 + centerWeight * 0.42
            : 0.6 + centerWeight * 0.4;

        ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        ctx.fill();
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [audioPlayer, audioStreamer]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="h-8 w-[220px]"
    />
  );
}
