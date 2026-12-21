/**
 * Is a person behind this form? Cloudflare Turnstile, checked on the server.
 *
 * The browser shows the widget and hands the app a token; the server asks
 * Cloudflare's siteverify whether the token is good, was made for this form
 * (`action`) and on this site (`hostname`). Cloudflare's server-side
 * validation page says a token lives 300 seconds, holds at most 2048
 * characters and is meant for one check, and that a retry should send the
 * same `idempotency_key`, which this module does.
 *
 * When Cloudflare cannot be reached, or turns our own key down, a real
 * person should not lose their booking, so the answer is open by default
 * (`reason` says why, for the app's error tracker) unless `failClosed` is
 * asked. A token Cloudflare refused is always closed.
 *
 * After one good check the app may hand the browser a human pass: a sealed
 * cookie bound to the caller's address, so a chat does not ask for a fresh
 * widget on every message. The app names the cookie.
 *
 * Server only. Never throws. The secret is passed in; nothing here reads the
 * environment.
 */
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { addressKey } from "./limit.js";
/** Cloudflare's siteverify endpoint. */
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The longest token Cloudflare issues. */
export const TOKEN_MAX_LENGTH = 2048;
/** How long a human pass lasts by default: two hours. */
export const HUMAN_PASS_SECONDS = 2 * 60 * 60;
/** Codes that mean our secret key is wrong, not the visitor. */
const OUR_KEY = new Set(["missing-input-secret", "invalid-input-secret"]);
function verdict(ok, reason, codes = []) {
    return { ok, reason, codes };
}
/**
 * Ask Cloudflare whether the token is a person's, made for this form on this
 * site. One retry, with the same idempotency key, when the call fails or
 * Cloudflare answers `internal-error`.
 *
 * ```ts
 * const human = await verifyHuman({
 *   secret: process.env.TURNSTILE_SECRET_KEY,
 *   token: form.get("human"),
 *   action: "booking",
 *   ip: callerIp(await headers()),
 * });
 * if (!human.ok) return { error: "Please confirm you are human." };
 * ```
 */
export async function verifyHuman(check) {
    const open = !check.failClosed;
    if (typeof check.secret !== "string" || !check.secret)
        return verdict(open, "no-secret");
    const token = check.token;
    if (typeof token !== "string" || !token || token.length > TOKEN_MAX_LENGTH)
        return verdict(false, "no-token");
    const body = new URLSearchParams({ secret: check.secret, response: token, idempotency_key: randomUUID() });
    if (check.ip && check.ip !== "unknown")
        body.set("remoteip", check.ip);
    const send = check.fetch ?? fetch;
    const timeoutMs = check.timeoutMs ?? 10_000;
    let answer = null;
    for (let attempt = 0; attempt < 2; attempt++) {
        answer = await ask(send, body, timeoutMs);
        if (answer && !codesOf(answer).includes("internal-error"))
            break;
    }
    if (!answer || codesOf(answer).includes("internal-error"))
        return verdict(open, "unreachable", answer ? codesOf(answer) : []);
    const codes = codesOf(answer);
    if (codes.some((code) => OUR_KEY.has(code)))
        return verdict(open, "our-key", codes);
    if (answer.success !== true)
        return verdict(false, "refused", codes);
    if (check.action !== undefined && answer.action !== check.action)
        return verdict(false, "wrong-action", codes);
    if (check.hostname !== undefined) {
        const hosts = typeof check.hostname === "string" ? [check.hostname] : check.hostname;
        if (typeof answer.hostname !== "string" || !hosts.includes(answer.hostname))
            return verdict(false, "wrong-host", codes);
    }
    return verdict(true, "passed", codes);
}
async function ask(send, body, timeoutMs) {
    try {
        const response = await send(SITEVERIFY_URL, {
            method: "POST",
            body,
            cache: "no-store",
            signal: AbortSignal.timeout(timeoutMs),
        });
        // A gateway error with a JSON body is no answer: only an OK reply that
        // says yes or no counts, so anything else is retried, then unreachable.
        if (!response.ok)
            return null;
        const parsed = await response.json();
        if (!parsed || typeof parsed !== "object")
            return null;
        return typeof parsed.success === "boolean" ? parsed : null;
    }
    catch {
        return null;
    }
}
function codesOf(answer) {
    const codes = answer["error-codes"];
    return Array.isArray(codes) ? codes.filter((code) => typeof code === "string") : [];
}
const SECRET_LENGTH = 32;
const PASS = /^(\d{1,12})\.([A-Za-z0-9_-]{43})$/;
function knownAddress(ip) {
    if (typeof ip !== "string")
        return false;
    const trimmed = ip.trim();
    return trimmed !== "" && trimmed !== "unknown";
}
function passSeal(secret, expires, ip) {
    return createHmac("sha256", secret).update(`human-pass\n${expires}\n${addressKey(ip)}`).digest("base64url");
}
/**
 * A human pass for the caller who just passed `verifyHuman`: when it ends
 * and a seal over that time and the caller's address (an IPv6 caller by its
 * /64), made with a secret of the app's own (32 characters or more). Null
 * when the secret is shorter: set no cookie, check each time. Null too when
 * the address is unknown, so one pass never covers every unknown caller.
 */
export function makeHumanPass(secret, ip, now = Date.now(), seconds = HUMAN_PASS_SECONDS) {
    if (typeof secret !== "string" || secret.length < SECRET_LENGTH)
        return null;
    if (!knownAddress(ip))
        return null;
    if (!Number.isFinite(seconds) || seconds <= 0)
        return null;
    const expires = String(Math.floor(now / 1000) + Math.floor(seconds));
    return `${expires}.${passSeal(secret, expires, ip)}`;
}
/** Whether the cookie is a pass this secret sealed, for this address, still in date. */
export function isHumanPass(secret, value, ip, now = Date.now()) {
    if (typeof secret !== "string" || secret.length < SECRET_LENGTH || typeof value !== "string")
        return false;
    if (!knownAddress(ip))
        return false;
    const match = PASS.exec(value.trim());
    if (!match?.[1] || !match[2])
        return false;
    if (Number(match[1]) * 1000 <= now)
        return false;
    const expected = Buffer.from(passSeal(secret, match[1], ip));
    const given = Buffer.from(match[2]);
    return given.length === expected.length && timingSafeEqual(given, expected);
}
