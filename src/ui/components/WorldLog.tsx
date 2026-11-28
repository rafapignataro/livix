import { useState } from 'react';
import type { SimEvent, SimEventType } from '../../sim';

interface WorldLogProps {
  events: readonly SimEvent[];
}

const MILESTONE_TYPES = new Set<SimEventType>([
  'COUPLE_ARRIVED',
  'SETTLEMENT_FOUNDED',
  'SEASON_CHANGED',
  'STRUCTURE_BUILT',
  'STRUCTURE_UPGRADED',
  'TOOL_CRAFTED',
  'COUPLE_FORMED',
  'COUPLE_SEPARATED',
  'NPC_BORN',
  'NPC_AGED_UP',
  'NPC_DIED',
  'ANIMAL_TAMED',
  'ANIMAL_HUNTED',
  'PREDATOR_ATTACK',
  'PREDATOR_REPELLED',
]);

export function WorldLog({ events }: WorldLogProps) {
  const [milestonesOnly, setMilestonesOnly] = useState(false);

  const filtered = milestonesOnly
    ? events.filter((e) => MILESTONE_TYPES.has(e.type))
    : events;
  const reversed = [...filtered].reverse();

  return (
    <div className="panel log-panel">
      <div className="log-header">
        <span>Registro do Mundo</span>
        <div className="log-filter-group">
          <button
            type="button"
            className={`log-filter-btn ${!milestonesOnly ? 'log-filter-active' : ''}`}
            onClick={() => setMilestonesOnly(false)}
          >
            Todos
          </button>
          <button
            type="button"
            className={`log-filter-btn ${milestonesOnly ? 'log-filter-active' : ''}`}
            onClick={() => setMilestonesOnly(true)}
          >
            Marcos
          </button>
        </div>
      </div>
      <div className="log-list">
        {reversed.map((ev) => (
          <div key={ev.id} className={`log-entry ${eventToneClass(ev.type)}`}>
            <span className="log-day">D{ev.day}</span>
            <span>{ev.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function eventToneClass(type: SimEventType): string {
  switch (type) {
    case 'SETTLEMENT_FOUNDED':
      return 'log-settlement';
    case 'NPC_BORN':
      return 'log-born';
    case 'COUPLE_FORMED':
      return 'log-couple';
    case 'COUPLE_SEPARATED':
      return 'log-separated';
    case 'STRUCTURE_BUILT':
    case 'STRUCTURE_UPGRADED':
    case 'TOOL_CRAFTED':
      return 'log-build';
    case 'SEASON_CHANGED':
      return 'log-season';
    case 'NPC_DIED':
    case 'PREDATOR_ATTACK':
      return 'log-died';
    case 'PREDATOR_REPELLED':
    case 'ANIMAL_TAMED':
      return 'log-born';
    case 'ANIMAL_HUNTED':
      return 'log-build';
    default:
      return '';
  }
}
