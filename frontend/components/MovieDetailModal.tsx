"use client";

import { FormEvent, useEffect, useState } from "react";

type MovieSummary = {
  id: number;
  title: string;
  posterUrl: string | null;
  releaseDate: string;
  rating: number | null;
  language?: string;
};

type TrailerItem = {
  id: string;
  key: string;
  name: string;
  type: string;
};

type PhotoItem = {
  url: string;
  fullUrl: string;
};

type CastItem = {
  id: number;
  name: string;
  character: string;
  photo: string | null;
};

type MovieDetails = {
  id: number;
  title: string;
  overview: string;
  tagline: string;
  releaseDate: string;
  runtime: number | null;
  rating: number | null;
  voteCount: number;
  language: string;
  genres: string[];
  backdropUrl: string | null;
  posterUrl: string | null;
  trailers: TrailerItem[];
  backdrops: PhotoItem[];
  posters: PhotoItem[];
  cast: CastItem[];
};

type ReviewItem = {
  id: string;
  author: string;
  rating: number;
  text: string;
  createdAt: string;
};

type TabKey = "details" | "trailers" | "photos" | "reviews";

const REVIEWS_KEY = "teralokam_reviews_v1";

function formatRuntime(mins: number | null): string {
  if (!mins) return "N/A";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function MovieDetailModal({
  movie,
  userName,
  onClose,
  onPin,
}: {
  movie: MovieSummary;
  userName: string;
  onClose: () => void;
  onPin: (m: MovieSummary) => void;
}) {
  const [tab, setTab] = useState<TabKey>("details");
  const [details, setDetails] = useState<MovieDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTrailerKey, setActiveTrailerKey] = useState<string | null>(null);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);

  // Ratings & Reviews state
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [myRating, setMyRating] = useState(5);
  const [myReviewText, setMyReviewText] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(`/api/movie/${movie.id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load details");
        return data as MovieDetails;
      })
      .then((data) => {
        if (cancelled) return;
        setDetails(data);
        if (data.trailers.length > 0) {
          setActiveTrailerKey(data.trailers[0].key);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Error loading movie");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [movie.id]);

  // Load saved reviews for this movie
  useEffect(() => {
    try {
      const raw = localStorage.getItem(REVIEWS_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, ReviewItem[]>) : {};
      setReviews(all[String(movie.id)] || []);
    } catch {
      setReviews([]);
    }
  }, [movie.id]);

  function handleAddReview(e: FormEvent) {
    e.preventDefault();
    const trimmed = myReviewText.trim();
    if (!trimmed) return;

    const newReview: ReviewItem = {
      id: String(Date.now()),
      author: userName || "Guest",
      rating: myRating,
      text: trimmed,
      createdAt: new Date().toLocaleDateString(),
    };

    const nextList = [newReview, ...reviews];
    setReviews(nextList);
    setMyReviewText("");

    try {
      const raw = localStorage.getItem(REVIEWS_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, ReviewItem[]>) : {};
      all[String(movie.id)] = nextList;
      localStorage.setItem(REVIEWS_KEY, JSON.stringify(all));
    } catch {
      // ignore storage quota errors
    }
  }

  const allPhotos = [
    ...(details?.backdrops ?? []),
    ...(details?.posters ?? []),
  ];

  const avgUserRating =
    reviews.length > 0
      ? (
          reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
        ).toFixed(1)
      : null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-cyan-400/30 bg-[#0b0f1f] text-slate-100 shadow-[0_30px_90px_rgba(0,0,0,0.9)]"
      >
        {/* Top Backdrop Banner */}
        <div className="relative h-52 sm:h-64 w-full overflow-hidden bg-[#060813]">
          {(details?.backdropUrl || movie.posterUrl) && (
            <img
              src={details?.backdropUrl || movie.posterUrl!}
              alt={movie.title}
              className="h-full w-full object-cover opacity-55"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0f1f] via-[#0b0f1f]/45 to-transparent" />

          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 h-9 w-9 rounded-full bg-black/60 hover:bg-rose-500/80 border border-white/15 text-white text-sm font-bold transition"
          >
            ✕
          </button>

          <div className="absolute bottom-4 left-5 right-5 flex items-end gap-4">
            {(details?.posterUrl || movie.posterUrl) && (
              <img
                src={details?.posterUrl || movie.posterUrl!}
                alt={movie.title}
                className="hidden sm:block w-24 h-36 object-cover rounded-xl border border-amber-300/40 shadow-2xl shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-2xl sm:text-3xl font-black text-white leading-tight">
                {details?.title || movie.title}
              </h2>
              {details?.tagline && (
                <p className="text-xs italic text-amber-200/85 mt-0.5">
                  &ldquo;{details.tagline}&rdquo;
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-300">
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 font-bold">
                  ★{" "}
                  {(details?.rating ?? movie.rating)?.toFixed(1) || "NR"}
                </span>
                <span>{details?.releaseDate || movie.releaseDate || "TBA"}</span>
                {details?.runtime && (
                  <span>• {formatRuntime(details.runtime)}</span>
                )}
                {(details?.language || movie.language) && (
                  <span className="px-2 py-0.5 rounded-full bg-cyan-400/15 border border-cyan-400/30 text-cyan-300">
                    {(details?.language || movie.language || "").toUpperCase()}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onPin(movie);
                onClose();
              }}
              className="px-4 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold shrink-0 transition"
            >
              Pin Movie
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="sticky top-0 z-20 flex gap-1.5 border-b border-white/10 bg-[#0b0f1f]/95 backdrop-blur-xl px-5 py-3">
          {(
            [
              { id: "details", label: "Details" },
              {
                id: "trailers",
                label: `Trailers (${details?.trailers.length ?? 0})`,
              },
              { id: "photos", label: `Photos (${allPhotos.length})` },
              { id: "reviews", label: `Ratings & Reviews (${reviews.length})` },
            ] as { id: TabKey; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                tab === t.id
                  ? "bg-amber-400 text-slate-950"
                  : "bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="p-5 sm:p-6">
          {loading && (
            <p className="text-sm text-slate-400 animate-pulse">
              Loading movie details, trailers, and photos...
            </p>
          )}
          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-400/30 rounded-xl p-3">
              {error}
            </p>
          )}

          {/* DETAILS TAB */}
          {!loading && tab === "details" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-mono uppercase tracking-widest text-amber-300 mb-2">
                  Overview
                </h3>
                <p className="text-sm leading-relaxed text-slate-200">
                  {details?.overview || "No synopsis available."}
                </p>
              </div>

              {details && details.genres.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {details.genres.map((g) => (
                    <span
                      key={g}
                      className="px-3 py-1 rounded-full bg-indigo-950/80 border border-cyan-400/25 text-xs font-semibold text-cyan-200"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              )}

              {details && details.cast.length > 0 && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-widest text-amber-300 mb-3">
                    Top Cast
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {details.cast.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center gap-2.5 rounded-xl bg-white/5 border border-white/10 p-2"
                      >
                        {c.photo ? (
                          <img
                            src={c.photo}
                            alt={c.name}
                            className="w-10 h-10 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-indigo-900/70 flex items-center justify-center text-xs font-bold text-slate-300 shrink-0">
                            {c.name.slice(0, 1)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {c.name}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {c.character}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TRAILERS TAB */}
          {!loading && tab === "trailers" && (
            <div className="space-y-4">
              {activeTrailerKey ? (
                <div className="aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black">
                  <iframe
                    src={`https://www.youtube.com/embed/${activeTrailerKey}`}
                    title="Movie Trailer"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full"
                  />
                </div>
              ) : (
                <p className="text-sm text-slate-400">
                  No YouTube trailers available for this movie.
                </p>
              )}

              {details && details.trailers.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {details.trailers.map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => setActiveTrailerKey(tr.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                        activeTrailerKey === tr.key
                          ? "bg-amber-400/20 border-amber-300 text-amber-200"
                          : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      {tr.type}: {tr.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* PHOTOS TAB */}
          {!loading && tab === "photos" && (
            <div>
              {allPhotos.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No additional photos available for this movie.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {allPhotos.map((p, i) => (
                    <button
                      key={`${p.url}-${i}`}
                      type="button"
                      onClick={() => setZoomPhoto(p.fullUrl)}
                      className="overflow-hidden rounded-xl border border-white/10 hover:border-amber-300/60 transition"
                    >
                      <img
                        src={p.url}
                        alt={`Scene ${i + 1}`}
                        className="w-full h-36 object-cover hover:scale-105 transition duration-300"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* RATINGS & REVIEWS TAB */}
          {tab === "reviews" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between rounded-2xl bg-white/5 border border-white/10 p-4">
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-slate-400">
                    Community Rating
                  </div>
                  <div className="text-2xl font-black text-amber-300">
                    {avgUserRating ? `★ ${avgUserRating} / 5` : "No ratings yet"}
                  </div>
                </div>
                <span className="text-xs text-slate-400">
                  {reviews.length} {reviews.length === 1 ? "review" : "reviews"}
                </span>
              </div>

              <form
                onSubmit={handleAddReview}
                className="space-y-3 rounded-2xl bg-white/5 border border-white/10 p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    Rate &amp; Review as {userName}
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setMyRating(star)}
                        className={`text-xl transition ${
                          star <= myRating
                            ? "text-amber-400 scale-110"
                            : "text-slate-600 hover:text-slate-400"
                        }`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  value={myReviewText}
                  onChange={(e) => setMyReviewText(e.target.value)}
                  rows={3}
                  placeholder="Write your thoughts on this movie..."
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold transition"
                  >
                    Post Review
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl bg-white/5 border border-white/10 p-4"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-bold text-cyan-200">
                        {r.author}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-mono">
                        <span className="text-amber-300">
                          {"★".repeat(r.rating)}
                          {"☆".repeat(5 - r.rating)}
                        </span>
                        <span className="text-slate-500">{r.createdAt}</span>
                      </div>
                    </div>
                    <p className="text-sm text-slate-200">{r.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Photo Zoom Lightbox */}
      {zoomPhoto && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setZoomPhoto(null);
          }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4"
        >
          <img
            src={zoomPhoto}
            alt="Zoomed still"
            className="max-h-[90vh] max-w-[92vw] rounded-2xl border border-white/20 object-contain"
          />
        </div>
      )}
    </div>
  );
}

export default MovieDetailModal;