
import os
from pathlib import Path
from dotenv import load_dotenv

# Find the main project directory
ROOT_DIR = Path(__file__).resolve().parent.parent

# Load .env from project root
load_dotenv(ROOT_DIR / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL")

DATABASE_URL = os.getenv("DATABASE_URL")

JWT_SECRET_KEY = os.getenv("JWT_SECRET_KEY")
