import { describe, expect, it, vi } from "vitest";
import { HUMAN_PASS_SECONDS, SITEVERIFY_URL, isHumanPass, makeHumanPass, verifyHuman } from "./human.js";

const SECRET = "0x4AAAAAAAtest-secret";
const PASS_SECRET = "p".repeat(32);

function answering(...answers: Array<object | Error>) {
  const fetch = vi.fn();
  for (const answer of answers) {
    if (answer instanceof Error) fetch.mockRejectedValueOnce(answer);
    else fetch.mockResolvedValueOnce(new Response(JSON.stringify(answer), { headers: { "content-type": "application/json" } }));
  }
  return fetch;
}

function sent(fetch: ReturnType<typeof vi.fn>, call = 0): URLSearchParams {
  const [url, init] = fetch.mock.calls[call] as [string, RequestInit];
  expect(url).toBe(SITEVERIFY_URL);
  return init.body as URLSearchParams;
}

const good = { success: true, action: "booking", hostname: "example.com", "error-codes": [] };

describe("verifyHuman", () => {
  it("passes a good token and sends the address and one idempotency key", async () => {
    const fetch = answering(good);
    const verdict = await verifyHuman({ secret: SECRET, token: "t", action: "booking", hostname: "example.com", ip: "203.0.113.7", fetch });
    expect(verdict).toEqual({ ok: true, reason: "passed", codes: [] });
    const body = sent(fetch);
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe("t");
    expect(body.get("remoteip")).toBe("203.0.113.7");
    expect(body.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("asks nothing without a secret, and is open unless told to fail closed", async () => {
    const fetch = answering();
    expect(await verifyHuman({ secret: undefined, token: "t", fetch })).toEqual({ ok: true, reason: "no-secret", codes: [] });
    expect((await verifyHuman({ secret: "", token: "t", failClosed: true, fetch })).ok).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses a missing, empty or oversized token without asking", async () => {
    const fetch = answering();
    for (const token of [undefined, "", 7, "x".repeat(2049)]) {
      expect(await verifyHuman({ secret: SECRET, token, fetch })).toEqual({ ok: false, reason: "no-token", codes: [] });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses what Cloudflare refused, with its codes", async () => {
    const fetch = answering({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyHuman({ secret: SECRET, token: "t", fetch })).toEqual({
      ok: false,
      reason: "refused",
      codes: ["timeout-or-duplicate"],
    });
  });

  it("refuses a token made for another form or another site", async () => {
    expect((await verifyHuman({ secret: SECRET, token: "t", action: "apply", fetch: answering(good) })).reason).toBe("wrong-action");
    expect((await verifyHuman({ secret: SECRET, token: "t", hostname: ["a.test", "b.test"], fetch: answering(good) })).reason).toBe("wrong-host");
    expect((await verifyHuman({ secret: SECRET, token: "t", hostname: ["a.test", "example.com"], fetch: answering(good) })).ok).toBe(true);
  });

  it("checks no action or host it was not given", async () => {
    expect((await verifyHuman({ secret: SECRET, token: "t", fetch: answering({ success: true }) })).ok).toBe(true);
  });

  it("does not send an unknown address", async () => {
    const fetch = answering(good);
    await verifyHuman({ secret: SECRET, token: "t", ip: "unknown", fetch });
    expect(sent(fetch).has("remoteip")).toBe(false);
  });

  it("lets through when our own key is refused, unless told to fail closed", async () => {
    const wrongKey = { success: false, "error-codes": ["invalid-input-secret"] };
    expect(await verifyHuman({ secret: SECRET, token: "t", fetch: answering(wrongKey) })).toEqual({
      ok: true,
      reason: "our-key",
      codes: ["invalid-input-secret"],
    });
    expect((await verifyHuman({ secret: SECRET, token: "t", failClosed: true, fetch: answering(wrongKey) })).ok).toBe(false);
  });

  it("retries once with the same idempotency key when the call fails", async () => {
    const fetch = answering(new Error("network down"), good);
    expect((await verifyHuman({ secret: SECRET, token: "t", fetch })).reason).toBe("passed");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sent(fetch, 1).get("idempotency_key")).toBe(sent(fetch, 0).get("idempotency_key"));
  });

  it("retries on internal-error, then is open when Cloudflare never answers", async () => {
    const internal = { success: false, "error-codes": ["internal-error"] };
    const fetch = answering(internal, internal);
    expect(await verifyHuman({ secret: SECRET, token: "t", fetch })).toEqual({
      ok: true,
      reason: "unreachable",
      codes: ["internal-error"],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    const down = answering(new Error("a"), new Error("b"));
    expect(await verifyHuman({ secret: SECRET, token: "t", failClosed: true, fetch: down })).toEqual({
      ok: false,
      reason: "unreachable",
      codes: [],
    });
  });

  it("treats an answer that is not JSON as no answer", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("<html>502</html>", { status: 502 }));
    expect((await verifyHuman({ secret: SECRET, token: "t", fetch })).reason).toBe("unreachable");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("treats a JSON error from a gateway as no answer, and retries it", async () => {
    const gateway = () => new Response(JSON.stringify({ error: "Service Unavailable" }), { status: 503 });
    const fetch = vi.fn().mockResolvedValueOnce(gateway()).mockResolvedValueOnce(gateway());
    expect(await verifyHuman({ secret: SECRET, token: "t", fetch })).toEqual({ ok: true, reason: "unreachable", codes: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
    const recovers = vi.fn().mockResolvedValueOnce(gateway()).mockResolvedValueOnce(Response.json(good));
    expect((await verifyHuman({ secret: SECRET, token: "t", fetch: recovers })).reason).toBe("passed");
  });

  it("treats an OK reply without a yes or no as no answer", async () => {
    const fetch = answering({ hello: "world" }, { success: "true" });
    expect((await verifyHuman({ secret: SECRET, token: "t", failClosed: true, fetch })).reason).toBe("unreachable");
  });
});

describe("human pass", () => {
  const now = Date.UTC(2026, 0, 1);

  it("holds for its own address until it ends", () => {
    const pass = makeHumanPass(PASS_SECRET, "203.0.113.7", now)!;
    expect(isHumanPass(PASS_SECRET, pass, "203.0.113.7", now + 60_000)).toBe(true);
    expect(isHumanPass(PASS_SECRET, pass, "203.0.113.7", now + HUMAN_PASS_SECONDS * 1000)).toBe(false);
    expect(isHumanPass(PASS_SECRET, pass, "198.51.100.4", now)).toBe(false);
  });

  it("follows an IPv6 caller around its /64", () => {
    const pass = makeHumanPass(PASS_SECRET, "2001:db8:85a3::1", now)!;
    expect(isHumanPass(PASS_SECRET, pass, "2001:db8:85a3::ffff", now)).toBe(true);
    expect(isHumanPass(PASS_SECRET, pass, "2001:db8:85a4::1", now)).toBe(false);
  });

  it("refuses a stretched, altered or foreign pass", () => {
    const pass = makeHumanPass(PASS_SECRET, "203.0.113.7", now)!;
    const [expires, seal] = pass.split(".") as [string, string];
    expect(isHumanPass(PASS_SECRET, `${Number(expires) + 3600}.${seal}`, "203.0.113.7", now)).toBe(false);
    expect(isHumanPass(PASS_SECRET, `${expires}.${seal.replace(/.$/, (c) => (c === "A" ? "B" : "A"))}`, "203.0.113.7", now)).toBe(false);
    expect(isHumanPass(PASS_SECRET, `${pass}.extra`, "203.0.113.7", now)).toBe(false);
    expect(isHumanPass("q".repeat(32), pass, "203.0.113.7", now)).toBe(false);
    expect(isHumanPass(PASS_SECRET, "garbage", "203.0.113.7", now)).toBe(false);
    expect(isHumanPass(PASS_SECRET, undefined, "203.0.113.7", now)).toBe(false);
  });

  it("makes no pass with a short secret or a bad length", () => {
    expect(makeHumanPass("short", "203.0.113.7", now)).toBeNull();
    expect(makeHumanPass(PASS_SECRET, "203.0.113.7", now, 0)).toBeNull();
    expect(isHumanPass("short", "1.x", "203.0.113.7", now)).toBe(false);
  });

  it("makes and honours no pass for an unknown address", () => {
    for (const ip of ["unknown", "", "  "]) expect(makeHumanPass(PASS_SECRET, ip, now)).toBeNull();
    const expires = String(Math.floor(now / 1000) + 60);
    const forged = `${expires}.${"A".repeat(43)}`;
    expect(isHumanPass(PASS_SECRET, forged, "unknown", now)).toBe(false);
    const real = makeHumanPass(PASS_SECRET, "203.0.113.7", now)!;
    expect(isHumanPass(PASS_SECRET, real, "unknown", now)).toBe(false);
  });

  it("takes its own length", () => {
    const pass = makeHumanPass(PASS_SECRET, "203.0.113.7", now, 60)!;
    expect(isHumanPass(PASS_SECRET, pass, "203.0.113.7", now + 59_000)).toBe(true);
    expect(isHumanPass(PASS_SECRET, pass, "203.0.113.7", now + 60_000)).toBe(false);
  });
});
