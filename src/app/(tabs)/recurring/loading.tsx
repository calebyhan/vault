import { Bar, LedgerRows, TabLoading } from "@/components/layout/Skeleton";

// Recurring while it loads: the monthly total, then the radar's rows.
export default function RecurringLoading() {
  return (
    <TabLoading label="Recurring">
      <Bar className="mt-6 h-9 w-48" />
      <Bar className="mt-2 h-4 w-56" />
      <div className="mt-6 border-t border-rule">
        <LedgerRows count={6} first />
      </div>
    </TabLoading>
  );
}
