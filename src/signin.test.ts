import { afterEach, describe, expect, it, vi } from "vitest";
import { DEVICE_COOKIE, deviceOf, newDeviceId, noteSighting, placeOf, seenFrom, signInEvent, watchSignIn, type Seen } from "./signin.js";

afterEach(() => vi.unstubAllGlobals());

const db = { url: "https://example.supabase.co", secretKey: "sb_secret_test" };

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const EDGE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const seen: Seen = { ip: "203.0.113.7", agent: EDGE, city: "S%C3%A3o%20Paulo", country: "BR" };

function answering(rows: unknown) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(rows), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("where a sign-in came from", () => {
  it("reads Vercel's headers", () => {
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.7",
      "user-agent": IPHONE,
      "x-vercel-ip-city": "Doha",
      "x-vercel-ip-country": "QA",
    });
    expect(seenFrom(headers)).toEqual({ ip: "203.0.113.7", agent: IPHONE, city: "Doha", country: "QA" });
  });

  it("names the device, Edge before Chrome and Chrome before Safari", () => {
    expect(deviceOf(IPHONE)).toBe("iPhone · Safari");
    expect(deviceOf(EDGE)).toBe("Windows · Edge");
    expect(deviceOf(CHROME_MAC)).toBe("Mac · Chrome");
    expect(deviceOf("curl/8.0")).toBeNull();
    expect(deviceOf(null)).toBeNull();
  });

  it("decodes the city and leaves a broken one as it came", () => {
    expect(placeOf(seen)).toBe("São Paulo, BR");
    expect(placeOf({ city: "%E0%A4%A", country: "IN" })).toBe("%E0%A4%A, IN");
    expect(placeOf({ city: null, country: "QA" })).toBe("QA");
    expect(placeOf({ city: null, country: null })).toBeNull();
  });

  it("keeps the device cookie for as long as a browser allows, out of reach of scripts", () => {
    expect(DEVICE_COOKIE).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", maxAge: 400 * 86_400 });
    expect(newDeviceId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("noteSighting", () => {
  it("files the device by a hash of its cookie, never the cookie or the address", async () => {
    const fetch = answering([{ first_seen: false, new_device: true, new_country: false }]);
    const result = await noteSighting(db, { userId: "user-1", seen, deviceId: "cookie-value-123" });
    expect(result).toEqual({ ok: true, sighting: { firstSeen: false, newDevice: true, newCountry: false } });
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://example.supabase.co/rest/v1/rpc/note_sign_in");
    const body = JSON.parse(String(init.body));
    expect(body.p_user).toBe("user-1");
    expect(body.p_device_key).toMatch(/^id:[0-9a-f]{40}$/);
    expect(body.p_device).toBe("Windows · Edge");
    expect(body.p_country).toBe("BR");
    expect(String(init.body)).not.toContain("cookie-value-123");
    expect(String(init.body)).not.toContain("203.0.113.7");
  });

  it("falls back to the device's kind without a cookie", async () => {
    const fetch = answering({ first_seen: true, new_device: false, new_country: false });
    await noteSighting(db, { userId: "user-1", seen });
    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init.body)).p_device_key).toBe("kind:Windows · Edge");
  });

  it("answers ok: false and tells onError on an answer it cannot read", async () => {
    answering([{ first_seen: "yes" }]);
    const onError = vi.fn();
    const result = await noteSighting({ ...db, onError }, { userId: "user-1", seen });
    expect(result.ok).toBe(false);
    expect(onError).toHaveBeenCalledWith("sign-in", expect.any(String));
  });

  it("calls nothing without a user", async () => {
    const fetch = answering([]);
    expect((await noteSighting(db, { userId: " ", seen })).ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("signInEvent", () => {
  it("says what is new, when, from where and on what", () => {
    const event = signInEvent({
      name: "Sam Example",
      email: "sam@example.com",
      role: "Manager",
      userId: "user-1",
      seen,
      sighting: { firstSeen: false, newDevice: true, newCountry: true },
      at: new Date("2026-12-20T11:05:00Z"),
      link: { label: "Open their page", url: "https://panel.example.com/people/user-1" },
    });
    expect(event).toMatchObject({
      to: "team",
      key: "login.new_device",
      emoji: "🔐",
      title: "Sam Example signed in from a new device and country",
      about: { kind: "user", id: "user-1" },
      link: { label: "Open their page", url: "https://panel.example.com/people/user-1" },
    });
    expect(event.lines).toEqual([
      { icon: "🕒", label: "When", value: "20 Dec 2026, 14:05" },
      { icon: "📍", label: "From", value: "São Paulo, BR · 203.0.113.7" },
      { icon: "📱", label: "Device", value: "Windows · Edge" },
      { icon: "🔑", label: "Account", value: "sam@example.com" },
      { icon: "👤", label: "Role", value: "Manager" },
    ]);
  });

  it("names a new country alone, and an unknown device plainly", () => {
    const event = signInEvent({
      name: "Sam Example",
      seen: { ip: "203.0.113.7", agent: null, city: null, country: null },
      sighting: { firstSeen: false, newDevice: false, newCountry: true },
      timeZone: "Not/AZone",
      at: new Date("2026-12-20T11:05:00Z"),
    });
    expect(event.title).toBe("Sam Example signed in from a new country");
    expect(event.lines?.[0]?.value).toBe("2026-12-20T11:05:00.000Z");
    expect(event.lines?.[1]?.value).toBe("203.0.113.7");
    expect(event.lines?.[2]?.value).toBe("Unknown device");
    expect(event.lines).toHaveLength(3);
  });

  it("names an account's first sign-in", () => {
    const event = signInEvent({
      name: "Sam Example",
      seen,
      sighting: { firstSeen: true, newDevice: false, newCountry: false },
    });
    expect(event.title).toBe("Sam Example signed in for the first time on record");
  });
});

describe("watchSignIn", () => {
  const input = { userId: "user-1", name: "Sam Example", seen, deviceId: "device-1" };
  const newDevice = [{ first_seen: false, new_device: true, new_country: false }];

  const yes = () => new Response("true", { status: 200 });

  /** note_sign_in answers `rows`; told_sign_in answers `told`; missed_sign_in answers `missed`. */
  function database(rows: unknown, told: () => Response = yes, missed: () => Response = yes) {
    const fetch = vi.fn(async (url: URL | string) => {
      if (String(url).endsWith("/rpc/told_sign_in")) return told();
      if (String(url).endsWith("/rpc/missed_sign_in")) return missed();
      return new Response(JSON.stringify(rows), { status: 200 });
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
  }

  function bodyOf(fetch: ReturnType<typeof database>, call: number) {
    const [url, init] = fetch.mock.calls[call] as unknown as [URL, RequestInit];
    return { url: String(url), body: JSON.parse(String(init.body)) as Record<string, unknown> };
  }

  it("sends the card when a known account signs in from a new device, then marks it told", async () => {
    const fetch = database(newDevice);
    const send = vi.fn(async () => ({ ok: true, sent: 1, missing: [] }));
    const result = await watchSignIn(db, input, send);
    expect(result).toMatchObject({ ok: true, alerted: true });
    expect(send).toHaveBeenCalledOnce();
    expect((send.mock.calls[0] as unknown as [{ title: string }])[0].title).toBe("Sam Example signed in from a new device");

    expect(fetch).toHaveBeenCalledTimes(2);
    const noted = bodyOf(fetch, 0);
    const told = bodyOf(fetch, 1);
    expect(told.url).toBe("https://example.supabase.co/rest/v1/rpc/told_sign_in");
    expect(told.body).toEqual({ p_user: "user-1", p_device_key: noted.body.p_device_key, p_country: "BR" });
    expect(String(noted.body.p_device_key)).toMatch(/^id:[0-9a-f]{40}$/);
  });

  it("hands the alert back when the card does not go out, so the next sign-in sends it", async () => {
    const fetch = database(newDevice);
    const result = await watchSignIn(db, input, async () => ({ ok: false, error: "no room" }));
    expect(result).toMatchObject({ ok: false, alerted: false, error: "no room" });
    expect(fetch).toHaveBeenCalledTimes(2);
    const noted = bodyOf(fetch, 0);
    const missed = bodyOf(fetch, 1);
    expect(missed.url).toBe("https://example.supabase.co/rest/v1/rpc/missed_sign_in");
    expect(missed.body).toEqual({ p_user: "user-1", p_device_key: noted.body.p_device_key, p_country: "BR" });
  });

  it("counts a card that reached no room as not sent", async () => {
    const fetch = database(newDevice);
    const onError = vi.fn();
    const result = await watchSignIn({ ...db, onError }, input, async () => ({ ok: true, sent: 0, missing: ["our team group"] }));
    expect(result).toMatchObject({ ok: false, alerted: false, error: "No room heard the card (no our team group)." });
    expect(bodyOf(fetch, 1).url).toBe("https://example.supabase.co/rest/v1/rpc/missed_sign_in");
    expect(onError).toHaveBeenCalledWith("sign-in", "No room heard the card (no our team group).");
  });

  it("says the alert is lost when it cannot be handed back", async () => {
    const onError = vi.fn();
    const refuse = async () => ({ ok: false, error: "no room" });
    database(newDevice, yes, () => new Response("false", { status: 200 }));
    const unfound = await watchSignIn({ ...db, onError }, input, refuse);
    expect(unfound).toMatchObject({ ok: false, alerted: false });
    expect(unfound.error).toBe(
      "no room The alert could not be handed back, so it will not ring again: missed_sign_in found no sighting to hand back.",
    );
    database(newDevice, yes, () => new Response(JSON.stringify({ message: "function not found" }), { status: 404 }));
    const missing = await watchSignIn({ ...db, onError }, input, refuse);
    expect(missing.error).toBe("no room The alert could not be handed back, so it will not ring again: Supabase answered 404: function not found");
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("says so when the card went out but could not be marked told, and never hands it back", async () => {
    const onError = vi.fn();
    const send = async () => ({ ok: true });
    const unmarked = database(newDevice, () => new Response("false", { status: 200 }));
    expect(await watchSignIn({ ...db, onError }, input, send)).toMatchObject({
      ok: false,
      alerted: true,
      error: "told_sign_in found no sighting to mark.",
    });
    expect(unmarked).toHaveBeenCalledTimes(2);
    database(newDevice, () => new Response(JSON.stringify({ message: "function not found" }), { status: 404 }));
    expect(await watchSignIn({ ...db, onError }, input, send)).toMatchObject({
      ok: false,
      alerted: true,
      error: "Supabase answered 404: function not found",
    });
    expect(onError).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledWith("sign-in", "told_sign_in found no sighting to mark.");
  });

  it("takes a sender that answers nothing as delivered", async () => {
    const fetch = database(newDevice);
    expect(await watchSignIn(db, input, async () => undefined)).toMatchObject({ ok: true, alerted: true });
    expect(bodyOf(fetch, 1).url).toBe("https://example.supabase.co/rest/v1/rpc/told_sign_in");
  });

  it("tells an account's first sign-in, so a thief who signs in first is seen", async () => {
    const fetch = database([{ first_seen: true, new_device: false, new_country: false }]);
    const send = vi.fn(async () => ({ ok: true }));
    expect(await watchSignIn(db, input, send)).toMatchObject({ ok: true, alerted: true });
    expect((send.mock.calls[0] as unknown as [{ title: string }])[0].title).toBe("Sam Example signed in for the first time on record");
    expect(bodyOf(fetch, 1).url).toBe("https://example.supabase.co/rest/v1/rpc/told_sign_in");
  });

  it("stays quiet on a known device and country", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const known = answering([{ first_seen: false, new_device: false, new_country: false }]);
    expect(await watchSignIn(db, input, send)).toMatchObject({ ok: true, alerted: false });
    expect(send).not.toHaveBeenCalled();
    expect(known).toHaveBeenCalledOnce();
  });

  it("never throws when the sender throws or says no, and tells onError", async () => {
    const fetch = database([{ first_seen: false, new_device: false, new_country: true }]);
    const onError = vi.fn();
    const thrown = await watchSignIn({ ...db, onError }, input, async () => { throw new Error("hub down"); });
    expect(thrown).toMatchObject({
      ok: false,
      alerted: false,
      error: "hub down The card may have gone out, so it will not ring again.",
    });
    expect(fetch).toHaveBeenCalledOnce();
    const refused = await watchSignIn({ ...db, onError }, input, async () => ({ ok: false, error: "no room" }));
    expect(refused).toMatchObject({ ok: false, alerted: false, error: "no room" });
    expect(bodyOf(fetch, 2).url).toBe("https://example.supabase.co/rest/v1/rpc/missed_sign_in");
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("never sends a card twice when the line drops and HQ may have sent it", async () => {
    const fetch = database(newDevice);
    const onError = vi.fn();
    const result = await watchSignIn({ ...db, onError }, input, async () => ({ ok: false, error: "timeout", unsure: true }));
    expect(result).toMatchObject({
      ok: false,
      alerted: false,
      error: "timeout The card may have gone out, so it will not ring again.",
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith("sign-in", "timeout The card may have gone out, so it will not ring again.");
  });

  it("sends nothing when the sighting cannot be noted", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("db down"); }));
    const send = vi.fn(async () => ({ ok: true }));
    expect(await watchSignIn(db, input, send)).toEqual({ ok: false, alerted: false, error: "db down" });
    expect(send).not.toHaveBeenCalled();
  });
});
