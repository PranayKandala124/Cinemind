import argparse
import json
import pathlib
import sqlite3

DB_PATH = pathlib.Path(r"C:\Users\Administrator\cinemind\data\tmdb_catalog.sqlite")
ENRICHMENT_PATH = pathlib.Path(r"C:\Users\Administrator\cinemind\data\catalog_enrichment.json")
POSTERS_DIR = pathlib.Path(r"C:\Users\Administrator\cinemind\frontend\public\posters")


def open_db() -> sqlite3.Connection:
    return sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)


def poster_for(movie_id: int, poster_path: str | None = None) -> str:
    if poster_path:
        return poster_path
    jpg = POSTERS_DIR / f"{movie_id}.jpg"
    return f"/posters/{movie_id}.jpg" if jpg.exists() else "/posters/placeholder.svg"


def _loads_json(raw, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _load_enrichment() -> dict:
    if not ENRICHMENT_PATH.exists():
        return {}
    try:
        return json.loads(ENRICHMENT_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _load_movie_details(con: sqlite3.Connection, movie_id: int) -> dict:
    try:
        row = con.execute(
            """
            SELECT overview, release_date, vote_average, runtime,
                   genres_json, cast_json, trailers_json, poster_path, backdrop_path
            FROM movie_details
            WHERE id = ?
            """,
            (movie_id,),
        ).fetchone()
    except sqlite3.OperationalError:
        return {}

    if not row:
        return {}

    return {
        "overview": row[0] or "",
        "release_date": row[1] or "",
        "vote_average": row[2] if row[2] is not None else 0.0,
        "runtime": row[3],
        "genres": _loads_json(row[4], []),
        "cast": _loads_json(row[5], []),
        "trailers": _loads_json(row[6], []),
        "poster_path": row[7],
        "backdrop_path": row[8],
    }


def _load_movie_details_map(con: sqlite3.Connection, movie_ids: list[int]) -> dict[int, dict]:
    if not movie_ids:
        return {}
    placeholders = ",".join("?" for _ in movie_ids)
    try:
        rows = con.execute(
            f"""
            SELECT id, release_date, vote_average, poster_path
            FROM movie_details
            WHERE id IN ({placeholders})
            """,
            movie_ids,
        ).fetchall()
    except sqlite3.OperationalError:
        return {}

    details_map: dict[int, dict] = {}
    for mid, release_date, vote_average, poster_path in rows:
        details_map[mid] = {
            "release_date": release_date or "",
            "rating": vote_average if vote_average is not None else None,
            "poster_path": poster_path,
        }
    return details_map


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
        details_map = _load_movie_details_map(con, [r[0] for r in rows])
    finally:
        con.close()

    enrich = _load_enrichment()

    movies = []
    for movie_id, title, pop in rows:
        meta = enrich.get(str(movie_id), {})
        details = details_map.get(movie_id, {})
        poster_path = details.get("poster_path") or meta.get("poster_path")
        release_date = details.get("release_date") or meta.get("release_date") or ""
        rating = details.get("rating") if details.get("rating") is not None else meta.get("rating")
        movies.append({
            "id": movie_id,
            "title": meta.get("title") or title,
            "posterUrl": poster_for(movie_id, poster_path),
            "releaseDate": release_date,
            "rating": rating,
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
        details = _load_movie_details(con, movie_id) if row else {}
    finally:
        con.close()

    if not row:
        return None

    mid, title, pop, adult = row
    enrich = _load_enrichment().get(str(mid), {})

    overview = details.get("overview") or enrich.get("overview") or ""
    release_date = details.get("release_date") or enrich.get("release_date") or ""
    vote_average = (
        details.get("vote_average")
        if details.get("vote_average") is not None
        else enrich.get("rating", 0.0)
    )
    poster_path = details.get("poster_path") or enrich.get("poster_path")

    return {
        "id": mid,
        "title": enrich.get("title") or title,
        "original_title": title,
        "popularity": pop,
        "adult": bool(adult),
        "overview": overview,
        "vote_average": vote_average,
        "runtime": details.get("runtime"),
        "genres": details.get("genres", []),
        "cast": details.get("cast", []),
        "trailers": details.get("trailers", []),
        "posterUrl": poster_for(mid, poster_path),
        "backdropUrl": details.get("backdrop_path"),
        "releaseDate": release_date,
        "source": "sqlite-offline",
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True, choices=["trending", "movie"])
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--id", type=int, default=0)
    args = parser.parse_args()

    if args.mode == "trending":
        print(json.dumps(trending(max(1, args.page)), ensure_ascii=True))
    else:
        print(json.dumps(movie_by_id(args.id), ensure_ascii=True))


if __name__ == "__main__":
    main()