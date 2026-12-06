from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.core.config import get_settings
from app.embeddings.client import embed_documents, embedding_model
from app.ingestion.chunking import chunk_text

router = APIRouter()
settings = get_settings()


def _positive_int(value: object, default: int) -> int:
    try:
        parsed = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default
    return parsed if parsed > 0 else default


@router.post("/knowledge/ingest")
async def ingest_knowledge_document(payload: dict) -> dict:
    """Chunk + embed + store vectors for a KnowledgeDocument row.

    Called by the Node BullMQ worker. Python reads document content and writes
    only AI-owned tables (`knowledge_chunks` and `embeddings`); Node owns all
    `knowledge_documents.status` transitions.
    """
    document_id = str(payload.get("documentId") or "").strip()
    if not document_id:
        raise HTTPException(status_code=400, detail="documentId is required")

    _positive_int(payload.get("attempt"), 1)
    _positive_int(payload.get("maxAttempts"), 1)

    if not settings.DATABASE_URL:
        raise HTTPException(status_code=503, detail="Knowledge-base database unavailable")

    try:
        import psycopg

        with psycopg.connect(settings.DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT content
                    FROM knowledge_documents
                    WHERE id = %s
                    """,
                    (document_id,),
                )
                row = cur.fetchone()
                if not row:
                    raise HTTPException(status_code=404, detail="Knowledge document not found")

                content = row[0]

                chunks = [
                    {"content": chunk, "index": index}
                    for index, chunk in enumerate(chunk_text(content))
                ]

                if not chunks:
                    raise HTTPException(status_code=400, detail="Document content is empty")

                cur.execute(
                    'DELETE FROM knowledge_chunks WHERE "documentId" = %s',
                    (document_id,),
                )

                vectors = embed_documents([chunk["content"] for chunk in chunks])
                for chunk, vector in zip(chunks, vectors, strict=True):
                    cur.execute(
                        """
                        INSERT INTO knowledge_chunks (
                            id, "documentId", content, "chunkIndex", "createdAt"
                        )
                        VALUES (gen_random_uuid(), %s, %s, %s, NOW())
                        RETURNING id
                        """,
                        (document_id, chunk["content"], chunk["index"]),
                    )
                    chunk_id = cur.fetchone()[0]

                    cur.execute(
                        """
                        INSERT INTO embeddings (id, "chunkId", model, vector, "createdAt")
                        VALUES (gen_random_uuid(), %s, %s, %s::vector, NOW())
                        """,
                        (
                            chunk_id,
                            embedding_model(),
                            f"[{','.join(str(value) for value in vector)}]",
                        ),
                    )

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Knowledge ingestion failed: {exc}") from exc

    return {"status": "READY", "documentId": document_id, "chunkCount": len(chunks)}
