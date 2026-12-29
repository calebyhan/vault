// A push subscription's endpoint is a URL the browser hands over and the server then posts to, so
// it must be a real push service: anything else would let a stored row aim the server elsewhere.

const HOSTS = new Set(["fcm.googleapis.com", "jmt17.google.com"]);
const SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

export function isPushServiceEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  return HOSTS.has(url.hostname) || SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
}
