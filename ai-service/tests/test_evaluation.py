from evals.run import DeterministicStub, load_cases, run_evaluation, score_case


def test_groundedness_evaluation_passes_ci_set_and_writes_results():
    result = run_evaluation()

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
