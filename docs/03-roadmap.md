# Livix — Roadmap de Desenvolvimento

Este roadmap divide o desenvolvimento em entregas pequenas e **observáveis**. O objetivo é que, ao final de cada fase, o mundo já esteja rodando de forma coesa e divertida de assistir — sem depender de arte final.

---

## Fase 0 — Fundação & O Mundo Vazio
**Objetivo:** Montar a base técnica desacoplada e renderizar um mundo procedural vivo (ainda sem NPCs) a 60 FPS.

### Entregáveis
- [x] Setup do projeto com **Vite + TypeScript + PixiJS + React**.
- [x] Estrutura de diretórios `src/sim/`, `src/render/` e `src/ui/` sem dependências cruzadas indevidas.
- [x] PRNG determinístico (`mulberry32`) controlado por *seed* configurável.
- [x] Geração procedural do mapa 2D com `simplex-noise`: água, margem, grama, solo fértil, rocha, árvores e arbustos de frutas.
- [x] Regeneração lenta de recursos naturais (frutas crescendo novamente nos arbustos).
- [x] Loop de 3 frequências (Render 60 FPS + Simulação fixed tick + estrutura de scheduler).
- [x] Ciclo **Dia/Noite** com mudança visual de iluminação.
- [x] Câmera no PixiJS com **pan (arrastar)** e **zoom (scroll)**.
- [x] Controles de tempo na UI React (**Pausa, 1x, 2x, 5x, 10x**) + relógio (Dia / Hora).
- [x] Camadas *Art-Ready* no renderizador e estrutura base de desgaste de trilhas (`wear`) no grid.

### Critério de Pronto (DoD)
- É possível abrir o navegador, gerar um mapa natural a partir de uma seed, navegar suavemente a 60 FPS, acelerar o tempo até 10x e observar o ciclo dia/noite e a regeneração de frutas.

---

## Fase 1 — O Primeiro Casal (Sobrevivência & Utility AI)
**Objetivo:** Colocar os dois primeiros NPCs na floresta e vê-los sobreviver autonomamente com decisões críveis e compreensíveis.

### Entregáveis
- [x] Entidade `NPC` com necessidades (**Fome, Energia, Calor, Social**), traços de personalidade e estado semântico (`activity`, `facing`, `ageStage`).
- [x] Spawn inicial de um casal adulto em uma clareira segura próxima a água e frutas.
- [x] **Pathfinding A*** respeitando obstáculos e custos de terreno (com geração real de **Desire Paths** ao caminhar).
- [x] Motor de **Utility AI** (curvas de urgência, pesos de personalidade, penalidade de distância, seleção top-K e interrupções críticas).
- [x] Ações iniciais:
  - Explorar / vagar
  - Colher e comer frutas
  - Descansar / dormir
  - Conversar (quando próximos)
  - Coletar madeira / cortar árvores
  - Construir e reabastecer a primeira **Fogueira** (gera calor à noite e atrai os NPCs)
- [x] **NpcInspector (UI React):** clicar num NPC para seguir com a câmera e ver nome, barras de necessidade, traços, ação atual e **ranking de scores da Utility AI**.

### Critério de Pronto (DoD)
- O casal consegue sobreviver de forma autônoma por vários dias seguidos sem intervenção, mantendo uma fogueira acesa, comendo, dormindo, conversando e criando as primeiras trilhas de terra entre a fogueira e os arbustos.

---

## Fase 2 — Família & Gerações (O Mundo Cresce Sozinho)
**Objetivo:** Fazer a população crescer organicamente de 2 pessoas para dezenas ao longo de várias gerações.

### Entregáveis
- [x] **Sistema de Relacionamentos:** grafo de afinidade entre NPCs, formação de casais (evitando parentesco próximo) e vínculos familiares.
- [x] **Ciclo de Vida completo:** Bebê → Criança → Adulto → Idoso → Morte (por idade ou necessidades críticas).
- [x] **Genética:** herança de traços de personalidade e `appearanceSeed` com pequena mutação.
- [x] **Primeiras Construções Comunitárias:**
  - **Depósito / Pilha de Recursos** (guardar excedente de comida e madeira).
  - **Cabana Simples** (abrigo térmico para casais dormirem e criarem filhos).
- [x] **Reprodução Autorregulada:** condicionada a abrigo disponível, estabilidade das necessidades e margem de alimento.
- [x] **UI:** Feed de **Eventos do Mundo** (`WorldLog`) e visualização básica de **Árvore Genealógica** no inspetor.
- [x] **Teste Headless (Vitest):** rodar 20+ anos virtuais sem interface para calibrar natalidade, mortalidade e equilíbrio de recursos.

### Critério de Pronto (DoD)
- Deixando a simulação rodando em `5x` ou `10x`, o casal inicial constrói cabanas, tem filhos que crescem, formam novos casais e expandem a comunidade para 20–50+ habitantes ao longo de múltiplas gerações sem colapso imediato nem explosão infinita.

---

## Fase 3 — A Vila & Profissões Emergentes
**Objetivo:** Introduzir o desafio das estações e fazer a divisão de trabalho emergir naturalmente.

### Entregáveis
- [x] **Estações do Ano** (Primavera, Verão, Outono, Inverno) afetando temperatura e disponibilidade de frutas.
- [x] **Sistema de Habilidades (XP):** Coleta, Lenha, Construção, Agricultura e Culinária/Estoque.
- [x] **Profissões Emergentes:** reforço na Utility AI pela habilidade do NPC + rótulo dinâmico da profissão dominante no inspetor.
- [x] **Transmissão de Conhecimento:** idosos/experientes aceleram o ganho de XP de jovens trabalhando próximos.
- [x] **Evolução da Vila:**
  - **Horta / Plantação** em solo fértil (garante comida para populações maiores).
  - **Casas Melhoradas** e **Oficina/Ferramentas simples** (aumentam eficiência das tarefas).
- [x] **Save / Load** completo da simulação em arquivo JSON / `localStorage`.

### Critério de Pronto (DoD)
- A vila consegue sobreviver a múltiplos invernos graças ao estoque de comida e plantações, e é visível no inspetor que diferentes NPCs se especializaram naturalmente em lenhadores, agricultores, coletores e construtores.

---

## Fase 4 — A Alma (Memórias, Cultura & Drama)
**Objetivo:** Dar profundidade humana e narrativa emergente às vidas individuais e coletivas.

### Entregáveis
- [x] **Sistema de Memórias Pessoais:** eventos marcantes ficam registrados no NPC, afetam seu humor e ajustam pesos futuros da Utility AI.
- [x] **Mapa Mental & Fofoca:** NPCs compartilham localização de recursos e opiniões sobre outros NPCs durante conversas.
- [x] **Cisma & Expansão Territorial:** quando a vila lota ou surgem conflitos de afinidade, grupos/casais podem migrar e fundar um **segundo assentamento** no mapa.
- [x] **Estatísticas e Linha do Tempo:** painel de resumo da civilização (população ao longo dos anos, gerações, vilas fundadas).

### Critério de Pronto (DoD)
- Ao clicar em um NPC idoso, sua ficha conta uma história coerente e única (família, profissão, traumas de inverno, amigos/rivais), e o mapa exibe múltiplas vilas conectadas por longas trilhas emergentes.

---

## Fase 5 — Fauna & Ecossistema
**Objetivo:** Povoar o mundo com vida selvagem pacífica, pecuária em currais/baias e predadores noturnos, fazendo emergir naturalmente as profissões de **Caçador**, **Guarda** e **Criador**.

### Entregáveis
- [x] **Entidade `Animal` & Ecossistema Autorregulado:**
  - **Pacíficos Domesticáveis:** Galinhas (ovos), Vacas (leite), Porcos (criação/carne) e Cavalos (baia/bônus de mobilidade).
  - **Pacíficos Caçáveis (selvagens):** Patos (próximos à água) e Aves silvestres (grama/floresta) que fogem de ameaças e se repovoam lentamente.
  - **Predadores Noturnos:** Lobos que ficam reclusos na floresta de dia e rondam as vilas à noite (intimidados pelo raio de fogueiras acesas).
- [x] **Currais & Baias (`pen`):** estrutura cercada construída pela vila para abrigar animais domesticados, acumular ovos/leite e criar rebanhos.
- [x] **3 Novas Habilidades & Profissões Emergentes:**
  - **Caça (`Caçador`):** caçar patos e aves silvestres (fonte crucial de alimento no Inverno).
  - **Guarda (`Guarda`):** patrulhar vilas à noite, interceptar e afugentar/abater predadores.
  - **Pecuária (`Criador`):** construir currais, domesticar animais pacíficos e coletar produção/cuidar dos rebanhos.
- [x] **Reações & Memórias de Fauna:** crianças e NPCs cautelosos fogem para fogueiras/casas ao avistar lobos; guardas ganham memórias de heroísmo ao defender a vila.
- [x] **Renderização *Art-Ready* & UI:** silhuetas distintas por espécie (com olhos brilhantes dos lobos à noite), currais visuais, 8 habilidades no `NpcInspector` e métricas de fauna na `Crônica`.

### Critério de Pronto (DoD)
- Em simulação multi-inverno, vilas constroem currais e domesticam animais, caçadores caçam patos/aves para reforçar a comida no inverno, guardas defendem as vilas contra ataques noturnos de lobos e todas as novas profissões emergem organicamente.

---

## Backlog de Futuro (Pós-Core)

Itens planejados arquiteturalmente, mas fora do escopo do núcleo inicial:

1. **Camada Narrativa com LLM (Opcional):**
   - Integração assíncrona com LLM local (Ollama) ou API lendo o `EventLog`.
   - Cronista Histórico (resumo literário de cada década), Diário do NPC selecionado, nomes culturais de vilas e falas ocasionais.
2. **Passagem de Arte & Áudio:**
   - Troca das *Visual Factories* de retângulos por sprites/pixel art animados (usando os dados semânticos já existentes).
   - Iluminação dinâmica de fogueiras/casas à noite, partículas de clima (chuva/neve) e som ambiente.
3. **Poderes de Deus (Opcional):**
   - Ferramentas opcionais para o jogador alterar o clima, abençoar recursos ou inspirar um NPC.
4. **Escala Extrema (300–500+ NPCs):**
   - Migração de `src/sim/` para um **Web Worker** dedicado mantendo 60 FPS constantes na thread principal.
