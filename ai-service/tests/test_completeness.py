import pytest

from app.rag.completeness import append_uncovered_relevant_sentences

FALLBACK_CASES = [
    {
        "id": "fallback-uncertain-cancellation",
        "question": "Can I cancel my order before it ships?",
        "context": "Orders can be canceled before shipment by contacting support.",
        "response": "I am not sure about that, please ask a human.",
        "appends": False,
    },
    {
        "id": "fallback-handoff-cancellation",
        "question": "Can I cancel my order before it ships?",
        "context": "Orders can be canceled before shipment by contacting support.",
        "response": "Please contact a human agent.",
        "appends": False,
    },
    {
        "id": "fallback-no-overlapping-policy",
        "question": "How do I update my billing address?",
        "context": "Orders ship within two business days after payment.",
        "response": "I can help with account questions.",
        "appends": False,
    },
    {
        "id": "fallback-unrelated-question",
        "question": "What is the warranty for my headphones?",
        "context": "Subscriptions renew monthly; cancel in Account settings.",
        "response": "Use Account settings to manage subscriptions.",
        "appends": False,
    },
    {
        "id": "fallback-missing-cancellation-condition",
        "question": "Can I cancel before my order ships?",
        "context": "Orders can be canceled before shipment by contacting support.",
        "response": "Orders can be canceled before shipment.",
        "appends": True,
    },
    {
        "id": "fallback-missing-address-deadline",
        "question": "How can I update my shipping address?",
        "context": "Update the shipping address before dispatch in Account settings.",
        "response": "Open Account settings to update your address.",
        "appends": True,
    },
]


@pytest.mark.parametrize("case", FALLBACK_CASES, ids=lambda case: case["id"])
def test_fallback_behavior_on_six_cases_outside_the_main_eval_set(case):
    contexts = [{"content": case["context"]}]

    result = append_uncovered_relevant_sentences(
        case["question"],
        contexts,
        case["response"],
    )

    if case["appends"]:
        assert case["context"] in result
    else:
        assert result == case["response"]


def test_unlisted_uncertainty_phrasing_is_a_documented_limit():
    question = "Can I cancel my order before it ships?"
    contexts = [{"content": "Orders can be canceled before shipment by contacting support."}]
    response = "I can't say for sure whether that applies."

    result = append_uncovered_relevant_sentences(question, contexts, response)

    # Current behavior: "can't say for sure" is not one of the recognized
    # uncertainty markers, so the fallback treats this as a missing detail and
    # appends the policy sentence. Documented limit: broaden the uncertainty
    # marker set if this phrasing should suppress the append.
    assert result != response
    assert contexts[0]["content"] in result
