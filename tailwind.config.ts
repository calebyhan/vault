import type { Config } from "tailwindcss";

// Security paper tokens (Visual design). Every text color meets WCAG AA on ground, raised and nav.
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ground: "#E6EBE5",
        raised: "#F4F6F2",
        ink: "#1C2B2A",
        "ink-soft": "#4F615C",
        intaglio: "#4E3F86",
        warn: "#935414",
        alert: "#A63A2E",
        "tick-empty": "#C9D1C8",
        rule: "#CDD5CC",
        "rule-soft": "#D6DDD5",
        nav: "#DDE3DC",
        "button-edge": "#C3CCC2",
      },
      fontFamily: {
        sans: ["var(--font-mona)", "system-ui", "sans-serif"],
      },
      fontSize: {
        // Mobile scale: hero 64/1.0, section titles 20/1.3, body 16/1.5, secondary 14/1.45.
        hero: ["4rem", { lineHeight: "1" }],
        section: ["1.25rem", { lineHeight: "1.3" }],
        body: ["1rem", { lineHeight: "1.5" }],
        secondary: ["0.875rem", { lineHeight: "1.45" }],
        caption: ["0.75rem", { lineHeight: "1rem" }],
      },
      maxWidth: {
        // "Body lines stay under 70 characters": ch is the digit width, wider than an average
        // letter, so 70ch allowed ~95 characters. 34rem is ~68 characters of Mona Sans body text.
        prose: "34rem",
      },
    },
  },
  plugins: [],
};

export default config;
