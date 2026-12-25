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
    // iOS picks the status bar's text to suit the mode; the black styles would always be white on paper.
    statusBarStyle: "default",
    title: "Vault",
  },
  robots: { index: false, follow: false },
};

// Unlike axis, zoom stays enabled: disabling it is an accessibility failure (axe meta-viewport).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The page's ground in each mode (globals.css), so the browser's own bar matches it.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#E6EBE5" },
    { media: "(prefers-color-scheme: dark)", color: "#15191C" },
  ],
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
