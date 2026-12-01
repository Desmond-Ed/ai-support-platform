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
