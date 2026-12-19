import { Bar, LedgerRows, TabLoading } from "@/components/layout/Skeleton";

// Activity while it loads: the search box and filters, the month line, then days of rows.
export default function ActivityLoading() {
  return (
    <TabLoading label="Activity">
      <div className="mt-6 min-h-11 rounded-[10px] border border-button-edge bg-raised" />
      <div className="mt-3 flex flex-wrap gap-2">
        {["w-28", "w-32", "w-32", "w-32", "w-36"].map((w, i) => (
          <span key={i} className={`h-11 ${w} rounded-[10px] border border-button-edge bg-raised`} />
        ))}
      </div>
      <Bar className="mt-4 h-4 w-60" />
      {[4, 3].map((rows, i) => (
        <div key={i} className="mt-6">
          <div className="flex justify-between border-b border-rule pb-2">
            <Bar className="h-3.5 w-24" />
            <Bar className="h-3.5 w-12" />
          </div>
          <LedgerRows count={rows} first />
        </div>
      ))}
    </TabLoading>
  );
}
