"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { categoryLabel, FILTER_CATEGORIES } from "@/lib/activity/categories";
import { filterHref, isFiltered, type ActivityFilter, type Range } from "@/lib/activity/params";

const control = "inline-flex min-h-11 items-center rounded-[10px] border border-button-edge bg-raised px-3 text-secondary font-medium text-ink";
const RANGES: [Range, string][] = [
  ["all", "All time"],
  ["this-month", "This month"],
  ["last-month", "Last month"],
  ["90d", "Last 90 days"],
  ["custom", "Custom range"],
];

function MultiSelect({ label, summary, options, selected, onChange }: {
  label: string;
  summary: string;
  options: { value: string; label: string }[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const picked = new Set(selected);
  return (
    <details className="relative">
      <summary className={`${control} cursor-pointer list-none`} aria-label={`${label}: ${summary}`}>
        {summary}
      </summary>
      <fieldset className="absolute left-0 z-20 mt-1 max-h-72 w-64 overflow-y-auto rounded-xl border border-rule bg-raised p-2 shadow-sm">
        <legend className="sr-only">{label}</legend>
        {options.map((o) => (
          <label key={o.value} className="flex min-h-11 cursor-pointer items-center gap-3 px-2 text-body">
            <input
              type="checkbox"
              className="h-5 w-5 accent-intaglio"
              checked={picked.has(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value))}
            />
            <span className="text-condensed">{o.label}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

function accountSummaryOf(filter: ActivityFilter, accounts: { id: string; label: string }[]) {
  if (filter.accounts.length === 0) return "All accounts";
  if (filter.accounts.length > 1) return `${filter.accounts.length} accounts`;
  return accounts.find((a) => a.id === filter.accounts[0])?.label ?? "1 account";
}

function categorySummaryOf(filter: ActivityFilter) {
  if (filter.categories.length === 0) return "All categories";
  if (filter.categories.length > 1) return `${filter.categories.length} categories`;
  return categoryLabel(filter.categories[0]);
}

/** Search and filters; every change rewrites the URL (plan: Filters live in the URL). */
export function ActivityFilters({ filter, accounts }: { filter: ActivityFilter; accounts: { id: string; label: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState(filter.q);
  // The URL can change under the input (Clear filters, back button): follow it, unless it is just echoing what was typed.
  const [seenQ, setSeenQ] = useState(filter.q);
  if (filter.q !== seenQ) {
    setSeenQ(filter.q);
    if (filter.q !== q.trim()) setQ(filter.q);
  }
  const go = (patch: Partial<ActivityFilter>) => router.replace(filterHref(filter, patch), { scroll: false });

  // Debounced search (250 ms), so each keystroke doesn't reload the page.
  useEffect(() => {
    if (q.trim() === filter.q) return;
    const timer = window.setTimeout(() => router.replace(filterHref(filter, { q: q.trim() }), { scroll: false }), 250);
    return () => window.clearTimeout(timer);
  }, [q, filter, router]);

  const accountSummary = accountSummaryOf(filter, accounts);
  const categorySummary = categorySummaryOf(filter);
  const flagCount = [filter.pending, filter.note, filter.ai, filter.refund].filter(Boolean).length;

  return (
    <search aria-label="Search and filter transactions" className="mt-6 block wide:flex wide:flex-wrap wide:items-center wide:gap-3">
      <label htmlFor="activity-search" className="sr-only">
        Search merchants, notes and amounts
      </label>
      <input
        id="activity-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search merchants, notes, amounts"
        className="min-h-11 w-full rounded-[10px] border border-button-edge bg-raised px-3 text-body wide:w-auto wide:min-w-72 wide:flex-1"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2 wide:mt-0">
        <MultiSelect
          label="Accounts"
          summary={accountSummary}
          options={accounts.map((a) => ({ value: a.id, label: a.label }))}
          selected={filter.accounts}
          onChange={(values) => go({ accounts: values })}
        />
        <MultiSelect
          label="Categories"
          summary={categorySummary}
          options={FILTER_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))}
          selected={filter.categories}
          onChange={(values) => go({ categories: values })}
        />
        <label className="sr-only" htmlFor="activity-range">
          Dates
        </label>
        <select id="activity-range" value={filter.range} onChange={(e) => go({ range: e.target.value as Range })} className={control}>
          {RANGES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <MultiSelect
          label="More filters"
          summary={flagCount ? `${flagCount} more filter${flagCount === 1 ? "" : "s"}` : "More filters"}
          options={[
            { value: "pending", label: "Pending" },
            { value: "note", label: "Has a note" },
            { value: "ai", label: "AI-categorized" },
            { value: "refund", label: "Refund expected" },
          ]}
          selected={[filter.pending && "pending", filter.note && "note", filter.ai && "ai", filter.refund && "refund"].filter((v): v is string => Boolean(v))}
          onChange={(values) => go({ pending: values.includes("pending"), note: values.includes("note"), ai: values.includes("ai"), refund: values.includes("refund") })}
        />
        <button
          type="button"
          aria-pressed={filter.transfers === "shown"}
          onClick={() => go({ transfers: filter.transfers === "shown" ? "hidden" : "shown" })}
          className={control}
        >
          Transfers: {filter.transfers}
        </button>
        {isFiltered(filter) && (
          <Link href="/activity" className="inline-flex min-h-11 items-center px-2 text-secondary font-medium text-intaglio">
            Clear filters
          </Link>
        )}
      </div>
      {filter.range === "custom" && (
        <div className="mt-3 flex flex-wrap gap-3 wide:mt-0 wide:basis-full">
          <label className="text-secondary">
            From
            <input type="date" defaultValue={filter.from ?? ""} onChange={(e) => go({ from: e.target.value || null })} className={`${control} ml-2`} />
          </label>
          <label className="text-secondary">
            To
            <input type="date" defaultValue={filter.to ?? ""} onChange={(e) => go({ to: e.target.value || null })} className={`${control} ml-2`} />
          </label>
        </div>
      )}
      {filter.merchant && (
        <p className="mt-3 text-secondary text-ink-soft wide:mt-0 wide:basis-full">
          Showing one merchant.{" "}
          <Link href={filterHref(filter, { merchant: null })} className="font-medium text-intaglio underline underline-offset-4">
            Show all merchants
          </Link>
        </p>
      )}
    </search>
  );
}
