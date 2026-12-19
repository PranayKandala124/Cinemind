import argparse
import json
import pathlib
import sqlite3

DB_PATH = pathlib.Path(r"C:\Users\Administrator\cinemind\data\tmdb_catalog.sqlite")
ENRICHMENT_PATH = pathlib.Path(r"C:\Users\Administrator\cinemind\data\catalog_enrichment.json")
POSTERS_DIR = pathlib.Path(r"C:\Users\Administrator\cinemind\frontend\public\posters")


def open_db() -> sqlite3.Connection:
    return sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)


def poster_for(movie_id: int) -> str:
    jpg = POSTERS_DIR / f"{movie_id}.jpg"
    return f"/posters/{movie_id}.jpg" if jpg.exists() else "/posters/placeholder.svg"


def trending(page: int, page_size: int = 20) -> dict:
    offset = (page - 1) * page_size
    con = open_db()
    try:
        cur = con.cursor()
        total = cur.execute("SELECT COUNT(*) FROM tmdb_movies WHERE adult=0").fetchone()[0]
        rows = cur.execute(
            "SELECT id, original_title, popularity FROM tmdb_movies WHERE adult=0 ORDER BY popularity DESC, id ASC LIMIT ? OFFSET ?",
            (page_size, offset),
        ).fetchall()
    finally:
        con.close()

    enrich = {}
    if ENRICHMENT_PATH.exists():
        enrich = json.loads(ENRICHMENT_PATH.read_text(encoding="utf-8"))

    movies = []
    for movie_id, title, pop in rows:
        meta = enrich.get(str(movie_id), {})
        movies.append({
            "id": movie_id,
            "title": meta.get("title") or title,
            "posterUrl": poster_for(movie_id),
            "releaseDate": meta.get("release_date") or "",
            "rating": meta.get("rating"),
            "popularity": pop,
        })
    return {"total": total, "movies": movies}


def movie_by_id(movie_id: int):
    con = open_db()
    try:
        row = con.execute(
            "SELECT id, original_title, popularity, adult FROM tmdb_movies WHERE id = ?",
            (movie_id,),
        ).fetchone()
    finally:
        con.close()

    if not row:
        return None
    mid, title, pop, adult = row
    return {
        "id": mid,
        "title": title,
        "original_title": title,
        "popularity": pop,
        "adult": bool(adult),
        "posterUrl": poster_for(mid),
        "releaseDate": "",
        "source": "sqlite-offline",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True, choices=["trending", "movie"])
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--id", type=int, default=0)
    args = parser.parse_args()

    if args.mode == "trending":
        print(json.dumps(trending(max(1, args.page)), ensure_ascii=True
))
    else:
        print(json.dumps(movie_by_id(args.id), ensure_ascii=True))


if __name__ == "__main__":
    main()
