import { Container, Graphics } from 'pixi.js';
import type { WorldState } from '../../sim/types';
import { getActiveParticlesForGPU } from '../particleFx';

/**
 * GPU WebGL2 Particle Layer (Phase 6) driven directly by the existing 256-slot zero-GC
 * particle ring buffer in `src/render/particleFx.ts`.
 * Batches all hoof dust, jump puffs, water splashes, grooming sparkles, sakura petals,
 * and geothermal steam into a single PixiJS GPU draw call inside worldContainer.
 */
export class ParticleLayer {
  readonly container: Container;
  private gfx: Graphics;

  constructor() {
    this.container = new Container();
    this.gfx = new Graphics();
    this.container.addChild(this.gfx);
  }

  sync(world: WorldState, rot: 0 | 1 | 2 | 3): void {
    const g = this.gfx;
    g.clear();
    const list = getActiveParticlesForGPU(world, rot);
    if (list.length === 0) return;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.alpha <= 0.02 || p.radius <= 0.2) continue;
      if (p.kind === 'ring') {
        g.ellipse(p.sx, p.sy, p.radius * 1.45, p.radius * 0.72).stroke({
          color: p.colorHex,
          alpha: p.alpha * 0.75,
          width: 1.0,
        });
      } else if (p.kind === 'petal') {
        g.ellipse(p.sx, p.sy, p.radius * 1.3, p.radius * 0.7).fill({
          color: p.colorHex,
          alpha: p.alpha,
        });
      } else {
        g.circle(p.sx, p.sy, p.radius).fill({
          color: p.colorHex,
          alpha: p.alpha,
        });
      }
    }
  }

  destroy(): void {
    this.gfx.destroy();
    this.container.destroy({ children: true });
  }
}
