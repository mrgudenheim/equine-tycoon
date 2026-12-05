import { useEffect, useRef } from 'react';
import { drawHorseSprite } from '../render/entitySprites';
import type { Horse } from '../sim/types';

interface HorsePortraitProps {
  horse: Horse;
  width?: number;
  height?: number;
}

export function HorsePortrait({ horse, width = 68, height = 48 }: HorsePortraitProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    // Soft meadow backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#c8dfec');
    grad.addColorStop(0.55, '#dcead4');
    grad.addColorStop(1, '#79ad55');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const previewHorse: Horse = {
      ...horse,
      facing: 1,
      gait: 'idle',
      animPhase: 0,
    };
    drawHorseSprite(ctx, width * 0.46, height * 0.84, previewHorse, 0, false, 1.45);
  }, [horse, width, height]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="horse-portrait"
    />
  );
}
