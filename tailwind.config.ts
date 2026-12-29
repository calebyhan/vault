import type { Config } from "tailwindcss";

// Security paper and steel (Visual design). The values, one set per mode, are in src/app/globals.css.
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      screens: {
        // Where a page fits two columns beside the sidebar (Visual design: Desktop). globals.css uses it too.
        wide: "1120px",
      },
      colors: {
        ground: "rgb(var(--ground) / <alpha-value>)",
        raised: "rgb(var(--raised) / <alpha-value>)",
        nav: "rgb(var(--nav) / <alpha-value>)",
        ink: "rgb(var(--ink) / <alpha-value>)",
        "ink-soft": "rgb(var(--ink-soft) / <alpha-value>)",
        intaglio: "rgb(var(--intaglio) / <alpha-value>)",
        warn: "rgb(var(--warn) / <alpha-value>)",
        alert: "rgb(var(--alert) / <alpha-value>)",
        "tick-empty": "rgb(var(--tick-empty) / <alpha-value>)",
        rule: "rgb(var(--rule) / <alpha-value>)",
        "rule-soft": "rgb(var(--rule-soft) / <alpha-value>)",
        "button-edge": "rgb(var(--button-edge) / <alpha-value>)",
        scrim: "rgb(var(--scrim))",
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
