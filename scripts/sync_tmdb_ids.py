import gzip
import json
import sqlite3
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

DB_PATH = Path("data/tmdb_catalog.sqlite")


def yesterday_utc_export_url() -> str:
    d = datetime.now(timezone.utc) - timedelta(days=1)
    stamp = d.strftime("%m_%d_%Y")
    return f"https://files.tmdb.org/p/exports/movie_ids_{stamp}.json.gz"


def main() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    gz_path = DB_PATH.parent / "movie_ids.json.gz"

    url = yesterday_utc_export_url()
    urllib.request.urlretrieve(url, gz_path)

    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS tmdb_movies (
            id INTEGER PRIMARY KEY,
            original_title TEXT NOT NULL,
            popularity REAL NOT NULL DEFAULT 0,
            adult INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pop ON tmdb_movies(popularity DESC)")

    batch = []
    with gzip.open(gz_path, "rt", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get("adult"):
                continue
            batch.append(
                (
                    int(row["id"]),
                    str(row.get("original_title") or ""),
                    float(row.get("popularity") or 0.0),
                    0,
                )
            )
            if len(batch) >= 5000:
                conn.executemany(
                    "INSERT OR REPLACE INTO tmdb_movies (id, original_title, popularity, adult) VALUES (?, ?, ?, ?)",
                    batch,
                )
                conn.commit()
                batch.clear()

    if batch:
        conn.executemany(
            "INSERT OR REPLACE INTO tmdb_movies (id, original_title, popularity, adult) VALUES (?, ?, ?, ?)",
            batch,
        )
        conn.commit()

    total = conn.execute("SELECT COUNT(*) FROM tmdb_movies").fetchone()[0]
    conn.close()
    print(f"Synced {total} movies from {url}")


if __name__ == "__main__":
    main()