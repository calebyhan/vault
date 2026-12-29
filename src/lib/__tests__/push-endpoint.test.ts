import { describe, expect, it } from "vitest";
import { isPushServiceEndpoint } from "../notifications/endpoint";

describe("isPushServiceEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://jmt17.google.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QAbc",
    "https://wns2-by3p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://169.254.169.254/latest/meta-data",
    "https://localhost/x",
    "https://127.0.0.1:9443/x",
    "https://web.push.apple.com:8443/x",
    "https://user:pass@web.push.apple.com/x",
    "https://web.push.apple.com.evil.test/x",
    "https://evilpush.apple.com/x",
    "https://evil.test/?https://fcm.googleapis.com/",
    "not a url",
    "",
  ])("refuses %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(false);
  });
});
