import type { Metadata, Viewport } from "next";
import "./globals.css";
import { monaSans } from "./fonts";
import { OfflineBanner } from "@/components/pwa/OfflineBanner";
import { ServiceWorkerRegistration } from "@/components/pwa/ServiceWorkerRegistration";

export const metadata: Metadata = {
  title: "Vault",
  description: "Personal finance, one glance at a time",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    // Dark status-bar text on the light paper.
    statusBarStyle: "default",
    title: "Vault",
  },
  robots: { index: false, follow: false },
};

// Unlike axis, zoom stays enabled: disabling it is an accessibility failure (axe meta-viewport).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#E6EBE5",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={monaSans.variable}>
      <body className="bg-ground font-sans text-ink antialiased">
        <ServiceWorkerRegistration />
        <OfflineBanner />
        {children}
      </body>
    </html>
  );
}
