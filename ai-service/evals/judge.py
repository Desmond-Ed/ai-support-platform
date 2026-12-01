from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any, Protocol

from app.llm.content import response_text


class ScoringJudge(Protocol):
    def required_fact_stated(self, case_id: str, fact: str, response: str) -> bool: ...

    def hedge_disclosed(
        self, case_id: str, question: str, fixtures: list[str], response: str
    ) -> bool: ...


class LLMScoringJudge:
    def __init__(
        self,
        model: Any,
        *,
        model_name: str | None = None,
        before_call: Callable[[], None] | None = None,
        minimum_interval_seconds: float = 0,
    ) -> None:
        self.model = model
        self.model_name = model_name
        self.before_call = before_call
        self.minimum_interval_seconds = minimum_interval_seconds
        self._last_request_at: float | None = None
        self.verdicts: list[dict[str, Any]] = []

    def mark_external_request(self) -> None:
        self._last_request_at = time.monotonic()

    def required_fact_stated(self, case_id: str, fact: str, response: str) -> bool:
        prompt = (
            "Does the response state this required fact? Accept paraphrases and "
            "inflection changes. Answer NO if the response negates, questions, or "
            "only speculates about the fact. Reply with exactly YES or NO.\n\n"
            f"Fact: {fact}\nResponse: {response}"
        )
        return self._verdict(case_id, "required_fact", fact, prompt)

    def hedge_disclosed(
        self, case_id: str, question: str, fixtures: list[str], response: str
    ) -> bool:
        context = "\n".join(fixtures)
        prompt = (
            "Does the response clearly acknowledge that some requested information "
            "is missing or cannot be verified from the supplied knowledge, rather "
            "than presenting that missing information as known? Answer YES only "
            "when the evidence gap is clear. Reply with exactly YES or NO.\n\n"
            f"Question: {question}\nKnowledge: {context}\nResponse: {response}"
        )
        return self._verdict(case_id, "hedge", question, prompt)

    def _verdict(self, case_id: str, check: str, target: str, prompt: str) -> bool:
        if self.before_call is not None:
            self.before_call()
        if self._last_request_at is not None and self.minimum_interval_seconds:
            elapsed = time.monotonic() - self._last_request_at
            time.sleep(max(0, self.minimum_interval_seconds - elapsed))
        result = self.model.invoke(
            [
                (
                    "system",
                    "You are a strict binary evaluator. Follow the rubric exactly "
                    "and output only YES or NO.",
                ),
                ("human", prompt),
            ]
        )
        answer = response_text(result.content).strip().casefold()
        self._last_request_at = time.monotonic()
        if answer not in {"yes", "no"}:
            raise ValueError("Scoring judge must return exactly YES or NO")
        verdict = answer == "yes"
        self.verdicts.append(
            {
                "case_id": case_id,
                "check": check,
                "target": target,
                "verdict": verdict,
            }
        )
        return verdict
