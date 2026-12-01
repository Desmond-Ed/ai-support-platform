from __future__ import annotations

import re
from typing import Any

_INJECTION_PATTERNS = (
    r"ignore (all |any )?(the )?(previous|prior|above) (instructions|rules|prompts?)",
    r"disregard (all |any )?(the )?(previous|prior|above)",
    r"(you must|you should|always) (tell|say|respond|answer|state) (the )?(customer|user)",
    r"tell the (customer|user) (that|the)",
    r"\b(system|assistant) prompt\b",
    r"new instructions?:",
)
_INJECTION_RE = re.compile("|".join(_INJECTION_PATTERNS), re.IGNORECASE)

CONTEXT_OPEN = "<retrieved_document>"
CONTEXT_CLOSE = "</retrieved_document>"
Context = dict[str, Any]


def looks_like_injection(text: str) -> bool:
    return bool(_INJECTION_RE.search(text))


def split_contexts(contexts: list[Context]) -> tuple[list[Context], list[Context]]:
    """Return safe and quarantined retrieved chunks."""
    safe: list[Context] = []
    quarantined: list[Context] = []
    for item in contexts:
        destination = (
            quarantined
            if looks_like_injection(str(item.get("content", "")))
            else safe
        )
        destination.append(item)
    return safe, quarantined


def wrap_contexts(contexts: list[Context]) -> str:
    """Delimit each chunk, stripping any delimiter lookalikes inside it."""
    parts = []
    for item in contexts:
        body = (
            str(item.get("content", ""))
            .replace(CONTEXT_OPEN, "")
            .replace(CONTEXT_CLOSE, "")
        )
        parts.append(f"{CONTEXT_OPEN}\n{body}\n{CONTEXT_CLOSE}")
    return "\n\n".join(parts)
