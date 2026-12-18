"use client";

import {
  FormEvent,
  MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import MovieDetailModal from "@/components/MovieDetailModal";

type MovieItem = {
  id: number;
  title: string;
  posterUrl: string | null;
  releaseDate: string;
  rating: number | null;
  language?: string;
};

type SortOrder = "first_to_last" | "last_to_first" | "a_to_z";
type ViewMode = "gallery" | "showcase";
type AuthMode = "login" | "signup";
type AuthProvider = "teralokam" | "gmail" | "yahoo";

type StoredUser = {
  name: string;
  email: string;
  password?: string;
  provider: AuthProvider;
};

type IssueDetails = {
  summary: string;
  reason: string;
  context: string;
};

type WallTilt = {
  rx: number;
  ry: number;
  gx: number;
  gy: number;
};

const LANGUAGES = [
  { code: "te", label: "Telugu" },
  { code: "all", label: "All" },
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ta", label: "Tamil" },
  { code: "ml", label: "Malayalam" },
  { code: "kn", label: "Kannada" },
];

const ZERO_TILT: WallTilt = { rx: 0, ry: 0, gx: 50, gy: 50 };
const USERS_STORAGE_KEY = "teralokam_users_v1";
const SESSION_STORAGE_KEY = "teralokam_session_v1";

function toHighResPoster(url: string | null): string | null {
  if (!url) return null;
  return url.replace("/w500/", "/original/");
}

function formatRating(rating: number | null | undefined): string {
  if (typeof rating === "number" && !Number.isNaN(rating)) {
    return `★ ${rating.toFixed(1)}`;
  }
  return "★ NR";
}

function sortMovies(list: MovieItem[], order: SortOrder): MovieItem[] {
  const copy = [...list];
  if (order === "first_to_last") {
    return copy.sort((a, b) => {
      const da = a.releaseDate || "9999-12-31";
      const db = b.releaseDate || "9999-12-31";
      if (da !== db) return da.localeCompare(db);
      return a.title.localeCompare(b.title);
    });
  }
  if (order === "last_to_first") {
    return copy.sort((a, b) => {
      const da = a.releaseDate || "0000-01-01";
      const db = b.releaseDate || "0000-01-01";
      if (da !== db) return db.localeCompare(da);
      return a.title.localeCompare(b.title);
    });
  }
  return copy.sort((a, b) => a.title.localeCompare(b.title));
}

export default function TeraLokamDirectWall3D() {
  const railRef = useRef<HTMLDivElement | null>(null);

  // Auth State (TeraLokam / Gmail / Yahoo)
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    name: string;
    email: string;
    provider: AuthProvider;
  } | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Quick Gmail / Yahoo Modal State
  const [socialModal, setSocialModal] = useState<AuthProvider | null>(null);
  const [socialName, setSocialName] = useState("");
  const [socialEmail, setSocialEmail] = useState("");
  const [socialError, setSocialError] = useState<string | null>(null);

  // Movie Catalog State
  const [movies, setMovies] = useState<MovieItem[]>([]);
  const [brokenIds, setBrokenIds] = useState<Record<number, boolean>>({});
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [language, setLanguage] = useState("te");
  const [sortOrder, setSortOrder] = useState<SortOrder>("last_to_first");

  // Directly show the main movie wall page on load
  const [viewMode, setViewMode] = useState<ViewMode>("gallery");
  const [focusIdx, setFocusIdx] = useState(0);

  // Enhanced cursor movement colors & 3D pose state
  const [cursorPos, setCursorPos] = useState({ x: 50, y: 35 });
  const [trailPos, setTrailPos] = useState({ x: 50, y: 35 });
  const [heroPose, setHeroPose] = useState({ rx: -3, ry: 8 });
  const [wallTilts, setWallTilts] = useState<Record<number, WallTilt>>({});

  // Floating Dock Popovers
  const [searchDrawerOpen, setSearchDrawerOpen] = useState(false);
  const [langDrawerOpen, setLangDrawerOpen] = useState(false);

  // Live typing preview before Enter
  const [liveMatches, setLiveMatches] = useState<MovieItem[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalResults, setTotalResults] = useState(0);
  const [worldReleasedTotal, setWorldReleasedTotal] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [issue, setIssue] = useState<IssueDetails | null>(null);

  // Modals / Pinned movie
  const [searchPopupQuery, setSearchPopupQuery] = useState<string | null>(null);
  const [selectedMoviePopup, setSelectedMoviePopup] =
    useState<MovieItem | null>(null);
  const [activeMovieCard, setActiveMovieCard] =
    useState<MovieItem | null>(null);

  // Load existing session on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SESSION_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.email) {
          setCurrentUser({
            name: parsed.name || "Member",
            email: parsed.email,
            provider: parsed.provider || "teralokam",
          });
        }
      }
    } catch {
      // ignore corrupted session
    } finally {
      setAuthReady(true);
    }
  }, []);

  // Smooth lagging secondary cursor color trail
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      setTrailPos((prev) => ({
        x: Number((prev.x + (cursorPos.x - prev.x) * 0.14).toFixed(2)),
        y: Number((prev.y + (cursorPos.y - prev.y) * 0.14).toFixed(2)),
      }));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cursorPos.x, cursorPos.y]);

  const buildIssue = useCallback(
    (
      rawReason: string,
      statusCode?: number,
      activeQuery?: string,
      activeLang?: string
    ): IssueDetails => {
      const scope = activeQuery
        ? `Search "${activeQuery}"`
        : `Language "${activeLang || "te"}"`;

      if (statusCode === 401) {
        return {
          summary: "TMDB API authentication failed (401)",
          reason:
            "TMDB rejected the API key. Verify TMDB_API_KEY in .env.local and restart npm run dev.",
          context: scope,
        };
      }
      if (statusCode === 429) {
        return {
          summary: "Rate limit exceeded (429)",
          reason:
            "Too many requests sent in a short window. Wait a few seconds and retry.",
          context: scope,
        };
      }
      if (statusCode && statusCode >= 500) {
        return {
          summary: `Upstream server error (${statusCode})`,
          reason:
            "The /api/discover route or TMDB encountered a temporary error.",
          context: scope,
        };
      }
      return {
        summary: "Unable to load movies",
        reason: `${rawReason} Verify your network connection and retry.`,
        context: scope,
      };
    },
    []
  );

  // Instant live preview inside search drawer
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setLiveMatches([]);
      setLiveLoading(false);
      return;
    }

    setLiveLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ query: trimmed, page: "1" });
        const res = await fetch(`/api/discover?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          setLiveMatches([]);
          return;
        }
        const data = await res.json();
        const items: MovieItem[] = data.movies ?? [];
        setLiveMatches(items.slice(0, 6));
      } catch {
        if (!controller.signal.aborted) setLiveMatches([]);
      } finally {
        if (!controller.signal.aborted) setLiveLoading(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const fetchPage = useCallback(
    async (
      targetPage: number,
      append: boolean,
      activeQuery: string,
      activeLang: string,
      withWorldTotal = false
    ) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setIssue(null);

      try {
        const params = new URLSearchParams({ page: String(targetPage) });
        if (withWorldTotal) params.set("worldTotal", "1");
        if (activeQuery) params.set("query", activeQuery);
        else params.set("language", activeLang);

        const res = await fetch(`/api/discover?${params.toString()}`, {
          cache: "no-store",
        });

        let data: {
          error?: string;
          movies?: MovieItem[];
          page?: number;
          totalPages?: number;
          totalResults?: number;
          worldReleasedTotal?: number;
        } | null = null;

        try {
          data = await res.json();
        } catch {
          setIssue(
            buildIssue(
              "Server returned non-JSON response.",
              res.status,
              activeQuery,
              activeLang
            )
          );
          return;
        }

        if (!res.ok || !data) {
          setIssue(
            buildIssue(
              data?.error || `HTTP ${res.status}`,
              res.status,
              activeQuery,
              activeLang
            )
          );
          return;
        }

        const incoming: MovieItem[] = data.movies ?? [];
        const nextPage = Math.min(Number(data.page) || targetPage, 500);
        const nextTotalPages = Math.min(Number(data.totalPages) || 1, 500);
        const nextTotalResults = Number(data.totalResults) || incoming.length;

        setPage(nextPage);
        setTotalPages(nextTotalPages);
        setTotalResults(nextTotalResults);
        if (typeof data.worldReleasedTotal === "number") {
          setWorldReleasedTotal(data.worldReleasedTotal);
        }

        if (incoming.length === 0) {
          setIssue({
            summary: activeQuery
              ? `No results for "${activeQuery}"`
              : "No movies found on this page",
            reason: "Matching entries do not exist for this filter.",
            context: `Page ${nextPage}`,
          });
        }

        setMovies((prev) => {
          const base = append ? prev : [];
          const seen = new Set(base.map((m) => m.id));
          const merged = [...base];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Network connection failed.";
        setIssue(buildIssue(message, undefined, activeQuery, activeLang));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [buildIssue]
  );

  useEffect(() => {
    setMovies([]);
    setPage(1);
    setFocusIdx(0);
    fetchPage(1, false, submittedQuery, language, false);
  }, [submittedQuery, language, fetchPage]);

  const visibleMovies = useMemo(() => {
    return sortMovies(movies, sortOrder);
  }, [movies, sortOrder]);

  const focusedMovie =
    visibleMovies[focusIdx % Math.max(visibleMovies.length, 1)] || null;

  // Auth Helpers
  function readUsers(): StoredUser[] {
    try {
      const raw = localStorage.getItem(USERS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveSession(user: {
    name: string;
    email: string;
    provider: AuthProvider;
  }) {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(user));
    setCurrentUser(user);
  }

  // TeraLokam Account (Email + Password)
  function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const email = authEmail.trim().toLowerCase();
    const password = authPassword.trim();
    const name = authName.trim();

    if (!email || !email.includes("@")) {
      setAuthError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setAuthError("Password must be at least 6 characters.");
      return;
    }

    const storedUsers = readUsers();

    if (authMode === "signup") {
      if (!name) {
        setAuthError("Please enter your full name.");
        return;
      }
      if (password !== authConfirmPassword.trim()) {
        setAuthError("Passwords do not match.");
        return;
      }
      if (storedUsers.some((u) => u.email === email)) {
        setAuthError(
          "An account with this email already exists. Please log in."
        );
        return;
      }

      const newUser: StoredUser = {
        name,
        email,
        password,
        provider: "teralokam",
      };
      localStorage.setItem(
        USERS_STORAGE_KEY,
        JSON.stringify([...storedUsers, newUser])
      );
      saveSession({ name, email, provider: "teralokam" });
      setAuthSuccess("TeraLokam account created!");
      return;
    }

    const match = storedUsers.find(
      (u) =>
        u.provider === "teralokam" &&
        u.email === email &&
        u.password === password
    );
    if (!match) {
      setAuthError(
        "Invalid TeraLokam email or password. If you are new, click Sign Up."
      );
      return;
    }

    saveSession({ name: match.name, email: match.email, provider: "teralokam" });
  }

  // Gmail / Yahoo Sign-In & Sign-Up
  function handleSocialSubmit(e: FormEvent) {
    e.preventDefault();
    if (!socialModal) return;
    setSocialError(null);

    const email = socialEmail.trim().toLowerCase();
    const name =
      socialName.trim() ||
      email.split("@")[0]?.replace(/[._-]/g, " ") ||
      "Member";

    if (socialModal === "gmail" && !email.endsWith("@gmail.com")) {
      setSocialError("Please enter a valid @gmail.com address.");
      return;
    }
    if (
      socialModal === "yahoo" &&
      !(email.endsWith("@yahoo.com") || email.endsWith("@ymail.com"))
    ) {
      setSocialError("Please enter a valid @yahoo.com or @ymail.com address.");
      return;
    }

    const storedUsers = readUsers();
    const existing = storedUsers.find((u) => u.email === email);

    if (!existing) {
      const newUser: StoredUser = {
        name,
        email,
        provider: socialModal,
      };
      localStorage.setItem(
        USERS_STORAGE_KEY,
        JSON.stringify([...storedUsers, newUser])
      );
    }

    saveSession({
      name: existing?.name || name,
      email,
      provider: existing?.provider || socialModal,
    });
    setSocialModal(null);
    setSocialEmail("");
    setSocialName("");
  }

  function handleLogout() {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    setCurrentUser(null);
    setAuthMode("login");
    setAuthPassword("");
    setAuthConfirmPassword("");
    setAuthError(null);
    setAuthSuccess(null);
  }

  async function handleLoadNextPage() {
    if (loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    setIssue(null);

    try {
      let currentPage = page;
      const existingIds = new Set(movies.map((m) => m.id));
      const collected: MovieItem[] = [];

      while (currentPage < totalPages && collected.length < 20) {
        currentPage += 1;
        const params = new URLSearchParams({ page: String(currentPage) });
        if (submittedQuery) params.set("query", submittedQuery);
        else params.set("language", language);

        const res = await fetch(`/api/discover?${params.toString()}`, {
          cache: "no-store",
        });

        let data: { error?: string; movies?: MovieItem[] } | null = null;
        try {
          data = await res.json();
        } catch {
          setIssue(
            buildIssue(
              "Invalid JSON while loading next page.",
              res.status,
              submittedQuery,
              language
            )
          );
          break;
        }

        if (!res.ok || !data) {
          setIssue(
            buildIssue(
              data?.error || `Next page failed (${res.status}).`,
              res.status,
              submittedQuery,
              language
            )
          );
          break;
        }

        const incoming: MovieItem[] = data.movies ?? [];
        for (const item of incoming) {
          if (!existingIds.has(item.id)) {
            existingIds.add(item.id);
            collected.push(item);
          }
        }
      }

      setPage(currentPage);
      if (collected.length > 0) {
        setMovies((prev) => [...prev, ...collected]);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error loading next page.";
      setIssue(buildIssue(message, undefined, submittedQuery, language));
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleLoadMoreBatch() {
    if (loadingMore || page >= totalPages) return;
    setLoadingMore(true);
    setIssue(null);
    try {
      const cap = Math.min(totalPages, page + 20);
      for (let p = page + 1; p <= cap; p++) {
        const params = new URLSearchParams({ page: String(p) });
        if (submittedQuery) params.set("query", submittedQuery);
        else params.set("language", language);
        const res = await fetch(`/api/discover?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) {
          setIssue(
            buildIssue(
              data?.error || `Stopped at page ${p}.`,
              res.status,
              submittedQuery,
              language
            )
          );
          break;
        }
        const incoming: MovieItem[] = data.movies ?? [];
        setPage(p);
        setMovies((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const next = [...prev];
          for (const item of incoming) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              next.push(item);
            }
          }
          return next;
        });
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Batch loading interrupted.";
      setIssue(buildIssue(message, undefined, submittedQuery, language));
    } finally {
      setLoadingMore(false);
    }
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setSearchDrawerOpen(false);
    setSearchPopupQuery(trimmed);
  }

  function confirmSearchPopup() {
    if (searchPopupQuery === null) return;
    setSubmittedQuery(searchPopupQuery);
    setSortOrder("first_to_last");
    setSearchPopupQuery(null);
  }

  function handleLanguageChange(code: string) {
    setQuery("");
    setSubmittedQuery("");
    setLanguage(code);
    setSortOrder("last_to_first");
    setLangDrawerOpen(false);
  }

  function handleCanvasMouseMove(e: MouseEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    const py = Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1);
    setCursorPos({
      x: Number((px * 100).toFixed(1)),
      y: Number((py * 100).toFixed(1)),
    });
    setHeroPose({
      rx: Number((-(py - 0.5) * 15).toFixed(2)),
      ry: Number(((px - 0.5) * 18).toFixed(2)),
    });
  }

  function handleWallCardMove(e: MouseEvent<HTMLButtonElement>, id: number) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    setWallTilts((prev) => ({
      ...prev,
      [id]: {
        rx: Number((-(py - 0.5) * 16).toFixed(2)),
        ry: Number(((px - 0.5) * 16).toFixed(2)),
        gx: Number((px * 100).toFixed(0)),
        gy: Number((py * 100).toFixed(0)),
      },
    }));
  }

  function handleWallCardLeave(id: number) {
    setWallTilts((prev) => ({ ...prev, [id]: ZERO_TILT }));
  }

  const activeLangLabel =
    LANGUAGES.find((l) => l.code === language)?.label || "Telugu";

  const backdropMovies = visibleMovies.filter((m) => Boolean(m.posterUrl));

  if (!authReady) {
    return <div className="min-h-screen w-full bg-[#060813]" />;
  }

  // LOGIN / SIGNUP SCREEN (TERALOKAM + GMAIL + YAHOO)
  if (!currentUser) {
    return (
      <div
        onMouseMove={handleCanvasMouseMove}
        className="relative min-h-screen w-full bg-[#060813] text-slate-100 overflow-hidden flex items-center justify-center p-4"
      >
        <style>{`
          @keyframes authDrift {
            0% { transform: translate3d(0, 0, 0); }
            50% { transform: translate3d(0, -18px, 0); }
            100% { transform: translate3d(0, 0, 0); }
          }
          .auth-drift {
            animation: authDrift 18s ease-in-out infinite;
          }
        `}</style>

        {/* Subtle Scrolling Movie Poster Backdrop */}
        {backdropMovies.length > 0 && (
          <div className="pointer-events-none fixed inset-0 z-0 opacity-20 overflow-hidden">
            <div className="auth-drift grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-3 p-3 scale-105">
              {backdropMovies.slice(0, 18).map((m) => (
                <img
                  key={m.id}
                  src={m.posterUrl!}
                  alt=""
                  className="w-full aspect-[2/3] object-cover rounded-xl"
                />
              ))}
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-[#060813] via-[#060813]/70 to-[#060813]/80" />
          </div>
        )}

        {/* Enhanced Moving Cursor Colors */}
        <div
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background: `
              radial-gradient(560px circle at ${cursorPos.x}% ${cursorPos.y}%, rgba(251, 191, 36, 0.24), rgba(56, 189, 248, 0.16) 38%, transparent 72%),
              radial-gradient(760px circle at ${trailPos.x}% ${trailPos.y}%, rgba(192, 132, 252, 0.18), rgba(45, 212, 191, 0.12) 45%, transparent 78%)
            `,
          }}
        />

        {/* Auth Glass Card */}
        <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/15 bg-[#0c1021]/85 backdrop-blur-2xl p-6 sm:p-8 shadow-[0_28px_80px_rgba(0,0,0,0.85)]">
          <div className="text-center mb-6">
            <h1 className="text-3xl font-black tracking-tight bg-gradient-to-r from-amber-300 via-fuchsia-200 to-cyan-300 bg-clip-text text-transparent">
              TERALOKAM
            </h1>
            <p className="text-xs font-semibold tracking-[0.2em] uppercase text-amber-300/80 mt-1">
              తెరలోకం · Cinema Vault
            </p>
          </div>

          {/* Login / Sign Up Switcher */}
          <div className="grid grid-cols-2 rounded-full bg-white/5 border border-white/10 p-1 mb-6">
            <button
              type="button"
              onClick={() => {
                setAuthMode("login");
                setAuthError(null);
                setAuthSuccess(null);
              }}
              className={`py-2 rounded-full text-xs font-bold transition ${
                authMode === "login"
                  ? "bg-amber-400 text-slate-950 shadow-lg"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("signup");
                setAuthError(null);
                setAuthSuccess(null);
              }}
              className={`py-2 rounded-full text-xs font-bold transition ${
                authMode === "signup"
                  ? "bg-amber-400 text-slate-950 shadow-lg"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === "signup" && (
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-xl bg-white/6 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300 transition"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                TeraLokam Email
              </label>
              <input
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-white/6 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300 transition"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="text-[11px] text-cyan-300 hover:text-cyan-200 font-semibold"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                type={showPassword ? "text" : "password"}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-xl bg-white/6 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300 transition"
              />
            </div>

            {authMode === "signup" && (
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                  Confirm Password
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  value={authConfirmPassword}
                  onChange={(e) => setAuthConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl bg-white/6 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300 transition"
                />
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200">
                {authError}
              </div>
            )}

            {authSuccess && (
              <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-200">
                {authSuccess}
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 hover:brightness-110 text-slate-950 text-sm font-black shadow-lg shadow-amber-950/50 transition"
            >
              {authMode === "login"
                ? "Enter TeraLokam"
                : "Create TeraLokam Account"}
            </button>
          </form>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3 text-[10px] font-mono uppercase tracking-[0.2em] text-slate-500">
            <span className="h-px flex-1 bg-white/10" />
            <span>Or continue with</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          {/* Gmail & Yahoo Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSocialModal("gmail");
                setSocialEmail("");
                setSocialName("");
                setSocialError(null);
              }}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/15 bg-white/6 hover:bg-white/12 hover:border-amber-300/50 text-xs font-bold text-white transition"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] font-black text-red-600">
                G
              </span>
              Gmail
            </button>

            <button
              type="button"
              onClick={() => {
                setSocialModal("yahoo");
                setSocialEmail("");
                setSocialName("");
                setSocialError(null);
              }}
              className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/15 bg-white/6 hover:bg-purple-500/20 hover:border-purple-400/50 text-xs font-bold text-white transition"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-[11px] font-black text-white">
                Y!
              </span>
              Yahoo
            </button>
          </div>

          <p className="mt-5 text-center text-xs text-slate-400">
            {authMode === "login" ? (
              <>
                New to TeraLokam?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setAuthError(null);
                  }}
                  className="text-amber-300 hover:underline font-semibold"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthError(null);
                  }}
                  className="text-amber-300 hover:underline font-semibold"
                >
                  Log in
                </button>
              </>
            )}
          </p>
        </div>

        {/* Gmail / Yahoo Quick Sign-In Modal */}
        {socialModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
            <div className="w-full max-w-sm rounded-3xl border border-white/20 bg-[#0c1021]/95 p-6 shadow-2xl">
              <div className="flex items-center gap-2.5 mb-3">
                <span
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-black ${
                    socialModal === "gmail"
                      ? "bg-white text-red-600"
                      : "bg-purple-600 text-white"
                  }`}
                >
                  {socialModal === "gmail" ? "G" : "Y!"}
                </span>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-300">
                    {socialModal === "gmail" ? "Google / Gmail" : "Yahoo Mail"}
                  </div>
                  <h2 className="text-base font-bold text-white">
                    Continue with {socialModal === "gmail" ? "Gmail" : "Yahoo"}
                  </h2>
                </div>
              </div>

              <form onSubmit={handleSocialSubmit} className="space-y-3 mt-4">
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1">
                    Display Name (optional)
                  </label>
                  <input
                    type="text"
                    value={socialName}
                    onChange={(e) => setSocialName(e.target.value)}
                    placeholder="Your name"
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1">
                    {socialModal === "gmail" ? "Gmail Address" : "Yahoo Email"}
                  </label>
                  <input
                    type="email"
                    autoFocus
                    value={socialEmail}
                    onChange={(e) => setSocialEmail(e.target.value)}
                    placeholder={
                      socialModal === "gmail"
                        ? "name@gmail.com"
                        : "name@yahoo.com"
                    }
                    className="w-full rounded-xl bg-white/6 border border-white/15 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300"
                  />
                </div>

                {socialError && (
                  <div className="rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {socialError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSocialModal(null)}
                    className="px-4 py-2 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-xs font-bold text-slate-950 transition"
                  >
                    Continue
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // MAIN APP (DIRECTLY SHOWS MOVIE WALL WITH ENHANCED CURSOR COLORS)
  return (
    <div
      onMouseMove={handleCanvasMouseMove}
      className="relative min-h-screen w-full bg-[#060813] text-slate-100 overflow-x-hidden selection:bg-amber-400 selection:text-slate-950"
    >
      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .cd-sharp { image-rendering: -webkit-optimize-contrast; }
      `}</style>

      {/* MULTI-LAYER ENHANCED CURSOR COLORS MOVING WITH POINTER */}
      <div
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-300"
        style={{
          background: `
            radial-gradient(560px circle at ${cursorPos.x}% ${cursorPos.y}%, rgba(251, 191, 36, 0.22), rgba(56, 189, 248, 0.14) 38%, transparent 72%),
            radial-gradient(760px circle at ${trailPos.x}% ${trailPos.y}%, rgba(192, 132, 252, 0.16), rgba(45, 212, 191, 0.1) 45%, transparent 78%)
          `,
        }}
      />

      {/* Subtle Floating Top-Left Brand + Top-Right Status & Logout */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-6 sm:px-10 pt-6">
        <div className="flex items-baseline gap-3">
          <span className="text-xl sm:text-2xl font-black tracking-tight bg-gradient-to-r from-amber-300 via-fuchsia-200 to-cyan-300 bg-clip-text text-transparent">
            TERALOKAM
          </span>
          <span className="text-xs font-semibold text-amber-300/90 tracking-widest uppercase">
            తెరలోకం · {submittedQuery ? `"${submittedQuery}"` : activeLangLabel}
          </span>
        </div>

        <div className="flex items-center gap-3 sm:gap-4 text-[11px] font-mono text-slate-300/85 tabular-nums">
          <span className="hidden md:inline">
            WORLD{" "}
            <strong className="text-amber-300">
              {worldReleasedTotal.toLocaleString()}
            </strong>
          </span>
          <span className="hidden md:inline text-cyan-400/60">•</span>
          <span className="hidden sm:inline">
            {visibleMovies.length} / {totalResults.toLocaleString()}
          </span>
          <span className="hidden sm:inline text-fuchsia-400/60">•</span>
          <span className="text-cyan-200 font-semibold">
            {currentUser.name}{" "}
            <span className="text-[10px] uppercase text-amber-300/85">
              ({currentUser.provider})
            </span>
          </span>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-1 rounded-full border border-white/15 bg-white/5 hover:bg-rose-500/20 hover:border-rose-400/40 text-xs font-sans font-semibold text-slate-200 transition"
          >
            Log Out
          </button>
        </div>
      </div>

      {/* Pinned Movie Pill (Top Center when active) */}
      {activeMovieCard && (
        <div className="relative z-20 flex justify-center px-4 mt-4">
          <div className="inline-flex items-center gap-3 rounded-full bg-indigo-950/80 backdrop-blur-xl border border-amber-400/45 px-4 py-1.5 text-xs shadow-2xl">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            <span className="font-bold text-white">
              {activeMovieCard.title}
            </span>
            <span className="text-slate-300">
              {activeMovieCard.releaseDate || "TBA"}
            </span>
            <span className="font-bold text-amber-300">
              {formatRating(activeMovieCard.rating)}
            </span>
            <button
              type="button"
              onClick={() => setActiveMovieCard(null)}
              className="ml-1 text-slate-400 hover:text-white"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Search Confirmation Modal */}
      {searchPopupQuery !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-3xl border border-amber-400/35 bg-[#0c1021]/95 p-6 shadow-2xl">
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-300">
              Confirm Search
            </div>
            <h2 className="mt-2 text-2xl font-bold text-white">
              Search &ldquo;{searchPopupQuery}&rdquo;?
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Results will be sorted chronologically from earliest release to
              latest.
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSearchPopupQuery(null)}
                className="px-4 py-2 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSearchPopup}
                className="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-xs font-bold text-slate-950 transition"
              >
                Show Results
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Movie Detail Modal */}
      {selectedMoviePopup && (
        <MovieDetailModal
          movie={selectedMoviePopup}
          userName={currentUser.name}
          onClose={() => setSelectedMoviePopup(null)}
          onPin={(m) => setActiveMovieCard(m)}
        />
      )}

      {/* Error Banner */}
      {issue && (
        <div className="relative z-20 max-w-2xl mx-auto mt-8 px-4">
          <div className="rounded-2xl border border-amber-400/40 bg-indigo-950/75 backdrop-blur-xl p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-amber-300">
                {issue.summary}
              </div>
              <p className="text-xs text-slate-300 mt-0.5">{issue.reason}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                fetchPage(page, false, submittedQuery, language, false)
              }
              className="px-4 py-2 rounded-full bg-amber-400 text-slate-950 text-xs font-bold shrink-0"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* DEFAULT MAIN PAGE: FULL MOVIE POSTER WALL WITH ENHANCED CURSOR COLORS & 3D TILT */}
      {viewMode === "gallery" ? (
        <section
          style={{ perspective: "1300px" }}
          className="relative z-10 px-6 sm:px-10 pt-7 pb-32"
        >
          {loading && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {Array.from({ length: 12 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[2/3] rounded-2xl bg-indigo-950/50 animate-pulse"
                />
              ))}
            </div>
          )}

          {!loading && !issue && visibleMovies.length === 0 && (
            <p className="text-sm text-slate-400">No movies found.</p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {visibleMovies.map((movie) => {
              const t = wallTilts[movie.id] || ZERO_TILT;
              const isTilted = t.rx !== 0 || t.ry !== 0;
              return (
                <button
                  key={movie.id}
                  type="button"
                  onMouseMove={(e) => handleWallCardMove(e, movie.id)}
                  onMouseLeave={() => handleWallCardLeave(movie.id)}
                  onClick={() => setSelectedMoviePopup(movie)}
                  style={{
                    transform: `rotateX(${t.rx}deg) rotateY(${t.ry}deg) translateZ(${
                      isTilted ? 20 : 0
                    }px)`,
                    transformStyle: "preserve-3d",
                    transition: "transform 0.14s ease-out",
                  }}
                  className="group relative aspect-[2/3] rounded-2xl overflow-hidden bg-indigo-950/40 border border-white/10 hover:border-amber-300/70 shadow-xl"
                >
                  {movie.posterUrl && !brokenIds[movie.id] ? (
                    <img
                      src={toHighResPoster(movie.posterUrl) || movie.posterUrl}
                      alt={movie.title}
                      onError={() =>
                        setBrokenIds((prev) => ({ ...prev, [movie.id]: true }))
                      }
                      className="cd-sharp w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-indigo-950 via-[#0c1021] to-amber-950/40">
                      <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-300/80 mb-2">
                        {movie.language?.toUpperCase() || "MOVIE"}
                      </span>
                      <span className="text-sm font-black text-white leading-snug line-clamp-3">
                        {movie.title}
                      </span>
                      <span className="mt-3 text-[11px] font-mono text-cyan-200/85">
                        {movie.releaseDate?.slice(0, 4) || "TBA"} ·{" "}
                        {formatRating(movie.rating)}
                      </span>
                    </div>
                  )}
                  {/* Moving Cursor Gold + Cyan + Fuchsia Sheen */}
                  <div
                    className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                    style={{
                      background: `radial-gradient(circle at ${t.gx}% ${t.gy}%, rgba(251, 191, 36, 0.34), rgba(56, 189, 248, 0.22) 40%, rgba(192, 132, 252, 0.16) 62%, transparent 78%)`,
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#060813] via-[#060813]/25 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-3 text-left">
                    <div className="text-xs font-bold text-white line-clamp-2">
                      {movie.title}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-amber-300">
                      <span>{movie.releaseDate?.slice(0, 4) || "TBA"}</span>
                      <span>{formatRating(movie.rating)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {!loading && page < totalPages && (
            <div className="mt-10 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleLoadNextPage}
                disabled={loadingMore}
                className="px-5 py-2.5 rounded-full bg-indigo-950/75 hover:bg-indigo-900 backdrop-blur-md border border-cyan-300/35 text-xs font-bold text-cyan-200 transition"
              >
                {loadingMore
                  ? "Loading…"
                  : `Load Next Page (${page + 1}/${totalPages})`}
              </button>
              <button
                type="button"
                onClick={handleLoadMoreBatch}
                disabled={loadingMore}
                className="px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-xs font-bold text-slate-950 transition"
              >
                {loadingMore ? "Loading…" : "Load More Pages"}
              </button>
            </div>
          )}
        </section>
      ) : (
        /* OPTIONAL STAGE MODE (WHEN SWITCHED IN DOCK) */
        <section
          style={{ perspective: "1400px" }}
          className="relative z-10 min-h-[calc(100vh-140px)] flex flex-col justify-end pb-28 pt-8 px-6 sm:px-10"
        >
          {focusedMovie && (
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 mb-10">
              <div className="max-w-3xl space-y-4">
                <div className="flex items-center gap-3 text-xs font-mono text-cyan-200/90">
                  <span className="rounded-full bg-amber-400/20 border border-amber-300/40 px-3 py-1 font-bold text-amber-300">
                    {formatRating(focusedMovie.rating)}
                  </span>
                  <span>{focusedMovie.releaseDate || "TBA"}</span>
                  {focusedMovie.language && (
                    <span className="text-cyan-300">
                      {focusedMovie.language.toUpperCase()}
                    </span>
                  )}
                </div>

                <h1 className="text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight text-white leading-[0.98] drop-shadow-2xl">
                  {focusedMovie.title}
                </h1>

                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedMoviePopup(focusedMovie)}
                    className="px-6 py-2.5 rounded-full bg-gradient-to-r from-amber-300 to-amber-400 text-slate-950 text-xs sm:text-sm font-extrabold hover:scale-105 transition shadow-lg shadow-amber-950/50"
                  >
                    Open Details
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("gallery")}
                    className="px-5 py-2.5 rounded-full bg-cyan-400/12 backdrop-blur-md border border-cyan-300/30 text-cyan-100 text-xs sm:text-sm font-semibold hover:bg-cyan-400/20 transition"
                  >
                    Back to Wall ({visibleMovies.length})
                  </button>
                </div>
              </div>

              {focusedMovie.posterUrl && !brokenIds[focusedMovie.id] && (
                <div
                  onClick={() => setSelectedMoviePopup(focusedMovie)}
                  style={{
                    transform: `rotateX(${heroPose.rx}deg) rotateY(${heroPose.ry}deg) translateZ(24px)`,
                    transformStyle: "preserve-3d",
                    transition: "transform 0.16s ease-out",
                  }}
                  className="hidden md:block w-44 lg:w-52 shrink-0 rounded-2xl overflow-hidden border-2 border-amber-300/45 shadow-[0_28px_65px_rgba(0,0,0,0.85)] cursor-pointer"
                >
                  <img
                    src={
                      toHighResPoster(focusedMovie.posterUrl) ||
                      focusedMovie.posterUrl
                    }
                    alt={focusedMovie.title}
                    className="cd-sharp w-full aspect-[2/3] object-cover"
                  />
                </div>
              )}
            </div>
          )}

          <div
            ref={railRef}
            style={{ perspective: "1200px" }}
            className="no-scrollbar flex items-center gap-4 sm:gap-5 overflow-x-auto py-4 px-1"
          >
            {visibleMovies.map((movie, idx) => {
              const isActive =
                idx === focusIdx % Math.max(visibleMovies.length, 1);
              return (
                <button
                  key={movie.id}
                  type="button"
                  onClick={() => {
                    if (isActive) setSelectedMoviePopup(movie);
                    else setFocusIdx(idx);
                  }}
                  style={{
                    transform: isActive
                      ? "scale(1.08) translateZ(36px)"
                      : "scale(0.94) rotateY(-8deg)",
                    transformStyle: "preserve-3d",
                  }}
                  className={`group relative w-36 sm:w-44 aspect-[2/3] shrink-0 rounded-2xl overflow-hidden transition-all duration-300 ${
                    isActive
                      ? "ring-2 ring-amber-300 shadow-[0_24px_50px_rgba(0,0,0,0.85)] opacity-100"
                      : "opacity-65 hover:opacity-95 hover:ring-1 hover:ring-cyan-300/50"
                  }`}
                >
                  {movie.posterUrl && !brokenIds[movie.id] ? (
                    <img
                      src={toHighResPoster(movie.posterUrl) || movie.posterUrl}
                      alt={movie.title}
                      onError={() =>
                        setBrokenIds((prev) => ({ ...prev, [movie.id]: true }))
                      }
                      className="cd-sharp w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center bg-gradient-to-br from-indigo-950 via-[#0c1021] to-amber-950/40">
                      <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-amber-300/80 mb-1">
                        {movie.language?.toUpperCase() || "MOVIE"}
                      </span>
                      <span className="text-xs font-black text-white line-clamp-3">
                        {movie.title}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* FLOATING SPATIAL BOTTOM DOCK */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex flex-col items-center gap-2.5 w-[94vw] max-w-xl pointer-events-none">
        {langDrawerOpen && (
          <div className="pointer-events-auto rounded-2xl border border-amber-300/35 bg-[#0c1021]/92 backdrop-blur-2xl p-2 flex flex-wrap justify-center gap-1.5 shadow-2xl">
            {LANGUAGES.map((lang) => {
              const active = !submittedQuery && language === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleLanguageChange(lang.code)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                    active
                      ? "bg-amber-400 text-slate-950 font-bold"
                      : "bg-white/5 text-slate-200 hover:bg-cyan-400/15 hover:text-cyan-200"
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
        )}

        {searchDrawerOpen && (
          <div className="pointer-events-auto w-full rounded-3xl border border-cyan-300/35 bg-[#0c1021]/95 backdrop-blur-2xl p-3.5 shadow-2xl space-y-2.5">
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type any movie title..."
                className="flex-1 bg-white/8 border border-white/15 rounded-full px-4 py-2 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                className="px-5 py-2 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold"
              >
                Search
              </button>
            </form>

            {query.trim().length > 0 && (
              <div className="max-h-60 overflow-y-auto space-y-1 pt-1 border-t border-white/10">
                {liveLoading && (
                  <p className="text-xs text-slate-400 px-2 py-2">
                    Searching &ldquo;{query.trim()}&rdquo;...
                  </p>
                )}
                {!liveLoading && liveMatches.length === 0 && (
                  <p className="text-xs text-slate-400 px-2 py-2">
                    No instant preview. Press Enter for full search.
                  </p>
                )}
                {liveMatches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSearchDrawerOpen(false);
                      setSelectedMoviePopup(m);
                    }}
                    className="w-full flex items-center gap-3 p-1.5 rounded-xl hover:bg-white/10 text-left transition"
                  >
                    {m.posterUrl && !brokenIds[m.id] ? (
                      <img
                        src={m.posterUrl}
                        alt={m.title}
                        onError={() =>
                          setBrokenIds((prev) => ({ ...prev, [m.id]: true }))
                        }
                        className="cd-sharp w-9 h-12 object-cover rounded-lg shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-12 rounded-lg shrink-0 bg-indigo-950 flex items-center justify-center text-[9px] font-mono text-amber-300">
                        {m.language?.toUpperCase() || "MV"}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">
                        {m.title}
                      </div>
                      <div className="text-[11px] font-mono text-amber-300/90">
                        {m.releaseDate || "TBA"} · {formatRating(m.rating)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <nav className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-cyan-300/25 bg-[#0c1021]/85 backdrop-blur-2xl p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.75)]">
          <button
            type="button"
            onClick={() => {
              setSearchDrawerOpen((v) => !v);
              setLangDrawerOpen(false);
            }}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold transition ${
              searchDrawerOpen
                ? "bg-amber-400 text-slate-950 font-bold"
                : "text-slate-100 hover:bg-white/10"
            }`}
          >
            Search
          </button>

          <button
            type="button"
            onClick={() => {
              setLangDrawerOpen((v) => !v);
              setSearchDrawerOpen(false);
            }}
            className={`px-3.5 py-2 rounded-full text-xs font-semibold transition ${
              langDrawerOpen
                ? "bg-amber-400 text-slate-950 font-bold"
                : "text-slate-100 hover:bg-white/10"
            }`}
          >
            {activeLangLabel}
          </button>

          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
            className="bg-transparent text-xs font-semibold text-cyan-200 px-2.5 py-2 rounded-full hover:bg-white/10 focus:outline-none cursor-pointer"
          >
            <option value="last_to_first" className="bg-[#0c1021]">
              Newest
            </option>
            <option value="first_to_last" className="bg-[#0c1021]">
              Oldest
            </option>
            <option value="a_to_z" className="bg-[#0c1021]">
              A–Z
            </option>
          </select>

          <div className="h-5 w-px bg-white/15 mx-1" />

          <button
            type="button"
            onClick={() => setViewMode("gallery")}
            className={`px-3.5 py-2 rounded-full text-xs font-bold transition ${
              viewMode === "gallery"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Wall
          </button>
          <button
            type="button"
            onClick={() => setViewMode("showcase")}
            className={`px-3.5 py-2 rounded-full text-xs font-bold transition ${
              viewMode === "showcase"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-300 hover:text-white"
            }`}
          >
            Stage
          </button>
        </nav>
      </div>
    </div>
  );
}