import { Bar, SectionSkeleton, TabLoading } from "@/components/layout/Skeleton";

// Home while it loads: the status line, the hero, an empty runway strip, then Coming up.
export default function HomeLoading() {
  return (
    <TabLoading label="Home" title={false}>
      <Bar className="h-3.5 w-36" />
      <div className="mt-6">
        <Bar className="h-16 w-52" />
        <Bar className="mt-3 h-4 w-56" />
        <div className="mt-6 flex gap-[3px]">
          {Array.from({ length: 30 }, (_, i) => (
            <span key={i} className="h-7 flex-1 rounded-[1px] bg-tick-empty" />
          ))}
        </div>
        <div className="mt-8 flex justify-between">
          <Bar className="h-3 w-10" />
          <Bar className="h-3 w-12" />
        </div>
      </div>
      <SectionSkeleton rows={3} />
    </TabLoading>
  );
}
