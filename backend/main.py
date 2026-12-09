import gc
import io
import os
import re
import json
import joblib
from pathlib import Path, PureWindowsPath
from shutil import copyfile
from tempfile import TemporaryDirectory
from threading import Lock
try:
    import torch
except ImportError:
    torch = None
import pandas as pd
from typing import Optional
from fastapi import FastAPI, Depends, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy.orm import Session
try:
    from transformers import AutoTokenizer, AutoModelForSequenceClassification
except ImportError:
    AutoTokenizer = AutoModelForSequenceClassification = None

from backend.database import init_db, get_db, ReturnRecord
from backend.ai_services import analyze_complaint, chatbot_reply, translate_text

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ARTIFACTS_DIR = os.path.join(ROOT_DIR, "artifacts")

app = FastAPI(title="E-Commerce Customer Return Reason Classifier API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

LABELS = ["Sizing", "Damaged Item", "Wrong Product", "Late Delivery"]

# Load lightweight TF-IDF + Logistic Regression at startup (< 60 MB RAM)
tfidf = joblib.load(os.path.join(ARTIFACTS_DIR, "tfidf_vectorizer.joblib"))
lr_model = joblib.load(os.path.join(ARTIFACTS_DIR, "logreg_model.joblib"))

# Lazy-loaded DistilBERT globals (prevents cloud OOM at startup)
_tokenizer = None
_bert_model = None


def get_bert():
    global _tokenizer, _bert_model
    if torch is None or AutoTokenizer is None or AutoModelForSequenceClassification is None:
        raise HTTPException(
            status_code=503,
            detail="DistilBERT dependencies are unavailable. Install requirements.txt or use TF-IDF + Logistic Regression.",
        )
    if _tokenizer is None or _bert_model is None:
        local_dir = os.path.join(ARTIFACTS_DIR, "distilbert_model")
        has_local_weights = (
            os.path.exists(os.path.join(local_dir, "model.safetensors"))
            or os.path.exists(os.path.join(local_dir, "pytorch_model.bin"))
        )
        if not has_local_weights:
            raise HTTPException(
                status_code=503,
                detail="Trained DistilBERT weights are missing. Run ml/train_models.py to generate them, or use TF-IDF + Logistic Regression.",
            )
        model_path = local_dir

        _tokenizer = AutoTokenizer.from_pretrained(model_path)
        _bert_model = AutoModelForSequenceClassification.from_pretrained(
            model_path,
            num_labels=len(LABELS),
            id2label={i: label for i, label in enumerate(LABELS)},
            label2id={label: i for i, label in enumerate(LABELS)},
            low_cpu_mem_usage=True,
        )
        _bert_model.eval()
        gc.collect()
    return _tokenizer, _bert_model


init_db()


def clean_text(text: str) -> str:
    text = str(text).lower().strip()
    text = re.sub(r"http\S+|www\S+", "", text)
    text = re.sub(r"[^a-z0-9\s.,!?'-]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def run_inference(text: str, model_type: str):
    cleaned = clean_text(text)
    if model_type == "tfidf_logreg":
        vec = tfidf.transform([cleaned])
        probs = lr_model.predict_proba(vec)[0]
        pred_idx = int(probs.argmax())
        prob_map = {LABELS[i]: round(float(probs[i]), 4) for i in range(len(LABELS))}
        return LABELS[pred_idx], round(float(probs[pred_idx]), 4), prob_map
    if model_type == "distilbert":
        tokenizer, bert_model = get_bert()
        inputs = tokenizer(cleaned, return_tensors="pt", truncation=True, padding=True, max_length=128)
        with torch.no_grad():
            logits = bert_model(**inputs).logits
            probs = torch.softmax(logits, dim=-1)[0].numpy()
        pred_idx = int(probs.argmax())
        prob_map = {LABELS[i]: round(float(probs[i]), 4) for i in range(len(LABELS))}
        return LABELS[pred_idx], round(float(probs[pred_idx]), 4), prob_map

    raise HTTPException(status_code=400, detail="Unknown classification model.")


class PredictRequest(BaseModel):
    order_id: Optional[str] = "ORD-1001"
    comment: str
    model_type: str = "tfidf_logreg"


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/metrics")
def get_metrics():
    metrics_path = os.path.join(ARTIFACTS_DIR, "metrics.json")
    if not os.path.exists(metrics_path):
        raise HTTPException(status_code=404, detail="Metrics file not found.")
    with open(metrics_path) as f:
        return json.load(f)


@app.post("/predict")
def predict_single(req: PredictRequest, db: Session = Depends(get_db)):
    if not req.comment.strip():
        raise HTTPException(status_code=400, detail="Comment cannot be empty.")

    reason, conf, prob_map = run_inference(req.comment, req.model_type)

    record = ReturnRecord(
        order_id=req.order_id or "ORD-SINGLE",
        comment=req.comment,
        predicted_reason=reason,
        confidence=conf,
        model_used=req.model_type,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return {
        "id": record.id,
        "order_id": record.order_id,
        "comment": record.comment,
        "predicted_reason": reason,
        "confidence": conf,
        "probabilities": prob_map,
        "model_used": req.model_type,
    }


@app.post("/predict-batch")
async def predict_batch(
    file: UploadFile = File(...),
    model_type: str = Form("tfidf_logreg"),
    db: Session = Depends(get_db),
):
    content = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid CSV file.")

    text_col = next((c for c in df.columns if c.lower() in ["comment", "review", "review text", "reason", "text"]), None)
    if not text_col:
        raise HTTPException(status_code=400, detail="CSV must contain a 'comment' or 'review' column.")

    order_col = next((c for c in df.columns if c.lower() in ["order_id", "orderid", "id"]), None)

    results = []
    for idx, row in df.iterrows():
        comment_val = str(row[text_col]).strip()
        if not comment_val or comment_val.lower() == "nan":
            continue
        oid = str(row[order_col]) if order_col else f"BATCH-{idx+1}"
        reason, conf, _ = run_inference(comment_val, model_type)

        rec = ReturnRecord(
            order_id=oid,
            comment=comment_val,
            predicted_reason=reason,
            confidence=conf,
            model_used=model_type,
        )
        db.add(rec)
        item = {
            "order_id": oid,
            "comment": comment_val,
            "predicted_reason": reason,
            "confidence": conf,
            "model_used": model_type,
        }
        for optional_col in ("product_name", "product_category", "product", "category"):
            if optional_col in df.columns:
                item[optional_col] = str(row[optional_col])
        results.append(item)

    db.commit()
    return {"total_processed": len(results), "results": results}


@app.get("/records")
def list_records(limit: int = 200, db: Session = Depends(get_db)):
    records = db.query(ReturnRecord).order_by(ReturnRecord.id.desc()).limit(limit).all()
    return [
        {
            "id": r.id,
            "order_id": r.order_id,
            "comment": r.comment,
            "predicted_reason": r.predicted_reason,
            "confidence": r.confidence,
            "model_used": r.model_used,
            "created_at": r.created_at.isoformat(),
        }
        for r in records
    ]


@app.delete("/records")
def clear_records(db: Session = Depends(get_db)):
    db.query(ReturnRecord).delete()
    db.commit()
    return {"message": "All return records cleared."}

class AIAnalyzeRequest(BaseModel):
    comment: str
    predicted_reason: str = "Unknown"

class ChatRequest(BaseModel):
    message: str
    policy: Optional[str] = None
    product: Optional[str] = None

class TranslateRequest(BaseModel):
    text: str
    target_language: str = "en"

@app.post("/ai/analyze")
def ai_analyze(req: AIAnalyzeRequest):
    if not req.comment.strip():
        raise HTTPException(status_code=400, detail="Comment cannot be empty.")
    return analyze_complaint(req.comment, req.predicted_reason)

@app.post("/ai/chat")
def ai_chat(req: ChatRequest):
    if not req.message.strip():
        raise HTTPException(status_code=400, detail="Message cannot be empty.")
    return chatbot_reply(req.message, req.policy, product=req.product)

@app.post("/ai/translate")
def ai_translate(req: TranslateRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty.")
    try:
        return translate_text(req.text, req.target_language)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Translation service error: {exc}")

@app.get("/analytics/summary")
def analytics_summary(db: Session = Depends(get_db)):
    rows = db.query(ReturnRecord).all()
    counts = {}
    for row in rows:
        counts[row.predicted_reason] = counts.get(row.predicted_reason, 0) + 1
    total = len(rows)
    return {"total_returns": total, "reason_counts": counts, "average_confidence": round(sum(r.confidence for r in rows)/total, 4) if total else 0, "high_risk_count": sum(1 for r in rows if r.confidence < 0.55), "note":"High-risk count is a low-confidence review queue, not a validated return-probability model."}

@app.post("/risk/score")
def risk_score(req: AIAnalyzeRequest):
    text = req.comment.lower()
    risk = 0.15
    signals = []
    for words, weight, label in [(("broken","damaged","defective","shattered"),0.28,"Product damage/defect language"), (("wrong","incorrect","missing","different"),0.24,"Fulfilment mismatch language"), (("late","delay","delayed"),0.18,"Delivery delay language"), (("refund","return","disappointed","unacceptable"),0.12,"Explicit dissatisfaction/return language")]:
        if any(w in text for w in words):
            risk += weight; signals.append(label)
    score = min(risk, 0.95)
    return {"risk_score":round(score,2), "risk_level":"High" if score >= .65 else "Medium" if score >= .4 else "Low", "signals":signals, "method":"Explainable demo heuristic; not a trained or calibrated probability model."}

_policy_write_lock = Lock()
_MAX_POLICY_BYTES = 10 * 1024 * 1024


def validate_policy_filename(filename):
    if (
        not filename
        or any(ord(char) < 32 or char in '<>:"/\\|?*' for char in filename)
        or PureWindowsPath(filename).is_reserved()
        or Path(filename).suffix.lower() != ".pdf"
    ):
        raise HTTPException(status_code=400, detail="Choose a PDF with a valid filename.")
    return filename


@app.get("/policies")
def get_policies():
    from backend.rag.ingest import list_policies

    return list_policies()


@app.post("/policies", status_code=201)
def upload_policy(file: UploadFile = File(...)):
    from backend.rag.ingest import POLICY_DIR, ingest_pdf

    filename = validate_policy_filename(file.filename)
    content = file.file.read(_MAX_POLICY_BYTES + 1)
    if len(content) > _MAX_POLICY_BYTES:
        raise HTTPException(status_code=413, detail="The PDF exceeds 10 MB.")
    if not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The uploaded file is not a PDF.")

    POLICY_DIR.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=POLICY_DIR) as directory:
        staged_file = Path(directory) / filename
        staged_file.write_bytes(content)
        destination = POLICY_DIR / filename
        backup = Path(directory) / "previous"
        with _policy_write_lock:
            if destination.is_file():
                copyfile(destination, backup)
            staged_file.replace(destination)
            try:
                return ingest_pdf(destination)
            except Exception as exc:
                if backup.exists():
                    backup.replace(destination)
                else:
                    destination.unlink(missing_ok=True)
                detail = str(exc) if isinstance(exc, ValueError) else "Could not index the uploaded PDF."
                raise HTTPException(status_code=422, detail=detail) from exc


@app.delete("/policies/{filename}")
def remove_policy(filename: str):
    from backend.rag.ingest import delete_policy

    with _policy_write_lock:
        return delete_policy(validate_policy_filename(filename))


_frontend = Path(ROOT_DIR) / "frontend" / "dist"
_frontend_available = (_frontend / "index.html").is_file()
if _frontend_available:
    app.mount("/app", StaticFiles(directory=_frontend, html=True), name="workspace")


@app.get("/", include_in_schema=False)
def root():
    if _frontend_available:
        return RedirectResponse("/app/")
    return health()
