"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { ProductPhoto } from "@/components/product-photo";
import { renameProduct } from "@/lib/actions/products";

type Variant = { id: string; label: string; quantity: number };
type Product = {
  id: string;
  name: string;
  imageUrl: string | null;
  attributeLabel: string;
  category: { id: string; name: string };
  variants: Variant[];
};
type Category = { id: string; name: string };

// Per-variant client state layered over the server-provided quantities.
type VariantState = {
  quantity: number;
  pending: boolean;
  error: string | null;
};

// At or below this quantity a variant is flagged as running low.
const LOW_STOCK_AT = 3;

// Only products measured along a size axis take part in the size filter;
// other axes (Color, …) have labels that aren't sizes.
const SIZE_ATTRIBUTE = "Size";

// "normal" keeps the server's order (category sortOrder, then name) so the size
// filter can be used without any reordering.
type SortMode = "normal" | "desc" | "asc";

// Canonical form of a size label, used both to group sizes into one chip and as
// the text on it. Variant labels are free text, so the same size can be stored
// as "2xl" on one product and "2xL" on another.
function sizeKey(label: string): string {
  return label.trim().toUpperCase();
}

export function ProductGrid({
  products,
  categories,
  canAdjust,
  isAdmin,
}: {
  products: Product[];
  categories: Category[];
  canAdjust: boolean;
  isAdmin: boolean;
}) {
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sizeFilter, setSizeFilter] = useState<string | null>(null); // null = Normal
  const [sortMode, setSortMode] = useState<SortMode>("normal");
  // Admin-only chip: show just the sizes that staff cannot see.
  const [showHiddenOnly, setShowHiddenOnly] = useState(false);

  // Sizes this person has adjusted since the page loaded. Selling the last
  // piece would otherwise make the row disappear out from under the hand that
  // did it, with no way to put it back — so anything touched stays on screen
  // until the page is reloaded.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());

  // variantId -> live state (seeded lazily from props on first interaction).
  const [vstate, setVstate] = useState<Record<string, VariantState>>({});

  // Adjustments go through a route handler, which can't invalidate the router's
  // client cache — so a navigation away and back within the staleTimes window
  // would show pre-adjustment quantities. After a burst of clicks settles,
  // refresh the route data in the background (the optimistic vstate overlays
  // it, so nothing flickers).
  const router = useRouter();
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function scheduleRefresh() {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 800);
  }
  useEffect(() => {
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, []);

  function qtyOf(v: Variant): number {
    return vstate[v.id]?.quantity ?? v.quantity;
  }

  // Which rows are listed, and in what order, is computed from a snapshot of
  // the quantities rather than from live vstate: re-sorting on every +/− would
  // make rows jump out from under the user's finger, and with a size filter
  // active a card would vanish the instant it hit zero. The snapshot is retaken
  // whenever the filters, the sort mode, or the server data change — so order
  // settles on the next chip tap or when the debounced router.refresh() lands.
  const orderKey = [
    categoryId ?? "",
    query.trim().toLowerCase(),
    sizeFilter ?? "",
    sortMode,
  ].join("|");
  const [basis, setBasis] = useState({ key: orderKey, products, vstate });
  if (basis.key !== orderKey || basis.products !== products) {
    setBasis({ key: orderKey, products, vstate });
  }
  function settledQtyOf(v: Variant): number {
    return basis.vstate[v.id]?.quantity ?? v.quantity;
  }

  // An empty size is noise to someone picking stock off a shelf: it cannot be
  // sold and cannot be counted. The admin still sees it, because deciding what
  // to reorder means seeing what has run out.
  function isVisible(v: Variant): boolean {
    if (isAdmin) return true;
    return settledQtyOf(v) > 0 || touched.has(v.id);
  }

  function visibleVariants(p: Product): Variant[] {
    return isAdmin ? p.variants : p.variants.filter(isVisible);
  }

  /** Has this product any size that staff cannot see? */
  function hasEmpty(p: Product): boolean {
    return p.variants.some((v) => settledQtyOf(v) <= 0);
  }

  // Distinct sizes across size-axis products. Grouped case-insensitively and
  // shown uppercase, so one product entered as "2xl" and another as "2xL" is a
  // single 2XL chip rather than two. Stored labels are left exactly as typed —
  // this only affects how the filter groups and displays them. First-seen order
  // inherits the server's `orderBy: sortOrder`, so chips read S, M, L, XL, 2XL
  // and not alphabetically.
  const sizeOptions = useMemo(() => {
    const seen: string[] = [];
    for (const p of products) {
      if (p.attributeLabel !== SIZE_ATTRIBUTE) continue;
      for (const v of p.variants) {
        const key = sizeKey(v.label);
        if (!seen.includes(key)) seen.push(key);
      }
    }
    return seen;
  }, [products]);

  // Stock in the selected size, summed across every variant of this product
  // whose label matches it. Null when the product has no such variant at all.
  // Summing (rather than taking the first match) keeps the number honest if one
  // product ever ends up with both spellings on separate rows.
  function sizeTotalOf(p: Product, qty: (v: Variant) => number): number | null {
    if (!sizeFilter) return null;
    let found = false;
    let n = 0;
    for (const v of p.variants) {
      if (sizeKey(v.label) === sizeFilter) {
        found = true;
        n += qty(v);
      }
    }
    return found ? n : null;
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryId && p.category.id !== categoryId) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      // Hidden is a view of what staff are missing, so it lists only products
      // with something to miss.
      if (showHiddenOnly && !hasEmpty(p)) return false;
      // A product whose every size is empty has nothing on the shelf, so for
      // staff it is not a product today.
      if (!isAdmin && visibleVariants(p).length === 0) return false;
      if (sizeFilter) {
        // A size chip means "still in stock in this size". Products on another
        // attribute axis have no matching label and fall out here too.
        const n = sizeTotalOf(p, settledQtyOf);
        if (n === null || n <= 0) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, categoryId, query, sizeFilter, basis, showHiddenOnly, isAdmin, touched]);

  // Quantity a product is ranked by: the selected size's count when a size is
  // active, otherwise its total across every size.
  function sortQtyOf(p: Product): number {
    if (sizeFilter) return sizeTotalOf(p, settledQtyOf) ?? 0;
    return p.variants.reduce((n, v) => n + settledQtyOf(v), 0);
  }

  const sorted = useMemo(() => {
    if (sortMode === "normal") return filtered;
    const ranked = filtered.map((p) => ({ p, qty: sortQtyOf(p) }));
    // Nothing left of a product is not a "low quantity" worth surfacing, so
    // ascending order drops the empties instead of leading with them.
    const kept = sortMode === "asc" ? ranked.filter((r) => r.qty > 0) : ranked;
    kept.sort((a, b) =>
      a.qty !== b.qty
        ? sortMode === "asc"
          ? a.qty - b.qty
          : b.qty - a.qty
        : a.p.name.localeCompare(b.p.name),
    );
    return kept.map((r) => r.p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sortMode, sizeFilter, basis]);

  // Sum of live quantities across the products currently shown. With no filter
  // this is the grand total of every piece in storage; when a category chip is
  // active it becomes that category's total — tap through chips to compare
  // volume. Depends on vstate so it tracks +/- edits in real time.
  //
  // With a size active this counts *only* that size, matching the "units in M"
  // caption. Summing every size of the listed products instead would inflate
  // the figure to nearly the grand total, since a product only has to hold one
  // piece in that size to be listed.
  const totalUnits = useMemo(
    () =>
      sorted.reduce(
        (sum, p) =>
          sum +
          (sizeFilter
            ? (sizeTotalOf(p, qtyOf) ?? 0)
            : p.variants.reduce((n, v) => n + qtyOf(v), 0)),
        0,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sorted, vstate, sizeFilter],
  );

  const totalCaption = useMemo(() => {
    const scope = [
      categoryId
        ? (categories.find((c) => c.id === categoryId)?.name ?? "category")
        : null,
      sizeFilter,
    ].filter(Boolean);
    if (scope.length > 0) return `units in ${scope.join(" · ")}`;
    // Low → High drops zero-stock products, so even with no chip active the
    // total covers a subset of storage rather than all of it.
    return query.trim() || sortMode === "asc" ? "units in view" : "units in stock";
  }, [categoryId, categories, sizeFilter, query, sortMode]);

  async function adjust(v: Variant, delta: 1 | -1) {
    const current = qtyOf(v);
    if (delta === -1 && current <= 0) return; // nothing to remove
    const previous = current;

    // Remember it, so selling the last piece does not make the row vanish
    // before it can be put back.
    setTouched((t) => (t.has(v.id) ? t : new Set(t).add(v.id)));
    const optimistic = Math.max(0, current + delta);

    // Optimistic update + mark pending.
    setVstate((s) => ({
      ...s,
      [v.id]: { quantity: optimistic, pending: true, error: null },
    }));

    try {
      const res = await fetch(`/api/variants/${v.id}/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        // Revert to the pre-click value and surface the error.
        setVstate((s) => ({
          ...s,
          [v.id]: {
            quantity: previous,
            pending: false,
            error: data.error || `Error ${res.status}`,
          },
        }));
        return;
      }

      const data = (await res.json()) as { quantity: number };
      setVstate((s) => ({
        ...s,
        [v.id]: { quantity: data.quantity, pending: false, error: null },
      }));
      scheduleRefresh();
    } catch {
      setVstate((s) => ({
        ...s,
        [v.id]: {
          quantity: previous,
          pending: false,
          error: "Network error",
        },
      }));
    }
  }

  return (
    <div>
      <div className="mb-5 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h1 className="font-display text-[1.75rem] font-bold leading-tight text-gold">
            Stock
          </h1>
          <p className="flex min-w-0 items-baseline gap-2">
            <span className="text-[1.75rem] font-bold leading-tight text-gold tabular-nums">
              {totalUnits}
            </span>
            <span className="truncate text-[11px] uppercase tracking-wide text-cream/60">
              {totalCaption}
            </span>
          </p>
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search products…"
          className="min-h-11 w-full rounded-lg border border-edge bg-surface px-3 py-2 text-sm sm:min-h-0 sm:max-w-sm text-cream placeholder:text-cream/55 outline-none transition focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20 motion-reduce:transition-none"
        />

        {/*
          Tablet and up: chips that wrap onto neat rows. The sideways-scrolling
          rows cut the last chip off at the edge, which read as broken.
        */}
        {/*
          Phones: one dropdown. With many categories the chips filled the whole
          first screen before any product showed.
        */}
        <div className="flex items-center gap-2 sm:hidden">
          <select
            aria-label="Category"
            value={categoryId ?? ""}
            onChange={(e) => setCategoryId(e.target.value || null)}
            className={clsx(
              "h-11 min-w-0 flex-1 rounded-lg border bg-raised px-3 text-cream outline-none transition focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20 motion-reduce:transition-none",
              categoryId === null ? "border-edge" : "border-gold/60",
            )}
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {isAdmin && (
            <FilterChip active={showHiddenOnly} onClick={() => setShowHiddenOnly((v) => !v)}>
              Hidden
            </FilterChip>
          )}
        </div>

        <div className="hidden flex-wrap gap-2 sm:flex">
          <FilterChip
            active={categoryId === null}
            onClick={() => setCategoryId(null)}
          >
            All
          </FilterChip>
          {categories.map((c) => (
            <FilterChip
              key={c.id}
              active={categoryId === c.id}
              onClick={() => setCategoryId(c.id)}
            >
              {c.name}
            </FilterChip>
          ))}
          {/*
            Sits with the categories because that is how it is used — another
            way to slice the same grid. Admin only: it exists to show what
            everyone else is not being shown.
          */}
          {isAdmin && (
            <FilterChip
              active={showHiddenOnly}
              onClick={() => setShowHiddenOnly((v) => !v)}
            >
              Hidden
            </FilterChip>
          )}

        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {sizeOptions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="shrink-0 text-[11px] uppercase tracking-wide text-cream/60">
                  Size
                </span>
                <FilterChip
                  compact
                  active={sizeFilter === null}
                  onClick={() => setSizeFilter(null)}
                >
                  Normal
                </FilterChip>
                {sizeOptions.map((s) => (
                  <FilterChip
                    key={s}
                    compact
                    active={sizeFilter === s}
                    onClick={() => setSizeFilter(s)}
                  >
                    {s}
                  </FilterChip>
                ))}
              </div>
            ) : null}

            <select
              aria-label="Sort by quantity"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              // Deliberately not `inputClass` — that string is `w-full`, and a
              // `w-auto` override would depend on Tailwind's emitted order
              // rather than on the order written here.
              className="ml-auto h-11 shrink-0 rounded-lg border border-edge bg-raised px-2.5 text-xs sm:h-10 text-cream outline-none transition focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20 motion-reduce:transition-none sm:h-8"
            >
              <option value="normal">Sort: Normal</option>
              <option value="desc">Quantity: High → Low</option>
              <option value="asc">Quantity: Low → High</option>
            </select>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="rounded-xl border border-dashed border-edge px-4 py-12 text-center text-sm text-cream/65">
          No products match.
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((p) => {
            const expanded = expandedId === p.id;
            const total = p.variants.reduce((s, v) => s + qtyOf(v), 0);
            // With a size active the list is ranked by this number, so show it
            // alongside the all-sizes total that stays the headline.
            const sizeQty = sizeTotalOf(p, qtyOf);
            return (
              <div
                key={p.id}
                className="overflow-hidden rounded-xl border border-edge bg-surface"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : p.id)}
                  aria-expanded={expanded}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-raised/60"
                >
                  <Thumb name={p.name} imageUrl={p.imageUrl} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-cream">
                      {p.name}
                    </div>
                    <div className="text-xs text-cream/65">
                      <bdi>{p.category.name}</bdi> · {visibleVariants(p).length}{" "}
                      {visibleVariants(p).length === 1 ? "variant" : "variants"}
                      {isAdmin && hasEmpty(p) && (
                        <span className="text-cream/55">
                          {" "}
                          · {p.variants.filter((v) => settledQtyOf(v) <= 0).length} hidden
                          from staff
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="w-16 shrink-0 text-center">
                    <div
                      className={clsx(
                        "text-lg font-semibold leading-tight tabular-nums",
                        total === 0 ? "text-danger" : "text-gold",
                      )}
                    >
                      {total}
                    </div>
                    <div className="text-[11px] uppercase tracking-wide text-cream/60">
                      in stock
                    </div>
                    {sizeQty !== null ? (
                      <div className="mt-0.5 text-[11px] tabular-nums text-gold/60">
                        {sizeQty} in {sizeFilter}
                      </div>
                    ) : null}
                  </div>
                  <span
                    className={clsx(
                      "ml-1 flex text-cream/60 transition-transform motion-reduce:transition-none",
                      expanded && "rotate-180",
                    )}
                  >
                    <Icon d={CHEVRON} />
                  </span>
                </button>

                {expanded ? (
                  <div className="border-t border-edge px-4 py-3">
                    {isAdmin ? <RenameRow id={p.id} name={p.name} /> : null}
                    <div className="grid gap-2">
                      {visibleVariants(p).map((v) => {
                        const st = vstate[v.id];
                        const qty = qtyOf(v);
                        const highlighted =
                          sizeFilter !== null && sizeKey(v.label) === sizeFilter;
                        return (
                          <div
                            key={v.id}
                            className={clsx(
                              "flex items-center gap-3 rounded-lg bg-ink/60 px-3 py-2",
                              highlighted && "ring-1 ring-inset ring-gold/40",
                            )}
                          >
                            {/* Size and its flag on the left, the count on the right, so
                                every count sits in one straight column. */}
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <span
                                className={clsx(
                                  "w-10 shrink-0 text-sm font-medium",
                                  highlighted ? "text-gold" : "text-cream/85",
                                )}
                              >
                                {v.label}
                              </span>
                              <StockFlag qty={qty} />
                            </div>

                            {canAdjust ? (
                              <div className="flex items-center gap-2">
                                <StepButton
                                  onClick={() => adjust(v, -1)}
                                  disabled={st?.pending || qty <= 0}
                                  label="Decrease"
                                >
                                  <Icon d={MINUS} />
                                </StepButton>
                                <span
                                  className={clsx(
                                    "w-10 text-center text-sm font-semibold tabular-nums",
                                    qty === 0
                                      ? "text-danger"
                                      : qty <= LOW_STOCK_AT
                                        ? "text-warn"
                                        : "text-cream",
                                  )}
                                >
                                  {qty}
                                </span>
                                <StepButton
                                  onClick={() => adjust(v, 1)}
                                  disabled={st?.pending}
                                  label="Increase"
                                >
                                  <Icon d={PLUS} />
                                </StepButton>
                              </div>
                            ) : (
                              <span
                                className={clsx(
                                  "text-sm font-semibold tabular-nums",
                                  qty === 0
                                    ? "text-danger"
                                    : qty <= LOW_STOCK_AT
                                      ? "text-warn"
                                      : "text-cream",
                                )}
                              >
                                {qty}{" "}
                                <span className="text-xs font-normal text-cream/60">
                                  in stock
                                </span>
                              </span>
                            )}


                            {st?.error ? (
                              <span className="text-xs text-danger">
                                {st.error}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// "Out" / "Low" flag shown next to a variant's controls.
function StockFlag({ qty }: { qty: number }) {
  if (qty === 0) {
    return (
      <span className="rounded-full bg-danger-ink/60 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-danger ring-1 ring-inset ring-danger-edge">
        Out
      </span>
    );
  }
  if (qty <= LOW_STOCK_AT) {
    return (
      <span className="rounded-full bg-warn-ink/50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-warn ring-1 ring-inset ring-warn-edge">
        Low
      </span>
    );
  }
  return null;
}

// `compact` is used by the size chips so they read as a secondary control
// rather than as more categories in the same row.
function FilterChip({
  active,
  onClick,
  compact,
  children,
}: {
  active: boolean;
  onClick: () => void;
  compact?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 motion-reduce:transition-none",
        compact ? "h-10 min-w-10 justify-center px-3 text-xs sm:h-8 sm:min-w-9" : "h-10 px-3.5 text-sm sm:h-9",
        active
          ? "bg-maroon text-cream"
          : "bg-surface text-cream/70 ring-1 ring-edge hover:text-cream hover:ring-gold/40",
      )}
    >
      {children}
    </button>
  );
}

function StepButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-edge bg-surface text-cream transition hover:border-gold/40 hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
    >
      {children}
    </button>
  );
}

function Thumb({ name, imageUrl }: { name: string; imageUrl: string | null }) {
  if (imageUrl) {
    return (
      <ProductPhoto
        src={imageUrl}
        alt={name}
        size={44}
        className="h-11 w-11 shrink-0 rounded-lg object-cover"
      />
    );
  }
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-raised text-xs font-semibold text-gold/60">
      {initials || "?"}
    </div>
  );
}

// Icons are drawn, not typed. A "−" or "▾" in a button is a text glyph whose
// weight, alignment and size drift with the font; a stroked path renders the
// same everywhere and sits on the pixel grid.
const PLUS = "M10 4v12M4 10h12";
const MINUS = "M4 10h12";
const CHEVRON = "M5 8l5 5 5-5";

function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}

// Admin-only: change a product's name without opening the full editor.
function RenameRow({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => { setValue(name); setEditing(true); }}
        className="mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-gold/80 ring-1 ring-edge hover:text-gold"
      >
        Rename
      </button>
    );
  }

  async function save() {
    setPending(true);
    setError(null);
    const res = await renameProduct(id, value);
    setPending(false);
    if (res?.error) return setError(res.error);
    setEditing(false);
    router.refresh();
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); save(); }}
      className="mb-3 flex flex-wrap items-center gap-2"
    >
      <input
        autoFocus
        dir="auto"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label="Product name"
        className="h-10 min-w-0 flex-1 rounded-lg border border-edge bg-raised px-3 text-sm text-cream outline-none focus-visible:border-gold/60 focus-visible:ring-2 focus-visible:ring-gold/20"
      />
      <button type="submit" disabled={pending || !value.trim()} className="h-10 rounded-lg bg-maroon px-3 text-sm font-medium text-cream hover:bg-maroon-light disabled:opacity-50">
        {pending ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-lg px-3 text-sm text-cream/70 ring-1 ring-edge">
        Cancel
      </button>
      {error ? <p className="w-full text-sm text-danger">{error}</p> : null}
    </form>
  );
}
