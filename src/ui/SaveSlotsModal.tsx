import { useState } from 'react';
import { BIOME_DEFS } from '../sim/config';
import {
  MANUAL_SAVE_SLOT_IDS,
  type SaveSlotId,
  type SaveSlotMeta,
} from '../sim/persistence/serializer';
import type { BiomeId } from '../sim/types';

interface SaveSlotsModalProps {
  slots: SaveSlotMeta[];
  activeSlotId: SaveSlotId | null;
  onSaveToSlot: (slotId: SaveSlotId, customLabel?: string) => void;
  onLoadFromSlot: (slotId: SaveSlotId) => void;
  onDeleteSlot: (slotId: SaveSlotId) => void;
  onRenameSlot: (slotId: SaveSlotId, newLabel: string) => void;
  onClose: () => void;
}

function formatSavedTime(ts: number): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function SaveSlotsModal({
  slots,
  activeSlotId,
  onSaveToSlot,
  onLoadFromSlot,
  onDeleteSlot,
  onRenameSlot,
  onClose,
}: SaveSlotsModalProps) {
  const [editingSlotId, setEditingSlotId] = useState<SaveSlotId | null>(null);
  const [draftLabel, setDraftLabel] = useState('');

  const byId = new Map<SaveSlotId, SaveSlotMeta>(slots.map((s) => [s.id, s]));
  const orderedIds: SaveSlotId[] = ['autosave', ...MANUAL_SAVE_SLOT_IDS];

  const beginRename = (slotId: SaveSlotId, currentName: string) => {
    setEditingSlotId(slotId);
    setDraftLabel(currentName);
  };

  const commitRename = (slotId: SaveSlotId) => {
    const trimmed = draftLabel.trim();
    if (trimmed) {
      onRenameSlot(slotId, trimmed);
    }
    setEditingSlotId(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="rct-window modal-window"
        style={{ width: 'min(760px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rct-titlebar">
          <span>💾 Estate Save Slots</span>
          <button className="rct-close-btn" onClick={onClose} aria-label="Close Save Slots">
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <span style={{ fontSize: 12, color: '#4d4133' }}>
            Autosave runs every <strong>2 minutes</strong> into its dedicated slot without
            overwriting your manual saves.
          </span>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {orderedIds.map((slotId) => {
              const meta = byId.get(slotId) ?? null;
              const isEmpty = !meta;
              const isAutosave = slotId === 'autosave';
              const isCurrent = activeSlotId === slotId;
              const displayName =
                meta?.name ??
                (isAutosave ? 'Autosave' : `Estate Slot ${slotId.replace('slot_', '')}`);
              const biomeName =
                meta && meta.biome in BIOME_DEFS
                  ? BIOME_DEFS[meta.biome as BiomeId].label
                  : (meta?.biome ?? '');
              const isEditing = editingSlotId === slotId;

              return (
                <div
                  key={slotId}
                  className="entity-card"
                  style={{
                    borderColor: isCurrent ? '#2e6b3e' : isAutosave ? '#7d6b4e' : undefined,
                    background: isAutosave ? '#f2ead4' : undefined,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        {isEditing ? (
                          <form
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            onSubmit={(e) => {
                              e.preventDefault();
                              commitRename(slotId);
                            }}
                          >
                            <input
                              type="text"
                              value={draftLabel}
                              onChange={(e) => setDraftLabel(e.target.value)}
                              maxLength={32}
                              autoFocus
                              style={{
                                padding: '2px 6px',
                                fontSize: 12,
                                border: '1px solid #7a684e',
                                borderRadius: 3,
                                background: '#fffaf0',
                              }}
                            />
                            <button
                              type="submit"
                              className="rct-btn active-accent"
                              style={{ fontSize: 11 }}
                            >
                              Save Name
                            </button>
                            <button
                              type="button"
                              className="rct-btn"
                              style={{ fontSize: 11 }}
                              onClick={() => setEditingSlotId(null)}
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <>
                            <span className="entity-card-title">
                              {isAutosave ? '⏱️ ' : '📁 '}
                              {displayName}
                            </span>
                            {isCurrent && (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: 3,
                                  background: '#d8ecd9',
                                  border: '1px solid #3f7848',
                                  color: '#214d2a',
                                }}
                              >
                                Active
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {isEmpty ? (
                        <div className="entity-card-sub" style={{ fontStyle: 'italic' }}>
                          {isAutosave
                            ? 'No autosave recorded yet.'
                            : 'Empty save slot — click Save to store your current estate here.'}
                        </div>
                      ) : (
                        <>
                          <div className="entity-card-sub">
                            <strong>{meta.estateName ?? meta.name}</strong>
                            {biomeName ? ` · ${biomeName}` : ''} · {meta.dateLabel}
                          </div>
                          <div className="entity-card-sub">
                            Cash: <strong>${meta.cash.toLocaleString()}</strong> · Horses:{' '}
                            <strong>{meta.horseCount}</strong> · Reputation:{' '}
                            <strong>{meta.reputation.toLocaleString()}</strong>
                            {meta.savedAt ? ` · Saved ${formatSavedTime(meta.savedAt)}` : ''}
                          </div>
                        </>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {!isAutosave && (
                        <button
                          className="rct-btn active-accent"
                          onClick={() => onSaveToSlot(slotId)}
                          title={
                            isEmpty
                              ? `Save current estate to ${displayName}`
                              : `Overwrite ${displayName} with current estate`
                          }
                        >
                          💾 {isEmpty ? 'Save' : 'Overwrite'}
                        </button>
                      )}
                      {!isEmpty && (
                        <button
                          className="rct-btn"
                          onClick={() => onLoadFromSlot(slotId)}
                          title={`Load ${displayName}`}
                        >
                          📂 Load
                        </button>
                      )}
                      {!isAutosave && !isEmpty && !isEditing && (
                        <button
                          className="rct-btn"
                          onClick={() => beginRename(slotId, displayName)}
                          title="Rename save slot"
                        >
                          ✏️ Rename
                        </button>
                      )}
                      {!isEmpty && (
                        <button
                          className="rct-btn danger"
                          onClick={() => onDeleteSlot(slotId)}
                          title={`Delete ${displayName}`}
                        >
                          🗑 Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
