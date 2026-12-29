import { Bar, SectionSkeleton, TabLoading } from "@/components/layout/Skeleton";

// Spending while it loads: the month, its total, the chart's box, then categories.
export default function SpendingLoading() {
  return (
    <TabLoading label="Spending">
      <Bar className="mx-auto mt-8 h-5 w-40 sm:mx-0" />
      <Bar className="mt-8 h-10 w-40" />
      <Bar className="mt-2 h-4 w-56" />
      <div className="page-columns">
        <div className="mt-10 border-t border-rule pt-6">
          <Bar className="h-5 w-28" />
          <div className="mt-4 h-44 rounded-[3px] border-b border-l border-rule wide:h-64" />
        </div>
        <div className="page-side">
          <SectionSkeleton rows={5} />
        </div>
      </div>
    </TabLoading>
  );
}
