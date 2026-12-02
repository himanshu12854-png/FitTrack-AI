'use client';

import { useEffect, useRef } from 'react';
import { VoiceState } from '@/hooks/useVoiceAssistant';

interface VoiceAssistantOrbProps {
  voiceState: VoiceState;
  size?: number;
  className?: string;
}

const STATE_CONFIG: Record<
  VoiceState,
  { speed: number; waveAmp: number; breathAmp: number }
> = {
  idle: { speed: 0.45, waveAmp: 0.08, breathAmp: 0.015 },
  listening: { speed: 1.55, waveAmp: 0.17, breathAmp: 0.045 },
  thinking: { speed: 1.9, waveAmp: 0.12, breathAmp: 0.025 },
  speaking: { speed: 1.35, waveAmp: 0.19, breathAmp: 0.05 },
};

/**
 * Crisp high-DPI 3D wireframe & particle voice orb rendered on a pure white background.
 */
export default function VoiceAssistantOrb({
  voiceState,
  size = 76,
  className = '',
}: VoiceAssistantOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<VoiceState>(voiceState);

  useEffect(() => {
    stateRef.current = voiceState;
  }, [voiceState]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const center = size / 2;
    const baseRadius = size * 0.34;
    const focalLength = size * 2.4;

    const latRings = 15;
    const latSteps = 44;
    const lonCount = 14;
    const lonSteps = 32;

    let animId = 0;
    let time = 0;
    let lastTimestamp = performance.now();
    let currentSpeed = STATE_CONFIG[stateRef.current].speed;
    let currentAmp = STATE_CONFIG[stateRef.current].waveAmp;
    let currentBreath = STATE_CONFIG[stateRef.current].breathAmp;

    const projectPoint = (
      phi: number,
      theta: number,
      t: number,
      amp: number,
      breath: number,
      rotY: number,
      rotX: number
    ) => {
      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);

      // Organic multi-lobe harmonic displacement across the sphere surface
      const harmonic =
        Math.sin(3 * phi + t * 1.4) * Math.cos(4 * theta - t * 1.1) +
        0.55 * Math.sin(5 * theta + 2 * phi + t * 1.6);
      const pulse = 1 + breath * Math.sin(t * 2.4);
      const r = baseRadius * pulse * (1 + amp * harmonic);

      const x0 = r * sinPhi * cosTheta;
      const y0 = r * cosPhi;
      const z0 = r * sinPhi * sinTheta;

      // Rotate around Y axis
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const x1 = x0 * cosY - z0 * sinY;
      const z1 = x0 * sinY + z0 * cosY;

      // Tilt around X axis
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const y2 = y0 * cosX - z1 * sinX;
      const z2 = y0 * sinX + z1 * cosX;

      const perspective = focalLength / (focalLength - z2);
      return {
        x: center + x1 * perspective,
        y: center + y2 * perspective,
        z: z2,
        crest: harmonic,
      };
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
      lastTimestamp = now;

      const target = STATE_CONFIG[stateRef.current];
      currentSpeed += (target.speed - currentSpeed) * 0.08;
      currentAmp += (target.waveAmp - currentAmp) * 0.08;
      currentBreath += (target.breathAmp - currentBreath) * 0.08;
      time += dt * currentSpeed;

      // Pure white background for maximum crispness
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);

      // Subtle clean radial tint behind the wireframe
      const aura = ctx.createRadialGradient(
        center * 0.85,
        center * 0.85,
        baseRadius * 0.15,
        center,
        center,
        baseRadius * 1.35
      );
      aura.addColorStop(0, 'rgba(37, 99, 235, 0.07)');
      aura.addColorStop(0.55, 'rgba(124, 58, 237, 0.05)');
      aura.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(center, center, baseRadius * 1.35, 0, Math.PI * 2);
      ctx.fill();

      // Diagonal electric-blue -> violet -> magenta stroke gradient
      const strokeGrad = ctx.createLinearGradient(
        size * 0.15,
        size * 0.12,
        size * 0.85,
        size * 0.88
      );
      strokeGrad.addColorStop(0, '#0095ff');
      strokeGrad.addColorStop(0.45, '#5b3df5');
      strokeGrad.addColorStop(0.8, '#c026d3');
      strokeGrad.addColorStop(1, '#f42b9c');

      const rotY = time * 0.65;
      const rotX = 0.42 + Math.sin(time * 0.4) * 0.18;

      ctx.strokeStyle = strokeGrad;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const crestDots: Array<{ x: number; y: number; alpha: number; radius: number }> = [];

      // Draw modulated latitude wireframe rings
      for (let i = 1; i < latRings; i += 1) {
        const phi = (i / latRings) * Math.PI;
        let avgZ = 0;

        ctx.beginPath();
        for (let j = 0; j <= latSteps; j += 1) {
          const theta = (j / latSteps) * Math.PI * 2;
          const pt = projectPoint(phi, theta, time, currentAmp, currentBreath, rotY, rotX);
          avgZ += pt.z;

          if (j === 0) {
            ctx.moveTo(pt.x, pt.y);
          } else {
            ctx.lineTo(pt.x, pt.y);
          }

          if (j < latSteps && j % 4 === i % 4 && pt.crest > 0.38) {
            const depthNorm = Math.max(0, Math.min(1, (pt.z + baseRadius) / (2 * baseRadius)));
            crestDots.push({
              x: pt.x,
              y: pt.y,
              alpha: 0.35 + depthNorm * 0.55,
              radius: 0.85 + depthNorm * 0.65,
            });
          }
        }

        avgZ /= latSteps + 1;
        const depthNorm = Math.max(0, Math.min(1, (avgZ + baseRadius) / (2 * baseRadius)));
        ctx.globalAlpha = 0.22 + depthNorm * 0.62;
        ctx.lineWidth = 0.7 + depthNorm * 0.45;
        ctx.stroke();
      }

      // Draw modulated longitude wireframe meridians
      for (let k = 0; k < lonCount; k += 1) {
        const theta = (k / lonCount) * Math.PI * 2;
        let avgZ = 0;

        ctx.beginPath();
        for (let j = 0; j <= lonSteps; j += 1) {
          const phi = (j / lonSteps) * Math.PI;
          const pt = projectPoint(phi, theta, time, currentAmp, currentBreath, rotY, rotX);
          avgZ += pt.z;

          if (j === 0) {
            ctx.moveTo(pt.x, pt.y);
          } else {
            ctx.lineTo(pt.x, pt.y);
          }
        }

        avgZ /= lonSteps + 1;
        const depthNorm = Math.max(0, Math.min(1, (avgZ + baseRadius) / (2 * baseRadius)));
        ctx.globalAlpha = 0.18 + depthNorm * 0.54;
        ctx.lineWidth = 0.65 + depthNorm * 0.4;
        ctx.stroke();
      }

      // Crisp particle sparks along outer wave crests
      ctx.fillStyle = strokeGrad;
      for (const dot of crestDots) {
        ctx.globalAlpha = dot.alpha;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(animId);
  }, [size]);

  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-full bg-white border border-slate-200/90 shadow-sm overflow-hidden flex items-center justify-center shrink-0 ${className}`}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block"
        aria-hidden="true"
      />
    </div>
  );
}
