import { Bar, LedgerRows, TabLoading } from "@/components/layout/Skeleton";

/** One placeholder per filter control, sized like it. */
const FILTERS = [
  ["accounts", "w-28"],
  ["categories", "w-32"],
  ["dates", "w-32"],
  ["more", "w-32"],
  ["transfers", "w-36"],
] as const;

/** Two days of rows, like the top of the ledger. */
const DAYS = [
  ["today", 4],
  ["yesterday", 3],
] as const;

// Activity while it loads: the search box and filters, the month line, then days of rows.
export default function ActivityLoading() {
  return (
    <TabLoading label="Activity">
      <div className="mt-6 wide:flex wide:flex-wrap wide:items-center wide:gap-3">
        <div className="min-h-11 rounded-[10px] border border-button-edge bg-raised wide:min-w-72 wide:flex-1" />
        <div className="mt-3 flex flex-wrap gap-2 wide:mt-0">
          {FILTERS.map(([control, w]) => (
            <span key={control} className={`h-11 ${w} rounded-[10px] border border-button-edge bg-raised`} />
          ))}
        </div>
      </div>
      <Bar className="mt-4 h-4 w-60" />
      {DAYS.map(([day, rows]) => (
        <div key={day} className="mt-6 wide:grid wide:grid-cols-[7rem_minmax(0,1fr)] wide:gap-x-6 wide:border-t wide:border-rule wide:pt-1">
          <div className="flex justify-between border-b border-rule pb-2 wide:flex-col wide:justify-start wide:gap-2 wide:border-b-0 wide:pt-3">
            <Bar className="h-3.5 w-24" />
            <Bar className="h-3.5 w-12" />
          </div>
          <LedgerRows count={rows} first />
        </div>
      ))}
    </TabLoading>
  );
}
