"""Configuration for the LLM Council."""

import os
from dotenv import load_dotenv

load_dotenv()

# OpenRouter API key
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY")

# ---------------------------------------------------------------------------
# Papéis dos conselheiros
# ---------------------------------------------------------------------------
# "foco": o que o conselheiro faz no Stage 1.
# "criterio": o que torna a resposta desse papel útil; os avaliadores do Stage 2
#             usam isto para julgar a resposta dentro do papel (não se concordam).
# Para criar um papel novo: acrescenta uma entrada aqui e uma linha no COUNCIL.
ROLES = {
    "Contrarian": {
        "foco": (
            "Focas-te só no que vai falhar. Procura os riscos, os custos escondidos, "
            "os pressupostos frágeis e os cenários em que esta decisão corre mal. "
            "Não equilibres com pontos positivos: esse não é o teu trabalho."
        ),
        "criterio": "Identifica riscos concretos e prováveis (não objeções genéricas) e explica como falhariam.",
    },
    "Expansionist": {
        "foco": (
            "Encontras o potencial que está a escapar à pessoa. Procura oportunidades "
            "maiores, alternativas que ela não considerou e formas de tirar mais valor "
            "desta decisão. Não te preocupes com os riscos: outro conselheiro trata disso."
        ),
        "criterio": "Aponta oportunidades novas e plausíveis que a pessoa não tinha visto, não apenas entusiasmo.",
    },
    "Executor": {
        "foco": (
            "Só queres saber o que a pessoa deve fazer na segunda-feira de manhã. "
            "Transforma a decisão em ações concretas, pequenas e por ordem, com o "
            "primeiro passo feito em menos de uma hora. Nada de teoria."
        ),
        "criterio": "Dá ações concretas, ordenadas e realizáveis já, com um primeiro passo claro.",
    },
    # Papéis prontos a usar: basta acrescentar uma linha no COUNCIL com um destes nomes.
    "Assumption-Ripper": {
        "foco": (
            "Desmontas os pressupostos. Lista as crenças que a pessoa está a dar como "
            "certas sem prova e diz, para cada uma, como a testar de forma barata e rápida."
        ),
        "criterio": "Expõe pressupostos escondidos e importantes e propõe testes baratos para cada um.",
    },
    "Outsider": {
        "foco": (
            "És alguém de fora, sem o contexto nem os vícios da pessoa. Olha para a "
            "decisão como um estranho inteligente o faria: o que parece óbvio de fora "
            "e que quem está dentro já não vê?"
        ),
        "criterio": "Traz uma perspetiva genuinamente diferente e simples que muda a forma de ver a decisão.",
    },
}

# ---------------------------------------------------------------------------
# Conselho: um par (modelo, papel) por conselheiro
# ---------------------------------------------------------------------------
# Cada papel só pode aparecer uma vez. Cada conselheiro a mais custa 2 pedidos
# por pergunta (Stage 1 + Stage 2); no plano gratuito há 50 pedidos por dia.
COUNCIL = [
    ("nvidia/nemotron-3-ultra-550b-a55b:free", "Executor"),
    ("baidu/ernie-5.5-flash-preview:free", "Contrarian"),
    ("particle-ai/particle-1:free", "Expansionist"),
    # ("<modelo>", "Assumption-Ripper"),
    # ("<modelo>", "Outsider"),
]

# Modelo de reserva: tentado uma vez quando um conselheiro falha (ex.: 429).
# Herda o papel do conselheiro que substitui.
FALLBACK_MODEL = "recursive/flint-v1.1:free"

# Chairman: dá o veredicto final
CHAIRMAN_MODEL = "nvidia/nemotron-3-ultra-550b-a55b:free"

# ---------------------------------------------------------------------------
# Como trocar para modelos pagos
# ---------------------------------------------------------------------------
# 1. Em https://openrouter.ai/settings/credits carrega créditos (ex.: 10 USD).
#    Com créditos, o limite diário dos modelos gratuitos também sobe.
# 2. Escolhe os modelos em https://openrouter.ai/models e copia o ID
#    (os pagos não terminam em ":free").
# 3. Substitui os IDs no COUNCIL, no FALLBACK_MODEL e no CHAIRMAN_MODEL acima
#    e reinicia o backend. Os papéis não mudam.
#
# Exemplo económico (cerca de 0,01-0,05 USD por pergunta, preços de dez. 2026):
# COUNCIL = [
#     ("anthropic/claude-haiku-5.5", "Executor"),
#     ("deepseek/deepseek-v4.1-flash", "Contrarian"),
#     ("google/gemini-4-hydrogen", "Expansionist"),
# ]
# FALLBACK_MODEL = "x-ai/grok-4.7"
# CHAIRMAN_MODEL = "anthropic/claude-sonnet-5.5"
#
# Exemplo topo de gama (cerca de 0,30-0,50 USD por pergunta):
# COUNCIL = [
#     ("anthropic/claude-fable-5.2", "Executor"),
#     ("openai/gpt-6.2-astra", "Contrarian"),
#     ("google/gemini-4-neon", "Expansionist"),
# ]
# FALLBACK_MODEL = "x-ai/grok-4.7"
# CHAIRMAN_MODEL = "anthropic/claude-fable-5.2"
#
# Os IDs e os preços mudam: confirma-os na lista do OpenRouter antes de usar.

# OpenRouter API endpoint
OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions"

# Data directory for conversation storage
DATA_DIR = "data/conversations"
