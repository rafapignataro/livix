import {
  DAYS_PER_SEASON,
  formatPhaseLabel,
  formatSeasonLabel,
  type WorldStats,
} from '../../sim';
import type { SimSpeed } from '../../render';

interface TimeControlsProps {
  stats: WorldStats;
  speed: SimSpeed;
  fps: number;
  zoom: number;
  onChangeSpeed: (speed: SimSpeed) => void;
}

const SPEEDS: Array<{ value: SimSpeed; label: string; title: string }> = [
  { value: 0, label: '⏸', title: 'Pausar (Espaço)' },
  { value: 1, label: '1x', title: 'Velocidade 1x (Tecla 1)' },
  { value: 2, label: '2x', title: 'Velocidade 2x (Tecla 2)' },
  { value: 5, label: '5x', title: 'Velocidade 5x (Tecla 3)' },
  { value: 10, label: '10x', title: 'Velocidade 10x (Tecla 4)' },
];

export function TimeControls({
  stats,
  speed,
  fps,
  zoom,
  onChangeSpeed,
}: TimeControlsProps) {
  return (
    <div className="panel time-panel">
      <div className="clock-readout">
        <span className="clock-time">{stats.timeFormatted}</span>
        <span className="clock-meta">
          Dia {stats.day} · {formatPhaseLabel(stats.dayPhase)}
        </span>
      </div>

      <div className="stat-strip">
        <span className={`season-pill season-${stats.season}`}>
          {formatSeasonLabel(stats.season)} {stats.dayOfSeason}/{DAYS_PER_SEASON} ·
          Ano {stats.year}
        </span>
        <span className="stat-item">
          <strong>{stats.ambientTemperature.toFixed(1)}°C</strong>
        </span>
        <span className="stat-item">
          <strong>{fps}</strong> FPS
        </span>
        <span className="stat-item">
          <strong>{Math.round(zoom * 100)}%</strong>
        </span>
      </div>

      <div className="speed-group" role="group" aria-label="Velocidade da simulação">
        {SPEEDS.map((item) => (
          <button
            key={item.value}
            type="button"
            title={item.title}
            className={`btn speed-btn ${speed === item.value ? 'btn-active' : ''}`}
            onClick={() => onChangeSpeed(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
