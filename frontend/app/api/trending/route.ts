import { NextResponse } from "next/server";

export async function GET() {
  const apiKey = process.env.TMDB_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "TMDB_API_KEY is missing in .env.local" },
      { status: 500 }
    );
  }

  const res = await fetch(
    `https://api.themoviedb.org/3/trending/movie/day?api_key=${apiKey}`,
    { cache: "no-store" }
  );

  if (!res.ok) {
    return NextResponse.json(
      { error: "Failed to fetch from TMDB", status: res.status },
      { status: res.status }
    );
  }

  const data = await res.json();
  const movies = (data.results ?? []).map(
    (m: {
      id: number;
      title: string;
      poster_path: string | null;
      release_date?: string;
      vote_average?: number;
    }) => ({
      id: m.id,
      title: m.title,
      posterUrl: m.poster_path
        ? `https://image.tmdb.org/t/p/w500${m.poster_path}`
        : null,
      releaseDate: m.release_date ?? "",
      rating: m.vote_average ? Number(m.vote_average.toFixed(1)) : null,
    })
  );

  return NextResponse.json({ count: movies.length, movies });
}