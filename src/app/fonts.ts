import localFont from "next/font/local";

// Mona Sans (GitHub, SIL OFL 1.1; license in ./fonts/MonaSans-OFL.txt), the official upright
// variable webfont, unmodified: width 75–125%, weight 200–900, optical size.
export const monaSans = localFont({
  src: "./fonts/MonaSansVF-wdth-opsz-wght.woff2",
  variable: "--font-mona",
  weight: "200 900",
  style: "normal",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "75% 125%" }],
  fallback: ["system-ui", "sans-serif"],
});
