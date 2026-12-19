import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function resolvePython(): string {
const venvPy = path.join(process.cwd(), "..", "backend", ".venv", "Scripts", "python.exe");
if (fs.existsSync(venvPy)) return venvPy;
return "python";
}

async function querySqliteMovie(id: number) {
const scriptPath = path.join(process.cwd(), "scripts", "offline_catalog.py");
const { stdout } = await execFileAsync(
resolvePython(),
[scriptPath, "--mode", "movie", "--id", String(id)],
{
  timeout: 8000,
  maxBuffer: 2 * 1024 * 1024,
  env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
}
);
const trimmed = stdout.trim();
if (!trimmed || trimmed === "null") return null;
return JSON.parse(trimmed);
}

export async function GET(
_req: NextRequest,
context: { params: Promise<{ id: string }> }
) {
const { id: rawId } = await context.params;
const id = Number(rawId);
if (!Number.isInteger(id) || id <= 0) {
return NextResponse.json({ error: "Invalid movie id" }, { status: 400 });
}

if (process.env.TMDB_OFFLINE === "1" || !process.env.TMDB_API_KEY) {
try {
  const movie = await querySqliteMovie(id);
  if (!movie) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(movie);
} catch (err) {
  return NextResponse.json(
    { error: "Offline catalog error", detail: err instanceof Error ? err.message : String(err) },
    { status: 500 }
  );
}
}

try {
const res = await fetch(
  `https://api.themoviedb.org/3/movie/${encodeURIComponent(String(id))}?api_key=${process.env.TMDB_API_KEY}`,
  { cache: "no-store", signal: AbortSignal.timeout(4000) }
);
if (!res.ok) throw new Error(`TMDB ${res.status}`);
const data = await res.json();
return NextResponse.json({ ...data, source: "tmdb" });
} catch {
try {
  const movie = await querySqliteMovie(id);
  if (!movie) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(movie);
} catch (err) {
  return NextResponse.json(
    { error: "Offline catalog error", detail: err instanceof Error ? err.message : String(err) },
    { status: 500 }
  );
}
}
}