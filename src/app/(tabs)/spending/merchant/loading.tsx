import { Bar, TabLoading } from "@/components/layout/Skeleton";

// A merchant while it loads: its name isn't known yet, so only the shape of the page.
export default function MerchantLoading() {
  return (
    <TabLoading label="Merchant" title={false}>
      <Bar className="h-4 w-20" />
      <Bar className="mt-5 h-8 w-52" />
      <div className="page-columns">
        <div className="mt-6">
          <Bar className="h-10 w-40" />
          <Bar className="mt-2 h-4 w-44" />
        </div>
        <div className="page-side mt-10 border-t border-rule pt-6 wide:mt-5 wide:border-t-0 wide:pt-0">
          <Bar className="h-5 w-36" />
          <div className="mt-4 h-44 rounded-[3px] border-b border-l border-rule wide:h-64" />
        </div>
      </div>
    </TabLoading>
  );
}
