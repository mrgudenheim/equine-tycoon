import { useEffect, useRef, useState } from 'react';
import { drawHorseSprite } from '../render/entitySprites';
import { subscribeAtlasReady } from '../render/webgl/illustratedAtlas';
import type { Horse } from '../sim/types';

interface HorsePortraitProps {
  horse: Horse;
  width?: number;
  height?: number;
}

export function HorsePortrait({ horse, width = 68, height = 48 }: HorsePortraitProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [atlasTick, setAtlasTick] = useState(0);

  useEffect(() => {
    return subscribeAtlasReady(() => setAtlasTick((n) => n + 1));
  }, []);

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
    drawHorseSprite(ctx, width * 0.48, height * 0.88, previewHorse, 0, false, 1.18);
  }, [horse, width, height, atlasTick]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="horse-portrait"
    />
  );
}
