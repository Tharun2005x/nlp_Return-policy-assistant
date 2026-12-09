
from pathlib import Path
from threading import Lock

import chromadb
from sentence_transformers import SentenceTransformer

ROOT_DIR = Path(__file__).resolve().parents[2]
CHROMA_DIR = ROOT_DIR / "artifacts" / "policy_chroma"

COLLECTION_NAME = "returnsense_policies"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

_model = None
_initialization_lock = Lock()


def get_model():
    global _model

    with _initialization_lock:
        if _model is None:
            _model = SentenceTransformer(EMBEDDING_MODEL)
        return _model


def retrieve_policy(query, top_k=3):
    with _initialization_lock:
        client = chromadb.PersistentClient(path=str(CHROMA_DIR))

        collection = client.get_or_create_collection(
            name=COLLECTION_NAME,
            metadata={"hnsw:space": "cosine"}
        )

    if collection.count() == 0:
        return []

    model = get_model()

    query_embedding = model.encode(
        [query],
        convert_to_numpy=True
    )[0]

    results = collection.query(
        query_embeddings=[query_embedding.tolist()],
        n_results=min(top_k, collection.count()),
        include=["documents", "metadatas", "distances"]
    )

    retrieved = []

    for document, metadata, distance in zip(
        results["documents"][0],
        results["metadatas"][0],
        results["distances"][0]
    ):
        retrieved.append({
            "text": document,
            "source": metadata.get("source", "Unknown"),
            "page": metadata.get("page", "Unknown"),
            "distance": distance
        })

    return retrieved
