# Livix — Arquitetura Técnica

## 1. Stack Tecnológica

| Camada | Tecnologia | Papel |
| :--- | :--- | :--- |
| **Build & Runtime** | Vite + TypeScript | Desenvolvimento rápido com tipagem estrita |
| **Simulação (`sim`)** | TypeScript puro | Toda lógica do mundo, zero dependência de DOM, React ou PixiJS |
| **Renderização (`render`)** | PixiJS (v8) | Renderização 2D acelerada por WebGL/WebGPU a 60 FPS |
| **Interface (`ui`)** | React | Painéis de inspeção, controles de tempo, árvore genealógica e log |
| **Ruído Procedural** | `simplex-noise` | Geração orgânica de terreno, biomas e distribuição de recursos |
| **Pathfinding** | A* customizado em TS | Caminho em grid respeitando custo dinâmico (trilhas, água, obstáculos) |
| **Aleatoriedade** | PRNG próprio (`mulberry32`) | Simulação 100% reproduzível a partir de uma *seed* |

---

## 2. Princípio Central: Desacoplamento em 3 Camadas

A regra arquitetural mais importante do projeto é a **direção única de dependência**:

```text
src/sim/      <──  NÃO importa nada de render/ nem ui/
   ▲   ▲
   │   │
   │   └─── src/ui/      (lê estado sob demanda / eventos para exibir HUD)
   │
   └─────── src/render/  (lê estado a 60 FPS e desenha no PixiJS)
```

### Por que essa separação é fundamental?
1. **Troca de arte sem dor:** Evoluir de retângulos coloridos para sprites animados exige alterar apenas `src/render/`.
2. **Testes *headless* (sem tela):** É possível rodar 50 anos de simulação em Node/Vitest em poucos segundos para validar se a população sobrevive, cresce e se equilibra.
3. **Save/Load nativo:** Todo o estado da simulação vive em estruturas serializáveis em JSON.
4. **Caminho livre para Web Worker:** Se no futuro o mundo ultrapassar 300–500 NPCs, `src/sim/` pode ser movido para um Web Worker trocando snapshots leves com o renderizador.
5. **LLM desacoplada:** Uma futura camada de IA generativa apenas escuta o barramento de eventos (`events.ts`), nunca bloqueando o loop do jogo.

---

## 3. Estrutura de Pastas Planejada

```text
src/
├── sim/                      # Motor de simulação puro (Zero DOM / Zero Pixi)
│   ├── core/
│   │   ├── prng.ts           # Gerador pseudoaleatório determinístico (mulberry32)
│   │   ├── clock.ts          # Tempo do mundo: ticks, horas, dias, estações, anos
│   │   └── events.ts         # Event bus & histórico estruturado de eventos
│   ├── world/
│   │   ├── types.ts          # Tipos de terreno, tiles, recursos, estruturas
│   │   ├── generator.ts      # Geração procedural do grid com simplex-noise
│   │   ├── grid.ts           # Mapa 2D, desgaste de trilhas (desire paths), regeneração
│   │   └── pathfinding.ts    # A* com custo variável por terreno/trilha
│   ├── entities/
│   │   ├── npc.ts            # Modelo de dados do NPC (necessidades, traços, genes, XP, memórias)
│   │   ├── structure.ts      # Fogueira, cabana, depósito, plantação
│   │   └── relationships.ts  # Grafo de afinidade, casais, árvore genealógica
│   ├── ai/
│   │   ├── utility.ts        # Motor de Utility AI (curvas de resposta, scorer, seleção top-K)
│   │   ├── actions.ts        # Definição das ações (comer, dormir, cortar, construir, conversar)
│   │   └── scheduler.ts      # Escalonamento de decisões e interrupções críticas
│   ├── systems/              # Sistemas executados por tick
│   │   ├── needsSystem.ts
│   │   ├── movementSystem.ts
│   │   ├── lifeCycleSystem.ts
│   │   ├── reproductionSystem.ts
│   │   └── worldSystem.ts    # Regeneração de recursos, fogo, clima/estações
│   └── simulation.ts         # Fachada principal (step, serialize, deserialize, queries)
│
├── render/                   # Camada PixiJS (Art-Ready)
│   ├── app.ts                # Inicialização do PixiJS e loop de 60 FPS
│   ├── camera.ts             # Pan, zoom, follow NPC, frustum culling
│   ├── layers.ts             # Containers ordenados (ground, paths, resources, structures, npcs, light)
│   ├── factories/            # Visual Factories (HOJE: Graphics simples; FUTURO: Sprites/Atlases)
│   │   ├── tileFactory.ts
│   │   ├── resourceFactory.ts
│   │   ├── structureFactory.ts
│   │   └── npcFactory.ts
│   └── renderer.ts           # Sincroniza estado de sim/ com visuais + interpolação suave
│
├── ui/                       # Interface React sobre o canvas
│   ├── components/
│   │   ├── TimeControls.tsx  # Pausa, 1x, 2x, 5x, 10x + relógio/estação
│   │   ├── NpcInspector.tsx  # Necessidades, traços, atividade, debug de scores da Utility AI
│   │   ├── FamilyTree.tsx    # Visualização de pais, cônjuge e filhos
│   │   └── WorldLog.tsx      # Feed de acontecimentos marcantes
│   └── App.tsx
│
└── main.ts                   # Bootstrap conectando sim, render e ui
```

---

## 4. Loop de 3 Frequências e Performance (60 FPS)

Para suportar de 50 a 200+ NPCs com fluidez no navegador, o processamento é dividido em três ritmos distintos:

1. **Renderização — 60 FPS (`requestAnimationFrame`)**
   - Atualiza câmera e desenha o mundo no PixiJS.
   - Faz **interpolação linear (`lerp`)** entre a posição anterior (`prevX, prevY`) e a posição atual (`x, y`) de cada NPC, garantindo movimento suave mesmo com ticks mais espaçados.
   - Aplica *viewport culling* (renderiza apenas a região visível pela câmera).

2. **Simulação — Fixed Timestep (10 a 20 ticks/segundo em velocidade `1x`)**
   - Usa acumulador de delta-time com limite máximo (*clamp*) para evitar "espiral da morte" ao trocar de aba.
   - Multiplicador de velocidade (`0x`, `1x`, `2x`, `5x`, `10x`) apenas executa mais ticks por frame (com teto de orçamento em ms por frame para não travar a UI).

3. **Decisões de IA e Pathfinding — Sob Demanda + Escalonado (*Staggered*)**
   - NPCs **não** recalculam Utility AI a cada tick.
   - A decisão roda apenas quando:
     - O NPC conclui sua ação atual;
     - Uma **interrupção crítica** dispara (ex.: fome > 85% ou frio severo);
     - Um intervalo periódico vence (ex.: a cada 20 ticks), distribuído em lotes (`npc.id % 20 === tick % 20`) para diluir o uso de CPU uniformemente.
   - O **A*** possui limite de cálculos por tick (fila simples de requisições de rota) para impedir travamentos caso 50 NPCs peçam rota no mesmo instante.

---

## 5. Motor de Decisão: Utility AI

Cada ação disponível para um NPC produz uma pontuação normalizada (`0.0` a `1.0+`) combinando múltiplos fatores multiplicativos:

$$\text{Score}(a) = \text{Curva}(\text{Urgência}) \times \text{Peso}(\text{Personalidade}) \times \text{Modificador}(\text{Habilidade}) \times \text{Penalidade}(\text{Distância})$$

### Elementos-Chave
- **Curvas de Resposta:**
  - *Exponencial / Quadrática* para necessidades vitais (ex.: fome baixa quase não pontua, mas acima de 70% sobe rapidamente e domina qualquer outra ação).
  - *Linear / Logística* para tarefas comunitárias (cortar madeira, construir, socializar).
- **Seleção Top-K Ponderada:** Em vez de escolher sempre o maior score absoluto (o que torna grupos robóticos), o motor sorteia entre as 2 ou 3 melhores opções (usando o PRNG determinístico) quando há empate técnico próximo — preservando a escolha absoluta apenas em emergências vitais.
- **Explicabilidade (Debug embutido):** Toda avaliação guarda o último array `DecisionBreakdown[]` (ação + score + motivo principal). O `NpcInspector` exibe esse ranking ao vivo, tornando o balanceamento da IA visual e intuitivo.

---

## 6. Pathfinding A* e *Desire Paths*

Cada tile no grid expõe um custo de travessia dinâmico:
- Água / Rocha / Obstáculo: intransponível (`Infinity`)
- Floresta densa: custo `1.4`
- Grama natural: custo `1.0`
- Trilha formada (`wear >= 0.5`): custo `0.75` (incentiva o A* a convergir para caminhos existentes)

Sempre que um NPC se move de um tile para outro:
- `tile.wear = Math.min(1, tile.wear + WEAR_STEP)`
- Um sistema leve decai `wear` muito lentamente apenas em tiles não visitados há vários dias, permitindo que trilhas antigas para áreas abandonadas desapareçam com o tempo.

---

## 7. Padrão "Art-Ready" na Camada de Renderização

Para começar sem gastar tempo com arte e ainda assim evitar retrabalho no futuro:

1. **Contrato Semântico (Sim → Render):** A simulação nunca armazena cores hexadecimais ou nomes de sprites. Ela expõe dados puros:
   - `terrain: TerrainType`
   - `wear: number`
   - `npc.ageStage: 'baby' | 'child' | 'adult' | 'elder'`
   - `npc.activity: 'idle' | 'walking' | 'foraging' | 'chopping' | 'building' | 'eating' | 'sleeping' | 'talking'`
   - `npc.facing: 'n' | 's' | 'e' | 'w'`
   - `npc.appearance: { skinToneIndex, hairToneIndex, outfitToneIndex }` (herdado geneticamente)

2. **Camadas Fixas no PixiJS (Z-Order):**
   1. `groundLayer` (tiles base)
   2. `pathLayer` (overlay de desgaste/trilhas)
   3. `resourceLayer` (árvores, arbustos, pedras)
   4. `structureLayer` (fogueiras, cabanas, depósitos, plantações)
   5. `npcLayer` (NPCs ordenados por coordenada `Y` para profundidade 2.5D futura)
   6. `vfxLayer` (ícones de atividade, partículas de fogo/corte, seleção)
   7. `lightingLayer` (tinta de ciclo dia/noite e halo de luz das fogueiras)

3. **Visual Factories isoladas:**
   - **Fase inicial (Placeholder funcional):** `npcFactory` gera um `Container` Pixi com um retângulo colorido (tamanho varia por `ageStage`), indicador de direção e marcador visual simples da atividade atual.
   - **Fase futura (Arte final):** Substitui-se a implementação interna das factories por `Spritesheet` / `AnimatedSprite` lendo exatamente os mesmos campos (`ageStage`, `activity`, `facing`, `appearance`), sem tocar em `src/sim/` ou `src/ui/`.

---

## 8. Serialização, Eventos e Preparação para LLM

- **Save / Load:** `simulation.serialize()` retorna um snapshot JSON versionado (`{ version, seed, clock, grid, npcs, structures, relationships, events }`).
- **Barramento de Eventos (`events.ts`):** Eventos significativos (`NPC_BORN`, `COUPLE_FORMED`, `STRUCTURE_BUILT`, `WINTER_STARTED`, `NPC_DIED`, `SETTLEMENT_FOUNDED`) são emitidos em formato estruturado.
  - Hoje alimentam o `WorldLog` na UI e o sistema de memórias dos NPCs.
  - No futuro, servem como entrada direta (assíncrona) para uma LLM atuar como **Cronista Histórico** ou gerador de diálogos sem acoplar ao loop principal.
