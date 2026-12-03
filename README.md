# Conselho de LLMs

![llmcouncil](header.jpg)

Uma app local que ajuda a tomar **decisões pessoais e de projetos** com um conselho de vários modelos de IA. Em vez de perguntares a um só modelo, a tua decisão passa por três fases:

1. **Fase 1: Conselheiros.** Três modelos analisam a decisão, cada um com um papel fixo:
   - **Contrarian**: só olha para o que vai falhar.
   - **Expansionist**: procura o potencial que te está a escapar.
   - **Executor**: só quer saber o que deves fazer na segunda-feira de manhã.
2. **Fase 2: Revisão cruzada.** Cada conselheiro avalia as respostas de todos, sem saber que modelo escreveu cada uma, e julga se cada resposta cumpre bem o seu papel (não se concorda com ela).
3. **Fase 3: Veredicto.** O Chairman lê tudo e dá o veredicto final: a decisão recomendada, onde os conselheiros discordaram, os próximos passos concretos e o que vigiar.

Todas as respostas vêm em português de Portugal. Por defeito, a app usa só **modelos gratuitos** do OpenRouter.

> Baseado no projeto [llm-council](https://github.com/karpathy/llm-council) de Andrej Karpathy.

---

## Instalação passo a passo (Windows)

Não precisas de saber programar. Só tens de seguir os passos por ordem. Cada passo só se faz uma vez.

### Passo 1: Instalar o uv (gere o Python por ti)

O **uv** instala o Python e tudo o que a parte do servidor precisa. Não precisas de instalar o Python à parte.

1. Carrega na tecla **Windows**, escreve `PowerShell` e abre a aplicação **Windows PowerShell**.
2. Copia esta linha, cola-a na janela (clique com o botão direito) e carrega em **Enter**:
   ```
   powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
   ```
3. Quando terminar, **fecha a janela do PowerShell**. Isto é necessário para o Windows reconhecer o uv.

### Passo 2: Instalar o Node.js (para a interface)

1. Vai a [nodejs.org](https://nodejs.org/) e descarrega a versão **LTS** (o botão verde).
2. Abre o ficheiro descarregado e carrega em **Next** até ao fim, sem mudar nada.

Para confirmares que os dois passos correram bem, abre um PowerShell novo e escreve:
```
uv --version
node --version
```
Cada comando deve mostrar um número de versão. Se aparecer "não é reconhecido", reinicia o computador e tenta de novo.

### Passo 3: Descarregar o projeto

1. Na página do projeto no GitHub, carrega no botão verde **Code** e depois em **Download ZIP**.
2. Clica com o botão direito no ZIP descarregado e escolhe **Extrair tudo…**. Põe a pasta num sítio fácil, por exemplo no Ambiente de Trabalho.

### Passo 4: Criar a chave do OpenRouter

O [OpenRouter](https://openrouter.ai/) é o serviço que liga a app aos modelos de IA.

1. Vai a [openrouter.ai](https://openrouter.ai/) e carrega em **Sign up** para criar conta (podes usar a conta Google).
2. Vai a [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) e carrega em **Create API Key**. Dá-lhe um nome (por exemplo, `conselho`) e confirma.
3. **Copia a chave logo**: começa por `sk-or-v1-…` e só é mostrada uma vez.
4. Vai a [openrouter.ai/settings/privacy](https://openrouter.ai/settings/privacy) e permite os fornecedores de modelos gratuitos. Alguns modelos gratuitos guardam os pedidos e, sem esta opção, recusam responder.
5. Na pasta do projeto, cria um ficheiro chamado exatamente `.env`:
   - Abre o **Bloco de Notas** e escreve uma única linha, com a tua chave no lugar do exemplo:
     ```
     OPENROUTER_API_KEY=sk-or-v1-a-tua-chave-aqui
     ```
   - Escolhe **Ficheiro → Guardar como…**, vai à pasta do projeto, muda o "Tipo" para **Todos os ficheiros** e escreve o nome `.env`.

> **A chave é secreta.** Não a partilhes nem a publiques. O ficheiro `.env` está excluído do Git para não ir parar ao GitHub por engano.

**Plano gratuito:** sem créditos tens **50 pedidos por dia**. Cada pergunta gasta cerca de **7 pedidos** (3 conselheiros + 3 avaliações + 1 veredicto), ou seja, cerca de **7 perguntas por dia**.

### Passo 5: Arrancar a app

Faz **duplo clique no ficheiro `iniciar.bat`**, na pasta do projeto.

- Da primeira vez demora alguns minutos, porque instala o Python e as dependências.
- Abrem-se duas janelas pretas ("Conselho - backend" e "Conselho - frontend"). **Não as feches** enquanto estiveres a usar a app.
- O browser abre sozinho em **http://localhost:5173**. Se não abrir, escreve esse endereço no browser.

Para parar a app, fecha as duas janelas pretas.

### Passo 6: Primeira pergunta

1. Carrega em **+ Nova conversa**.
2. Escreve uma decisão com contexto. Por exemplo:
   > Estou a pensar deixar o meu emprego estável para me dedicar a tempo inteiro ao meu projeto paralelo, que já me dá 800 € por mês. Tenho 6 meses de poupanças. Devo fazê-lo agora ou esperar?
3. Espera 1 a 2 minutos. Vais ver as três fases a aparecer, uma de cada vez.

---

## No macOS

Os passos são quase iguais:
- **Passo 1:** abre o **Terminal** e corre `curl -LsSf https://astral.sh/uv/install.sh | sh`.
- **Passo 2:** descarrega o Node.js LTS em [nodejs.org](https://nodejs.org/).
- **Passo 4:** cria o `.env` no Terminal, dentro da pasta do projeto: `echo "OPENROUTER_API_KEY=sk-or-v1-a-tua-chave" > .env`.
- **Passo 5:** em vez do `iniciar.bat`, corre no Terminal, dentro da pasta do projeto:
  ```
  cd frontend && npm install && cd ..
  ./start.sh
  ```

## Arranque manual (alternativa ao iniciar.bat)

Em dois terminais abertos na pasta do projeto:

```
uv run python -m backend.main
```
```
cd frontend
npm install
npm run dev
```

Depois abre http://localhost:5173.

---

## Problemas comuns

| O que vês | Causa | O que fazer |
|---|---|---|
| Um conselheiro aparece como `[reserva de …]` | O modelo original estava sobrecarregado (erro 429) e foi usado o modelo de reserva, que fica com o mesmo papel | Nada: é o comportamento esperado |
| Aviso amarelo **"Conselho incompleto"** | Responderam menos de 2 conselheiros. Os modelos gratuitos são partilhados por todos os utilizadores e às vezes estão cheios | Espera alguns minutos e tenta de novo |
| Nenhum conselheiro responde | Chave errada, limite diário de 50 pedidos atingido ou privacidade não configurada (passo 4.4) | Confirma a chave no `.env`, a página de privacidade e o uso em [openrouter.ai/activity](https://openrouter.ai/activity) |
| "Address already in use" / porta ocupada | A app já está a correr noutra janela | Fecha as janelas antigas e volta a arrancar |
| `uv` ou `node` "não é reconhecido" | O Windows ainda não vê a instalação | Fecha e reabre o terminal, ou reinicia o computador |

Para ver os erros em detalhe, olha para a janela **"Conselho - backend"**: cada falha mostra a mensagem completa do OpenRouter.

---

## Personalizar

Tudo se configura em [`backend/config.py`](backend/config.py):

- **Papéis:** o dicionário `ROLES` define cada papel. Há dois papéis prontos a usar, o **Assumption-Ripper** (desmonta pressupostos) e o **Outsider** (olhar de fora). Para os ativar, acrescenta uma linha no `COUNCIL` com o modelo e o papel. Cada conselheiro a mais custa 2 pedidos por pergunta.
- **Modelos:** o `COUNCIL` tem os pares (modelo, papel), o `FALLBACK_MODEL` é o modelo de reserva e o `CHAIRMAN_MODEL` dá o veredicto.
- **Modelos pagos:** o `config.py` tem uma secção comentada que explica como mudar, com exemplos e custos aproximados por pergunta.

Depois de alterares o `config.py`, fecha as janelas e volta a correr o `iniciar.bat`.

## Tecnologia

- **Backend:** FastAPI (Python 3.12), httpx assíncrono, API do OpenRouter
- **Frontend:** React + Vite, react-markdown
- **Armazenamento:** ficheiros JSON em `data/conversations/`
- **Gestão de pacotes:** uv (Python) e npm (JavaScript)
