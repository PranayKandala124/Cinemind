import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const TMDB_TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;
const SQLITE_PAGE_SIZE = 20;
const SQLITE_TOTAL_ROWS = 1289037;

type DiscoverMovie = {
  id: number;
  title: string;
  original_title: string;
  popularity: number;
  adult: boolean;
  poster_path: null;
  backdrop_path: null;
  release_date: string;
  vote_average: number;
};

type DiscoverPayload = {
  page: number;
  totalPages: number;
  totalResults: number;
  worldReleasedTotal: number;
  count: number;
  movies: DiscoverMovie[];
  source: string;
};

type DiscoverEntry = {
  expiresAt: number;
  payload: DiscoverPayload;
};

const discoverCache = new Map<string, DiscoverEntry>();
const inFlightRequests = new Map<string, Promise<DiscoverPayload>>();

function setCacheBounded(key: string, payload: DiscoverPayload) {
  if (discoverCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = discoverCache.keys().next().value;
    if (oldestKey) discoverCache.delete(oldestKey);
  }
  discoverCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
}

async function fetchTmdbWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TMDB_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

function resolveSqliteCatalogPath(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "data", "tmdb_catalog.sqlite"),
    "C:\\Users\\Administrator\\cinemind\\data\\tmdb_catalog.sqlite",
  ];
  for (const p of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return candidates[0];
}

function resolvePythonBin(): string {
  const candidates = [
    path.resolve(process.cwd(), "..", "backend", ".venv", "Scripts", "python.exe"),
    "C:\\Users\\Administrator\\cinemind\\backend\\.venv\\Scripts\\python.exe",
    "python",
  ];
  for (const p of candidates) {
    if (p === "python" || fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return "python";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const language = searchParams.get("language") || "";
  const sortBy = searchParams.get("sortBy") || "popularity.desc";
  const year = searchParams.get("year") || "";
  const cacheKey = `${language}|${sortBy}|${year}|${page}`;

  const now = Date.now();
  const cached = discoverCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json({ ...cached.payload, source: "cache" });
  }

  const offlineMode = process.env.TMDB_OFFLINE === "1" || page > 500;
  if (offlineMode) {
    const sqlitePayload = await querySqliteOverflow(page, sortBy);
    setCacheBounded(cacheKey, sqlitePayload);
    return NextResponse.json(sqlitePayload);
  }

  let pending = inFlightRequests.get(cacheKey);
  if (!pending) {
    pending = (async (): Promise<DiscoverPayload> => {
      try {
        const apiKey = process.env.TMDB_API_KEY;
        if (!apiKey) {
          throw new Error("Missing TMDB_API_KEY");
        }

        const params = new URLSearchParams({
          api_key: apiKey,
          page: String(page),
          sort_by: sortBy,
        });
        if (language) params.set("with_original_language", language);
        if (year) params.set("primary_release_year", year);

        const url = `https://api.themoviedb.org/3/discover/movie?${params.toString()}`;
        const res = await fetchTmdbWithTimeout(url);
        if (!res.ok) {
          throw new Error(`TMDB HTTP ${res.status}`);
        }

        const data = await res.json();
        const movies = Array.isArray(data.results) ? data.results : [];
        const payload: DiscoverPayload = {
          page,
          totalPages: data.total_pages ?? 1,
          totalResults: data.total_results ?? 0,
          worldReleasedTotal: cached?.payload?.worldReleasedTotal ?? SQLITE_TOTAL_ROWS,
          count: movies.length,
          movies,
          source: "tmdb",
        };

        setCacheBounded(cacheKey, payload);
        return payload;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        console.warn(`[discover] fallback for ${cacheKey}: ${reason}`);

        if (cached) {
          return { ...cached.payload, source: "cache-stale" };
        }

        const sqlitePayload = await querySqliteOverflow(page, sortBy);
        return { ...sqlitePayload, source: "sqlite-fallback" };
      } finally {
        inFlightRequests.delete(cacheKey);
      }
    })();
    inFlightRequests.set(cacheKey, pending);
  }

  const payload = await pending;
  return NextResponse.json(payload);
}

async function querySqliteOverflow(page: number, sortBy = "popularity.desc"): Promise<DiscoverPayload> {
  const dbPath = resolveSqliteCatalogPath();
  const pythonBin = resolvePythonBin();
  const offset = (page - 1) * SQLITE_PAGE_SIZE;
  const orderSql = sortBy.startsWith("popularity.asc")
    ? "ORDER BY popularity ASC, id ASC"
    : "ORDER BY popularity DESC, id ASC";

  const pyCode = [
    "import json, sqlite3, sys",
    "db_path, limit_s, offset_s, order_sql = sys.argv[1:5]",
    "con = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)",
    "cur = con.cursor()",
    "total = cur.execute('SELECT COUNT(*) FROM tmdb_movies').fetchone()[0]",
    "rows = cur.execute(f'SELECT id, original_title, popularity, adult FROM tmdb_movies {order_sql} LIMIT ? OFFSET ?', (int(limit_s), int(offset_s))).fetchall()",
    "movies = [{'id': r[0], 'title': r[1], 'original_title': r[1], 'popularity': r[2], 'adult': bool(r[3]), 'poster_path': None, 'backdrop_path': None, 'release_date': '', 'vote_average': 0} for r in rows]",
    "print(json.dumps({'total': total, 'movies': movies}))",
  ].join("\n");

  try {
    const { stdout } = await execFileAsync(
      pythonBin,
      ["-c", pyCode, dbPath, String(SQLITE_PAGE_SIZE), String(offset), orderSql],
      { timeout: 8000, windowsHide: true }
    );
    const parsed = JSON.parse(stdout) as { total?: number; movies?: DiscoverMovie[] };
    const movies = Array.isArray(parsed.movies) ? parsed.movies : [];
    const total = Number(parsed.total || SQLITE_TOTAL_ROWS);

    return {
      page,
      totalPages: Math.max(1, Math.ceil(total / SQLITE_PAGE_SIZE)),
      totalResults: total,
      worldReleasedTotal: total,
      count: movies.length,
      movies,
      source: "sqlite",
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`[discover] sqlite query failed: ${reason}`);
    return {
      page,
      totalPages: Math.ceil(SQLITE_TOTAL_ROWS / SQLITE_PAGE_SIZE),
      totalResults: SQLITE_TOTAL_ROWS,
      worldReleasedTotal: SQLITE_TOTAL_ROWS,
      count: 0,
      movies: [],
      source: "sqlite",
    };
  }
}