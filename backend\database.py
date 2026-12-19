import os
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in __import__("sys").path:
    __import__("sys").path.insert(0, str(BASE_DIR))
load_dotenv(BASE_DIR / ".env")

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "sqlite:///./civiceye.db",
)

# Force psycopg2 driver for PostgreSQL URLs that don't specify one
# (SQLAlchemy 2.1+ defaults to psycopg v3 on Python 3.14, which we don't install)
if DATABASE_URL.startswith("postgresql://") and "+" not in DATABASE_URL.split("://")[1]:
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg2://", 1)

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    import models  # noqa: F401

    try:
        Base.metadata.create_all(bind=engine)
    except Exception:
        # Don't crash on startup if the database isn't reachable yet
        pass
