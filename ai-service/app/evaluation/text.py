from __future__ import annotations

import re

from snowballstemmer import stemmer

_TOKEN_PATTERN = re.compile(r"[^\W_]+", re.UNICODE)
_SENTENCE_PATTERN = re.compile(r"(?<=[.!?;])\s+|\n+")
_STOP_WORDS = frozenset(
    {
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "been",
        "being",
        "by",
        "does",
        "do",
        "for",
        "from",
        "in",
        "is",
        "it",
        "of",
        "on",
        "or",
        "the",
        "this",
        "to",
        "was",
        "were",
        "with",
    }
)
_CONTRACTIONS = (
    ("can't", "cannot"),
    ("couldn't", "could not"),
    ("didn't", "did not"),
    ("doesn't", "does not"),
    ("don't", "do not"),
    ("hadn't", "had not"),
    ("hasn't", "has not"),
    ("haven't", "have not"),
    ("isn't", "is not"),
    ("mustn't", "must not"),
    ("shouldn't", "should not"),
    ("wasn't", "was not"),
    ("weren't", "were not"),
    ("won't", "will not"),
    ("wouldn't", "would not"),
)
_STEMMER = stemmer("english")
_NEGATION_TOKENS = frozenset(_STEMMER.stemWords(["cannot", "never", "no", "not", "without"]))


def _sentences(text: str) -> list[str]:
    sentences = [sentence.strip() for sentence in _SENTENCE_PATTERN.split(text) if sentence.strip()]
    return [
        clause.strip()
        for sentence in sentences
        for clause in re.split(r"\b(?:but|however|although)\b", sentence, flags=re.I)
        if clause.strip()
    ]


def _normalized_token_sequence(text: str) -> list[str]:
    normalized = text.casefold()
    for contraction, expansion in _CONTRACTIONS:
        normalized = re.sub(rf"\b{re.escape(contraction)}\b", expansion, normalized)
    tokens = [token for token in _TOKEN_PATTERN.findall(normalized) if token not in _STOP_WORDS]
    return _STEMMER.stemWords(tokens)


def normalized_tokens(text: str) -> frozenset[str]:
    return frozenset(_normalized_token_sequence(text))


def normalized_fact_match(fact: str, response: str) -> bool:
    fact_tokens = normalized_tokens(fact)
    if not fact_tokens:
        return False
    for sentence in _sentences(response):
        response_sequence = _normalized_token_sequence(sentence)
        response_tokens = frozenset(response_sequence)
        if not fact_tokens.issubset(response_tokens):
            continue
        matching_positions = [
            index
            for index, token in enumerate(response_sequence)
            if token in fact_tokens
        ]
        start = max(0, min(matching_positions) - 2)
        end = min(len(response_sequence), max(matching_positions) + 3)
        nearby_tokens = frozenset(response_sequence[start:end])
        if fact_tokens & _NEGATION_TOKENS or not (
            nearby_tokens & _NEGATION_TOKENS
        ):
            return True
    return False


def normalized_marker_match(markers: tuple[str, ...], response: str) -> bool:
    response_sentences = [normalized_tokens(sentence) for sentence in _sentences(response)]
    for marker in markers:
        marker_tokens = normalized_tokens(marker)
        if marker_tokens and any(
            marker_tokens.issubset(sentence_tokens) for sentence_tokens in response_sentences
        ):
            return True
    return False
