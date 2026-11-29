import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


@pytest.mark.parametrize(
    ("messages", "topic"),
    [
        (["I need to reset my password"], "ACCOUNTS"),
        (["Where is my refund?"], "REFUNDS"),
        (["I think there was unauthorized activity"], "SECURITY"),
        (["Track my delivery parcel"], "SHIPPING"),
        (["Tell me a general question"], "OTHER"),
    ],
)
def test_classify_returns_only_closed_taxonomy(messages: list[str], topic: str) -> None:
    response = client.post("/api/classify", json={"messages": messages})

    assert response.status_code == 200
    body = response.json()
    assert body["topic"] == topic
    assert body["topic"] in {"ACCOUNTS", "REFUNDS", "SECURITY", "SHIPPING", "OTHER"}
    assert 0.0 <= body["confidence"] <= 1.0


def test_classify_rejects_empty_input() -> None:
    response = client.post("/api/classify", json={"messages": ["   "]})

    assert response.status_code == 422
