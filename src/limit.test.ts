import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADDRESS_STEPS,
  addressKey,
  callerIp,
  cap,
  clearAttempts,
  deviceToken,
  firstInStretch,
  LOGIN_DEVICE_COOKIE,
  LOGIN_STEPS,
  loginBuckets,
  passedLogin,
  pruneAttempts,
  refundAttempt,
  takeAll,
  takeAttempt,
  takeLogin,
  trustedDevice,
  waitLabel,
} from "./limit.js";

afterEach(() => vi.unstubAllGlobals());

const KEY = "sb_secret_test";
const db = { url: "https://example.supabase.co", secretKey: KEY };

function answering(...bodies: (string | number | null)[]) {
  const queue = [...bodies];
  const fetch = vi.fn(async () => {
    const body = queue.length > 1 ? queue.shift() : queue[0];
    return body === null ? new Response(null, { status: 204 }) : new Response(String(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function call(fetch: ReturnType<typeof vi.fn>, index = 0) {
  const [url, init] = fetch.mock.calls[index] as unknown as [URL, RequestInit];
  return { url: String(url), init, body: init.body ? JSON.parse(String(init.body)) : undefined };
}

describe("takeAttempt", () => {
  it("asks take_attempt with the secret key on apikey alone and the login steps by default", async () => {
    const fetch = answering(0);
    expect(await takeAttempt(db, "login:ip:203.0.113.7")).toEqual({ allowed: true });
    const { url, init, body } = call(fetch);
    expect(url).toBe("https://example.supabase.co/rest/v1/rpc/take_attempt");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.apikey).toBe(KEY);
    expect(headers.Authorization).toBeUndefined();
    expect(body).toEqual({
      p_bucket: "login:ip:203.0.113.7",
      p_window_minutes: 60,
      p_after: LOGIN_STEPS.map((step) => step.after),
      p_wait_seconds: LOGIN_STEPS.map((step) => step.waitSeconds),
    });
  });

  it("says how long to wait when the door is closed", async () => {
    answering(42);
    expect(await takeAttempt(db, "two-step:u1")).toEqual({ allowed: false, waitSeconds: 42 });
  });

  it("stays open and tells onError the door, never the bucket, when the counter cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const onError = vi.fn();
    expect(await takeAttempt({ ...db, onError }, "login:email:someone@example.com")).toEqual({ allowed: true });
    expect(onError).toHaveBeenCalledWith("login", "network down");
    expect(JSON.stringify(onError.mock.calls)).not.toContain("someone@example.com");
  });

  it("refuses with paused when asked to fail closed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "boom" }), { status: 500 })));
    const onError = vi.fn();
    expect(await takeAttempt({ ...db, onError }, "reset:ip:1.2.3.4", { failClosed: true })).toEqual({
      allowed: false,
      waitSeconds: 0,
      paused: true,
    });
    expect(onError).toHaveBeenCalledWith("reset", "Supabase answered 500: boom");
  });

  it("counts an answer that is not a number as the counter failing", async () => {
    answering('"soon"');
    const onError = vi.fn();
    expect(await takeAttempt({ ...db, onError }, "chat:1.2.3.4")).toEqual({ allowed: true });
    expect(onError).toHaveBeenCalledOnce();
  });

  it("calls nothing with a key that is not a secret key", async () => {
    const fetch = answering(0);
    const onError = vi.fn();
    expect(await takeAttempt({ url: db.url, secretKey: "eyJhbGciOi.legacy", onError }, "login:ip:x")).toEqual({ allowed: true });
    expect(fetch).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("never throws when onError itself throws", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const onError = () => { throw new Error("reporter broke"); };
    await expect(takeAttempt({ ...db, onError }, "login:ip:x")).resolves.toEqual({ allowed: true });
  });
});

describe("takeAll", () => {
  it("stops at the first refusal, so later buckets do not count a refused try", async () => {
    const fetch = answering(30, 0);
    expect(await takeAll(db, loginBuckets({ email: "A@Example.com ", ip: "203.0.113.7" }))).toEqual({ allowed: false, waitSeconds: 30 });
    expect(fetch).toHaveBeenCalledOnce();
    expect(call(fetch).body.p_bucket).toBe("login:ip:203.0.113.7");
  });

  it("goes ahead when every bucket does", async () => {
    const fetch = answering(0);
    expect(await takeAll(db, loginBuckets({ email: "a@example.com", ip: "203.0.113.7" }))).toEqual({ allowed: true });
    expect(call(fetch, 1).body.p_bucket).toBe("login:email:a@example.com");
  });
});

describe("takeLogin and passedLogin", () => {
  const attempt = { email: " Sam@Example.com ", ip: "203.0.113.7" };

  it("counts the address with its looser steps first, then the account", async () => {
    const fetch = answering(0, 0);
    expect(await takeLogin(db, attempt)).toEqual({ allowed: true });
    expect(call(fetch, 0).body).toMatchObject({
      p_bucket: "login:ip:203.0.113.7",
      p_after: ADDRESS_STEPS.map((step) => step.after),
      p_wait_seconds: ADDRESS_STEPS.map((step) => step.waitSeconds),
    });
    expect(call(fetch, 1).body).toMatchObject({
      p_bucket: "login:email:sam@example.com",
      p_after: LOGIN_STEPS.map((step) => step.after),
    });
  });

  it("never reaches the account's count when the address is refused", async () => {
    const fetch = answering(60);
    expect(await takeLogin(db, attempt)).toEqual({ allowed: false, waitSeconds: 60 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("passes the account's refusal on", async () => {
    answering(0, 900);
    expect(await takeLogin(db, attempt)).toEqual({ allowed: false, waitSeconds: 900 });
  });

  it("fails closed on both counts when asked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    expect(await takeLogin(db, attempt, { failClosed: true })).toEqual({ allowed: false, waitSeconds: 0, paused: true });
  });

  it("wipes the account's count and gives the address back one try, never wiping it", async () => {
    const fetch = answering(null, null);
    expect(await passedLogin(db, attempt)).toEqual({ ok: true });
    const calls = [call(fetch, 0), call(fetch, 1)];
    const refund = calls.find((c) => c.url.endsWith("/rpc/refund_attempt"));
    const wipe = calls.find((c) => c.init.method === "DELETE");
    expect(refund?.body).toEqual({ p_bucket: "login:ip:203.0.113.7" });
    expect(wipe?.url).toBe("https://example.supabase.co/rest/v1/auth_attempts?bucket=eq.login%3Aemail%3Asam%40example.com");
    expect(calls.some((c) => c.init.method === "DELETE" && c.url.includes("ip"))).toBe(false);
  });

  it("says when the refund could not be made, and tells onError the door", async () => {
    const onError = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (url: URL) =>
      String(url).includes("refund_attempt")
        ? new Response(JSON.stringify({ message: "Could not find the function" }), { status: 404 })
        : new Response(null, { status: 204 })));
    expect(await passedLogin({ ...db, onError }, attempt)).toEqual({ ok: false, error: "Supabase answered 404: Could not find the function" });
    expect(onError).toHaveBeenCalledWith("login", "Supabase answered 404: Could not find the function");
  });

  describe("from a browser that has signed in before", () => {
    const secret = "test-secret-of-at-least-32-chars!";
    const token = deviceToken(secret, "sam@example.com") ?? "";
    const device = trustedDevice(secret, " Sam@Example.com ", token);
    const known = { ...attempt, device };

    it("counts the browser alone, never the account, so guesses elsewhere cannot lock it out", async () => {
      const fetch = answering(0, 0);
      expect(device).toBe(token.split(".")[0]);
      expect(await takeLogin(db, known)).toEqual({ allowed: true });
      expect(call(fetch, 0).body.p_bucket).toBe("login:ip:203.0.113.7");
      expect(call(fetch, 1).body).toMatchObject({ p_bucket: `login:device:${device}`, p_after: LOGIN_STEPS.map((step) => step.after) });
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("still counts the address first", async () => {
      const fetch = answering(60);
      expect(await takeLogin(db, known)).toEqual({ allowed: false, waitSeconds: 60 });
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("wipes the browser's count on a pass and leaves the account's alone", async () => {
      const fetch = answering(null, null);
      expect(await passedLogin(db, known)).toEqual({ ok: true });
      const urls = [call(fetch, 0), call(fetch, 1)].filter((c) => c.init.method === "DELETE").map((c) => c.url);
      expect(urls).toEqual([`https://example.supabase.co/rest/v1/auth_attempts?bucket=eq.login%3Adevice%3A${device}`]);
    });
  });

  it("refunds one bucket on its own", async () => {
    const fetch = answering(null);
    expect(await refundAttempt(db, "two-step:u1")).toEqual({ ok: true });
    expect(call(fetch).body).toEqual({ p_bucket: "two-step:u1" });
  });
});

describe("device cookies", () => {
  const secret = "test-secret-of-at-least-32-chars!";

  it("seals a fresh random id for the account each time", () => {
    const first = deviceToken(secret, "sam@example.com");
    const second = deviceToken(secret, "sam@example.com");
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    expect(second).not.toBe(first);
  });

  it("makes none with a short secret, and trusts none either", () => {
    expect(deviceToken("short", "sam@example.com")).toBeNull();
    const token = deviceToken(secret, "sam@example.com") ?? "";
    expect(trustedDevice("short", "sam@example.com", token)).toBeNull();
  });

  it("trusts a cookie only for the account and the secret it was sealed with", () => {
    const token = deviceToken(secret, "Sam@Example.com") ?? "";
    const [id, mark] = token.split(".");
    expect(trustedDevice(secret, "sam@example.com ", token)).toBe(id);
    expect(trustedDevice(secret, "lee@example.com", token)).toBeNull();
    expect(trustedDevice(`${secret}x`, "sam@example.com", token)).toBeNull();
    const tampered = `${mark?.slice(0, -1)}${mark?.endsWith("A") ? "B" : "A"}`;
    expect(trustedDevice(secret, "sam@example.com", `${id}.${tampered}`)).toBeNull();
    expect(trustedDevice(secret, "sam@example.com", `AAAAAAAAAAAAAAAAAAAAAA.${mark}`)).toBeNull();
    expect(trustedDevice(secret, "sam@example.com", "not a cookie")).toBeNull();
    expect(trustedDevice(secret, "sam@example.com", undefined)).toBeNull();
  });

  it("keeps the cookie out of scripts and off plain http", () => {
    expect(LOGIN_DEVICE_COOKIE).toMatchObject({ name: "login_device", httpOnly: true, secure: true, sameSite: "lax" });
  });
});

describe("firstInStretch", () => {
  it("is first once a stretch, and first when the counter cannot be read", async () => {
    const fetch = answering(0);
    expect(await firstInStretch(db, "warn:quota", 86_400)).toBe(true);
    expect(call(fetch).body).toMatchObject({ p_window_minutes: 1440, p_after: [1], p_wait_seconds: [86_400] });
    answering(3_600);
    expect(await firstInStretch(db, "warn:quota", 86_400)).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await firstInStretch(db, "warn:quota", 86_400)).toBe(true);
  });
});

describe("clearAttempts and pruneAttempts", () => {
  it("deletes each bucket by an exact match, encoded", async () => {
    const fetch = answering(null);
    expect(await clearAttempts(db, ["login:email:a+b@example.com", "login:ip:1.2.3.4"])).toEqual({ ok: true });
    const urls = fetch.mock.calls.map((args) => String((args as unknown as [URL])[0]));
    expect(urls).toContain("https://example.supabase.co/rest/v1/auth_attempts?bucket=eq.login%3Aemail%3Aa%2Bb%40example.com");
    expect(call(fetch).init.method).toBe("DELETE");
  });

  it("answers ok: false when a delete fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ message: "denied" }), { status: 401 })));
    expect(await clearAttempts(db, "login:ip:1.2.3.4")).toEqual({ ok: false, error: "Supabase answered 401: denied" });
  });

  it("prunes by age and keeps at least a day", async () => {
    const fetch = answering(null);
    expect(await pruneAttempts(db, 12)).toEqual({ ok: false, error: "Tries are kept at least 24 hours." });
    expect(fetch).not.toHaveBeenCalled();
    expect(await pruneAttempts(db)).toEqual({ ok: true });
    const url = new URL(call(fetch).url);
    const before = Date.parse(url.searchParams.get("at")!.replace(/^lt\./, ""));
    expect(Math.abs(Date.now() - 48 * 3_600_000 - before)).toBeLessThan(5_000);
  });
});

describe("addresses and buckets", () => {
  it("takes the caller's address from Vercel's headers", () => {
    expect(callerIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(callerIp(new Headers({ "x-real-ip": "203.0.113.8" }))).toBe("203.0.113.8");
    expect(callerIp(new Headers())).toBe("unknown");
    const behindProxy = new Headers({ "x-vercel-forwarded-for": "203.0.113.9", "x-forwarded-for": "198.51.100.1" });
    expect(callerIp(behindProxy)).toBe("203.0.113.9");
  });

  it("counts IPv6 by its /64 and IPv4 whole", () => {
    expect(addressKey("2001:db8:85a3:0000:0000:8a2e:0370:7334")).toBe("2001:db8:85a3:0::/64");
    expect(addressKey("2001:DB8:85a3::1")).toBe("2001:db8:85a3:0::/64");
    expect(addressKey("2001:db8:85a3:0:ffff::9")).toBe(addressKey("2001:db8:85a3::1"));
    expect(addressKey("::1")).toBe("0:0:0:0::/64");
    expect(addressKey("[2001:db8::1]")).toBe("2001:db8:0:0::/64");
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("203.0.113.7:51234")).toBe("203.0.113.7");
    expect(addressKey("")).toBe("unknown");
  });

  it("keeps the email box out of the address's bucket", () => {
    const [ip, email] = loginBuckets({ email: "ip:203.0.113.7", ip: "198.51.100.1" });
    expect(ip).toBe("login:ip:198.51.100.1");
    expect(email).toBe("login:email:ip:203.0.113.7");
    expect(loginBuckets({ email: "device:x", ip: "198.51.100.1" })[1]).toBe("login:email:device:x");
  });

  it("caps an ordinary door", () => {
    expect(cap(20, 10)).toEqual({ steps: [{ after: 20, waitSeconds: 600 }], windowMinutes: 10 });
  });

  it("says the wait in words", () => {
    expect(waitLabel(45)).toBe("in about a minute");
    expect(waitLabel(900)).toBe("in about 15 minutes");
    expect(waitLabel(3_600)).toBe("in about an hour");
  });
});
