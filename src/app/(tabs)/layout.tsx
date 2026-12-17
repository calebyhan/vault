import { BottomTabBar } from "@/components/nav/BottomTabBar";
import { MobileTopFade } from "@/components/nav/MobileTopFade";
import { Sidebar } from "@/components/nav/Sidebar";
import { TabTransition } from "@/components/nav/TabTransition";

export default function TabsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-ground">
      <Sidebar />
      <MobileTopFade />
      {/* Desktop: offset for the sidebar. Mobile: page-shell pads for the bottom nav. */}
      <main className="app-main relative min-h-screen overflow-x-hidden">
        <TabTransition>{children}</TabTransition>
      </main>
      <BottomTabBar />
    </div>
  );
}
