import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = "C:\\Users\\Administrator\\cinemind\\frontend\\scripts\\offline_catalog.py";

function resolvePython(): string {
  const candidates = [
    "C:\\Users\\Administrator\\cinemind\\backend\\.venv\\Scripts\\python.exe",
    "python",
  ];
  for (const p of candidates) {
    if (p === "python" || fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return "python";
}

async function querySqliteTrending(page: number) {
  const { stdout } = await execFileAsync(
    resolvePython(),
    [SCRIPT_PATH, "--mode", "trending", "--page", String(page)],
    { timeout: 8000, maxBuffer: 10 * 1024 * 1024 }
  );
  return JSON.parse(stdout) as { total: number; movies: Array<Record<string, unknown>> };
}

export async function GET(req: NextRequest) {
  const page = Math.max(1, Number(req.nextUrl.searchParams.get("page") || "1") || 1);

  if (process.env.TMDB_OFFLINE === "1" || !process.env.TMDB_API_KEY) {
    try {
      const data = await querySqliteTrending(page);
      return NextResponse.json({
        source: "sqlite-offline",
        page,
        count: data.movies.length,
        total: data.total,
        movies: data.movies,
      });
    } catch (err) {
      return NextResponse.json({ error: "Offline catalog error", detail: String(err) }, { status: 500 });
    }
  }

  try {
    const res = await fetch(
      `https://api.themoviedb.org/3/trending/movie/day?api_key=${process.env.TMDB_API_KEY}&page=${page}`,
      { cache: "no-store", signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    const data = await res.json();
    const movies = (data.results ?? []).map(
      (m: { id: number; title: string; poster_path: string | null; release_date?: string; vote_average?: number }) => ({
        id: m.id,
        title: m.title,
        posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : "/posters/placeholder.svg",
        releaseDate: m.release_date ?? "",
        rating: m.vote_average ? Number(m.vote_average.toFixed(1)) : null,
      })
    );
    return NextResponse.json({ source: "tmdb", page, count: movies.length, movies });
  } catch {
    const data = await querySqliteTrending(page);
    return NextResponse.json({
      source: "sqlite-offline-fallback",
      page,
      count: data.movies.length,
      total: data.total,
      movies: data.movies,
    });
  }
}