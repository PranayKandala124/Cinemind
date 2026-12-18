import { NextRequest, NextResponse } from "next/server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const apiKey = process.env.TMDB_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "TMDB_API_KEY is missing in .env.local" },
      { status: 500 }
    );
  }

  try {
    const url = `https://api.themoviedb.org/3/movie/${encodeURIComponent(
      id
    )}?api_key=${apiKey}&append_to_response=videos,images,credits`;

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json(
        { error: `TMDB returned ${res.status}` },
        { status: res.status }
      );
    }

    const data = await res.json();

    const trailers = (data.videos?.results ?? [])
      .filter((v: { site: string }) => v.site === "YouTube")
      .sort((a: { type: string }, b: { type: string }) =>
        a.type === "Trailer" ? -1 : b.type === "Trailer" ? 1 : 0
      )
      .slice(0, 6)
      .map((v: { id: string; key: string; name: string; type: string }) => ({
        id: v.id,
        key: v.key,
        name: v.name,
        type: v.type,
      }));

    const backdrops = (data.images?.backdrops ?? [])
      .slice(0, 12)
      .map((img: { file_path: string }) => ({
        url: `https://image.tmdb.org/t/p/w780${img.file_path}`,
        fullUrl: `https://image.tmdb.org/t/p/original${img.file_path}`,
      }));

    const posters = (data.images?.posters ?? [])
      .slice(0, 8)
      .map((img: { file_path: string }) => ({
        url: `https://image.tmdb.org/t/p/w500${img.file_path}`,
        fullUrl: `https://image.tmdb.org/t/p/original${img.file_path}`,
      }));

    const cast = (data.credits?.cast ?? [])
      .slice(0, 8)
      .map(
        (c: {
          id: number;
          name: string;
          character: string;
          profile_path: string | null;
        }) => ({
          id: c.id,
          name: c.name,
          character: c.character,
          photo: c.profile_path
            ? `https://image.tmdb.org/t/p/w185${c.profile_path}`
            : null,
        })
      );

    return NextResponse.json({
      id: data.id,
      title: data.title,
      overview: data.overview || "No synopsis available.",
      tagline: data.tagline || "",
      releaseDate: data.release_date || "TBA",
      runtime: data.runtime || null,
      rating: typeof data.vote_average === "number" ? data.vote_average : null,
      voteCount: data.vote_count || 0,
      language: data.original_language || "",
      genres: (data.genres ?? []).map((g: { name: string }) => g.name),
      backdropUrl: data.backdrop_path
        ? `https://image.tmdb.org/t/p/original${data.backdrop_path}`
        : null,
      posterUrl: data.poster_path
        ? `https://image.tmdb.org/t/p/original${data.poster_path}`
        : null,
      trailers,
      backdrops,
      posters,
      cast,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load movie details.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}