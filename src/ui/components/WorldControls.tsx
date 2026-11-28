import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  formatActivityLabel,
  formatProfessionLabel,
  type SettlementSummary,
  type WorldStats,
} from '../../sim';
import type { NpcRosterEntry } from '../../render';

interface WorldControlsProps {
  stats: WorldStats;
  settlements: readonly SettlementSummary[];
  roster: readonly NpcRosterEntry[];
  selectedNpcId: number | null;
  hasLocalSave: boolean;
  saveStatus: string | null;
  onSelectNpc: (id: number) => void;
  onFocusSettlement: (id: string) => void;
  onOpenChronicle: () => void;
  onRegenerate: (seed: string) => void;
  onCenterSpawn: () => void;
  onSaveLocal: () => void;
  onLoadLocal: () => void;
  onExportJson: () => void;
  onImportJson: (raw: string) => void;
}

export function WorldControls({
  stats,
  settlements,
  roster,
  selectedNpcId,
  hasLocalSave,
  saveStatus,
  onSelectNpc,
  onFocusSettlement,
  onOpenChronicle,
  onRegenerate,
  onCenterSpawn,
  onSaveLocal,
  onLoadLocal,
  onExportJson,
  onImportJson,
}: WorldControlsProps) {
  const [seedInput, setSeedInput] = useState(stats.seed);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onRegenerate(seedInput);
  };

  const handleRandomSeed = () => {
    const nextSeed = `livix-${Math.floor(1000 + Math.random() * 9000)}`;
    setSeedInput(nextSeed);
    onRegenerate(nextSeed);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const totalHomes = stats.hutsCount + stats.housesCount;

  return (
    <div className="panel brand-bar">
      <div className="brand-header">
        <span className="brand-title">Livix</span>
        <span className="phase-badge">Fase 5 · Fauna & Ecossistema</span>
        <button
          type="button"
          className="btn btn-sm btn-active"
          style={{ marginLeft: 'auto' }}
          onClick={onOpenChronicle}
          title="Abrir estatísticas, gráfico populacional e linha do tempo"
        >
          Crônica
        </button>
      </div>

      <form className="seed-form" onSubmit={handleSubmit}>
        <input
          className="seed-input"
          type="text"
          value={seedInput}
          onChange={(e) => setSeedInput(e.target.value)}
          aria-label="Seed do mundo"
          placeholder="Seed..."
        />
        <button type="submit" className="btn">
          Gerar
        </button>
        <button
          type="button"
          className="btn"
          title="Nova seed aleatória"
          onClick={handleRandomSeed}
        >
          Aleatória
        </button>
        <button
          type="button"
          className="btn"
          title="Centralizar na clareira inicial"
          onClick={onCenterSpawn}
        >
          Clareira
        </button>
      </form>

      <div className="save-row">
        <button type="button" className="btn btn-sm" onClick={onSaveLocal}>
          Salvar
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!hasLocalSave}
          onClick={onLoadLocal}
          title={
            hasLocalSave
              ? 'Carregar último save local'
              : 'Nenhum save local encontrado'
          }
        >
          Carregar
        </button>
        <button type="button" className="btn btn-sm" onClick={onExportJson}>
          Exportar JSON
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => fileInputRef.current?.click()}
        >
          Importar
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        {saveStatus && <span className="save-toast">{saveStatus}</span>}
      </div>

      <div className="stat-strip">
        <span className="stat-item">
          Pop: <strong>{stats.population}</strong>{' '}
          <span className="gen-tag">G{stats.maxGeneration}</span>
        </span>
        <span className="stat-item">
          Vilas: <strong>{settlements.length}</strong>
        </span>
        <span className="stat-item">
          Casas: <strong>{totalHomes}</strong>
        </span>
        <span className="stat-item">
          Hortas: <strong>{stats.farmsCount}</strong>
        </span>
        <span className="stat-item">
          Currais: <strong>{stats.pensCount}</strong> ({stats.tamedAnimalsCount} an.)
        </span>
        <span className="stat-item">
          Estoque: <strong>{stats.storedBerries}</strong>f /{' '}
          <strong>{stats.storedWood}</strong>m
        </span>
      </div>

      {settlements.length > 1 && (
        <div className="save-row">
          {settlements.map((s) => (
            <button
              key={s.id}
              type="button"
              className="btn btn-sm settlement-jump-btn"
              onClick={() => onFocusSettlement(s.id)}
              title={`Ir para ${s.name}`}
            >
              {s.name} ({s.population})
            </button>
          ))}
        </div>
      )}

      {roster.length > 0 && (
        <div className="roster-strip">
          {roster.map((npc) => (
            <button
              key={npc.id}
              type="button"
              className={`btn roster-pill ${selectedNpcId === npc.id ? 'btn-active' : ''}`}
              onClick={() => onSelectNpc(npc.id)}
              title={`Inspecionar e seguir ${npc.name} (G${npc.generation})`}
            >
              <span className="roster-name">{npc.name}</span>
              <span className="gen-tag">G{npc.generation}</span>
              <span className="roster-activity">
                {npc.profession !== 'none'
                  ? formatProfessionLabel(npc.profession)
                  : formatActivityLabel(npc.activity)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
