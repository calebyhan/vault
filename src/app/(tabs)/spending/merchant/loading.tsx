import { Bar, TabLoading } from "@/components/layout/Skeleton";

// A merchant while it loads: its name isn't known yet, so only the shape of the page.
export default function MerchantLoading() {
  return (
    <TabLoading label="Merchant" title={false}>
      <Bar className="h-4 w-20" />
      <Bar className="mt-5 h-8 w-52" />
      <Bar className="mt-6 h-10 w-40" />
      <Bar className="mt-2 h-4 w-44" />
      <div className="mt-10 border-t border-rule pt-6">
        <Bar className="h-5 w-36" />
        <div className="mt-4 h-44 rounded-[3px] border-b border-l border-rule" />
      </div>
    </TabLoading>
  );
}
