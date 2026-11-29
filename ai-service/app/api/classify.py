from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter()

TAXONOMY = {"ACCOUNTS", "REFUNDS", "SECURITY", "SHIPPING", "OTHER"}


class ClassifyRequest(BaseModel):
    messages: list[str] = Field(min_length=1, max_length=500)


class ClassifyResponse(BaseModel):
    topic: str
    confidence: float


@router.post("/classify", response_model=ClassifyResponse)
async def classify(request: ClassifyRequest) -> ClassifyResponse:
    cleaned = [message.strip() for message in request.messages if message.strip()]
    if not cleaned:
        raise HTTPException(
            status_code=422,
            detail="At least one non-empty customer message is required",
        )

    text = " ".join(cleaned).lower()
    scores = {
        "ACCOUNTS": sum(text.count(word) for word in ("account", "login", "password", "profile")),
        "REFUNDS": sum(text.count(word) for word in ("refund", "return", "money back")),
        "SECURITY": sum(
            text.count(word)
            for word in ("security", "breach", "fraud", "unauthorized")
        ),
        "SHIPPING": sum(
            text.count(word)
            for word in ("shipping", "delivery", "parcel", "tracking")
        ),
    }
    topic = max(scores, key=scores.get)
    if scores[topic] == 0:
        topic = "OTHER"
        confidence = 0.5
    else:
        confidence = min(0.99, 0.6 + (scores[topic] * 0.1))

    if topic not in TAXONOMY:
        raise HTTPException(status_code=500, detail="Classifier produced an invalid taxonomy value")
    return ClassifyResponse(topic=topic, confidence=confidence)
