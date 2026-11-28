# Livix — Game Design Document (GDD)

## 1. Visão e Pilares de Design

**Conceito Central:** Um mundo 2D vivo, inteiramente habitado e moldado por NPCs autônomos. Toda simulação começa com **um único casal em uma clareira de floresta**. Sem intervenção direta do jogador, eles precisam sobreviver, formar família, criar gerações futuras, desenvolver profissões por conta própria, construir estruturas e gerar histórias únicas.

### Pilares
1. **Observação Pura (God View):** O jogador começa como um observador silencioso — acompanha vidas, acelera o tempo, inspeciona pensamentos e assiste a história emergir. Poderes de intervenção ficam apenas como expansão opcional no futuro.
2. **Emergência sobre Roteiro:** Profissões, estradas, vilas e dramas não são atribuídos por scripts fixos; surgem da interação entre necessidades, personalidade, escassez de recursos e reforço de habilidades.
3. **Escala Micro/Íntima (com fôlego para crescer):** Começa com 2 pessoas e escala confortavelmente para 50–200+ habitantes. Cada NPC tem nome, rosto/genes, família, memórias e personalidade própria.
4. **Mente Transparente:** O jogador pode clicar em qualquer NPC e entender *exatamente* o que ele sente, lembra e **por que** tomou sua decisão atual.

---

## 2. O Mundo

### 2.1 Terreno e Biomas (Grid 2D Procedural)
Gerado a partir de uma **seed determinística** usando *Simplex Noise* (elevação + umidade):
- **Água:** Rios e lagos (intransponíveis inicialmente; fonte de hidratação/pesca futura).
- **Margem / Areia:** Transição próxima à água.
- **Grama / Clareira:** Terreno padrão para caminhar e construir.
- **Solo Fértil:** Terreno mais rico próximo a rios/clareiras, ideal para arbustos de frutas e futuras plantações.
- **Floresta:** Alta densidade de árvores (fonte principal de madeira).
- **Rocha:** Fonte futura de pedra e barreira natural.

### 2.2 Recursos Renováveis
- **Arbustos de Frutas:** Produzem alimento periodicamente; regeneram ao longo dos dias (exceto no inverno).
- **Árvores:** Podem ser derrubadas para gerar madeira; mudas brotam lentamente em áreas de floresta.
- **Gravetos / Madeira Caída:** Coleta rápida inicial antes da derrubada sistemática de árvores.

### 2.3 Trilhas Emergentes (*Desire Paths*)
- Cada tile caminhável possui um valor contínuo de **desgaste (`wear`, de `0.0` a `1.0`)**.
- Sempre que um NPC pisa no tile, o desgaste aumenta levemente.
- Acima de um limiar, a grama visualmente vira **trilha de terra batida** e reduz o custo de movimento (bônus de +20% de velocidade).
- O pathfinding (A*) prefere tiles mais baratos, criando um ciclo de reforço: quanto mais usada uma rota, mais outros NPCs passam por ela, formando naturalmente estradas entre casas, recursos e fogueiras.
- Tiles abandonados regeneram a grama muito lentamente ao longo das estações.

### 2.4 Tempo, Ciclo Dia/Noite e Estações
- **Ciclo Dia/Noite:** Durante a noite, a temperatura cai (aumentando a necessidade de calor/abrigo) e a energia drena mais rápido, incentivando os NPCs a retornarem para perto da fogueira/cabanas para dormir e socializar.
- **Estações do Ano (Fase 3):** Primavera, Verão, Outono e Inverno.
  - **Primavera / Verão:** Abundância de frutas e crescimento rápido de plantações.
  - **Outono:** Alerta natural de queda de temperatura; momento crítico para estocar.
  - **Inverno:** Frutas param de brotar e o frio fica severo — grande filtro dramático que testa a organização, o estoque e os abrigos da vila.

---

## 3. Anatomia de um NPC

### 3.1 Ciclo de Vida (Biologia)
| Fase | Comportamento Principal |
| :--- | :--- |
| **Bebê** | Dependente dos pais; precisa ser alimentado e mantido aquecido; fica próximo à cabana/pais. |
| **Criança** | Anda sozinha, explora perto da vila, socializa/brinca e começa a absorver habilidades básicas observando adultos. |
| **Adulto** | Plena capacidade de trabalho, construção, exploração e formação de família/reprodução. |
| **Idoso** | Velocidade de movimento reduzida, maior risco natural de morte por idade, porém transmite bônus de aprendizado (XP) a jovens próximos. |
| **Morte** | Ocorre por velhice, inanição ou hipotermia severa. Gera registro no histórico, marca o local (lápide futura) e cria memória emocional nos familiares/amigos. |

### 3.2 Necessidades Internas (`0` a `100`)
As necessidades guiam a sobrevivência diária:
1. **Fome:** Cai continuamente; recarregada ao comer frutas, comida estocada ou colheitas. Em nível crítico, causa dano à saúde.
2. **Energia / Sono:** Cai com o tempo e mais rápido em tarefas pesadas (cortar árvores, construir); recarregada ao dormir (mais eficiente em abrigo/cabana).
3. **Calor / Abrigo:** Afetado pela noite e pelo inverno; recarregado perto de fogueiras e dentro de cabanas.
4. **Social:** Cai lentamente quando isolado; recarregado ao conversar perto da fogueira ou trabalhar próximo a outros NPCs.

### 3.3 Personalidade e Genética
Cada NPC possui eixos/traços contínuos (ex.: `-1.0` a `+1.0`, exibidos como rótulos legíveis na UI):
- **Diligência:** *Preguiçoso* ↔ *Trabalhador* (influencia peso de trabalho vs. descanso/lazer).
- **Sociabilidade:** *Solitário* ↔ *Sociável* (influencia busca por conversa e proximidade da vila).
- **Curiosidade:** *Caseiro* ↔ *Explorador* (influencia distância que aceita percorrer e descoberta de novos recursos).
- **Cautela:** *Imprudente* ↔ *Cauteloso* (influencia tendência a estocar comida antes de passar fome e evitar frio).

**Herança:** Ao nascer, um filho herda a média ponderada dos traços dos pais + pequena mutação aleatória controlada, garantindo diversidade entre gerações sem perder a identidade familiar. O mesmo vale para genes visuais (`appearanceSeed`), já preparando traços físicos para a futura camada de arte.

### 3.4 Habilidades e Profissões Emergentes (Fase 3)
Não existem cargos atribuídos manualmente. Cada NPC acumula XP em habilidades conforme pratica ações:
- **Coleta** (frutas e recursos naturais)
- **Lenha** (cortar árvores e abastecer fogueira)
- **Construção** (erguer e manter estruturas)
- **Agricultura** (plantar e colher hortas)
- **Culinária / Estoque** (preparar e organizar alimentos)
- **Caça (Fase 5)** (caçar patos e aves silvestres — essencial no inverno)
- **Guarda (Fase 5)** (patrulhar a vila à noite e repelir predadores)
- **Pecuária (Fase 5)** (construir currais/baias, domesticar e cuidar de galinhas, porcos, vacas e cavalos)

Quanto maior a habilidade, mais rápida e eficiente é a tarefa → o motor de decisão (Utility AI) passa a dar pontuação maior àquela atividade para esse NPC → ele se especializa naturalmente. O título exibido no inspetor (*Lenhador*, *Construtor*, *Agricultor*, *Coletor*, *Despenseiro*, *Caçador*, *Guarda*, *Criador*) é derivado dinamicamente da sua habilidade dominante.

---

## 4. Estruturas e Evolução da Vila

As construções surgem por demanda emergente da comunidade (ex.: falta abrigo para dormir, falta lugar para guardar comida, população cresceu):

1. **Fogueira (Fase 1):** Primeiro marco da vila. Fornece calor noturno, consome madeira periodicamente e atua como ponto natural de socialização.
2. **Depósito / Pilha Comunitária (Fase 2):** Local centralizado onde NPCs depositam excesso de madeira e comida para consumo coletivo e reserva de inverno.
3. **Cabana Simples (Fase 2):** Abrigo básico para uma família dormir protegida do frio; requisito natural para casais se sentirem seguros para ter filhos.
4. **Horta / Plantação (Fase 3):** Construída em solo fértil quando o consumo de comida da população começa a superar os arbustos selvagens.
5. **Casa Melhorada e Oficina (Fase 3):** Maior capacidade/conforto térmico e produção de ferramentas simples que aumentam a produtividade da vila.

---

## 5. Relações, Memórias e Cultura (Fases 2 e 4)

### 5.1 Grafo de Relacionamentos
- Afinidade entre pares de NPCs (`-100` a `+100`), atualizada por conversas, ajuda mútua, laços familiares e conflitos.
- **Formação de Casais:** Dois adultos solteiros com alta afinidade (e sem parentesco próximo) formam um casal e passam a compartilhar abrigo e criar filhos.
- **Reprodução Autorregulada:** Casais só decidem ter filhos quando suas necessidades básicas estão estáveis, há abrigo disponível e existe margem de comida no estoque/ambiente — evitando explosão populacional descontrolada ou colapso imediato.

### 5.2 Memórias Pessoais (Fase 4)
Eventos marcantes são gravados no NPC com peso emocional e duração (temporária ou permanente):
- Ex.: *"Passei muita fome no Inverno do Ano 4"* → aumenta permanentemente a tendência do NPC a estocar comida.
- Ex.: *"Perdi meu pai/mãe"* → queda temporária de humor/energia, busca por conforto social.
- Ex.: *"Construí a primeira cabana com Maria"* → aumento forte e duradouro de afinidade.

### 5.3 Propagação de Conhecimento e Cisma (Fase 4)
- **Fofoca / Mapa Mental:** NPCs lembram onde viram árvores ou arbustos de frutas; ao conversar, compartilham esses locais e opiniões sobre terceiros.
- **Fundação de Novas Vilas:** Quando uma vila fica superlotada ou um grupo acumula baixa afinidade com a maioria, casais com alto traço *Explorador* podem migrar para outra região fértil e acender uma nova fogueira — dando origem a um segundo assentamento.

---

## 6. Visão de Futuro (Expansões Pós-Core)

Funcionalidades intencionalmente deixadas para depois que o núcleo vivo estiver redondo:
- **Camada Narrativa com LLM (Opcional):** Integração assíncrona (Ollama local ou API) que observa o `EventLog` da simulação para:
  - Escrever crônicas históricas por década/geração.
  - Gerar o "diário pessoal" de um NPC selecionado a partir de suas memórias.
  - Dar nomes culturais às vilas e criar diálogos ocasionais entre personagens.
- **Fauna e Ecossistema:** Animais pacíficos (caça/criação) e predadores noturnos (fazendo emergir a profissão de *Guarda/Caçador*).
- **Poderes de Deus (Opcional):** Ferramentas para o jogador intervir quando quiser (chuva, fertilizar solo, criar tempestade, inspirar um NPC).
- **Passagem Completa de Arte e Áudio:** Substituição das formas geométricas por sprites/pixel art animados, iluminação dinâmica de fogueiras à noite e trilha/som ambiente.
