import {
  formatProfessionLabel,
  type HistoryPoint,
  type ProfessionKind,
  type SettlementSummary,
  type SimEvent,
  type SimEventType,
  type WorldStats,
} from '../../sim';

interface CivilizationModalProps {
  stats: WorldStats;
  settlements: readonly SettlementSummary[];
  professions: Record<ProfessionKind, number>;
  history: readonly HistoryPoint[];
  events: readonly SimEvent[];
  onFocusSettlement: (id: string) => void;
  onClose: () => void;
}

const MAJOR_EVENT_TYPES = new Set<SimEventType>([
  'COUPLE_ARRIVED',
  'SETTLEMENT_FOUNDED',
  'STRUCTURE_UPGRADED',
  'COUPLE_FORMED',
  'COUPLE_SEPARATED',
  'NPC_BORN',
  'NPC_DIED',
  'ANIMAL_TAMED',
  'PREDATOR_REPELLED',
  'PREDATOR_ATTACK',
]);

const PROFESSION_LIST: readonly ProfessionKind[] = [
  'gatherer',
  'woodcutter',
  'builder',
  'farmer',
  'steward',
  'hunter',
  'guard',
  'herder',
];

export function CivilizationModal({
  stats,
  settlements,
  professions,
  history,
  events,
  onFocusSettlement,
  onClose,
}: CivilizationModalProps) {
  const milestones = events
    .filter((e) => MAJOR_EVENT_TYPES.has(e.type))
    .slice(-14)
    .reverse();

  const maxPop = Math.max(10, ...history.map((h) => h.population));
  const chartW = 460;
  const chartH = 112;
  const padX = 28;
  const padY = 12;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const points =
    history.length > 1
      ? history
          .map((pt, i) => {
            const x = padX + (i / (history.length - 1)) * innerW;
            const y = padY + innerH - (pt.population / maxPop) * innerH;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const areaPoints =
    history.length > 1
      ? `${padX},${padY + innerH} ${points} ${padX + innerW},${padY + innerH}`
      : '';

  const maxProfCount = Math.max(
    1,
    ...PROFESSION_LIST.map((p) => professions[p])
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="panel civ-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Crônica da Civilização"
      >
        <div className="inspector-header">
          <div>
            <div className="inspector-title">
              Crônica da Civilização · Ano {stats.year} (Dia {stats.day})
            </div>
            <div className="npc-subtitle">
              Seed &ldquo;{stats.seed}&rdquo; · {stats.wornTiles} trilhas · Fauna:{' '}
              {stats.tamedAnimalsCount} domesticados, {stats.wildAnimalsCount} selvagens,{' '}
              {stats.wolvesCount} lobos
            </div>
          </div>
          <button type="button" className="btn" onClick={onClose}>
            ✕
          </button>
        </div>

        {/* KPI cards */}
        <div className="civ-kpi-grid">
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">{stats.population}</span>
            <span className="civ-kpi-lbl">População viva</span>
          </div>
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">{stats.totalEverBorn}</span>
            <span className="civ-kpi-lbl">Total nascidos</span>
          </div>
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">G{stats.maxGeneration}</span>
            <span className="civ-kpi-lbl">Geração máx.</span>
          </div>
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">{settlements.length}</span>
            <span className="civ-kpi-lbl">Vilas fundadas</span>
          </div>
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">
              {stats.hutsCount + stats.housesCount}
            </span>
            <span className="civ-kpi-lbl">Moradias</span>
          </div>
          <div className="civ-kpi">
            <span className="civ-kpi-val mono">{stats.deceasedCount}</span>
            <span className="civ-kpi-lbl">Ancestrais (†)</span>
          </div>
        </div>

        {/* Population over time SVG chart with winter bands */}
        <div className="inspector-section">
          <div className="section-label">
            População ao longo dos dias (faixas azuis = Inverno)
          </div>
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="civ-chart"
            role="img"
            aria-label="Gráfico populacional"
          >
            {/* Winter shading bands */}
            {history.length > 1 &&
              history.map((pt, i) => {
                if (pt.season !== 'winter') return null;
                const x = padX + (i / (history.length - 1)) * innerW;
                const w = Math.max(2, innerW / Math.max(1, history.length - 1));
                return (
                  <rect
                    key={pt.day}
                    x={x}
                    y={padY}
                    width={w}
                    height={innerH}
                    fill="rgba(147, 197, 253, 0.16)"
                  />
                );
              })}

            {/* Grid lines */}
            <line
              x1={padX}
              y1={padY + innerH}
              x2={padX + innerW}
              y2={padY + innerH}
              stroke="rgba(148,163,184,0.25)"
              strokeWidth="1"
            />
            <line
              x1={padX}
              y1={padY}
              x2={padX + innerW}
              y2={padY}
              stroke="rgba(148,163,184,0.12)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />

            {/* Population curve */}
            {history.length > 1 ? (
              <>
                <polygon points={areaPoints} fill="rgba(245, 197, 66, 0.16)" />
                <polyline
                  points={points}
                  fill="none"
                  stroke="#f5c542"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </>
            ) : (
              <circle
                cx={padX + 6}
                cy={padY + innerH - (stats.population / maxPop) * innerH}
                r="3"
                fill="#f5c542"
              />
            )}

            <text x="4" y={padY + 6} fill="#94a3b8" fontSize="9">
              {maxPop}
            </text>
            <text x="10" y={padY + innerH} fill="#94a3b8" fontSize="9">
              0
            </text>
            <text x={padX} y={chartH - 1} fill="#94a3b8" fontSize="9">
              D{history[0]?.day ?? 1}
            </text>
            <text x={chartW - 44} y={chartH - 1} fill="#94a3b8" fontSize="9">
              D{history[history.length - 1]?.day ?? stats.day}
            </text>
          </svg>
        </div>

        {/* Two columns: Settlements & Professions */}
        <div className="civ-two-col">
          <div className="inspector-section">
            <div className="section-label">Assentamentos ({settlements.length})</div>
            <div className="civ-list">
              {settlements.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="relation-row"
                  onClick={() => {
                    onFocusSettlement(s.id);
                    onClose();
                  }}
                  title={`Centralizar câmera em ${s.name}`}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{s.name}</div>
                    <div className="npc-subtitle">
                      Fundada D{s.foundedDay} · {s.homesCount} casas · {s.farmsCount}{' '}
                      hortas · {s.pensCount} currais
                    </div>
                  </div>
                  <span className="mono gen-tag">{s.population} hab.</span>
                </button>
              ))}
            </div>
          </div>

          <div className="inspector-section">
            <div className="section-label">Profissões Emergentes</div>
            <div className="skills-list">
              {PROFESSION_LIST.map((p) => {
                const count = professions[p];
                const pct = Math.round((count / maxProfCount) * 100);
                return (
                  <div key={p} className="need-row">
                    <div className="need-meta">
                      <span>{formatProfessionLabel(p)}</span>
                      <span className="mono">{count}</span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill fill-skill"
                        style={{ width: `${count > 0 ? Math.max(8, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Historical Timeline */}
        <div className="inspector-section">
          <div className="section-label">Linha do Tempo de Marcos</div>
          <div className="civ-timeline">
            {milestones.map((ev) => (
              <div key={ev.id} className="log-entry">
                <span className="log-day">D{ev.day}</span>
                <span>{ev.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
