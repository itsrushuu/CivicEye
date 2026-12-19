import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from database import SessionLocal, init_db  # noqa: E402
from services.seeding import seed_database_if_empty  # noqa: E402


def seed(reset: bool = False) -> None:
    init_db()
    db = SessionLocal()
    try:
        result = seed_database_if_empty(db, reset=reset)
        print(result["message"])
    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Seed CivicEye PostGIS database with Nashik hazards."
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear existing reports before seeding.",
    )
    args = parser.parse_args()
    seed(reset=args.reset)
