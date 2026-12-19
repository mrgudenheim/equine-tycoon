import type { NewsEntry } from '../sim/types';

interface NewsTickerProps {
  latest: NewsEntry | undefined;
  totalCount?: number;
  isCompact?: boolean;
  onOpenNews?: () => void;
}

export function NewsTicker({
  latest,
  totalCount = 0,
  isCompact = false,
  onOpenNews,
}: NewsTickerProps) {
  return (
    <footer className={`rct-window bottom-bar ${isCompact ? 'bottom-bar-compact' : ''}`}>
      <button
        type="button"
        className="news-item"
        onClick={onOpenNews}
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          textAlign: 'left',
          cursor: onOpenNews ? 'pointer' : 'default',
          color: 'inherit',
          font: 'inherit',
        }}
        title={
          latest
            ? `[${latest.dayStamp}] ${latest.text} — Click to open full Estate Gazette`
            : 'Click to open full Estate Gazette'
        }
      >
        <span>📰</span>
        {latest ? (
          <>
            <span className="news-stamp">[{latest.dayStamp}]</span>
            <span className={`news-text ${latest.tone}`}>{latest.text}</span>
          </>
        ) : (
          <span>Ready to build your dream equestrian estate.</span>
        )}
        {onOpenNews && totalCount > 1 && (
          <span
            style={{
              flexShrink: 0,
              fontSize: 10.5,
              fontWeight: 700,
              color: '#335e3b',
              padding: '1px 6px',
              borderRadius: 9,
              background: '#e5dbc2',
              border: '1px solid #b5a484',
              marginLeft: 4,
            }}
          >
            All ({totalCount})
          </span>
        )}
      </button>
      {!isCompact && (
        <div className="controls-hint">
          Right-drag / WASD: Pan · Wheel: Zoom · Q/E: Camera · T: Rotate Obj · R: Cutaway · M: Maint. · X: Bulldoze · Ctrl+Z: Undo
        </div>
      )}
    </footer>
  );
}
