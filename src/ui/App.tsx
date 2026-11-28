import { useEffect, useRef, useState } from 'react';
import { WorldEngine, type EngineUiSnapshot, type SimSpeed } from '../render';
import { CivilizationModal } from './components/CivilizationModal';
import { NpcInspector } from './components/NpcInspector';
import { TileInspector } from './components/TileInspector';
import { TimeControls } from './components/TimeControls';
import { WorldControls } from './components/WorldControls';
import { WorldLog } from './components/WorldLog';
import './styles.css';

const INITIAL_SEED = 'livix-01';

export function App() {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [snapshot, setSnapshot] = useState<EngineUiSnapshot | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [chronicleOpen, setChronicleOpen] = useState(false);

  const showToast = (msg: string) => {
    setSaveStatus(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setSaveStatus(null);
    }, 3200);
  };

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const engine = new WorldEngine(host, INITIAL_SEED, {
      onSnapshot: (next) => setSnapshot(next),
    });
    engineRef.current = engine;
    void engine.init();

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    let lastNonZeroSpeed: SimSpeed = 1;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const engine = engineRef.current;
      if (!engine) return;

      if (e.code === 'Space') {
        e.preventDefault();
        const current = engine.getSpeed();
        if (current === 0) {
          engine.setSpeed(lastNonZeroSpeed);
        } else {
          lastNonZeroSpeed = current;
          engine.setSpeed(0);
        }
      } else if (e.key === '1') {
        lastNonZeroSpeed = 1;
        engine.setSpeed(1);
      } else if (e.key === '2') {
        lastNonZeroSpeed = 2;
        engine.setSpeed(2);
      } else if (e.key === '3') {
        lastNonZeroSpeed = 5;
        engine.setSpeed(5);
      } else if (e.key === '4') {
        lastNonZeroSpeed = 10;
        engine.setSpeed(10);
      } else if (e.code === 'Escape') {
        setChronicleOpen(false);
        engine.clearSelection();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSaveLocal = () => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const info = engine.saveToLocalStorage();
      showToast(`Salvo (D${info.day} · ${info.population} hab.)`);
    } catch {
      showToast('Erro ao salvar');
    }
  };

  const handleLoadLocal = () => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const info = engine.loadFromLocalStorage();
      if (info) {
        showToast(`Carregado (D${info.day} · ${info.population} hab.)`);
      } else {
        showToast('Sem save local');
      }
    } catch {
      showToast('Save incompatível');
    }
  };

  const handleExportJson = () => {
    const engine = engineRef.current;
    if (!engine || !snapshot) return;
    const json = engine.exportSaveJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `livix-${snapshot.stats.seed}-dia${snapshot.stats.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON exportado');
  };

  const handleImportJson = (raw: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      const info = engine.importSaveJson(raw);
      showToast(`Importado (D${info.day} · ${info.population} hab.)`);
    } catch {
      showToast('Arquivo JSON inválido');
    }
  };

  const selectedCost =
    snapshot?.selectedTile && engineRef.current
      ? engineRef.current
          .getSimulation()
          .grid.getMovementCost(snapshot.selectedTile.x, snapshot.selectedTile.y)
      : Infinity;

  return (
    <div className="livix-root">
      <div ref={canvasHostRef} className="canvas-host" />

      {snapshot && (
        <div className="hud-layer">
          <div className="hud-row">
            <WorldControls
              stats={snapshot.stats}
              settlements={snapshot.settlements}
              roster={snapshot.npcRoster}
              selectedNpcId={snapshot.selectedNpc?.id ?? null}
              hasLocalSave={snapshot.hasLocalSave}
              saveStatus={saveStatus}
              onSelectNpc={(id) => engineRef.current?.selectNpc(id, true)}
              onFocusSettlement={(id) => engineRef.current?.focusSettlement(id)}
              onOpenChronicle={() => setChronicleOpen(true)}
              onRegenerate={(seed) => engineRef.current?.regenerateWorld(seed)}
              onCenterSpawn={() => engineRef.current?.centerOnSpawn()}
              onSaveLocal={handleSaveLocal}
              onLoadLocal={handleLoadLocal}
              onExportJson={handleExportJson}
              onImportJson={handleImportJson}
            />

            <TimeControls
              stats={snapshot.stats}
              speed={snapshot.speed}
              fps={snapshot.fps}
              zoom={snapshot.zoom}
              onChangeSpeed={(speed) => engineRef.current?.setSpeed(speed)}
            />
          </div>

          {snapshot.stats.population === 0 && (
            <div className="extinction-banner panel">
              <div>
                <strong>Fim da Linhagem</strong> — Todos os habitantes faleceram (Dia{' '}
                {snapshot.stats.day}, {snapshot.stats.totalEverBorn} nascidos até G
                {snapshot.stats.maxGeneration}).
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-active"
                  onClick={() => setChronicleOpen(true)}
                >
                  Ver Crônica
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    engineRef.current?.regenerateWorld(
                      `livix-${Math.floor(1000 + Math.random() * 9000)}`
                    )
                  }
                >
                  Nova Seed
                </button>
              </div>
            </div>
          )}

          <div className="hud-row hud-bottom-row">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <WorldLog events={snapshot.recentEvents} />
              <div className="panel controls-hint">
                <span>
                  <kbd>Arrastar</kbd> / <kbd>WASD</kbd> Câmera
                </span>
                <span>
                  <kbd>Scroll</kbd> Zoom
                </span>
                <span>
                  <kbd>Clique</kbd> Inspecionar NPC ou Tile
                </span>
                <span>
                  <kbd>Espaço</kbd> Pausa
                </span>
              </div>
            </div>

            {snapshot.selectedNpc ? (
              <NpcInspector
                npc={snapshot.selectedNpc}
                family={snapshot.selectedNpcFamily}
                settlementName={snapshot.selectedNpcSettlementName}
                following={snapshot.followingNpc}
                onSelectNpc={(id) => engineRef.current?.selectNpc(id, true)}
                onToggleFollow={() => engineRef.current?.toggleFollowNpc()}
                onClose={() => engineRef.current?.clearSelection()}
              />
            ) : snapshot.selectedTile ? (
              <TileInspector
                tile={snapshot.selectedTile}
                movementCost={selectedCost}
                onClose={() => engineRef.current?.clearSelection()}
              />
            ) : null}
          </div>
        </div>
      )}

      {chronicleOpen && snapshot && (
        <CivilizationModal
          stats={snapshot.stats}
          settlements={snapshot.settlements}
          professions={snapshot.professions}
          history={snapshot.history}
          events={snapshot.recentEvents}
          onFocusSettlement={(id) => engineRef.current?.focusSettlement(id)}
          onClose={() => setChronicleOpen(false)}
        />
      )}
    </div>
  );
}
