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

# Always use psycopg2 (v2) driver for PostgreSQL — psycopg v3 is not installed.
# Render may inject a postgresql:// or postgresql+psycopg:// URL; normalize both
# to postgresql+psycopg2:// so SQLAlchemy never tries to import psycopg (v3).
if DATABASE_URL.startswith("postgresql://"):
    # Strip any existing driver (e.g. +psycopg) and force psycopg2
    after_scheme = DATABASE_URL.split("://", 1)[1]
    if "@" in after_scheme:
        host_part = after_scheme.split("@", 1)[1]
    else:
        host_part = after_scheme
    DATABASE_URL = "postgresql+psycopg2://" + host_part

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
