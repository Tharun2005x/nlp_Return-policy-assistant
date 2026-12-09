import os
from pathlib import Path

import uvicorn


if __name__ == "__main__":
    frontend = Path(__file__).resolve().parent / "frontend" / "dist" / "index.html"
    if not frontend.is_file():
        raise SystemExit("Build the React frontend with npm --prefix frontend run build.")

    uvicorn.run(
        "backend.main:app",
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8501")),
    )
