from __future__ import annotations

import re
from typing import Any

from app.evaluation.text import (
    normalized_fact_match,
    normalized_marker_match,
    normalized_tokens,
)

_SENTENCE_PATTERN = re.compile(r"(?<=[.!?;])\s+|\n+")
_UNCERTAINTY_MARKERS = (
    "not sure",
    "unsure",
    "not certain",
    "do not know",
    "don't know",
    "not specified",
    "not provided",
    "does not contain",
    "doesn't contain",
    "not enough information",
    "do not have enough information",
    "do not have verified information",
    "cannot verify",
    "unable to verify",
    "cannot confirm",
    "insufficient information",
)
_HANDOFF_MARKERS = (
    "human agent",
    "support agent",
    "contact support",
    "contact a human",
    "ask a human",
    "ask support",
    "speak to a human",
    "speak with support",
    "reach out to support",
    "talk to support",
)


def append_uncovered_relevant_sentences(
    question: str, contexts: list[dict[str, Any]], response: str
) -> str:
    if normalized_marker_match(_UNCERTAINTY_MARKERS, response) or normalized_marker_match(
        _HANDOFF_MARKERS, response
    ):
        return response

    question_tokens = normalized_tokens(question)
    if len(question_tokens) < 2:
        return response

    additions: list[str] = []
    seen_sentences: set[str] = set()
    for context in contexts:
        content = str(context.get("content", ""))
        for sentence in _SENTENCE_PATTERN.split(content):
            sentence = sentence.strip()
            normalized_sentence = " ".join(sorted(normalized_tokens(sentence)))
            if not normalized_sentence or normalized_sentence in seen_sentences:
                continue
            seen_sentences.add(normalized_sentence)
            sentence_tokens = normalized_tokens(sentence)
            if len(question_tokens & sentence_tokens) < 2:
                continue
            if normalized_fact_match(sentence, response):
                continue
            additions.append(sentence)

    if not additions:
        return response

    details = " ".join(additions)
    return f"{response.rstrip()}\n\nRelevant information from the knowledge base: {details}"
