import json
import sqlite3
from pathlib import Path

DB_PATH = Path("data/tmdb_catalog.sqlite")

TELUGU_SEED = [
    {
        "id": 1310969,
        "overview": "Offline catalog entry for Kalki 2898 A.D.: Parte 2.",
        "release_date": "",
        "vote_average": 0.0,
        "runtime": None,
        "genres": ["Sci-Fi", "Action", "Mythology"],
        "cast": [],
        "trailers": [],
        "poster_path": "/posters/placeholder.svg",
        "backdrop_path": None,
    },
    {
        "id": 1441816,
        "overview": "Offline catalog entry for Kalki Abatar.",
        "release_date": "",
        "vote_average": 0.0,
        "runtime": None,
        "genres": ["Drama", "Mythology"],
        "cast": [],
        "trailers": [],
        "poster_path": "/posters/placeholder.svg",
        "backdrop_path": None,
    },
    {
        "id": 1770568,
        "overview": "Offline catalog entry for Pushpanjali.",
        "release_date": "",
        "vote_average": 0.0,
        "runtime": None,
        "genres": ["Drama"],
        "cast": [],
        "trailers": [],
        "poster_path": "/posters/placeholder.svg",
        "backdrop_path": None,
    },
    {
        "id": 463677,
        "overview": "Offline catalog entry for Pushpaka Vimana.",
        "release_date": "",
        "vote_average": 0.0,
        "runtime": None,
        "genres": ["Drama"],
        "cast": [],
        "trailers": [],
        "poster_path": "/posters/placeholder.svg",
        "backdrop_path": None,
    },
]

conn = sqlite3.connect(DB_PATH)
conn.execute("""
CREATE TABLE IF NOT EXISTS movie_details (
    id INTEGER PRIMARY KEY,
    overview TEXT,
    release_date TEXT,
    vote_average REAL,
    runtime INTEGER,
    genres_json TEXT,
    cast_json TEXT,
    trailers_json TEXT,
    poster_path TEXT,
    backdrop_path TEXT
)
""")
for m in TELUGU_SEED:
    conn.execute(
        """
        INSERT OR REPLACE INTO movie_details
        (id, overview, release_date, vote_average, runtime, genres_json, cast_json, trailers_json, poster_path, backdrop_path)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            m["id"],
            m["overview"],
            m["release_date"],
            m["vote_average"],
            m["runtime"],
            json.dumps(m["genres"]),
            json.dumps(m["cast"]),
            json.dumps(m["trailers"]),
            m["poster_path"],
            m["backdrop_path"],
        ),
    )
conn.commit()
print("movie_details total:", conn.execute("SELECT COUNT(*) FROM movie_details").fetchone()[0])
conn.close()
