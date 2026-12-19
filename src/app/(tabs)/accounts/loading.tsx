import { Bar, SectionSkeleton, TabLoading } from "@/components/layout/Skeleton";

// Accounts while it loads: net worth and its three rows, then institution groups.
export default function AccountsLoading() {
  return (
    <TabLoading label="Accounts">
      <div className="mt-6">
        <Bar className="h-3.5 w-20" />
        <Bar className="mt-2 h-10 w-44" />
        <Bar className="mt-2 h-3.5 w-36" />
        <div className="mt-4 max-w-sm">
          {["w-12", "w-24", "w-28"].map((w, i) => (
            <div key={i} className="flex justify-between py-1.5">
              <Bar className={`h-4 ${w}`} />
              <Bar className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
      <SectionSkeleton rows={2} heading="w-24" />
      <SectionSkeleton rows={1} heading="w-40" />
    </TabLoading>
  );
}
