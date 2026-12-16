"""CLI script to ingest rag-service/knowledge/* into MongoDB Atlas."""

from __future__ import annotations

import argparse
import asyncio
import json

from app.config import get_settings
from app.db import RagDatabase
from app.ingest_pipeline import run_ingestion


async def main() -> None:
    parser = argparse.ArgumentParser(description="Ingest Kunal's knowledge base into MongoDB Atlas")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Clear existing rag_chunks collection before ingesting",
    )
    args = parser.parse_args()

    settings = get_settings()
    db = RagDatabase(mongo_uri=settings.mongo_uri, db_name=settings.mongo_db_name)
    try:
        report = await run_ingestion(settings=settings, db=db, reset=args.reset)
        print(json.dumps(report, indent=2))
    finally:
        db.close()


if __name__ == "__main__":
    asyncio.run(main())
