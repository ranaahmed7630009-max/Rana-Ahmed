import { useEffect, useRef } from 'react';
import type { AudioPlayer } from '../core/AudioPlayer';
import type { AudioStreamer } from '../core/AudioStreamer';
import type { AssistantState } from '../shared/types';

interface WaveformVisualizerProps {
  assistantState: AssistantState;
  inputLevel: number;
  outputLevel: number;
  audioStreamer: AudioStreamer;
  audioPlayer: AudioPlayer;
}

export function WaveformVisualizer({
  assistantState,
  inputLevel,
  outputLevel,
  audioStreamer,
  audioPlayer,
}: WaveformVisualizerProps) {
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

    const freqBuffer = new Uint8Array(64);
    let smoothedLevel = 0;
    let phase = 0;
    let rafId = 0;

    let cachedCenterX = 0;
    let cachedCenterY = 0;
    let cachedOrbRadius = 80;

    const updateAnchorMetrics = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width * dpr));
      const height = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      cachedCenterX = width / 2;
      cachedCenterY = height / 2;
      cachedOrbRadius = Math.min(width, height) * 0.14;

      const anchor = document.querySelector('[data-orb-anchor]');
      if (anchor) {
        const orbRect = anchor.getBoundingClientRect();
        if (orbRect.width > 0 && orbRect.height > 0) {
          cachedCenterX = (orbRect.left + orbRect.width / 2) * dpr;
          cachedCenterY = (orbRect.top + orbRect.height / 2) * dpr;
          cachedOrbRadius = (orbRect.width / 2) * dpr;
        }
      }
    };

    updateAnchorMetrics();
    window.addEventListener('resize', updateAnchorMetrics);

    let lastFrameTime = 0;

    const drawFrame = (now = 0) => {
      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
      const currentStateNow = stateRef.current.assistantState;
      const minInterval = currentStateNow === 'disconnected' ? 100 : 33;
      if (lastFrameTime !== 0 && now - lastFrameTime < minInterval) {
        return;
      }
      lastFrameTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.width;
      const height = canvas.height;
      const anchorNode = document.querySelector('[data-orb-anchor]');
      if (anchorNode) {
        const orbRect = anchorNode.getBoundingClientRect();
        if (orbRect.width > 0 && orbRect.height > 0) {
          cachedCenterX = (orbRect.left + orbRect.width / 2) * dpr;
          cachedCenterY = (orbRect.top + orbRect.height / 2) * dpr;
          cachedOrbRadius = (orbRect.width / 2) * dpr;
        }
      }
      const centerX = cachedCenterX || width / 2;
      const centerY = cachedCenterY || height / 2;
      const orbRadius = cachedOrbRadius || Math.min(width, height) * 0.14;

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
              ? 0.28
              : 0.08;

      smoothedLevel += (targetLevel - smoothedLevel) * 0.22;
      if (!reducedMotion) {
        phase +=
          currentState === 'speaking'
            ? 0.08
            : currentState === 'listening'
              ? 0.055
              : currentState === 'connecting'
                ? 0.065
                : 0.024;
      }

      ctx.clearRect(0, 0, width, height);

      // Electric cyan plasma glow (left) and vivid magenta-purple plasma glow (right)
      const plasmaRadius = orbRadius * 2.5;
      const leftX = centerX - orbRadius * 0.72;
      const leftPlasma = ctx.createRadialGradient(
        leftX,
        centerY,
        orbRadius * 0.15,
        leftX,
        centerY,
        plasmaRadius,
      );
      leftPlasma.addColorStop(
        0,
        `rgba(14, 165, 233, ${(0.22 + smoothedLevel * 0.28).toFixed(2)})`,
      );
      leftPlasma.addColorStop(1, 'rgba(5, 7, 12, 0)');
      ctx.fillStyle = leftPlasma;
      ctx.fillRect(
        leftX - plasmaRadius,
        centerY - plasmaRadius,
        plasmaRadius * 2,
        plasmaRadius * 2,
      );

      const rightX = centerX + orbRadius * 0.72;
      const rightPlasma = ctx.createRadialGradient(
        rightX,
        centerY,
        orbRadius * 0.15,
        rightX,
        centerY,
        plasmaRadius,
      );
      rightPlasma.addColorStop(
        0,
        `rgba(192, 38, 211, ${(0.22 + smoothedLevel * 0.28).toFixed(2)})`,
      );
      rightPlasma.addColorStop(1, 'rgba(5, 7, 12, 0)');
      ctx.fillStyle = rightPlasma;
      ctx.fillRect(
        rightX - plasmaRadius,
        centerY - plasmaRadius,
        plasmaRadius * 2,
        plasmaRadius * 2,
      );

      // Concentric glowing cyan-left / magenta-right orbital arc rings
      const arcConfigs = [
        { mult: 1.24, span: 1.15, offset: 0.1, width: 1.5, alpha: 0.55 },
        { mult: 1.44, span: 0.95, offset: -0.25, width: 1.1, alpha: 0.35 },
        { mult: 1.66, span: 0.85, offset: 0.2, width: 0.9, alpha: 0.22 },
      ];

      for (let i = 0; i < arcConfigs.length; i++) {
        const cfg = arcConfigs[i]!;
        const r = orbRadius * (cfg.mult + smoothedLevel * 0.1);
        const dir = i % 2 === 0 ? 1 : -1;
        const drift = phase * 0.35 * dir;

        // Left cyan arc
        ctx.beginPath();
        ctx.arc(
          centerX,
          centerY,
          r,
          Math.PI - cfg.span + cfg.offset + drift,
          Math.PI + cfg.span + cfg.offset + drift,
        );
        ctx.strokeStyle = `rgba(34, 211, 238, ${Math.min(0.9, cfg.alpha + smoothedLevel * 0.3).toFixed(2)})`;
        ctx.lineWidth = cfg.width * dpr;
        ctx.stroke();

        // Right magenta-purple arc
        ctx.beginPath();
        ctx.arc(
          centerX,
          centerY,
          r,
          -cfg.span - cfg.offset - drift,
          cfg.span - cfg.offset - drift,
        );
        ctx.strokeStyle = `rgba(217, 70, 239, ${Math.min(0.9, cfg.alpha + smoothedLevel * 0.3).toFixed(2)})`;
        ctx.lineWidth = cfg.width * dpr;
        ctx.stroke();
      }

      // Subtle plasma energy ripples around the core rim
      const ripplePoints = 64;
      ctx.beginPath();
      for (let i = 0; i <= ripplePoints; i++) {
        const angle = (i / ripplePoints) * Math.PI * 2;
        const binIdx = i % 32;
        const freqBoost = hasLiveFreq ? ((freqBuffer[binIdx] ?? 0) / 255) * 14 : 0;
        const wave =
          Math.sin(angle * 6 + phase * 1.8) * (3 + smoothedLevel * 12) +
          Math.cos(angle * 10 - phase * 1.2) * (2 + smoothedLevel * 8);
        const radius = orbRadius * 1.12 + (wave + freqBoost) * dpr;
        const px = centerX + Math.cos(angle) * radius;
        const py = centerY + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const rimGrad = ctx.createLinearGradient(
        centerX - orbRadius,
        centerY,
        centerX + orbRadius,
        centerY,
      );
      rimGrad.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
      rimGrad.addColorStop(0.5, 'rgba(139, 92, 246, 0.25)');
      rimGrad.addColorStop(1, 'rgba(217, 70, 239, 0.45)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();
    };

    drawFrame();

    return () => {
      window.removeEventListener('resize', updateAnchorMetrics);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [audioPlayer, audioStreamer]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="waveform-canvas"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 h-full w-full"
    />
  );
}
