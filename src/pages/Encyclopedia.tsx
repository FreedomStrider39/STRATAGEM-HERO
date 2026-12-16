"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { STRATAGEMS, Direction, Stratagem, StratagemCategory } from "@/data/stratagems";
import StratagemIcon from "@/components/StratagemIcon";
import { ArrowLeft, Book, Brain, Search, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

const CATEGORY_ORDER: StratagemCategory[] = [
  "Orbital",
  "Eagle",
  "Support",
  "Backpack",
  "Vehicle",
  "Sentry",
  "Emplacement",
  "Mission",
];

type Accent = "offensive" | "supply" | "defensive" | "mission";

const ACCENT: Record<StratagemCategory, Accent> = {
  Orbital: "offensive",
  Eagle: "offensive",
  Support: "supply",
  Backpack: "supply",
  Vehicle: "supply",
  Sentry: "defensive",
  Emplacement: "defensive",
  Mission: "mission",
};

const ACCENT_STYLE: Record<
  Accent,
  { text: string; border: string; dot: string; bar: string }
> = {
  offensive: {
    text: "text-red-400",
    border: "group-hover:border-red-500/60",
    dot: "bg-red-500",
    bar: "bg-red-500/70",
  },
  supply: {
    text: "text-sky-400",
    border: "group-hover:border-sky-500/60",
    dot: "bg-sky-500",
    bar: "bg-sky-500/70",
  },
  defensive: {
    text: "text-emerald-400",
    border: "group-hover:border-emerald-500/60",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500/70",
  },
  mission: {
    text: "text-yellow-400",
    border: "group-hover:border-yellow-400/60",
    dot: "bg-yellow-400",
    bar: "bg-yellow-400/70",
  },
};

/** Lowercase and strip spaces/punctuation so "E-711" matches "e711". */
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Accept arrow glyphs and arrow words in the search box. */
const arrowize = (value: string) =>
  value
    .replace(/[↑⬆]/g, "u")
    .replace(/[↓⬇]/g, "d")
    .replace(/[←⬅]/g, "l")
    .replace(/[→➡]/g, "r")
    .toLowerCase();

const Arrow = ({ dir, size = "md" }: { dir: Direction; size?: "md" | "lg" }) => {
  const rotation = { U: "rotate-0", D: "rotate-180", L: "-rotate-90", R: "rotate-90" };
  return (
    <div
      className={cn(
        "shrink-0 text-yellow-400 drop-shadow-[0_0_6px_rgba(250,204,21,0.55)]",
        size === "lg" ? "w-6 h-6 md:w-7 md:h-7" : "w-5 h-5",
        rotation[dir]
      )}
    >
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2L3 11H8V22H16V11H21L12 2Z" />
      </svg>
    </div>
  );
};

const Highlight = ({ text, query }: { text: string; query: string }) => {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="text-yellow-400 underline decoration-yellow-400/40 underline-offset-2">
        {text.slice(idx, idx + q.length)}
      </span>
      {text.slice(idx + q.length)}
    </>
  );
};

const Encyclopedia = () => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>("All");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape") {
        setSearch("");
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tokens = useMemo(
    () => arrowize(search).split(/\s+/).map(normalize).filter(Boolean),
    [search]
  );

  /** Does this stratagem match the text query (name and/or arrow code)? */
  const matchesSearch = (strat: Stratagem) => {
    if (tokens.length === 0) return true;
    const name = normalize(strat.name);
    const code = strat.sequence.join("").toLowerCase();
    return tokens.every((token) => {
      if (/^[udlr]{2,}$/.test(token)) return code.includes(token);
      return name.includes(token);
    });
  };

  // Matches ignoring the category filter, so chips can show live counts.
  const searchMatches = useMemo(() => STRATAGEMS.filter(matchesSearch), [tokens]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of searchMatches) map.set(s.category, (map.get(s.category) ?? 0) + 1);
    return map;
  }, [searchMatches]);

  const groups = useMemo(() => {
    const visible = searchMatches
      .filter((s) => filter === "All" || s.category === filter)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));

    const byCategory = new Map<StratagemCategory, Stratagem[]>();
    for (const s of visible) {
      const bucket = byCategory.get(s.category) ?? [];
      bucket.push(s);
      byCategory.set(s.category, bucket);
    }
    return CATEGORY_ORDER.filter((c) => byCategory.has(c)).map((c) => ({
      category: c,
      items: byCategory.get(c)!,
    }));
  }, [searchMatches, filter]);

  const shown = groups.reduce((n, g) => n + g.items.length, 0);
  const isSearching = tokens.length > 0;

  return (
    <div className="h-screen bg-[#0a0c0c] text-white crt-screen flex flex-col overflow-hidden">
      {/* Header */}
      <header className="shrink-0 bg-[#0a0c0c]/95 backdrop-blur-md border-b-2 border-yellow-400 z-50">
        <div className="max-w-7xl mx-auto flex flex-col gap-3 p-4 md:px-6 md:py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Book className="w-6 h-6 md:w-8 md:h-8 text-yellow-400 shrink-0" />
              <h1 className="text-lg md:text-3xl font-black italic tracking-tighter uppercase text-glow-yellow truncate">
                Stratagem Intel
              </h1>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/training"
                className="flex items-center gap-1.5 border border-purple-400/40 text-purple-300 px-3 py-2 font-black tracking-widest text-[10px] md:text-xs uppercase hover:bg-purple-500/15 transition-all"
              >
                <Brain size={14} /> Train
              </Link>
              <Link
                to="/game"
                className="flex items-center gap-2 bg-yellow-400 text-black px-3 py-2 font-black tracking-widest text-[10px] md:text-xs uppercase hover:bg-yellow-500 transition-all shadow-[0_0_15px_rgba(250,204,21,0.3)]"
              >
                <ArrowLeft size={14} /> Back
              </Link>
            </div>
          </div>

          {/* Search - full width so the query is never squeezed by the filters */}
          <div className="relative w-full" role="search">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-white/25 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              placeholder="Search name or code…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search stratagems by name or code"
              className="w-full bg-white/5 border border-white/10 pl-10 pr-12 py-2.5 font-bold tracking-[0.12em] focus:outline-none focus:border-yellow-400 focus:bg-white/[0.07] transition-all text-sm placeholder:text-white/25 placeholder:tracking-normal placeholder:normal-case"
            />
            {search ? (
              <button
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            ) : (
              <kbd className="absolute right-3 top-1/2 -translate-y-1/2 hidden md:flex items-center justify-center w-6 h-6 border border-white/15 text-white/30 text-[10px] font-black">
                /
              </kbd>
            )}
          </div>

          {/* Category filters - scroll horizontally on phones, wrap on desktop */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap md:overflow-visible pb-1 md:pb-0">
            <button
              onClick={() => setFilter("All")}
              aria-pressed={filter === "All"}
              className={cn(
                "px-3 py-1.5 text-[10px] font-black tracking-widest uppercase border transition-all whitespace-nowrap shrink-0",
                filter === "All"
                  ? "bg-yellow-400 text-black border-yellow-400"
                  : "bg-white/5 text-white/40 border-white/10 hover:border-white/30 hover:text-white/70"
              )}
            >
              All <span className="opacity-50">{searchMatches.length}</span>
            </button>
            {CATEGORY_ORDER.map((cat) => {
              const count = counts.get(cat) ?? 0;
              const active = filter === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setFilter(active ? "All" : cat)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-black tracking-widest uppercase border transition-all whitespace-nowrap shrink-0",
                    active
                      ? "bg-yellow-400 text-black border-yellow-400"
                      : count === 0
                        ? "bg-white/[0.02] text-white/15 border-white/5"
                        : "bg-white/5 text-white/40 border-white/10 hover:border-white/30 hover:text-white/70"
                  )}
                >
                  <span
                    className={cn(
                      "w-1.5 h-1.5",
                      active ? "bg-black/50" : count === 0 ? "bg-white/10" : ACCENT_STYLE[ACCENT[cat]].dot
                    )}
                  />
                  {cat} <span className="opacity-50">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Content - This is the scrollable area */}
      <main className="flex-1 overflow-y-auto p-4 md:px-6 md:py-6 no-scrollbar">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-baseline justify-between gap-4 mb-4">
            <p className="text-[10px] md:text-xs font-black tracking-[0.2em] uppercase text-white/30">
              {isSearching
                ? `${shown} ${shown === 1 ? "result" : "results"} for “${search.trim()}”`
                : filter === "All"
                  ? "All stratagems"
                  : `${filter} stratagems`}
            </p>
            {(isSearching || filter !== "All") && (
              <button
                onClick={() => {
                  setSearch("");
                  setFilter("All");
                }}
                className="text-[10px] font-black tracking-widest uppercase text-white/25 hover:text-yellow-400 transition-colors"
              >
                Reset
              </button>
            )}
          </div>

          <div className="flex flex-col gap-6">
            {groups.map(({ category, items }) => {
              const accent = ACCENT_STYLE[ACCENT[category]];
              return (
                <section key={category}>
                  <div className="sticky top-0 z-10 flex items-center gap-3 py-2 mb-2 bg-[#0a0c0c]/95 backdrop-blur-sm border-b border-white/10">
                    <span className={cn("w-2 h-2", accent.dot)} />
                    <h2
                      className={cn(
                        "text-xs md:text-sm font-black italic tracking-[0.25em] uppercase",
                        accent.text
                      )}
                    >
                      {category}
                    </h2>
                    <span className="text-[10px] font-black text-white/25">{items.length}</span>
                    <span className="flex-1 h-px bg-white/5" />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
                    <AnimatePresence mode="popLayout">
                      {items.map((strat) => (
                        <motion.div
                          layout
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.96 }}
                          key={strat.name}
                          title={`${strat.name} — ${strat.sequence.join(" ")}`}
                          className={cn(
                            "relative bg-white/[0.04] border border-white/10 p-3 md:p-4 pl-4 md:pl-5 flex flex-col gap-3 group hover:bg-white/[0.07] hover:border-white/25 transition-all overflow-hidden"
                          )}
                        >
                          <span
                            className={cn(
                              "absolute left-0 top-0 bottom-0 w-[3px] opacity-60 group-hover:opacity-100 transition-opacity",
                              accent.bar
                            )}
                            aria-hidden="true"
                          />
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={cn(
                                "w-12 h-12 md:w-14 md:h-14 border border-white/10 p-1 bg-black/40 shrink-0 transition-colors",
                                accent.border
                              )}
                            >
                              <StratagemIcon url={strat.iconUrl} category={strat.category} />
                            </div>
                            <h3 className="text-xs md:text-sm font-black tracking-wider uppercase text-white/85 group-hover:text-white transition-colors leading-snug pt-0.5">
                              <Highlight text={strat.name} query={search.trim()} />
                            </h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 bg-black/50 border border-white/[0.08] px-2.5 py-2">
                            {strat.sequence.map((dir, i) => (
                              <Arrow key={i} dir={dir} size="lg" />
                            ))}
                          </div>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                </section>
              );
            })}
          </div>

          {shown === 0 && (
            <div className="flex flex-col items-center justify-center py-20 text-white/20">
              <Search size={48} className="mb-4 opacity-20" />
              <p className="text-xl font-black italic tracking-widest uppercase">No Intel Found</p>
              <p className="mt-2 text-[10px] font-bold tracking-[0.2em] uppercase text-white/20">
                Try a name like “melta” or a code like “rdurd”
              </p>
              <button
                onClick={() => {
                  setSearch("");
                  setFilter("All");
                }}
                className="mt-5 px-4 py-2 text-[10px] font-black tracking-widest uppercase border border-white/20 hover:border-yellow-400 hover:text-yellow-400 transition-all"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>
      </main>

      {/* Footer Info */}
      <footer className="shrink-0 px-4 py-2.5 text-center border-t border-white/5 bg-black/20">
        <p className="text-[8px] md:text-[10px] text-white/20 font-bold tracking-[0.3em] uppercase">
          {shown === STRATAGEMS.length
            ? `Total Stratagems Cataloged: ${STRATAGEMS.length}`
            : `Showing ${shown} of ${STRATAGEMS.length} Stratagems`}
        </p>
      </footer>
    </div>
  );
};

export default Encyclopedia;
