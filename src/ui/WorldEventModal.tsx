import type { PendingWorldEvent } from '../sim/types';

interface WorldEventModalProps {
  event: PendingWorldEvent;
  cash: number;
  onSelectChoice: (choiceId: string) => void;
}

export function WorldEventModal({ event, cash, onSelectChoice }: WorldEventModalProps) {
  const isPermanentCharter = event.kind === 'milestone_perk';

  return (
    <div className="modal-backdrop">
      <div
        className="rct-window modal-window"
        style={{ width: 'min(540px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`rct-titlebar ${isPermanentCharter ? 'barn' : ''}`}>
          <span>
            {event.icon} {isPermanentCharter ? 'Rare Estate Charter' : 'Estate Bulletin'}
          </span>
        </div>

        <div className="modal-body" style={{ padding: '14px 16px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <span style={{ fontSize: 32, lineHeight: 1 }}>{event.icon}</span>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#2b2016' }}>{event.title}</div>
              {isPermanentCharter && (
                <div style={{ fontSize: 11, fontWeight: 700, color: '#9c5a14' }}>
                  ✨ Permanent Estate Perk Opportunity
                </div>
              )}
            </div>
          </div>

          <p
            style={{
              margin: '0 0 14px',
              fontSize: 13,
              lineHeight: 1.5,
              color: '#3b2e1e',
              background: '#f7f0df',
              border: '1px solid #cbbba0',
              borderRadius: 4,
              padding: '10px 12px',
            }}
          >
            {event.description}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {event.choices.map((ch) => {
              const cost = ch.cost ?? 0;
              const isDecline = ch.id === 'decline';
              const canAfford = cost <= 0 || cash >= cost;
              return (
                <button
                  key={ch.id}
                  className={`rct-btn ${!isDecline ? 'active-accent' : ''}`}
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '9px 12px',
                    textAlign: 'left',
                    opacity: canAfford ? 1 : 0.55,
                  }}
                  disabled={!canAfford}
                  onClick={() => onSelectChoice(ch.id)}
                >
                  <span style={{ fontSize: 13, fontWeight: 700 }}>
                    {ch.label}
                    {!canAfford && ' (Insufficient Funds)'}
                  </span>
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      opacity: 0.9,
                      marginTop: 2,
                    }}
                  >
                    {ch.summary}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
