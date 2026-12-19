import { useState } from 'react';
import type { NewsEntry } from '../sim/types';

interface NewsDrawerModalProps {
  news: NewsEntry[];
  onClose: () => void;
}

type NewsFilter = 'all' | 'warn' | 'good' | 'info';

export function NewsDrawerModal({ news, onClose }: NewsDrawerModalProps) {
  const [filter, setFilter] = useState<NewsFilter>('all');

  const warnCount = news.filter((n) => n.tone === 'warn').length;
  const goodCount = news.filter((n) => n.tone === 'good').length;
  const infoCount = news.filter((n) => n.tone === 'info').length;

  const filtered = filter === 'all' ? news : news.filter((n) => n.tone === filter);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="rct-window modal-window"
        style={{ width: 'min(720px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rct-titlebar slate">
          <span>📰 Estate Gazette &amp; Activity Log ({news.length})</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close News Log">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="top-group">
            <button
              className={`rct-btn ${filter === 'all' ? 'active-accent' : ''}`}
              onClick={() => setFilter('all')}
            >
              All ({news.length})
            </button>
            <button
              className={`rct-btn ${filter === 'warn' ? 'danger' : ''}`}
              onClick={() => setFilter('warn')}
            >
              ⚠ Alerts ({warnCount})
            </button>
            <button
              className={`rct-btn ${filter === 'good' ? 'active-accent' : ''}`}
              onClick={() => setFilter('good')}
            >
              ★ Highlights ({goodCount})
            </button>
            <button
              className={`rct-btn ${filter === 'info' ? 'active-accent' : ''}`}
              onClick={() => setFilter('info')}
            >
              ℹ Info ({infoCount})
            </button>
          </div>
          <span style={{ fontSize: 11, color: '#5a4e3f' }}>Newest first</span>
        </div>

        <div className="modal-body">
          {filtered.length === 0 ? (
            <div className="empty-state">
              No {filter === 'all' ? '' : `${filter} `}news entries recorded yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filtered.map((entry) => {
                const icon =
                  entry.tone === 'warn' ? '⚠️' : entry.tone === 'good' ? '🌟' : '📝';
                const borderColor =
                  entry.tone === 'warn'
                    ? '#c45b4a'
                    : entry.tone === 'good'
                      ? '#4c8c58'
                      : '#b8a888';
                const bgColor =
                  entry.tone === 'warn'
                    ? '#fbf0ed'
                    : entry.tone === 'good'
                      ? '#eef7ef'
                      : '#faf4e6';
                return (
                  <div
                    key={entry.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '7px 10px',
                      borderRadius: 4,
                      border: `1px solid ${borderColor}`,
                      background: bgColor,
                      fontSize: 12,
                      lineHeight: 1.4,
                    }}
                  >
                    <span style={{ flexShrink: 0 }}>{icon}</span>
                    <span className="news-stamp" style={{ marginTop: 1 }}>
                      [{entry.dayStamp}]
                    </span>
                    <span
                      className={`news-text ${entry.tone}`}
                      style={{ whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip' }}
                    >
                      {entry.text}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
