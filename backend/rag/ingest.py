
from pathlib import Path
import uuid

import chromadb
from pypdf import PdfReader

ROOT_DIR = Path(__file__).resolve().parents[2]
POLICY_DIR = ROOT_DIR / "data" / "policies"
CHROMA_DIR = ROOT_DIR / "artifacts" / "policy_chroma"

COLLECTION_NAME = "returnsense_policies"
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

_model = None


def get_model():
    global _model

    if _model is None:
        from sentence_transformers import SentenceTransformer

        print("Loading embedding model...")
        _model = SentenceTransformer(EMBEDDING_MODEL)

    return _model


def get_collection():
    CHROMA_DIR.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(CHROMA_DIR))

    return client.get_or_create_collection(
        name=COLLECTION_NAME,
        metadata={"hnsw:space": "cosine"}
    )


def extract_pdf_pages(pdf_path):
    reader = PdfReader(str(pdf_path))
    pages = []

    if reader.is_encrypted:
        raise ValueError("Encrypted PDFs are not supported.")

    for page_number, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""

        if text.strip():
            pages.append({
                "text": text.strip(),
                "page": page_number
            })

    return pages


def split_text(text, chunk_size=1000, overlap=150):
    words = text.split()
    chunks = []

    start = 0

    while start < len(words):
        end = min(start + chunk_size, len(words))
        chunk = " ".join(words[start:end]).strip()

        if chunk:
            chunks.append(chunk)

        if end == len(words):
            break

        start = end - overlap

    return chunks


def ingest_pdf(pdf_path):
    pdf_path = Path(pdf_path)

    if not pdf_path.exists():
        raise FileNotFoundError(f"PDF not found: {pdf_path}")

    if pdf_path.suffix.lower() != ".pdf":
        raise ValueError("Only PDF files are supported.")

    print(f"Reading: {pdf_path.name}")

    pages = extract_pdf_pages(pdf_path)

    documents = []
    metadatas = []
    ids = []

    for page_data in pages:
        chunks = split_text(page_data["text"])

        for chunk in chunks:
            documents.append(chunk)
            metadatas.append({
                "source": pdf_path.name,
                "page": page_data["page"]
            })
            ids.append(str(uuid.uuid4()))

    if not documents:
        raise ValueError(
            "No readable text found. This PDF may contain scanned images."
        )

    model = get_model()

    embeddings = model.encode(
        documents,
        convert_to_numpy=True,
        show_progress_bar=True
    )

    collection = get_collection()

    previous_ids = collection.get(where={"source": pdf_path.name}, include=[])["ids"]

    collection.add(
        ids=ids,
        documents=documents,
        metadatas=metadatas,
        embeddings=embeddings.tolist()
    )
    if previous_ids:
        try:
            collection.delete(ids=previous_ids)
        except Exception:
            collection.delete(ids=ids)
            raise

    return {
        "filename": pdf_path.name,
        "pages_processed": len(pages),
        "chunks_stored": len(documents),
        "status": "success"
    }


def list_policies():
    collection = get_collection()

    if collection.count() == 0:
        return []

    records = collection.get(include=["metadatas"])

    policies = {}

    for metadata in records.get("metadatas", []):
        if not metadata:
            continue

        source = metadata.get("source", "Unknown")

        if source not in policies:
            policies[source] = {
                "filename": source,
                "chunks": 0,
                "pages": set()
            }

        policies[source]["chunks"] += 1

        if metadata.get("page") is not None:
            policies[source]["pages"].add(metadata["page"])

    result = []

    for item in policies.values():
        result.append({
            "filename": item["filename"],
            "chunks": item["chunks"],
            "pages": len(item["pages"])
        })

    return sorted(result, key=lambda x: x["filename"].lower())


def delete_policy(filename):
    # Only accept a simple filename, never a directory path.
    if Path(filename).name != filename or filename in ("", ".", ".."):
        raise ValueError("Invalid policy filename.")

    collection = get_collection()

    collection.delete(
        where={"source": filename}
    )

    pdf_path = POLICY_DIR / filename

    if pdf_path.exists() and pdf_path.is_file():
        pdf_path.unlink()

    return {
        "filename": filename,
        "status": "deleted"
    }


def ingest_policies():
    POLICY_DIR.mkdir(parents=True, exist_ok=True)

    pdf_files = list(POLICY_DIR.glob("*.pdf"))

    if not pdf_files:
        print(f"No PDF files found in: {POLICY_DIR}")
        return

    total_chunks = 0

    for pdf_path in pdf_files:
        result = ingest_pdf(pdf_path)
        total_chunks += result["chunks_stored"]

    print("\nPolicy ingestion completed.")
    print("PDF files:", len(pdf_files))
    print("Text chunks stored:", total_chunks)
    print("ChromaDB location:", CHROMA_DIR)


if __name__ == "__main__":
    ingest_policies()
