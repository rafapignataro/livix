# Livix

> Um mundo vivo 2D guiado por NPCs autônomos — começando com um único casal em uma floresta vazia e evoluindo organicamente em famílias, trilhas, profissões e vilas inteiras.

## Visão Geral

**Livix** é um simulador de mundo vivo (*zero-player / god game* em escala micro/íntima) construído para rodar no navegador. O foco principal é a **emergência**: em vez de scripts fixos ou controle direto do jogador, os NPCs tomam decisões em tempo real a partir de suas necessidades, traços de personalidade, habilidades, relacionamentos e memórias.

O projeto nasce focado **100% no motor de simulação e no Game Design** (usando formas geométricas simples e cores por terreno), mas já arquitetado desde o primeiro dia para facilitar a troca por pixel art / sprites e a adição opcional de uma camada narrativa com LLM no futuro.

## Stack Planejada

- **Build & Linguagem:** Vite + TypeScript
- **Simulação (`src/sim/`):** TypeScript puro (desacoplado de renderização e UI)
- **Renderização 2D (`src/render/`):** PixiJS (WebGL / WebGPU a 60 FPS)
- **Interface (`src/ui/`):** React (Inspector de NPCs, controles de tempo, árvore genealógica, log histórico)
- **Utilitários:** `simplex-noise` (geração procedural de terreno), Pathfinding A* customizado (com custo dinâmico de trilhas), PRNG determinístico por *seed*

## Documentação do Projeto

1. [01 — Game Design](docs/01-game-design.md) — Pilares, regras do mundo, biologia, necessidades, traços, profissões emergentes, estações, memórias e visão de futuro.
2. [02 — Arquitetura Técnica](docs/02-architecture.md) — Separação `sim / render / ui`, loop de 3 frequências (60 FPS), Utility AI, A* com Desire Paths, padrão *Art-Ready* e serialização.
3. [03 — Roadmap de Desenvolvimento](docs/03-roadmap.md) — Fases 0 a 4 e backlog de expansões futuras, com critérios claros de conclusão para cada etapa.
