/**
 * "Somebody just signed in to a staff account from a device or a country it
 * has never used": told to the team the moment it happens, so a stolen
 * password is noticed in minutes, not at the end of the month.
 *
 * Each sign-in is noted in the app's own Supabase, in `sign_in_sightings`
 * (`sql/sign-in.sql`): which device and which country, never the address
 * itself. The note and the "have we seen this before?" answer are one call
 * (`note_sign_in`) under a lock on the user, so two sign-ins at the same
 * moment cannot both be first. An account's very first sign-in is not told:
 * otherwise the day an app takes this up, every account would ring. A
 * sighting is marked told (`told_sign_in`) only once its card is out, so an
 * alert that did not reach the team rings again at the next sign-in from that
 * device or country: two cards are better than none.
 *
 * A device is known by a long random id in its own cookie (`DEVICE_COOKIE`,
 * `newDeviceId`), kept as a hash. Without one, the device's kind ("Windows ·
 * Chrome") stands in, which notices a new kind of device but not a second
 * laptop of the same kind.
 *
 * Server only. Never throws: a sign-in never fails because the watch could
 * not be kept, and `onError` hears when it could not.
 */
import { createHash, randomUUID } from "node:crypto";
import { errorText } from "./error-text.js";
import { callRest, tell } from "./rest.js";
import { callerIp } from "./limit.js";
export function seenFrom(headers) {
    return {
        ip: callerIp(headers),
        agent: headers.get("user-agent"),
        city: headers.get("x-vercel-ip-city"),
        country: headers.get("x-vercel-ip-country"),
    };
}
const PLATFORMS = [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, "Android"],
    [/Windows/, "Windows"],
    [/Macintosh|Mac OS X/, "Mac"],
    [/CrOS/, "Chromebook"],
    [/Linux/, "Linux"],
];
// Order matters: Edge, Opera and Samsung Internet all say "Chrome" too, and
// every one of them says "Safari".
const BROWSERS = [
    [/Edg(e|A|iOS)?\//, "Edge"],
    [/OPR\/|Opera/, "Opera"],
    [/SamsungBrowser\//, "Samsung Internet"],
    [/CriOS|Chrome\//, "Chrome"],
    [/FxiOS|Firefox\//, "Firefox"],
    [/Safari\//, "Safari"],
];
/** "iPhone · Safari" from a user agent; null when it says nothing we know. */
export function deviceOf(agent) {
    if (!agent)
        return null;
    const platform = PLATFORMS.find(([pattern]) => pattern.test(agent))?.[1];
    const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1];
    const parts = [platform, browser].filter(Boolean);
    return parts.length ? parts.join(" · ") : null;
}
/** "Doha, QA", "QA", or null. */
export function placeOf(seen) {
    let city = seen.city?.trim() || null;
    if (city) {
        try {
            city = decodeURIComponent(city);
        }
        catch {
            // Left as it came.
        }
    }
    const parts = [city, seen.country?.trim() || null].filter(Boolean);
    return parts.length ? parts.join(", ") : null;
}
/**
 * The cookie that tells one device from another: set it when it is missing,
 * on every sign-in page or after every sign-in.
 *
 * ```ts
 * const jar = await cookies();
 * const deviceId = jar.get(DEVICE_COOKIE.name)?.value ?? newDeviceId();
 * jar.set(DEVICE_COOKIE.name, deviceId, DEVICE_COOKIE);
 * ```
 */
export const DEVICE_COOKIE = {
    name: "device_id",
    /** 400 days, the longest a browser keeps a cookie. */
    maxAge: 400 * 24 * 60 * 60,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
};
export function newDeviceId() {
    return randomUUID();
}
/** How the device is filed: a hash of its cookie, or its kind when there is none. */
function deviceKey(deviceId, device) {
    const id = deviceId?.trim();
    if (id)
        return `id:${createHash("sha256").update(id).digest("hex").slice(0, 40)}`;
    return `kind:${device ?? "unknown"}`;
}
function sightingOf(body) {
    const row = Array.isArray(body) ? body[0] : body;
    if (!row || typeof row !== "object")
        return null;
    const { first_seen, new_device, new_country } = row;
    if (typeof first_seen !== "boolean" || typeof new_device !== "boolean" || typeof new_country !== "boolean")
        return null;
    return { firstSeen: first_seen, newDevice: new_device, newCountry: new_country };
}
/** Who, which device and which country, as both database functions take them. */
function sightingArgs(input) {
    const device = deviceOf(input.seen.agent);
    return {
        device,
        place: { p_user: input.userId, p_device_key: deviceKey(input.deviceId, device), p_country: input.seen.country?.trim() ?? "" },
    };
}
/**
 * Notes one sign-in and says whether its device or country is new for the
 * account. Never throws.
 */
export async function noteSighting(config, input) {
    if (!input.userId?.trim())
        return { ok: false, error: "No user to note the sign-in for." };
    const { device, place } = sightingArgs(input);
    const answer = await callRest(config, "rpc/note_sign_in", {
        method: "POST",
        body: JSON.stringify({ ...place, p_device: device }),
    });
    const sighting = answer.ok ? sightingOf(answer.body) : null;
    if (sighting)
        return { ok: true, sighting };
    const error = answer.ok ? "note_sign_in answered something we do not read." : answer.error;
    tell(config, "sign-in", error);
    return { ok: false, error };
}
function whenOf(at, timeZone) {
    try {
        return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(at);
    }
    catch {
        return at.toISOString();
    }
}
/** The card for a sign-in from somewhere new, ready for `notify` or the app's own sender. */
export function signInEvent(input) {
    const { newDevice, newCountry } = input.sighting;
    const what = newDevice && newCountry ? "a new device and country" : newCountry ? "a new country" : "a new device";
    const place = placeOf(input.seen);
    return {
        to: input.to ?? "team",
        key: "login.new_device",
        emoji: "🔐",
        title: `${input.name} signed in from ${what}`,
        subtitle: "If it was not them, change their password and sign them out everywhere.",
        lines: [
            { icon: "🕒", label: "When", value: whenOf(input.at ?? new Date(), input.timeZone ?? "Asia/Qatar") },
            { icon: "📍", label: "From", value: place ? `${place} · ${input.seen.ip}` : input.seen.ip },
            { icon: "📱", label: "Device", value: deviceOf(input.seen.agent) ?? "Unknown device" },
            ...(input.email ? [{ icon: "🔑", label: "Account", value: input.email }] : []),
            ...(input.role ? [{ icon: "👤", label: "Role", value: input.role }] : []),
        ],
        ...(input.link ? { link: input.link } : {}),
        ...(input.userId ? { about: { kind: "user", id: input.userId } } : {}),
    };
}
/**
 * Notes a sign-in and, when the device or the country is new for a known
 * account, sends the card through `send`: the kit's `notify`, or HQ's own
 * sender inside HQ. Once the card is out the sighting is marked told; a card
 * that fails is not marked, and the next sign-in from there sends it again.
 * Call it after the sign-in has succeeded, off the answer's path (`after()`
 * in Next.js). Never throws.
 *
 * `ok: false, alerted: true` means the card went out but could not be marked
 * told, so the next sign-in from there may send it twice.
 *
 * ```ts
 * after(() => watchSignIn(db, { userId, name, email, seen: seenFrom(await headers()), deviceId },
 *   (event) => notify(hub, event)));
 * ```
 */
export async function watchSignIn(config, input, send) {
    const noted = await noteSighting(config, input);
    if (!noted.ok)
        return { ok: false, alerted: false, error: noted.error };
    const { sighting } = noted;
    if (sighting.firstSeen || !(sighting.newDevice || sighting.newCountry))
        return { ok: true, alerted: false, sighting };
    let error;
    try {
        const result = await send(signInEvent({ ...input, sighting }));
        if (result && typeof result === "object" && result.ok === false) {
            error = String(result.error ?? "The sender said no.");
        }
    }
    catch (caught) {
        error = errorText(caught);
    }
    if (error !== undefined) {
        tell(config, "sign-in", error);
        return { ok: false, alerted: false, sighting, error };
    }
    const told = await callRest(config, "rpc/told_sign_in", {
        method: "POST",
        body: JSON.stringify(sightingArgs(input).place),
    });
    if (told.ok && told.body === true)
        return { ok: true, alerted: true, sighting };
    const missed = told.ok ? "told_sign_in found no sighting to mark." : told.error;
    tell(config, "sign-in", missed);
    return { ok: false, alerted: true, sighting, error: missed };
}
