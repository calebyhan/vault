import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The colors live in globals.css, once per mode. These hold both modes to the same bar (WCAG AA), and
// the two places CSS variables can't reach (the browser's own bar, the offline page) to the same values.

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const css = read("src/app/globals.css");
const [lightCss, darkCss] = (() => {
  const dark = css.indexOf("@media (prefers-color-scheme: dark)");
  return [css.slice(0, dark), css.slice(dark, css.indexOf("\n}\n", dark))];
})();

type Rgb = [number, number, number];
const tokens = (block: string) =>
  new Map([...block.matchAll(/--([a-z-]+): (\d+) (\d+) (\d+);/g)].map((m): [string, Rgb] => [m[1], [Number(m[2]), Number(m[3]), Number(m[4])]]));
const hex = (rgb: Rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`.toUpperCase();

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(lightCss);
const dark = tokens(darkCss);

describe("the two color modes", () => {
  it("define the same tokens", () => {
    expect(light.size).toBeGreaterThanOrEqual(12);
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
    for (const block of [lightCss, darkCss]) expect(block).toMatch(/--scrim: [\d ]+ \/ 0\.\d+;/);
  });

  it.each([["light", light], ["dark", dark]] as const)("%s: every text color reads on every surface (4.5:1)", (_, mode) => {
    for (const text of ["ink", "ink-soft", "intaglio", "warn", "alert"]) {
      for (const surface of ["ground", "raised", "nav"]) {
        expect([text, surface, contrast(mode.get(text)!, mode.get(surface)!) >= 4.5]).toEqual([text, surface, true]);
      }
    }
    // The undo toast is the page inverted.
    expect(contrast(mode.get("raised")!, mode.get("ink")!)).toBeGreaterThanOrEqual(4.5);
  });

  it("dark: a filled mark stands out from an unfilled one, as in light", () => {
    for (const mode of [light, dark]) {
      for (const fill of ["intaglio", "warn", "alert"]) expect(contrast(mode.get(fill)!, mode.get("tick-empty")!)).toBeGreaterThanOrEqual(3);
    }
  });

  it("matches the browser bar and the offline page to the page's ground", () => {
    const layout = read("src/app/layout.tsx");
    const offline = read("public/offline.html").toUpperCase();
    for (const mode of [light, dark]) {
      expect(layout).toContain(`"${hex(mode.get("ground")!)}"`);
      for (const token of ["ground", "raised", "ink", "ink-soft", "intaglio", "button-edge"]) expect([token, offline.includes(hex(mode.get(token)!))]).toEqual([token, true]);
    }
  });
});
