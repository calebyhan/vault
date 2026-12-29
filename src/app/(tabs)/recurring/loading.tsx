import { Bar, LedgerRows, SectionSkeleton, TabLoading } from "@/components/layout/Skeleton";

// Recurring while it loads: the monthly total, the radar's rows, then income.
export default function RecurringLoading() {
  return (
    <TabLoading label="Recurring">
      <div className="page-columns">
        <div className="mt-6">
          <Bar className="h-9 w-48" />
          <Bar className="mt-2 h-4 w-56" />
          <div className="mt-6 border-t border-rule">
            <LedgerRows count={6} first />
          </div>
        </div>
        <div className="page-side">
          <SectionSkeleton rows={3} heading="w-20" flush />
        </div>
      </div>
    </TabLoading>
  );
}
