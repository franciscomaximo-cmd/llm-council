"""3-stage LLM Council orchestration, adapted to personal and project decisions."""

import asyncio
import re
from collections import defaultdict
from typing import List, Dict, Any, Tuple, Optional, Callable
from .openrouter import query_model
from .config import COUNCIL, ROLES, CHAIRMAN_MODEL, FALLBACK_MODEL

# Fail at startup, not mid-question, if config.py has a typo in a role name
_council_roles = [role for _, role in COUNCIL]
assert all(r in ROLES for r in _council_roles), f"Papel desconhecido no COUNCIL: {_council_roles}"
assert len(set(_council_roles)) == len(_council_roles), "Cada papel só pode aparecer uma vez no COUNCIL"

FALLBACK_DELAY_SECONDS = 2  # free providers answered 429 with Retry-After: 1

# Below this many Stage 1 answers there is nothing to compare: skip Stage 2 and the chairman
MIN_COUNCIL_RESPONSES = 2

# Shared by the system prompt of all three stages
LANGUAGE_INSTRUCTION = """Responde SEMPRE em português de Portugal (pt-PT), nunca em português do Brasil, mesmo que a pergunta esteja noutra língua.
Trata a pessoa por "tu". Usa as formas de Portugal, por exemplo:
- "estás a fazer", não "está fazendo" (usa "a + infinitivo", nunca o gerúndio brasileiro)
- "aprendizagem", não "aprendizado"
- "equipa", não "time"; "ecrã", não "tela"; "telemóvel", não "celular"
- "utilizador", não "usuário"; "ficheiro", não "arquivo"; "facto", não "fato"
- "registar", não "registrar"; "contacto", não "contato"; "autocarro", não "ônibus"
Segue a ortografia do Acordo Ortográfico de 1990, tal como se aplica em Portugal:
- "projeto", não "projecto"; "fatura", não "factura"; "otimizar", não "optimizar"
- "teto", não "tecto"; "arquitetura", não "arquitectura"; "ação", não "acção"; "direção", não "direcção"
- Mantém as consoantes que se pronunciam em Portugal: "facto", "contacto", "receção", "perspetiva".
Todos os títulos, cabeçalhos e rótulos de tabelas vão em português (ex.: "Riscos", não "Risks"; "Próximos passos", não "Next steps").
"""


def display_name(role: str, model: str, replaced: Optional[str] = None) -> str:
    """Name shown in the UI and to the chairman. No '/' so the UI's split('/')[1] keeps it whole."""
    name = f"{role} · {model.split('/')[-1]}"
    return f"{name} [reserva de {replaced.split('/')[-1]}]" if replaced else name


async def query_council(build_messages: Callable[[str], List[Dict[str, str]]]) -> List[Dict[str, Any]]:
    """
    Query every council member with the messages for its role.
    A member that fails is retried once with FALLBACK_MODEL, which inherits its role.
    Returns [{'role', 'model' (display name), 'content'}] for the members that answered, in COUNCIL order.
    """
    responses = await asyncio.gather(*(query_model(m, build_messages(r)) for m, r in COUNCIL))
    results = []
    for (model, role), response in zip(COUNCIL, responses):
        name = display_name(role, model)
        if response is None and model != FALLBACK_MODEL:
            # One at a time, after a pause: parallel fallbacks hit the shared free pool together and all got 429
            await asyncio.sleep(FALLBACK_DELAY_SECONDS)
            response = await query_model(FALLBACK_MODEL, build_messages(role))
            name = display_name(role, FALLBACK_MODEL, replaced=model)
        if response is not None:
            results.append({"role": role, "model": name, "content": response.get('content') or ''})
    return results


async def stage1_collect_responses(user_query: str) -> List[Dict[str, Any]]:
    """
    Stage 1: each council member answers from its fixed role.

    Returns:
        List of dicts with 'role', 'model' and 'response' keys
    """
    def build(role: str) -> List[Dict[str, str]]:
        system = f"""{LANGUAGE_INSTRUCTION}
És o conselheiro "{role}" de um conselho que ajuda uma pessoa a tomar decisões pessoais e de projetos.
O teu papel: {ROLES[role]['foco']}
Mantém-te no teu papel: os outros conselheiros cobrem os outros ângulos. Sê direto e concreto."""
        return [{"role": "system", "content": system}, {"role": "user", "content": user_query}]

    return [
        {"role": r["role"], "model": r["model"], "response": r["content"]}
        for r in await query_council(build)
    ]


async def stage2_collect_rankings(
    user_query: str,
    stage1_results: List[Dict[str, Any]]
) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    """
    Stage 2: each member reviews the anonymized answers, judging usefulness within each answer's role.
    Models stay anonymous; roles are shown, so a reviewer can recognise its own answer (accepted trade-off).

    Returns:
        Tuple of (rankings list, label_to_model mapping)
    """
    labels = [f"Resposta {chr(65 + i)}" for i in range(len(stage1_results))]  # Resposta A, B, C...
    label_to_model = {label: result['model'] for label, result in zip(labels, stage1_results)}

    responses_text = "\n\n".join(
        f"{label} (papel: {result['role']}; o que se espera deste papel: {ROLES[result['role']]['criterio']}):\n{result['response']}"
        for label, result in zip(labels, stage1_results)
    )
    example = "\n".join(f"{i}. {label}" for i, label in enumerate(labels, start=1))

    ranking_prompt = f"""A pessoa pediu ajuda com esta decisão:

{user_query}

Cada conselheiro respondeu a partir de um papel fixo. Estas são as respostas (anónimas):

{responses_text}

A tua tarefa:
1. Avalia cada resposta pela UTILIDADE DENTRO DO SEU PAPEL: cumpre bem o que se espera desse papel e ajuda a pessoa a decidir? NÃO avalies se concordas com ela: um bom Contrarian é pessimista de propósito, um bom Expansionist é otimista de propósito.
2. Para cada resposta, diz em poucas linhas o que é útil e o que falta.
3. No fim, dá a classificação final.

IMPORTANTE: a classificação final TEM de seguir EXATAMENTE este formato:
- Uma linha só com "CLASSIFICAÇÃO FINAL:" (maiúsculas, com dois pontos)
- Depois, as respostas da mais útil para a menos útil, numa lista numerada
- Cada linha: número, ponto, espaço e APENAS o rótulo (ex.: "1. Resposta A")
- Nada de texto depois da classificação

Exemplo do formato da secção final:

CLASSIFICAÇÃO FINAL:
{example}"""

    def build(role: str) -> List[Dict[str, str]]:
        system = f"""{LANGUAGE_INSTRUCTION}
És o conselheiro "{role}" de um conselho de decisões. Agora fazes a revisão cruzada das respostas do conselho, de forma justa, incluindo a tua."""
        return [{"role": "system", "content": system}, {"role": "user", "content": ranking_prompt}]

    stage2_results = []
    for r in await query_council(build):
        stage2_results.append({
            "role": r["role"],
            "model": r["model"],
            "ranking": r["content"],
            "parsed_ranking": parse_ranking_from_text(r["content"]),
        })
    return stage2_results, label_to_model


CHAIRMAN_SYSTEM = f"""{LANGUAGE_INSTRUCTION}
És o Chairman de um conselho que ajuda uma pessoa a tomar decisões pessoais e de projetos.
Recebes as respostas dos conselheiros (cada um com um papel fixo) e a revisão cruzada que fizeram entre si.
Dá o teu veredicto final com EXATAMENTE estas quatro secções, por esta ordem:

## Veredicto
A decisão que recomendas, em uma ou duas frases, sem rodeios.

## Onde os conselheiros discordaram
Para cada divergência real: o que defendia cada papel, de que lado ficas e porquê. Se não houve divergências relevantes, diz isso.

## Próximos passos
Ações concretas, numeradas e por ordem. O passo 1 tem de ser possível fazer na segunda-feira de manhã.

## O que vigiar
Os sinais concretos de que a decisão está a correr mal e quando reconsiderar."""


async def stage3_synthesize_final(
    user_query: str,
    stage1_results: List[Dict[str, Any]],
    stage2_results: List[Dict[str, Any]]
) -> Dict[str, Any]:
    """
    Stage 3: the chairman gives a verdict, next steps and where the advisers disagreed.

    Returns:
        Dict with 'model' and 'response' keys
    """
    stage1_text = "\n\n".join(
        f"Conselheiro: {result['model']}\nResposta:\n{result['response']}"
        for result in stage1_results
    )
    stage2_text = "\n\n".join(
        f"Avaliador: {result['model']}\nAvaliação:\n{result['ranking']}"
        for result in stage2_results
    )

    chairman_prompt = f"""Decisão da pessoa:
{user_query}

FASE 1 - Respostas dos conselheiros:
{stage1_text}

FASE 2 - Revisão cruzada (as respostas foram avaliadas de forma anónima, como "Resposta A, B, C" pela ordem acima):
{stage2_text}

Dá agora o teu veredicto com as quatro secções pedidas."""

    messages = [
        {"role": "system", "content": CHAIRMAN_SYSTEM},
        {"role": "user", "content": chairman_prompt},
    ]
    response = await query_model(CHAIRMAN_MODEL, messages)

    if response is None:
        return {
            "model": CHAIRMAN_MODEL,
            "response": "Erro: o Chairman não conseguiu gerar o veredicto. Tenta de novo dentro de alguns minutos."
        }

    return {
        "model": CHAIRMAN_MODEL,
        "response": response.get('content') or ''
    }


# Accepts the current Portuguese format and the original English one (older saved conversations)
_HEADER_RE = re.compile(r'(?:CLASSIFICA[ÇC][ÃA]O FINAL|FINAL RANKING)\s*:', re.IGNORECASE)
_LABEL_RE = re.compile(r'\b(?:Resposta|Response) ([A-Z])\b')


def parse_ranking_from_text(ranking_text: str) -> List[str]:
    """
    Parse the final ranking section into labels normalised to "Resposta X", in ranked order.
    """
    parts = _HEADER_RE.split(ranking_text)
    # Text after the last header, if any; otherwise the whole text as a fallback
    section = parts[-1] if len(parts) > 1 else ranking_text
    numbered = re.findall(r'\d+\.\s*\**\s*(?:Resposta|Response) ([A-Z])\b', section)
    letters = numbered or _LABEL_RE.findall(section)
    return [f"Resposta {letter}" for letter in letters]


def calculate_aggregate_rankings(
    stage2_results: List[Dict[str, Any]],
    label_to_model: Dict[str, str]
) -> List[Dict[str, Any]]:
    """
    Average rank position of each answer across all reviews, sorted best to worst.
    """
    model_positions = defaultdict(list)

    for ranking in stage2_results:
        for position, label in enumerate(parse_ranking_from_text(ranking['ranking']), start=1):
            if label in label_to_model:
                model_positions[label_to_model[label]].append(position)

    aggregate = [
        {
            "model": model,
            "average_rank": round(sum(positions) / len(positions), 2),
            "rankings_count": len(positions)
        }
        for model, positions in model_positions.items() if positions
    ]
    aggregate.sort(key=lambda x: x['average_rank'])
    return aggregate


async def generate_conversation_title(user_query: str) -> str:
    """
    Title from the first words of the first user message (no API call: free plan has 50 requests/day).
    Kept async because main.py awaits it / runs it as a task.
    """
    title = " ".join(user_query.split()[:6]) or "Nova conversa"

    # Truncate if too long
    if len(title) > 50:
        title = title[:47] + "..."

    return title


def incomplete_council_result(stage1_results: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """
    Stage 3 result to use when Stage 1 has fewer than MIN_COUNCIL_RESPONSES answers, else None.
    The 'council_incomplete' flag is stored with the message so the UI warning survives a reload.
    """
    if len(stage1_results) >= MIN_COUNCIL_RESPONSES:
        return None
    if not stage1_results:
        return {
            "model": "erro",
            "response": "Nenhum conselheiro conseguiu responder. Tenta de novo dentro de alguns minutos.",
            "council_incomplete": True,
        }
    return {
        "model": stage1_results[0]["model"],
        "response": stage1_results[0]["response"],
        "council_incomplete": True,
    }


async def run_full_council(user_query: str) -> Tuple[List, List, Dict, Dict]:
    """
    Run the complete 3-stage council process.

    Returns:
        Tuple of (stage1_results, stage2_results, stage3_result, metadata)
    """
    stage1_results = await stage1_collect_responses(user_query)

    # Fewer than 2 answers: no peer review, no synthesis
    incomplete = incomplete_council_result(stage1_results)
    if incomplete:
        return stage1_results, [], incomplete, {}

    stage2_results, label_to_model = await stage2_collect_rankings(user_query, stage1_results)
    aggregate_rankings = calculate_aggregate_rankings(stage2_results, label_to_model)

    stage3_result = await stage3_synthesize_final(user_query, stage1_results, stage2_results)

    metadata = {
        "label_to_model": label_to_model,
        "aggregate_rankings": aggregate_rankings
    }
    return stage1_results, stage2_results, stage3_result, metadata
