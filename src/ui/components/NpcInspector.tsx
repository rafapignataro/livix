import { useState } from 'react';
import {
  SKILL_KEYS,
  ageDaysToDisplayYears,
  formatActivityLabel,
  formatAgeStageLabel,
  formatDeathCauseLabel,
  formatMoodLabel,
  formatProfessionLabel,
  formatSkillLabel,
  formatTraitLabel,
  formatWeightEffectLabel,
  getDominantProfession,
  getSkillLevel,
  type Npc,
  type NpcFamilySummary,
  type NpcTraits,
} from '../../sim';
import { FamilyTree } from './FamilyTree';

interface NpcInspectorProps {
  npc: Npc;
  family: NpcFamilySummary | null;
  settlementName: string | null;
  following: boolean;
  onSelectNpc: (id: number) => void;
  onToggleFollow: () => void;
  onClose: () => void;
}

const TRAIT_KEYS: ReadonlyArray<keyof NpcTraits> = [
  'diligence',
  'sociability',
  'curiosity',
  'caution',
];

export function NpcInspector({
  npc,
  family,
  settlementName,
  following,
  onSelectNpc,
  onToggleFollow,
  onClose,
}: NpcInspectorProps) {
  const [tab, setTab] = useState<'mind' | 'skills' | 'memories' | 'family'>('mind');

  const needsList = [
    { key: 'hunger', label: 'Fome', value: npc.needs.hunger },
    { key: 'energy', label: 'Energia', value: npc.needs.energy },
    { key: 'warmth', label: 'Calor', value: npc.needs.warmth },
    { key: 'social', label: 'Social', value: npc.needs.social },
  ];

  const maxScore = Math.max(
    1,
    ...npc.lastDecisionBreakdown.map((d) => d.score)
  );
  const years = ageDaysToDisplayYears(npc.ageDays);
  const profession = getDominantProfession(npc);
  const seenLocations = npc.mentalMap.filter((l) => l.source === 'seen').length;
  const gossipLocations = npc.mentalMap.filter((l) => l.source === 'gossip').length;

  return (
    <div className="panel npc-inspector">
      <div className="inspector-header">
        <div>
          <div className="inspector-title">
            {npc.alive ? '' : '† '}
            {npc.name}{' '}
            <span className="gen-tag">G{npc.generation}</span>{' '}
            {profession !== 'none' && (
              <span className="prof-tag">{formatProfessionLabel(profession)}</span>
            )}
          </div>
          <div className="npc-subtitle">
            {formatAgeStageLabel(npc.ageStage)} ({years}a)
            {settlementName ? ` · ${settlementName}` : ''}
            {npc.inventory.hasTool ? ' · Ferramenta' : ''}
          </div>
          {npc.alive ? (
            <div className="npc-task-line">
              {npc.activeTask
                ? npc.activeTask.label
                : formatActivityLabel(npc.activity)}{' '}
              · Humor: {formatMoodLabel(npc.mood)} ({npc.mood}%)
            </div>
          ) : (
            <div className="npc-dead-line">
              Falecido no Dia {npc.deathDay} (
              {npc.deathCause ? formatDeathCauseLabel(npc.deathCause) : 'natural'})
            </div>
          )}
        </div>
        <div className="npc-header-actions">
          {npc.alive && (
            <button
              type="button"
              className={`btn ${following ? 'btn-active' : ''}`}
              onClick={onToggleFollow}
              title="Seguir NPC com a câmera"
            >
              {following ? 'Seguindo' : 'Seguir'}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      {/* 4 Sub-tabs: Mind | Skills | Memories | Family */}
      <div className="inspector-tabs inspector-tabs-4">
        <button
          type="button"
          className={`btn tab-btn ${tab === 'mind' ? 'btn-active' : ''}`}
          onClick={() => setTab('mind')}
        >
          Mente
        </button>
        <button
          type="button"
          className={`btn tab-btn ${tab === 'skills' ? 'btn-active' : ''}`}
          onClick={() => setTab('skills')}
        >
          Skills
        </button>
        <button
          type="button"
          className={`btn tab-btn ${tab === 'memories' ? 'btn-active' : ''}`}
          onClick={() => setTab('memories')}
        >
          Memórias ({npc.memories.length})
        </button>
        <button
          type="button"
          className={`btn tab-btn ${tab === 'family' ? 'btn-active' : ''}`}
          onClick={() => setTab('family')}
        >
          Árvore
        </button>
      </div>

      {tab === 'mind' ? (
        <>
          {npc.alive && (
            <div className="inspector-section">
              <div className="section-label">Necessidades</div>
              <div className="needs-list">
                {needsList.map((n) => {
                  const pct = Math.round(n.value);
                  const tone =
                    pct < 30 ? 'fill-danger' : pct < 60 ? 'fill-warn' : 'fill-good';
                  return (
                    <div key={n.key} className="need-row">
                      <div className="need-meta">
                        <span>{n.label}</span>
                        <span className="mono">{pct}%</span>
                      </div>
                      <div className="progress-track">
                        <div
                          className={`progress-fill ${tone}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="inspector-section">
            <div className="inventory-row">
              <span>
                Mochila: <strong>{npc.inventory.berries}</strong> comida ·{' '}
                <strong>{npc.inventory.wood}</strong> madeira
              </span>
            </div>
            <div className="trait-pills">
              {TRAIT_KEYS.map((axis) => (
                <span key={axis} className="trait-pill">
                  {formatTraitLabel(axis, npc.traits[axis])}
                </span>
              ))}
            </div>
          </div>

          {npc.alive && (
            <div className="inspector-section">
              <div className="section-label">Mente · Utility AI</div>
              {npc.lastDecisionBreakdown.length === 0 ? (
                <div className="npc-subtitle">Aguardando próxima decisão...</div>
              ) : (
                <div className="ai-breakdown">
                  {npc.lastDecisionBreakdown.map((item) => {
                    const barPct = Math.min(
                      100,
                      Math.round((item.score / maxScore) * 100)
                    );
                    return (
                      <div
                        key={`${item.action}-${item.label}`}
                        className={`ai-row ${item.chosen ? 'ai-row-chosen' : ''}`}
                      >
                        <div className="ai-row-top">
                          <span className="ai-action-name">
                            {item.chosen ? '▸ ' : ''}
                            {item.label}
                          </span>
                          <span className="mono ai-score">
                            {item.score.toFixed(2)}
                          </span>
                        </div>
                        <div className="ai-bar-track">
                          <div
                            className={`ai-bar-fill ${item.chosen ? 'ai-bar-chosen' : ''}`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                        {item.chosen && (
                          <div className="ai-reason">{item.reason}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      ) : tab === 'skills' ? (
        <div className="inspector-section">
          <div className="section-label">
            Profissão Emergente: {formatProfessionLabel(profession)}
          </div>
          <div className="skills-list">
            {SKILL_KEYS.map((skillKey) => {
              const xp = Math.round(npc.skills[skillKey]);
              const level = getSkillLevel(xp);
              return (
                <div key={skillKey} className="need-row">
                  <div className="need-meta">
                    <span>
                      {formatSkillLabel(skillKey)}{' '}
                      <span className="skill-lv">Nv.{level}</span>
                    </span>
                    <span className="mono">{xp} XP</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill fill-skill"
                      style={{ width: `${Math.min(100, xp)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="npc-subtitle" style={{ marginTop: 4 }}>
            Idosos e mestres próximos aceleram o ganho de XP dos aprendizes.
          </div>
        </div>
      ) : tab === 'memories' ? (
        <div className="inspector-section">
          <div className="section-label">
            Mapa Mental ({npc.mentalMap.length} locais: {seenLocations} vistos ·{' '}
            {gossipLocations} por fofoca)
          </div>
          <div className="section-label" style={{ marginTop: 4 }}>
            Memórias Pessoais ({npc.memories.length})
          </div>
          {npc.memories.length === 0 ? (
            <div className="npc-subtitle">
              Ainda formando suas primeiras lembranças marcantes...
            </div>
          ) : (
            <div className="memory-list">
              {[...npc.memories].reverse().map((m) => (
                <div key={m.id} className="memory-card">
                  <div className="memory-top">
                    <span className="mono log-day">
                      D{m.day} (A{m.year})
                    </span>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <span
                        className={`mono ${m.valence >= 0 ? 'rel-high' : 'npc-dead-line'}`}
                        style={{ marginTop: 0, fontSize: 10 }}
                      >
                        {m.valence >= 0 ? `+${m.valence}` : m.valence} humor
                      </span>
                      <span className="memory-badge">
                        {m.permanent ? 'Permanente' : 'Recente'}
                      </span>
                    </div>
                  </div>
                  <div className="memory-summary">{m.summary}</div>
                  {m.aiEffect && (
                    <div className="memory-effect">
                      Peso IA: {formatWeightEffectLabel(m.aiEffect)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : family ? (
        <FamilyTree family={family} onSelectNpc={onSelectNpc} />
      ) : null}
    </div>
  );
}
