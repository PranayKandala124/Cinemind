import csv, json, sqlite3, time
from pathlib import Path
db_path = Path(r"C:\Users\Administrator\cinemind\data\tmdb_catalog.sqlite")
out_dir = Path(r"C:\Users\Administrator\cinemind\exports")
out_dir.mkdir(parents=True, exist_ok=True)
jsonl_path = out_dir / "tmdb_movies_all.jsonl"
csv_path = out_dir / "tmdb_movies_all.csv"
t0 = time.time()
con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
cur = con.cursor()
cur.arraysize = 10000
count = 0
with open(jsonl_path, "w", encoding="utf-8") as jf, open(csv_path, "w", encoding="utf-8", newline="") as cf:
    writer = csv.writer(cf)
    writer.writerow(["id", "title", "original_title", "popularity", "adult", "poster_path", "release_date"])
    for movie_id, original_title, popularity, adult in cur.execute("SELECT id, original_title, popularity, adult FROM tmdb_movies ORDER BY popularity DESC, id ASC"):
        adult_bool = bool(adult)
        rec = {"id": movie_id, "title": original_title, "original_title": original_title, "popularity": popularity, "adult": adult_bool, "poster_path": None, "release_date": ""}
        jf.write(json.dumps(rec, ensure_ascii=False) + "\n")
        writer.writerow([movie_id, original_title, original_title, popularity, int(adult_bool), "", ""])
        count += 1
        if count % 250000 == 0:
            print(f"Exported {count} rows in {time.time() - t0:.1f}s")
print(f"Done: {count} rows -> {jsonl_path} & {csv_path} ({time.time() - t0:.1f}s)")
