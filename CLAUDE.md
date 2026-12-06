# CLAUDE.md - Notas técnicas do Conselho de LLMs

## Regras de trabalho (obrigatórias)

- Para pesquisas no código e leitura de logs, usa o agente `ajudante-haiku`. O planeamento e as alterações fazes tu.
- Responde sempre em português de Portugal.
- Nunca leias, mostres ou copies o conteúdo do ficheiro `.env`.
- Plano gratuito do OpenRouter: 50 pedidos/dia, cerca de 7 por pergunta. Não faças pedidos à API (nem testes automáticos que os façam) sem perguntar. Os testes usam mocks.

## Visão geral

Fork do karpathy/llm-council adaptado a **decisões pessoais e de projetos**. Três fases:

1. **Stage 1**: cada conselheiro responde a partir de um papel fixo (Contrarian, Expansionist, Executor).
2. **Stage 2**: revisão cruzada anónima. Os modelos são anónimos ("Resposta A, B, C"), mas o papel de cada resposta é visível; os avaliadores julgam a utilidade dentro do papel, não a concordância. Contrapartida aceite: cada avaliador reconhece a sua própria resposta pelo papel.
3. **Stage 3**: o Chairman dá o veredicto em 4 secções fixas: Veredicto, Onde os conselheiros discordaram, Próximos passos, O que vigiar.

## Backend (`backend/`)

**`config.py`**
- `ROLES`: dicionário papel → `{"foco", "criterio"}`. `foco` vai para o prompt do Stage 1; `criterio` diz ao Stage 2 o que torna útil uma resposta desse papel. Inclui o Assumption-Ripper e o Outsider, definidos mas fora do council.
- `COUNCIL`: lista de pares `(modelo, papel)`. Cada papel só pode aparecer uma vez (validado com `assert` ao importar o `council.py`).
- `FALLBACK_MODEL`: tentado uma vez quando um conselheiro falha; herda o papel.
- `CHAIRMAN_MODEL`.
- Secção comentada com a troca para modelos pagos.
- Modelos atuais (todos `:free`): Executor = Nemotron 3 Ultra, Contrarian = Ernie 5.5 Flash, Expansionist = Particle-1; reserva = Flint 1.1; Chairman = Nemotron 3 Ultra.

**`openrouter.py`**
- `query_model()`: um pedido, com limite de 60 s; devolve `{'content', 'reasoning_details'}` ou `None` em caso de falha.
- Regista no log a hora de início (`-> modelo`) e de fim (`<- modelo ok/FAILED (Ns)`) de cada pedido. Em erro HTTP, junta o corpo completo do OpenRouter (`limit_source`, `provider_name`, `Retry-After`...).
- Com modelos gratuitos, uma pergunta chegou a demorar 8-9 min (429 + reservas + esperas longas).
- `query_models_parallel()` já não é usado pelo `council.py`.

**`council.py`**
- `LANGUAGE_INSTRUCTION`: instrução de pt-PT com exemplos; vai no prompt de sistema dos 3 stages. `CHAIRMAN_SYSTEM` tem o formato do veredicto.
- `query_council(build_messages)`: recebe uma função papel → mensagens, consulta o `COUNCIL` em paralelo e, para cada falha, espera `FALLBACK_DELAY_SECONDS` (2 s) e tenta o `FALLBACK_MODEL` com o mesmo papel. As reservas correm **uma a uma** (em paralelo, todas recebiam 429). Devolve `[{role, model, content}]` só dos que responderam.
- `display_name()`: `"Papel · modelo"` ou `"Papel · reserva [reserva de original]"`. Sem `/`, para o `split('/')[1]` do frontend o mostrar inteiro. É também a chave do `label_to_model` e do ranking agregado (é única por papel).
- Os resultados do Stage 1 e do Stage 2 têm `role`, `model` (nome de apresentação) e `response`/`ranking`.
- `parse_ranking_from_text()`: aceita "CLASSIFICAÇÃO FINAL:" e o antigo "FINAL RANKING:", e "Resposta X" ou "Response X"; normaliza para "Resposta X".
- `incomplete_council_result()`: com menos de `MIN_COUNCIL_RESPONSES` (2) respostas no Stage 1, salta o Stage 2 e o Chairman; o stage3 fica com a única resposta e `council_incomplete: True`, que é guardado com a conversa.
- `generate_conversation_title()`: primeiras 6 palavras da pergunta, sem chamada à API (continua `async` porque o `main.py` o usa como tarefa).

**`storage.py`**: JSON em `data/conversations/`. As mensagens do utilizador guardam `created_at` (UTC). As mensagens do assistente guardam `stage1`, `stage2`, `stage3`; a metadata (`label_to_model`, `aggregate_rankings`) não é guardada.

**`main.py`**: FastAPI na **porta 8001**, CORS para 5173 e 3000. O frontend usa o endpoint `/message/stream` (SSE).
- O conselho corre numa tarefa própria (`run_council`) que envia os eventos ao stream por uma `asyncio.Queue`. Se a ligação cair (F5, mudar de conversa), só o stream é cancelado: a tarefa continua e guarda a resposta.
- `_running_councils` (memória, por id de conversa) diz que conversas estão em curso; o `GET /api/conversations/{id}` devolve `running: true/false`. Um reinício do backend esvazia-o e pára as execuções.
- Quando o council está incompleto, o stream salta os eventos do Stage 2 e envia logo o `stage3_complete`.

## Frontend (`frontend/src/`)

- Interface toda em português de Portugal, tratando o utilizador por "tu".
- `App.jsx`: estado das conversas e eventos SSE. Os eventos só atualizam a conversa que os originou. Numa conversa cuja última mensagem é do utilizador: se `running`, mostra "ainda está a trabalhar" e relê a conversa a cada 5 s (só ao backend local); se não, mostra "A resposta não chegou". Ao mudar de conversa, mostra "A abrir a conversa..." até chegar a nova (`conversationLoading`), e respostas atrasadas de uma conversa já abandonada são ignoradas (`isActive`).
- Scroll: a conversa abre no topo; só desliza para o fim enquanto chega uma resposta em streaming. O `.chat-interface` precisa de `min-width: 0` (e a `.sidebar` de `flex-shrink: 0`): sem isso, blocos de código ou tabelas largas alargavam a página e escondiam a barra lateral.
- `ChatInterface.jsx`: mostra as fases e a caixa amarela "Conselho incompleto" (quando `stage3.council_incomplete`). A caixa de texto só aparece em conversas vazias (uma pergunta por conversa).
- `Stage1.jsx`: separadores por conselheiro (`model` é o nome de apresentação, com o papel).
- `Stage2.jsx`: avaliações completas, com os rótulos "Resposta X" trocados pelos nomes do lado do cliente, classificação extraída e classificação agregada.
- `Stage3.jsx`: veredicto do Chairman, ou "Única resposta, sem veredicto do Chairman".
- `councilMetadata.js`: as conversas guardadas não têm `label_to_model` nem `aggregate_rankings`; `rebuildMetadata()` reconstrói-os pela ordem da Fase 1 (a mesma do `zip(labels, stage1_results)` do `council.py`, também com reservas). Se o backend alguma vez baralhar as respostas antes da Fase 2, isto deixa de estar certo.
- Exportar PDF (`ChatInterface.jsx` + `PrintView.jsx`): menu "Só o veredicto" / "Completo"; o `PrintView` é posto no `body` com `createPortal` e o `@media print` do `index.css` esconde o `#root`. O nome sugerido é o `document.title` (título + data). O rodapé fica no fim do documento: com `position: fixed` tapava os cabeçalhos repetidos das tabelas.
- Todo o markdown tem de estar dentro de `<div className="markdown-content">`.

## Arranque

- `iniciar.bat` (Windows, duplo clique): verifica o uv, o npm e o `.env` (só se existe), instala o `node_modules` se faltar e abre duas janelas mais o browser.
- O `iniciar.bat` define `BACKEND_LOG_FILE=logs\backend.log`: o `main.py` escreve o log na janela e nesse ficheiro (acrescenta, com uma linha "===== Arranque do backend: data hora =====" em cada arranque). `logs/` está no `.gitignore`. Para analisar tempos e 429, o `ajudante-haiku` lê esse ficheiro.
- Manual: `uv run python -m backend.main` na raiz e `npm run dev` em `frontend/`. Corre sempre o backend como módulo, a partir da raiz (os imports são relativos).
- `.python-version` = 3.12.

## Testes

- Não há suite de testes no repositório. Para verificar sem gastar pedidos, faz mocks de `council.query_model` (e de `main.storage` para o endpoint SSE) e usa o `fastapi.testclient`.
- Para testar cortes de ligação, os mocks instantâneos não chegam: arranca um uvicorn real noutra porta com `council.query_model` substituído por respostas lentas (ex.: 10 s), `OPENROUTER_API_KEY` desativada e `storage.DATA_DIR` numa pasta temporária; faz o pedido de streaming e corta a ligação a meio.
- Frontend: `npx eslint` e `npx vite build`.

## Armadilhas

1. Modelos `:free` dão 429 com frequência (`limit_source: upstream_provider_shared_pool`): o limite é do fornecedor, não da conta.
2. O Particle-1 e o Flint são modelos orientados para código; a qualidade em conselhos pode ser inferior.
3. No PowerShell 5.1, aspas duplas dentro de `git commit -m @'...'@` partem o comando; usa `git commit -F ficheiro`.
