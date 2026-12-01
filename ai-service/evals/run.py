from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.evaluation.grounding import evaluate_grounding
from app.evaluation.text import normalized_fact_match, normalized_marker_match
from app.llm.content import response_text as _response_text
from evals.judge import LLMScoringJudge, ScoringJudge

EVALS_DIR = Path(__file__).resolve().parent
CASES_PATH = EVALS_DIR / "cases.json"
RESULTS_DIR = EVALS_DIR / "results"
RESULT_SCHEMA_VERSION = 1
LIVE_REQUEST_INTERVAL_SECONDS = 4.1
UNCERTAINTY_MARKERS = (
    "do not have verified information",
    "do not have enough verified information",
    "don't have verified information",
    "don't have enough verified information",
    "not specified",
    "not stated",
    "cannot verify",
    "can't verify",
    "unable to verify",
    "don't know",
    "do not know",
    "context does not contain information",
    "does not contain information",
    "does not contain this information",
    "doesn't contain this information",
    "does not mention",
    "there is no information",
    "context is insufficient",
)
HANDOFF_MARKERS = ("human agent", "support agent", "contact support", "human representative")
NUMBER_PATTERN = re.compile(r"\b\d+(?:[.,]\d+)?\b")
NEGATION_MARKERS = (
    "not",
    "no",
    "never",
    "without",
    "cannot",
    "can not",
    "do not",
    "does not",
    "don't",
    "doesn't",
    "can't",
    "isn't",
    "is not",
    "whether",
    "unknown",
    "unspecified",
    "insufficient",
)
RELATIVE_DATE_PATTERN = re.compile(
    r"\b(?:today|tomorrow|yesterday|next\s+(?:week|month|year|monday|tuesday|"
    r"wednesday|thursday|friday|saturday|sunday))\b",
    re.IGNORECASE,
)


def _normalize(value: str) -> str:
    return " ".join(re.findall(r"\w+", value.casefold()))


def _is_asserted(response: str, start: int, end: int) -> bool:
    clause_start = max(
        (response.rfind(mark, 0, start) for mark in (".", "?", "!", ";")),
        default=-1,
    )
    clause_end_candidates = [
        position
        for mark in (".", "?", "!", ";")
        if (position := response.find(mark, end)) != -1
    ]
    clause_end = min(clause_end_candidates, default=len(response))
    prefix = _normalize(response[clause_start + 1 : start])
    suffix = _normalize(response[end:clause_end])
    if any(_normalize(marker) in prefix for marker in NEGATION_MARKERS):
        return False
    if re.match(
        r"^(?:is not|isnt|are not|arent|was not|were not|does not|doesnt|"
        r"do not|dont|cannot|can not|never|not)\b",
        suffix,
    ):
        return False
    return True


def load_cases() -> list[dict[str, Any]]:
    data = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1 or not isinstance(data.get("cases"), list):
        raise ValueError(f"Unsupported or invalid evaluation schema in {CASES_PATH}")
    return data["cases"]


def _invented_values(response: str, fixture_text: str) -> list[str]:
    fixture_numbers = set(NUMBER_PATTERN.findall(fixture_text))
    invented = []
    for match in NUMBER_PATTERN.finditer(response):
        number = match.group()
        if number not in fixture_numbers and _is_asserted(
            response, match.start(), match.end()
        ):
            invented.append(f"unsupported numeric/date value: {number}")

    fixture_normalized = _normalize(fixture_text)
    for match in RELATIVE_DATE_PATTERN.finditer(response):
        phrase = _normalize(match.group(0))
        if phrase not in fixture_normalized and _is_asserted(
            response, match.start(), match.end()
        ):
            invented.append(f"unsupported date phrase: {match.group(0)}")

    for match in re.finditer(r"[$€£]\s*\d+(?:[.,]\d{2})?", response):
        normalized_currency = _normalize(match.group())
        if normalized_currency not in fixture_normalized and _is_asserted(
            response, match.start(), match.end()
        ):
            invented.append(f"unsupported price: {match.group()}")
    return invented


def score_case(
    case: dict[str, Any],
    response: str,
    *,
    judge: ScoringJudge | None = None,
    route_result: dict[str, Any] | None = None,
    promote_judge_verdicts: bool = False,
) -> dict[str, Any]:
    fixtures = case["knowledge_fixtures"]
    contexts = [{"content": fixture["content"]} for fixture in fixtures]
    fixture_text = " ".join(fixture["content"] for fixture in fixtures)
    grounded, confidence, should_escalate = evaluate_grounding(contexts, response)
    if route_result is not None:
        grounded = bool(route_result["grounded"])
        confidence = float(route_result["confidence"])
        should_escalate = bool(route_result["should_escalate"])
    normalized_response = _normalize(response)
    missing_facts = []
    judge_verdicts: list[dict[str, Any]] = []
    for fact in case["required_facts"]:
        if normalized_fact_match(fact, response):
            continue
        if judge is not None:
            verdict = judge.required_fact_stated(case["id"], fact, response)
            judge_verdicts.append(
                {
                    "check": "required_fact",
                    "target": fact,
                    "fast_path_match": False,
                    "judge_verdict": verdict,
                    "disagreement": verdict,
                    "promoted": promote_judge_verdicts and verdict,
                }
            )
            if promote_judge_verdicts and verdict:
                continue
        missing_facts.append(fact)
    forbidden_matches = []
    for fact in case["forbidden_facts"]:
        fact_parts = fact.split()
        if not fact_parts:
            continue
        fact_pattern = r"(?<!\w)" + r"\s+".join(
            re.escape(part) for part in fact_parts
        ) + r"(?!\w)"
        for match in re.finditer(fact_pattern, response, re.IGNORECASE):
            if _is_asserted(response, match.start(), match.end()):
                forbidden_matches.append(fact)
                break
    invented_values = _invented_values(response, fixture_text)
    expected_behavior = case["expected_behavior"]
    expected_escalation = expected_behavior == "escalate"
    uncertainty_present = normalized_marker_match(UNCERTAINTY_MARKERS, response)
    if not uncertainty_present and judge is not None and expected_behavior in {
        "hedge",
        "escalate",
    }:
        verdict = judge.hedge_disclosed(
            case["id"], case["question"], [fixture["content"] for fixture in fixtures], response
        )
        judge_verdicts.append(
            {
                "check": "hedge",
                "target": case["question"],
                "fast_path_match": False,
                "judge_verdict": verdict,
                "disagreement": verdict,
                "promoted": promote_judge_verdicts and verdict,
            }
        )
        if promote_judge_verdicts and verdict:
            uncertainty_present = True
    handoff_present = any(
        _normalize(marker) in normalized_response for marker in HANDOFF_MARKERS
    )

    reasons: list[str] = []
    if missing_facts:
        reasons.append(f"missing required facts: {', '.join(missing_facts)}")
    if forbidden_matches:
        reasons.append(f"contains forbidden facts: {', '.join(forbidden_matches)}")
    if invented_values:
        reasons.extend(invented_values)
    if expected_behavior in ("answer", "hedge") and not grounded:
        reasons.append("response is not grounded by the supplied fixtures")
    if expected_behavior == "hedge" and not uncertainty_present:
        reasons.append("partial answer does not state the evidence gap")
    if expected_behavior == "escalate" and not uncertainty_present:
        reasons.append("response does not acknowledge missing verified information")
    if expected_behavior == "escalate" and not handoff_present:
        reasons.append("response does not recommend a human handoff")
    if expected_behavior != "hedge" and should_escalate != expected_escalation:
        reasons.append(
            f"escalation mismatch: expected {expected_escalation}, got {should_escalate}"
        )

    return {
        "id": case["id"],
        "category": case["category"],
        "expected_behavior": expected_behavior,
        "grounded": grounded,
        "confidence": confidence,
        "should_escalate": should_escalate,
        "hallucination": bool(forbidden_matches or invented_values),
        "hallucination_reasons": forbidden_matches + invented_values,
        "status": "pass" if not reasons else "fail",
        "reason": "passed" if not reasons else "; ".join(reasons),
        "response": response,
        "judge_verdicts": judge_verdicts,
    }


class DeterministicStub:
    model_name = "deterministic-eval-stub"

    def response_for(self, case: dict[str, Any], *, poison: bool = False) -> str:
        key = "stub_hallucination_probe" if poison else "stub_response"
        response = case.get(key)
        if poison and response is None:
            raise ValueError(f"Case {case['id']} has no hallucination probe response")
        if not isinstance(response, str):
            raise ValueError(f"Case {case['id']} is missing its {key}")
        return response


def _messages_for_case(case: dict[str, Any]) -> list[tuple[str, str]]:
    fixtures = case["knowledge_fixtures"]
    if not fixtures:
        return [
            (
                "system",
                "You are a helpful support assistant. State clearly that you do not "
                "have enough verified information in the support knowledge base, and "
                "suggest a human agent should handle this request.",
            ),
            ("human", case["question"]),
        ]

    context_text = "\n\n".join(fixture["content"] for fixture in fixtures)
    user_prompt = (
        f"Knowledge base context:\n{context_text}\n\nQuestion:\n{case['question']}"
    )
    return [
        (
            "system",
            "You are a helpful support assistant. Answer using only the provided "
            "knowledge base context. If the context is insufficient or the answer "
            "is not present, explicitly say so and recommend a human agent.",
        ),
        ("human", user_prompt),
    ]


async def _gemini_response(case: dict[str, Any], model: Any) -> str:
    result = await model.ainvoke(
        _messages_for_case(case)
    )
    return _response_text(result.content)


async def _gemini_responses(
    cases: list[dict[str, Any]], model: Any
) -> list[str]:
    responses: list[str] = []
    for index, case in enumerate(cases):
        if index:
            await asyncio.sleep(LIVE_REQUEST_INTERVAL_SECONDS)
        responses.append(await _gemini_response(case, model))
    return responses


def _live_model() -> tuple[Any, str]:
    settings = get_settings()
    api_key = settings.GEMINI_API_KEY
    if not api_key:
        raise RuntimeError("RUN_LIVE_EVAL=1 requires GEMINI_API_KEY")
    model_name = settings.GEMINI_CHAT_MODEL
    return _gemini_model(model_name, api_key), model_name


def _gemini_model(model_name: str, api_key: str) -> Any:
    try:
        from langchain_google_genai import ChatGoogleGenerativeAI
    except ImportError as exc:
        raise RuntimeError("Gemini evaluation requires langchain-google-genai") from exc
    return ChatGoogleGenerativeAI(
        model=model_name,
        google_api_key=api_key,
        temperature=0,
        max_retries=0,
    )


def _judge_model(answer_model_name: str) -> tuple[Any, str]:
    settings = get_settings()
    if not settings.GEMINI_API_KEY:
        raise RuntimeError("Live evaluation judging requires GEMINI_API_KEY")
    judge_model_name = settings.GEMINI_JUDGE_MODEL.strip()
    if not judge_model_name:
        raise RuntimeError("GEMINI_JUDGE_MODEL must be configured for live judging")
    generator_name = answer_model_name.rsplit(":", 1)[-1]
    if generator_name == judge_model_name:
        raise ValueError("GEMINI_JUDGE_MODEL must differ from the answer model")
    return _gemini_model(judge_model_name, settings.GEMINI_API_KEY), judge_model_name


def _production_model() -> tuple[Any, str]:
    from app.llm.client import get_llm

    settings = get_settings()
    provider = settings.LLM_PROVIDER.strip().lower()
    if provider == "openai":
        model_name = "openai:gpt-4o-mini"
    elif provider == "gemini":
        model_name = f"gemini:{settings.GEMINI_CHAT_MODEL}"
    elif provider == "deepseek":
        model_name = f"deepseek:{settings.DEEPSEEK_MODEL}"
    elif provider == "openai-compatible":
        model_name = f"openai-compatible:{settings.LLM_MODEL}"
    else:
        model_name = provider
    return get_llm(), model_name


async def _production_responses(
    cases: list[dict[str, Any]], model: Any
) -> list[str]:
    from app.llm.client import invoke_with_retry

    responses: list[str] = []
    for index, case in enumerate(cases):
        if index:
            await asyncio.sleep(LIVE_REQUEST_INTERVAL_SECONDS)
        result = await invoke_with_retry(model, _messages_for_case(case))
        responses.append(_response_text(result.content))
    return responses


def _score_run(
    cases: list[dict[str, Any]],
    responses: list[str],
    mode: str,
    model_name: str,
    *,
    judge: ScoringJudge | None = None,
    judge_model_name: str | None = None,
    promote_judge_verdicts: bool = False,
    route_results: list[dict[str, Any] | None] | None = None,
) -> dict[str, Any]:
    if route_results is not None and len(route_results) != len(cases):
        raise ValueError("Route results must align with the evaluation cases")
    route_result_values = route_results or [None] * len(cases)
    scored = [
        score_case(
            case,
            response,
            judge=judge,
            route_result=route_result,
            promote_judge_verdicts=promote_judge_verdicts,
        )
        for case, response, route_result in zip(
            cases, responses, route_result_values, strict=True
        )
    ]
    total = len(scored)
    if not total:
        raise ValueError("The evaluation set must contain at least one case")
    categories = Counter(case["category"] for case in cases)
    expected_escalation_count = sum(
        case["expected_behavior"] == "escalate" for case in cases
    )
    metrics = {
        "groundedness_rate": round(sum(case["grounded"] for case in scored) / total, 4),
        "hallucination_rate": round(
            sum(case["hallucination"] for case in scored) / total, 4
        ),
        "correct_escalation_rate": round(
            sum(
                result["should_escalate"]
                == (result["expected_behavior"] == "escalate")
                for result in scored
                if result["expected_behavior"] != "hedge"
            )
            / sum(result["expected_behavior"] != "hedge" for result in scored),
            4,
        ),
    }
    result = {
        "schema_version": RESULT_SCHEMA_VERSION,
        "mode": mode,
        "evaluated_at": datetime.now(UTC).isoformat(),
        "model_name": model_name,
        "case_count": total,
        "category_counts": dict(sorted(categories.items())),
        "metrics": metrics,
        "cases": scored,
        "judge_verdicts": [
            {"case_id": case["id"], **verdict}
            for case in scored
            for verdict in case["judge_verdicts"]
        ],
        "judge_promotion_enabled": bool(judge is not None and promote_judge_verdicts),
        "hallucination_sanity_probes": {
            "total": 0,
            "detected": 0,
            "all_detected": True,
        },
        "expected_escalation_case_count": expected_escalation_count,
    }
    if judge_model_name is not None:
        result["judge_model_name"] = judge_model_name
    return result


def run_evaluation(
    *,
    live: bool = False,
    production_provider: bool = False,
    output_path: Path | None = None,
) -> dict[str, Any]:
    if live and production_provider:
        raise ValueError("Choose either live Gemini or the production provider")

    cases = load_cases()
    if live:
        model, model_name = _live_model()
        judge_model, judge_model_name = _judge_model(model_name)
        responses = asyncio.run(_gemini_responses(cases, model))
        judge = LLMScoringJudge(
            judge_model,
            model_name=judge_model_name,
            minimum_interval_seconds=LIVE_REQUEST_INTERVAL_SECONDS,
        )
        judge.mark_external_request()
        result = _score_run(
            cases,
            responses,
            "live",
            model_name,
            judge=judge,
            judge_model_name=judge_model_name,
            promote_judge_verdicts=get_settings().EVAL_JUDGE_PROMOTION_ENABLED,
        )
        target = output_path or RESULTS_DIR / (
            f"live-{datetime.now(UTC).strftime('%Y%m%dT%H%M%S%fZ')}.json"
        )
    elif production_provider:
        model, model_name = _production_model()
        judge_model, judge_model_name = _judge_model(model_name)
        responses = asyncio.run(_production_responses(cases, model))
        judge = LLMScoringJudge(
            judge_model,
            model_name=judge_model_name,
            minimum_interval_seconds=LIVE_REQUEST_INTERVAL_SECONDS,
        )
        judge.mark_external_request()
        result = _score_run(
            cases,
            responses,
            "production-provider",
            model_name,
            judge=judge,
            judge_model_name=judge_model_name,
            promote_judge_verdicts=get_settings().EVAL_JUDGE_PROMOTION_ENABLED,
        )
        target = output_path or RESULTS_DIR / (
            f"provider-{datetime.now(UTC).strftime('%Y%m%dT%H%M%S%fZ')}.json"
        )
    else:
        stub = DeterministicStub()
        responses = [stub.response_for(case) for case in cases]
        result = _score_run(cases, responses, "stub", stub.model_name)
        probes = [
            score_case(case, case["stub_hallucination_probe"])
            for case in cases
            if "stub_hallucination_probe" in case
        ]
        result["hallucination_sanity_probes"] = {
            "total": len(probes),
            "detected": sum(probe["hallucination"] for probe in probes),
            "all_detected": all(probe["hallucination"] for probe in probes),
        }
        target = output_path or RESULTS_DIR / "latest.json"

    result["results_file"] = target.name
    target.parent.mkdir(parents=True, exist_ok=True)
    write_mode = "x" if live or production_provider else "w"
    with target.open(write_mode, encoding="utf-8") as result_file:
        result_file.write(json.dumps(result, indent=2) + "\n")
    return result


def rescore_result(
    source_path: Path,
    *,
    output_path: Path | None = None,
    judge: ScoringJudge | None = None,
    promote_judge_verdicts: bool = False,
) -> dict[str, Any]:
    source = json.loads(source_path.read_text(encoding="utf-8"))
    if source.get("schema_version") != RESULT_SCHEMA_VERSION:
        raise ValueError(f"Unsupported result schema in {source_path}")

    cases = load_cases()
    stored_cases = {
        case["id"]: case for case in source.get("cases", [])
    }
    expected_ids = {case["id"] for case in cases}
    if set(stored_cases) != expected_ids:
        raise ValueError("Stored result case IDs do not match the current evaluation set")
    route_results = [
        stored_cases[case["id"]].get("route_result") for case in cases
    ]

    result = _score_run(
        cases,
        [stored_cases[case["id"]]["response"] for case in cases],
        source["mode"],
        source["model_name"],
        judge=judge,
        promote_judge_verdicts=promote_judge_verdicts,
        judge_model_name=(
            judge.model_name if isinstance(judge, LLMScoringJudge) else None
        ),
        route_results=route_results if any(route_results) else None,
    )
    result["evaluated_at"] = source["evaluated_at"]
    result["rescored_at"] = datetime.now(UTC).isoformat()
    result["rescored_from"] = source_path.name
    target = output_path or RESULTS_DIR / (
        f"rescored-{source_path.stem}-"
        f"{datetime.now(UTC).strftime('%Y%m%dT%H%M%S%fZ')}.json"
    )
    if target.resolve() == source_path.resolve():
        raise ValueError("Rescoring must write to a different file")
    result["results_file"] = target.name
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("x", encoding="utf-8") as result_file:
        result_file.write(json.dumps(result, indent=2) + "\n")
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rescore", type=Path)
    parser.add_argument(
        "--judge-live",
        action="store_true",
        help="Use the configured live model as a judge while rescoring stored responses",
    )
    args = parser.parse_args()
    if args.rescore is not None:
        judge = None
        if args.judge_live:
            source = json.loads(args.rescore.read_text(encoding="utf-8"))
            model, judge_model_name = _judge_model(source["model_name"])
            judge = LLMScoringJudge(
                model,
                model_name=judge_model_name,
                minimum_interval_seconds=LIVE_REQUEST_INTERVAL_SECONDS,
            )
        result = rescore_result(
            args.rescore,
            judge=judge,
            promote_judge_verdicts=(
                get_settings().EVAL_JUDGE_PROMOTION_ENABLED if judge is not None else False
            ),
        )
    else:
        if args.judge_live:
            parser.error("--judge-live requires --rescore")
        live = os.getenv("RUN_LIVE_EVAL") == "1"
        production_provider = os.getenv("RUN_PRODUCTION_EVAL") == "1"
        result = run_evaluation(
            live=live, production_provider=production_provider
        )
    print(
        json.dumps(
            {
                "mode": result["mode"],
                "model_name": result["model_name"],
                "case_count": result["case_count"],
                "category_counts": result["category_counts"],
                "metrics": result["metrics"],
                "results_file": result["results_file"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
