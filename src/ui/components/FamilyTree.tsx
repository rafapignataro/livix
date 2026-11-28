import type { FamilyMemberRef, NpcFamilySummary } from '../../sim';

interface FamilyTreeProps {
  family: NpcFamilySummary;
  onSelectNpc: (id: number) => void;
}

export function FamilyTree({ family, onSelectNpc }: FamilyTreeProps) {
  const renderChip = (member: FamilyMemberRef) => (
    <button
      key={member.id}
      type="button"
      className={`btn family-chip ${member.alive ? '' : 'family-chip-dead'}`}
      onClick={() => onSelectNpc(member.id)}
      title={`Inspecionar ${member.name}`}
    >
      <span>
        {member.alive ? '' : '† '}
        {member.name}
      </span>
      <span className="gen-tag">G{member.generation}</span>
    </button>
  );

  return (
    <div className="family-tree">
      <div className="family-group">
        <div className="section-label">Pais</div>
        {family.parents.length === 0 ? (
          <div className="npc-subtitle">Fundador (1ª geração)</div>
        ) : (
          <div className="family-chips">{family.parents.map(renderChip)}</div>
        )}
      </div>

      <div className="family-group">
        <div className="section-label">Cônjuge</div>
        {family.partner ? (
          <div className="family-chips">{renderChip(family.partner)}</div>
        ) : (
          <div className="npc-subtitle">Solteiro(a)</div>
        )}
      </div>

      {family.exPartners.length > 0 && (
        <div className="family-group">
          <div className="section-label">
            Ex-cônjuge{family.exPartners.length > 1 ? 's' : ''}
          </div>
          <div className="family-chips">{family.exPartners.map(renderChip)}</div>
        </div>
      )}

      <div className="family-group">
        <div className="section-label">Filhos ({family.children.length})</div>
        {family.children.length === 0 ? (
          <div className="npc-subtitle">Nenhum filho ainda</div>
        ) : (
          <div className="family-chips">{family.children.map(renderChip)}</div>
        )}
      </div>

      {family.topRelations.length > 0 && (
        <div className="family-group">
          <div className="section-label">Afinidades</div>
          <div className="relations-list">
            {family.topRelations.map((rel) => (
              <button
                key={rel.npcId}
                type="button"
                className="relation-row"
                onClick={() => onSelectNpc(rel.npcId)}
              >
                <span>
                  {rel.alive ? '' : '† '}
                  {rel.name}
                </span>
                <span
                  className={`mono ${rel.affinity >= 45 ? 'rel-high' : 'rel-mid'}`}
                >
                  {rel.affinity > 0 ? `+${rel.affinity}` : rel.affinity}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
