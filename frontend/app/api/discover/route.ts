import dns from "node:dns";
import fs from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

type MoviePayload = {
  id: number;
  title: string;
  posterUrl: string | null;
  releaseDate: string;
  rating: number | null;
  language?: string;
};

type DiscoverPayload = {
  page: number;
  totalPages: number;
  totalResults: number;
  worldReleasedTotal: number;
  count: number;
  movies: MoviePayload[];
  source?: "tmdb" | "cache" | "sqlite" | "fallback";
};

type CacheEntry = {
  expiresAt: number;
  payload: DiscoverPayload;
};

type DiskCacheShape = Record<
  string,
  { savedAt: number; payload: DiscoverPayload } | DiscoverPayload
>;

const CACHE_TTL_MS = 15 * 60 * 1000;
const DISK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DISK_CACHE_FILE = path.join(process.cwd(), ".cache", "tmdb-discover.json");
const SQLITE_CATALOG_FILE = path.join(
  process.cwd(),
  "..",
  "data",
  "tmdb_catalog.sqlite"
);

const memoryCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<DiscoverPayload>>();
let cachedWorldTotal: { expiresAt: number; value: number } | null = null;

const TELUGU_FALLBACK_MOVIES: MoviePayload[] = [
  {
    id: 949976,
    title: "Kalki 2898 AD",
    posterUrl: null,
    releaseDate: "2024-06-27",
    rating: 7.0,
    language: "te",
  },
  {
    id: 1011985,
    title: "Salaar: Part 1 – Ceasefire",
    posterUrl: null,
    releaseDate: "2023-12-22",
    rating: 7.1,
    language: "te",
  },
  {
    id: 579974,
    title: "RRR",
    posterUrl: null,
    releaseDate: "2022-03-24",
    rating: 7.8,
    language: "te",
  },
];

async function readDiskCache(): Promise<DiskCacheShape> {
  try {
    const raw = await fs.readFile(DISK_CACHE_FILE, "utf8");
    return JSON.parse(raw) as DiskCacheShape;
  } catch {
    return {};
  }
}

function extractDiskPayload(
  entry: DiskCacheShape[string] | undefined,
  allowExpired = false
): DiscoverPayload | undefined {
  if (!entry) return undefined;
  if ("payload" in entry && "savedAt" in entry) {
    if (!allowExpired && Date.now() - entry.savedAt > DISK_CACHE_TTL_MS) {
      return undefined;
    }
    return entry.payload;
  }
  return entry;
}

async function writeDiskCache(key: string, payload: DiscoverPayload): Promise<void> {
  try {
    await fs.mkdir(path.dirname(DISK_CACHE_FILE), { recursive: true });
    const current = await readDiskCache();
    current[key] = { savedAt: Date.now(), payload };
    await fs.writeFile(DISK_CACHE_FILE, JSON.stringify(current), "utf8");
  } catch {
    // Ignore disk cache write errors
  }
}

function lookupIpv6First(
  hostname: string,
  options: dns.LookupOneOptions | dns.LookupAllOptions,
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number
  ) => void
) {
  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err || !addresses || addresses.length === 0) {
      return dns.lookup(
        hostname,
        options as dns.LookupOneOptions,
        callback as never
      );
    }

    const sorted = [...addresses].sort((a, b) =>
      a.family === b.family ? 0 : a.family === 6 ? -1 : 1
    );

    if ((options as dns.LookupAllOptions).all) {
      callback(null, sorted);
    } else {
      callback(null, sorted[0].address, sorted[0].family);
    }
  });
}

function httpsGetJsonOnce(
  url: string,
  timeoutMs = 20000
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: false,
        lookup: lookupIpv6First as never,
        headers: {
          Accept: "application/json",
          Connection: "close",
          "User-Agent": "TeraLokam-NextJS",
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 500, body: raw });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`TMDB timeout after ${timeoutMs}ms`));
    });

    req.on("error", (err) => reject(err));
  });
}

function isTransientNetworkError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "ECONNRESET" || code === "ETIMEDOUT" || code === "EAI_AGAIN";
}

async function httpsGetJson(
  url: string,
  timeoutMs = 20000
): Promise<{ status: number; body: string }> {
  try {
    return await httpsGetJsonOnce(url, timeoutMs);
  } catch (err) {
    if (!isTransientNetworkError(err)) throw err;
    await new Promise((r) => setTimeout(r, 250));
    return httpsGetJsonOnce(url, timeoutMs);
  }
}

async function getSqliteCatalogStats(): Promise<{
  exists: boolean;
  totalRows: number;
}> {
  try {
    await fs.access(SQLITE_CATALOG_FILE);
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    const pythonCandidates = [
      path.join(process.cwd(), "..", "backend", ".venv", "Scripts", "python.exe"),
      "python",
    ];
    for (const py of pythonCandidates) {
      try {
        const { stdout } = await execFileAsync(
          py,
          [
            "-c",
            `import sqlite3; c=sqlite3.connect(r'${SQLITE_CATALOG_FILE}'); print(c.execute('SELECT COUNT(*) FROM tmdb_movies').fetchone()[0])`,
          ],
          { timeout: 5000 }
        );
        const count = Number(stdout.trim()) || 0;
        if (count > 0) return { exists: true, totalRows: count };
      } catch {
        // Try next candidate
      }
    }
    return { exists: true, totalRows: 0 };
  } catch {
    return { exists: false, totalRows: 0 };
  }
}

async function readSqlitePage(
  page: number,
  pageSize = 20
): Promise<{ movies: MoviePayload[]; totalRows: number } | null> {
  const stats = await getSqliteCatalogStats();
  if (!stats.exists || stats.totalRows === 0) return null;

  const offset = (page - 1) * pageSize;
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);
  const pythonCandidates = [
    path.join(process.cwd(), "..", "backend", ".venv", "Scripts", "python.exe"),
    "python",
  ];

  for (const py of pythonCandidates) {
    try {
      const { stdout } = await execFileAsync(
        py,
        [
          "-c",
          `import json, sqlite3; c=sqlite3.connect(r'${SQLITE_CATALOG_FILE}'); rows=c.execute('SELECT id, original_title, popularity FROM tmdb_movies ORDER BY popularity DESC LIMIT ? OFFSET ?', (${pageSize}, ${offset})).fetchall(); print(json.dumps([{'id': r[0], 'title': r[1], 'popularity': r[2]} for r in rows]))`,
        ],
        { timeout: 8000 }
      );
      const parsed = JSON.parse(stdout.trim()) as Array<{
        id: number;
        title: string;
      }>;
      return {
        totalRows: stats.totalRows,
        movies: parsed.map((r) => ({
          id: r.id,
          title: r.title,
          posterUrl: null,
          releaseDate: "",
          rating: null,
        })),
      };
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function getWorldReleasedTotal(apiKey: string): Promise<number> {
  if (cachedWorldTotal && cachedWorldTotal.expiresAt > Date.now()) {
    return cachedWorldTotal.value;
  }
  const sqliteStats = await getSqliteCatalogStats();
  if (sqliteStats.totalRows > 0) {
    cachedWorldTotal = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: sqliteStats.totalRows,
    };
    return sqliteStats.totalRows;
  }

  try {
    const today = new Date().toISOString().slice(0, 10);
    const url = `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(
      apiKey
    )}&primary_release_date.lte=${today}&page=1&include_adult=false`;
    const res = await httpsGetJson(url, 12000);
    if (res.status >= 200 && res.status < 300) {
      const data = JSON.parse(res.body) as { total_results?: number };
      const total = Number(data.total_results) || 0;
      if (total > 0) {
        cachedWorldTotal = {
          expiresAt: Date.now() + CACHE_TTL_MS,
          value: total,
        };
        return total;
      }
    }
  } catch {
    // Keep 0 on transient error
  }
  return 0;
}

async function fetchFromTmdb(
  cacheKey: string,
  query: string,
  language: string,
  page: number,
  apiKey: string
): Promise<DiscoverPayload> {
  const today = new Date().toISOString().slice(0, 10);
  const endpoint = query
    ? `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(
        apiKey
      )}&query=${encodeURIComponent(query)}&page=${page}&include_adult=false`
    : language
    ? `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(
        apiKey
      )}&with_original_language=${encodeURIComponent(
        language
      )}&primary_release_date.lte=${today}&sort_by=primary_release_date.desc&page=${page}&include_adult=false`
    : `https://api.themoviedb.org/3/discover/movie?api_key=${encodeURIComponent(
        apiKey
      )}&primary_release_date.lte=${today}&sort_by=primary_release_date.desc&page=${page}&include_adult=false`;

  const res = await httpsGetJson(endpoint, 20000);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`TMDB HTTP ${res.status}`);
  }

  const data = JSON.parse(res.body);
  const movies: MoviePayload[] = (data.results ?? [])
    .filter(
      (m: { adult?: boolean; poster_path?: string | null }) => !m.adult
    )
    .map(
      (m: {
        id: number;
        title: string;
        poster_path: string | null;
        release_date?: string;
        vote_average?: number;
        original_language?: string;
      }) => ({
        id: m.id,
        title: m.title,
        posterUrl: m.poster_path
          ? `https://image.tmdb.org/t/p/w500${m.poster_path}`
          : null,
        releaseDate: m.release_date ?? "",
        rating: m.vote_average ? Number(m.vote_average.toFixed(1)) : null,
        language: m.original_language ?? "",
      })
    );

  const worldReleasedTotal = await getWorldReleasedTotal(apiKey);
  const rawTotalPages = Number(data.total_pages) || 1;
  const sqliteStats =
    !query && rawTotalPages >= 500
      ? await getSqliteCatalogStats()
      : { exists: false, totalRows: 0 };

  const payload: DiscoverPayload = {
    page,
    totalPages: sqliteStats.totalRows
      ? Math.max(500, Math.ceil(sqliteStats.totalRows / 20))
      : Math.min(rawTotalPages, 500),
    totalResults: Number(data.total_results) || movies.length,
    worldReleasedTotal,
    count: movies.length,
    movies,
    source: "tmdb",
  };

  memoryCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload,
  });
  await writeDiskCache(cacheKey, payload);
  return payload;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = searchParams.get("query")?.trim() || "";
  const rawLang = searchParams.get("language");
  const language =
    rawLang === null ? "te" : rawLang === "all" ? "" : rawLang.trim();
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const cacheKey = `${query}|${language}|${page}`;

  const memHit = memoryCache.get(cacheKey);
  if (memHit && memHit.expiresAt > Date.now()) {
    return NextResponse.json(memHit.payload);
  }

  const apiKey = process.env.TMDB_API_KEY;
  const diskCache = await readDiskCache();
  const exactDiskHit = extractDiskPayload(diskCache[cacheKey]);

  const respondExactFallback = async () => {
    if (memHit) {
      return NextResponse.json({ ...memHit.payload, source: "cache" });
    }
    if (exactDiskHit) {
      return NextResponse.json({ ...exactDiskHit, source: "cache" });
    }
    const staleExactHit = extractDiskPayload(diskCache[cacheKey], true);
    if (staleExactHit) {
      return NextResponse.json({ ...staleExactHit, source: "cache" });
    }
    if (!query) {
      const sqlitePage = await readSqlitePage(page, 20);
      if (sqlitePage && sqlitePage.movies.length > 0) {
        return NextResponse.json({
          page,
          totalPages: Math.ceil(sqlitePage.totalRows / 20),
          totalResults: sqlitePage.totalRows,
          worldReleasedTotal: sqlitePage.totalRows,
          count: sqlitePage.movies.length,
          movies: sqlitePage.movies,
          source: "sqlite",
        });
      }
    }
    if (!query && page === 1) {
      return NextResponse.json({
        page: 1,
        totalPages: 1,
        totalResults: TELUGU_FALLBACK_MOVIES.length,
        worldReleasedTotal: 0,
        count: TELUGU_FALLBACK_MOVIES.length,
        movies: TELUGU_FALLBACK_MOVIES,
        source: "fallback",
      });
    }
    return NextResponse.json({
      page,
      totalPages: page,
      totalResults: 0,
      worldReleasedTotal: 0,
      count: 0,
      movies: [],
      source: "fallback",
    });
  };

  if (!apiKey) {
    return respondExactFallback();
  }

  if (!query && page > 500) {
    const sqlitePage = await readSqlitePage(page, 20);
    if (sqlitePage && sqlitePage.movies.length > 0) {
      return NextResponse.json({
        page,
        totalPages: Math.ceil(sqlitePage.totalRows / 20),
        totalResults: sqlitePage.totalRows,
        worldReleasedTotal: sqlitePage.totalRows,
        count: sqlitePage.movies.length,
        movies: sqlitePage.movies,
        source: "sqlite",
      });
    }
  }

  let task = inFlight.get(cacheKey);
  if (!task) {
    task = fetchFromTmdb(cacheKey, query, language, page, apiKey).finally(() => {
      inFlight.delete(cacheKey);
    });
    inFlight.set(cacheKey, task);
  }

  try {
    const payload = await task;
    return NextResponse.json(payload);
  } catch (err) {
    console.error(`TMDB fetch failed for [${cacheKey}]:`, err);
    return respondExactFallback();
  }
}