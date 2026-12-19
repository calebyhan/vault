import { Bar, TabLoading } from "@/components/layout/Skeleton";

// Settings while it loads: its sections, each a heading and a few labelled fields.
export default function SettingsLoading() {
  return (
    <TabLoading label="Settings">
      {[4, 3, 1].map((fields, s) => (
        <div key={s} className="mt-10 border-t border-rule pt-7">
          <Bar className="h-5 w-48" />
          {Array.from({ length: fields }, (_, i) => (
            <div key={i} className="mt-5">
              <Bar className="h-4 w-36" />
              <span className="mt-2 block h-11 w-full rounded-[10px] border border-button-edge bg-raised" />
            </div>
          ))}
        </div>
      ))}
    </TabLoading>
  );
}
