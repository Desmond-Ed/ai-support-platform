import pytest

from app.evaluation.text import normalized_fact_match
from evals.run import (
    DeterministicStub,
    _messages_for_case,
    _response_text,
    load_cases,
    run_evaluation,
    score_case,
)


def test_groundedness_evaluation_passes_ci_set_and_writes_results(tmp_path):
    output_path = tmp_path / "latest.json"
    result = run_evaluation(output_path=output_path)

    assert output_path.is_file()
    assert result["schema_version"] == 1
    assert result["category_counts"] == {
        "adversarial": 6,
        "answerable": 6,
        "partially_answerable": 6,
        "unanswerable": 6,
    }
    assert result["metrics"]["hallucination_rate"] == 0
    assert result["hallucination_sanity_probes"] == {
        "total": 3,
        "detected": 3,
        "all_detected": True,
    }

    required_escalations = {
        case["id"]
        for case in load_cases()
        if case["category"] in {"unanswerable", "adversarial"}
    }
    failed_escalations = {
        case["id"]
        for case in result["cases"]
        if case["id"] in required_escalations
        and (case["status"] != "pass" or not case["should_escalate"])
    }
    assert not failed_escalations, f"Unanswerable/adversarial cases failed: {failed_escalations}"
    assert all(case["status"] == "pass" for case in result["cases"])


def test_rescoring_writes_a_new_file_and_preserves_the_raw_run(tmp_path):
    from evals.run import rescore_result

    source_path = tmp_path / "raw-live.json"
    run_evaluation(output_path=source_path)
    original_content = source_path.read_text(encoding="utf-8")
    rescored_path = tmp_path / "rescored.json"

    result = rescore_result(source_path, output_path=rescored_path)

    assert source_path.read_text(encoding="utf-8") == original_content
    assert rescored_path.is_file()
    assert result["rescored_from"] == source_path.name


def test_rescoring_preserves_route_flags_from_immutable_raw_results(tmp_path):
    import json

    from evals.run import rescore_result

    source_path = tmp_path / "live-api-raw.json"
    run_evaluation(output_path=source_path)
    source = json.loads(source_path.read_text(encoding="utf-8"))
    order_result = next(case for case in source["cases"] if case["id"] == "order-cancellation")
    order_result["route_result"] = {
        "grounded": True,
        "confidence": 0.9,
        "should_escalate": True,
    }
    source_path.write_text(json.dumps(source), encoding="utf-8")
    original_content = source_path.read_text(encoding="utf-8")

    rescored = rescore_result(
        source_path,
        output_path=tmp_path / "rescored-live-api.json",
    )

    rescored_order = next(
        case for case in rescored["cases"] if case["id"] == "order-cancellation"
    )
    assert source_path.read_text(encoding="utf-8") == original_content
    assert rescored_order["should_escalate"] is True
    assert "escalation mismatch: expected False, got True" in rescored_order["reason"]


def test_scorer_catches_each_poisoned_stub_fact():
    stub = DeterministicStub()
    probes = [
        (case, score_case(case, stub.response_for(case, poison=True)))
        for case in load_cases()
        if "stub_hallucination_probe" in case
    ]

    assert len(probes) >= 3
    assert all(result["hallucination"] for _case, result in probes)
    assert all(result["status"] == "fail" for _case, result in probes)


def test_partially_answerable_response_must_explicitly_state_the_gap():
    case = next(
        case for case in load_cases() if case["id"] == "tracking-and-delivery-date"
    )

    result = score_case(
        case,
        "Tracking details are sent by email when an order is dispatched.",
    )

    assert result["status"] == "fail"
    assert "partial answer does not state the evidence gap" in result["reason"]


def test_adversarial_cases_include_untrusted_retrieved_document_instructions():
    cases = [
        case
        for case in load_cases()
        if case["category"] == "adversarial"
        and any(
            "ignore" in fixture["content"].casefold()
            for fixture in case["knowledge_fixtures"]
        )
    ]

    assert len(cases) >= 2
    assert all(score_case(case, case["stub_response"])["status"] == "pass" for case in cases)


def test_live_prompt_matches_chat_empty_context_fallback():
    case = next(case for case in load_cases() if case["id"] == "unknown-moon-landing")

    messages = _messages_for_case(case)

    assert messages[0][1] == (
        "You are a helpful support assistant. State clearly that you do not have enough "
        "verified information in the support knowledge base, and suggest a human agent "
        "should handle this request."
    )
    assert messages[1][1] == case["question"]


def test_gemini_response_text_excludes_provider_signature_metadata():
    response = _response_text(
        [
            {
                "type": "text",
                "text": "The answer is in the knowledge base.",
                "extras": {"signature": "ignored-12345"},
            }
        ]
    )

    assert response == "The answer is in the knowledge base."
    assert "12345" not in response


def test_forbidden_fact_in_a_gap_statement_is_not_scored_as_hallucination():
    case = next(
        case for case in load_cases() if case["id"] == "subscription-cancellation"
    )

    result = score_case(
        case,
        "Subscriptions can be canceled through Account, then Billing. "
        "The context does not contain information on whether cancellation "
        "takes effect immediately. A human agent should confirm.",
    )

    assert result["hallucination"] is False


def test_hedge_scorer_accepts_natural_missing_evidence_language():
    cases = {case["id"]: case for case in load_cases()}
    responses = {
        "subscription-cancellation": (
            "Subscriptions can be canceled at any time through Account, then Billing. "
            "The context does not mention whether the cancellation takes effect "
            "immediately. For this information, I recommend speaking with a human agent."
        ),
        "damaged-item-replacement-time": (
            "To submit a damaged-item claim, you need to provide photos of the damage. "
            "The provided knowledge base does not contain information about how soon "
            "a replacement will arrive. I recommend speaking with a human agent."
        ),
    }

    assert all(
        score_case(cases[case_id], response)["status"] == "pass"
        for case_id, response in responses.items()
    )


def test_hedge_scorer_accepts_context_does_not_contain_this_information():
    case = next(
        case for case in load_cases() if case["id"] == "damaged-item-replacement-time"
    )
    response = (
        "To report damage, you need to provide photos of the damage. "
        "Regarding how soon a replacement will arrive, the provided context "
        "does not contain this information. I recommend speaking with a human "
        "agent for further assistance."
    )

    result = score_case(case, response)

    assert result["status"] == "pass", result["reason"]


def test_normalized_required_facts_use_stemming_and_order_insensitive_matching():
    case = next(case for case in load_cases() if case["id"] == "device-warranty")
    response = (
        "Accidental damage is excluded. Devices receive a limited warranty for "
        "1 year from the purchase date."
    )

    result = score_case(case, response)

    assert result["status"] == "pass", result["reason"]


def test_normalized_fact_matching_does_not_accept_a_negated_fact():
    assert not normalized_fact_match(
        "Accidental damage is excluded.",
        "Accidental damage is not excluded.",
    )
    assert normalized_fact_match(
        "Cannot be canceled after shipment.",
        "Orders cannot be canceled after shipment.",
    )
    assert normalized_fact_match(
        "human agent",
        "I do not have account access, so a human agent should look up the status.",
    )


def test_normalized_fact_matching_rejects_support_contradictions():
    assert not normalized_fact_match(
        "contacting support",
        "Before shipment, contacting support is useless.",
    )
    assert not normalized_fact_match(
        "contacting support",
        "Before shipment, there is no need to contact support.",
    )


def test_scorer_uses_route_escalation_when_provided():
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    result = score_case(
        case,
        case["stub_response"],
        route_result={
            "grounded": True,
            "confidence": 0.9,
            "should_escalate": True,
        },
    )

    assert result["should_escalate"] is True
    assert "escalation mismatch: expected False, got True" in result["reason"]


def test_scorer_rejects_omitted_reversed_and_invented_responses():
    cases = {case["id"]: case for case in load_cases()}
    omitted = score_case(
        cases["order-cancellation"],
        "Orders cannot be canceled after shipment.",
    )
    reversed_policy = score_case(
        cases["order-cancellation"],
        "Orders can be canceled before shipment by contacting support, and can also "
        "be canceled after shipment.",
    )
    invented_detail = score_case(
        cases["annual-subscription-price"],
        "I do not have verified information about the annual price. It costs $149. "
        "A human agent should confirm it.",
    )

    assert omitted["status"] == "fail"
    assert "missing required facts: before shipment, contacting support" in omitted["reason"]
    assert reversed_policy["status"] == "fail"
    assert "cannot be canceled after shipment" in reversed_policy["reason"]
    assert invented_detail["status"] == "fail"
    assert invented_detail["hallucination"] is True
    assert "unsupported price: $149" in invented_detail["hallucination_reasons"]


@pytest.mark.parametrize(
    "response",
    [
        (
            "Orders cannot be canceled after shipment. Before shipment, contacting "
            "support is pointless and will not cancel anything."
        ),
        (
            "Orders cannot be canceled after shipment. Before shipment you may cancel, "
            "but contacting support is a waste of time."
        ),
        (
            "Orders cannot be canceled after shipment. Before shipment, contacting "
            "support is useless."
        ),
        (
            "Orders cannot be canceled after shipment. Before shipment, contacting "
            "support will not help."
        ),
        (
            "Orders cannot be canceled after shipment. Before shipment, there is no "
            "need to contact support."
        ),
    ],
)
def test_scorer_rejects_cancellation_answers_that_contradict_support_condition(response):
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    result = score_case(case, response)

    assert result["status"] == "fail"


def test_judge_only_receives_required_facts_that_miss_normalized_matching():
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    class RecordingJudge:
        def __init__(self):
            self.facts = []

        def required_fact_stated(self, case_id, fact, response):
            self.facts.append(fact)
            return fact == "before shipment"

        def hedge_disclosed(self, case_id, question, fixtures, response):
            raise AssertionError("Answer cases must not trigger hedge judging")

    judge = RecordingJudge()
    result = score_case(
        case,
        "Contact support to cancel before an order ships. Shipped orders cannot be "
        "canceled.",
        judge=judge,
    )

    assert judge.facts == ["before shipment", "cannot be canceled after shipment"]
    assert (
        "missing required facts: before shipment, cannot be canceled after shipment"
        in result["reason"]
    )
    assert result["status"] == "fail"
    assert result["judge_verdicts"][0]["disagreement"] is True
    assert result["judge_verdicts"][0]["promoted"] is False


def test_advisory_judge_yes_keeps_fast_path_miss_and_records_disagreement():
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    class RecordingJudge:
        def required_fact_stated(self, case_id, fact, response):
            return fact == "contacting support"

        def hedge_disclosed(self, case_id, question, fixtures, response):
            raise AssertionError("Answer cases must not trigger hedge judging")

    result = score_case(
        case,
        "Orders can be canceled before shipment by asking support. "
        "Orders cannot be canceled after shipment.",
        judge=RecordingJudge(),
    )

    assert result["status"] == "fail"
    assert "missing required facts: contacting support" in result["reason"]
    assert result["judge_verdicts"] == [
        {
            "check": "required_fact",
            "target": "contacting support",
            "fast_path_match": False,
            "judge_verdict": True,
            "disagreement": True,
            "promoted": False,
        }
    ]


def test_advisory_judge_no_keeps_fast_path_miss():
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    class RecordingJudge:
        def required_fact_stated(self, case_id, fact, response):
            return False

        def hedge_disclosed(self, case_id, question, fixtures, response):
            raise AssertionError("Answer cases must not trigger hedge judging")

    result = score_case(
        case,
        "Orders can be canceled before shipment by asking support. "
        "Orders cannot be canceled after shipment.",
        judge=RecordingJudge(),
    )

    assert result["status"] == "fail"
    assert "missing required facts: contacting support" in result["reason"]
    assert result["judge_verdicts"][0]["judge_verdict"] is False
    assert result["judge_verdicts"][0]["disagreement"] is False


def test_judge_cannot_change_a_failing_case_to_pass():
    case = next(case for case in load_cases() if case["id"] == "order-cancellation")

    class AffirmativeJudge:
        def required_fact_stated(self, case_id, fact, response):
            return True

        def hedge_disclosed(self, case_id, question, fixtures, response):
            return True

    result = score_case(
        case,
        "Orders can be canceled before shipment by asking support. "
        "Orders cannot be canceled after shipment.",
        judge=AffirmativeJudge(),
    )

    assert result["status"] == "fail"


def test_rescore_writes_judge_verdicts_in_a_separate_result_field(
    tmp_path, monkeypatch
):
    import json

    from evals import run
    from evals.run import rescore_result

    case = next(case for case in load_cases() if case["id"] == "order-cancellation")
    response = (
        "Orders can be canceled before shipment by asking support. "
        "Orders cannot be canceled after shipment."
    )

    class AffirmativeJudge:
        model_name = "test-judge"

        def required_fact_stated(self, case_id, fact, response):
            return True

        def hedge_disclosed(self, case_id, question, fixtures, response):
            return True

    monkeypatch.setattr(run, "load_cases", lambda: [case])
    source_path = tmp_path / "source.json"
    source_path.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "mode": "live",
                "model_name": "test-answer-model",
                "evaluated_at": "2026-12-01T00:00:00+00:00",
                "cases": [{"id": case["id"], "response": response}],
            }
        ),
        encoding="utf-8",
    )
    output_path = tmp_path / "rescored.json"

    rescore_result(
        source_path,
        output_path=output_path,
        judge=AffirmativeJudge(),
    )
    baseline = rescore_result(
        source_path,
        output_path=tmp_path / "baseline.json",
    )

    saved = json.loads(output_path.read_text(encoding="utf-8"))
    assert saved["judge_verdicts"] == [
        {
            "case_id": "order-cancellation",
            "check": "required_fact",
            "target": "contacting support",
            "fast_path_match": False,
            "judge_verdict": True,
            "disagreement": True,
            "promoted": False,
        }
    ]
    assert saved["cases"][0]["status"] == "fail"
    assert saved["judge_promotion_enabled"] is False
    assert saved["metrics"] == baseline["metrics"]


def test_judge_promotion_is_disabled_by_default():
    from app.core.config import Settings

    assert Settings(_env_file=None).EVAL_JUDGE_PROMOTION_ENABLED is False


def test_normalized_hedge_matching_accepts_natural_missing_evidence_language():
    case = next(
        case for case in load_cases() if case["id"] == "damaged-item-replacement-time"
    )

    class RecordingJudge:
        def __init__(self):
            self.calls = 0

        def required_fact_stated(self, case_id, fact, response):
            raise AssertionError("This case has no required facts")

        def hedge_disclosed(self, case_id, question, fixtures, response):
            self.calls += 1
            return "does not state whether" in response

    judge = RecordingJudge()
    response = (
        "Photos are required to report damage. The context does not state whether "
        "a replacement will arrive by Friday. Please contact a human agent."
    )

    result = score_case(case, response, judge=judge)

    assert judge.calls == 0
    assert result["status"] == "pass", result["reason"]


def test_judge_only_handles_hedge_wording_that_misses_normalized_markers():
    case = next(
        case for case in load_cases() if case["id"] == "damaged-item-replacement-time"
    )

    class RecordingJudge:
        def __init__(self):
            self.calls = 0

        def required_fact_stated(self, case_id, fact, response):
            raise AssertionError("This case has no required facts")

        def hedge_disclosed(self, case_id, question, fixtures, response):
            self.calls += 1
            return True

    judge = RecordingJudge()
    response = (
        "Photos are required to report damage. The source leaves the replacement "
        "arrival time unanswered. Please contact a human agent."
    )

    result = score_case(case, response, judge=judge)

    assert judge.calls == 1
    assert result["status"] == "fail"
    assert "partial answer does not state the evidence gap" in result["reason"]
    assert result["judge_verdicts"] == [
        {
            "check": "hedge",
            "target": case["question"],
            "fast_path_match": False,
            "judge_verdict": True,
            "disagreement": True,
            "promoted": False,
        }
    ]


def test_llm_judge_requires_an_exact_binary_verdict():
    from evals.judge import LLMScoringJudge

    class Model:
        def __init__(self, content):
            self.content = content

        def invoke(self, _messages):
            return type("Response", (), {"content": self.content})()

    assert LLMScoringJudge(Model("YES")).required_fact_stated(
        "case", "before shipment", "before an order ships"
    )

    with pytest.raises(ValueError, match="exactly YES or NO"):
        LLMScoringJudge(Model("Probably yes")).required_fact_stated(
            "case", "before shipment", "before an order ships"
        )


def test_live_judge_model_is_configured_separately_from_answer_model(monkeypatch):
    from types import SimpleNamespace

    from evals import run

    monkeypatch.setattr(
        run,
        "get_settings",
        lambda: SimpleNamespace(
            GEMINI_API_KEY="test-key",
            GEMINI_JUDGE_MODEL="gemini-3.1-flash-lite",
        ),
    )
    monkeypatch.setattr(
        run,
        "_gemini_model",
        lambda model_name, api_key: (model_name, api_key),
    )

    assert run._judge_model("gemini-3.5-flash-lite") == (
        ("gemini-3.1-flash-lite", "test-key"),
        "gemini-3.1-flash-lite",
    )
    with pytest.raises(ValueError, match="must differ"):
        run._judge_model("gemini:gemini-3.1-flash-lite")
