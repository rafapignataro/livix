import type { ResourceType, TerrainType, Tile } from '../../sim';

interface TileInspectorProps {
  tile: Tile;
  movementCost: number;
  onClose: () => void;
}

const TERRAIN_LABELS: Record<TerrainType, string> = {
  water: 'Água',
  sand: 'Areia / Margem',
  grass: 'Grama',
  fertile: 'Solo Fértil',
  forest: 'Floresta',
  rock: 'Rocha',
};

const RESOURCE_LABELS: Record<ResourceType, string> = {
  tree: 'Árvore (Madeira)',
  berry_bush: 'Arbusto de Frutas',
  sticks: 'Gravetos',
  stone_node: 'Pedra',
};

export function TileInspector({ tile, movementCost, onClose }: TileInspectorProps) {
  const wearPct = Math.round(tile.wear * 100);
  const res = tile.resource;
  const regenPct =
    res && res.regenIntervalTicks > 0 && res.amount < res.maxAmount
      ? Math.min(100, Math.round((res.regenProgress / res.regenIntervalTicks) * 100))
      : 100;

  return (
    <div className="panel inspector-panel">
      <div className="inspector-header">
        <span className="inspector-title">
          Tile ({tile.x}, {tile.y})
        </span>
        <button type="button" className="btn" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="inspector-grid">
        <span className="inspector-label">Terreno</span>
        <span className="inspector-value">{TERRAIN_LABELS[tile.terrain]}</span>

        <span className="inspector-label">Elevação / Umidade</span>
        <span className="inspector-value">
          {Math.round(tile.elevation * 100)}% / {Math.round(tile.moisture * 100)}%
        </span>

        <span className="inspector-label">Desgaste (Trilha)</span>
        <span className="inspector-value">{wearPct}%</span>

        <span className="inspector-label">Custo de movimento</span>
        <span className="inspector-value">
          {Number.isFinite(movementCost) ? movementCost.toFixed(2) : 'Bloqueado'}
        </span>

        <span className="inspector-label">Recurso</span>
        <span className="inspector-value">
          {res ? `${RESOURCE_LABELS[res.type]} (${res.amount}/${res.maxAmount})` : 'Nenhum'}
        </span>
      </div>

      {res && res.regenIntervalTicks > 0 && (
        <div>
          <div className="inspector-grid" style={{ marginBottom: 4 }}>
            <span className="inspector-label">Regeneração</span>
            <span className="inspector-value">
              {res.amount >= res.maxAmount ? 'Cheio' : `${regenPct}%`}
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${regenPct}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
