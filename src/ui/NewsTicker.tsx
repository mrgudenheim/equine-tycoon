import type { NewsEntry } from '../sim/types';

interface NewsTickerProps {
  latest: NewsEntry | undefined;
  isCompact?: boolean;
}

export function NewsTicker({ latest, isCompact = false }: NewsTickerProps) {
  return (
    <footer className={`rct-window bottom-bar ${isCompact ? 'bottom-bar-compact' : ''}`}>
      <div className="news-item" title={latest ? `[${latest.dayStamp}] ${latest.text}` : undefined}>
        <span>📰</span>
        {latest ? (
          <>
            <span className="news-stamp">[{latest.dayStamp}]</span>
            <span className={`news-text ${latest.tone}`}>{latest.text}</span>
          </>
        ) : (
          <span>Ready to build your dream equestrian estate.</span>
        )}
      </div>
      {!isCompact && (
        <div className="controls-hint">
          Right-drag / WASD: Pan · Wheel: Zoom · Q/E: Camera · T: Rotate Obj · R: Cutaway · M: Maint. · X: Bulldoze · Ctrl+Z: Undo
        </div>
      )}
    </footer>
  );
}
