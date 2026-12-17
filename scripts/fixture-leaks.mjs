// Rule zero guards: the repo is public, so fixtures must be synthetic or Sandbox-generated.
// Kept dependency-free so CI can run it before anything else is built.

// 16 digits, alone or grouped 4-4-4-4 by spaces or dashes, not part of a longer digit run.
const SIXTEEN_DIGITS = /(?<![\d])(?:\d{16}|\d{4}([ -])\d{4}\1\d{4}\1\d{4})(?![\d])/g;
const PRODUCTION_TOKEN = /\b(?:access|public)-production-/g;

/**
 * @param {string} text
 * @returns {{ line: number, kind: string, match: string }[]}
 */
export function findLeaks(text) {
  const leaks = [];
  const lines = text.split("\n");
  lines.forEach((content, index) => {
    for (const match of content.matchAll(SIXTEEN_DIGITS)) {
      leaks.push({ line: index + 1, kind: "16-digit number", match: `${match[0].slice(0, 4)}…` });
    }
    for (const match of content.matchAll(PRODUCTION_TOKEN)) {
      leaks.push({ line: index + 1, kind: "Production Plaid token", match: match[0] });
    }
  });
  return leaks;
}

/**
 * @param {string[]} paths tracked file paths
 * @returns {string[]} the ones that are .env files
 */
export function findEnvFiles(paths) {
  return paths.filter((path) => /(^|\/)\.env(\..+)?$/.test(path));
}
