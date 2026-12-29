import { Bar, SectionSkeleton, TabLoading } from "@/components/layout/Skeleton";

/** Net worth's three rows, each label's placeholder sized like it. */
const NET_WORTH_ROWS = [
  ["cash", "w-12"],
  ["investments", "w-24"],
  ["owed", "w-28"],
] as const;

// Accounts while it loads: net worth and its three rows, then institution groups.
export default function AccountsLoading() {
  return (
    <TabLoading label="Accounts">
      <div className="page-columns">
        <div className="mt-6">
          <Bar className="h-3.5 w-20" />
          <Bar className="mt-2 h-10 w-44" />
          <Bar className="mt-2 h-3.5 w-36" />
          <div className="mt-4 max-w-sm">
            {NET_WORTH_ROWS.map(([row, w]) => (
              <div key={row} className="flex justify-between py-1.5">
                <Bar className={`h-4 ${w}`} />
                <Bar className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
        <div className="page-side">
          <SectionSkeleton rows={2} heading="w-24" flush />
          <SectionSkeleton rows={1} heading="w-40" />
        </div>
      </div>
    </TabLoading>
  );
}
