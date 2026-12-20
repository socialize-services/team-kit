/**
 * "Somebody just signed in to a staff account from a device or a country it
 * has never used": told to the team the moment it happens, so a stolen
 * password is noticed in minutes, not at the end of the month.
 *
 * Each sign-in is noted in the app's own Supabase, in `sign_in_sightings`
 * (`sql/sign-in.sql`): which device and which country, never the address
 * itself. The note, the "have we seen this before?" answer and the taking
 * of the alert are one call (`note_sign_in`) under a lock on the user, so two
 * sign-ins from somewhere new at the same moment send one card, never two.
 * An account's first sign-in is told too, so a stolen password used before
 * the owner's own first sign-in does not slip in as "known": the day an app
 * takes this up, each account rings once. A card that surely did not go out
 * is handed back (`missed_sign_in`), and the next sign-in from that device or
 * country sends it; one that may have gone out is never sent again.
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
import type { NotifyEvent } from "./notify.js";
import { errorText } from "./error-text.js";
import { callRest, tell, type DbConfig } from "./rest.js";
import { callerIp } from "./limit.js";

export type { DbConfig } from "./rest.js";

/** Where a request came from, as Vercel tells it in its request headers. */
export interface Seen {
  ip: string;
  agent: string | null;
  /** Vercel encodes a city's non-ASCII letters (RFC 3986); `placeOf` decodes them. */
  city: string | null;
  /** Two letters, ISO 3166-1. */
  country: string | null;
}

/**
 * What `note_sign_in` said about this sign-in. New means the team has not
 * been told of it and no other sign-in's card about it is on its way: a
 * sighting that says new holds the alert, and its caller sends the card.
 */
export interface Sighting {
  /** The account's first sign-in since the watch began: told like a new device. */
  firstSeen: boolean;
  newDevice: boolean;
  newCountry: boolean;
}

export function seenFrom(headers: Pick<Headers, "get">): Seen {
  return {
    ip: callerIp(headers),
    agent: headers.get("user-agent"),
    city: headers.get("x-vercel-ip-city"),
    country: headers.get("x-vercel-ip-country"),
  };
}

const PLATFORMS: [RegExp, string][] = [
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
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/CriOS|Chrome\//, "Chrome"],
  [/FxiOS|Firefox\//, "Firefox"],
  [/Safari\//, "Safari"],
];

/** "iPhone · Safari" from a user agent; null when it says nothing we know. */
export function deviceOf(agent: string | null | undefined): string | null {
  if (!agent) return null;
  const platform = PLATFORMS.find(([pattern]) => pattern.test(agent))?.[1];
  const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1];
  const parts = [platform, browser].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** "Doha, QA", "QA", or null. */
export function placeOf(seen: Pick<Seen, "city" | "country">): string | null {
  let city = seen.city?.trim() || null;
  if (city) {
    try {
      city = decodeURIComponent(city);
    } catch {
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
} as const;

export function newDeviceId(): string {
  return randomUUID();
}

/** How the device is filed: a hash of its cookie, or its kind when there is none. */
function deviceKey(deviceId: string | undefined, device: string | null): string {
  const id = deviceId?.trim();
  if (id) return `id:${createHash("sha256").update(id).digest("hex").slice(0, 40)}`;
  return `kind:${device ?? "unknown"}`;
}

function sightingOf(body: unknown): Sighting | null {
  const row = Array.isArray(body) ? body[0] : body;
  if (!row || typeof row !== "object") return null;
  const { first_seen, new_device, new_country } = row as Record<string, unknown>;
  if (typeof first_seen !== "boolean" || typeof new_device !== "boolean" || typeof new_country !== "boolean") return null;
  return { firstSeen: first_seen, newDevice: new_device, newCountry: new_country };
}

type SightingInput = { userId: string; seen: Seen; deviceId?: string };

/** Who, which device and which country, as both database functions take them. */
function sightingArgs(input: SightingInput) {
  const device = deviceOf(input.seen.agent);
  return {
    device,
    place: { p_user: input.userId, p_device_key: deviceKey(input.deviceId, device), p_country: input.seen.country?.trim() ?? "" },
  };
}

/**
 * Notes one sign-in and says whether its device or country is new for the
 * account. A sighting that says new holds the alert: send its card, then
 * `told_sign_in`, or `missed_sign_in` when it did not go out (`watchSignIn`
 * does all three). Never throws.
 */
export async function noteSighting(
  config: DbConfig,
  input: SightingInput,
): Promise<{ ok: true; sighting: Sighting } | { ok: false; error: string }> {
  if (!input.userId?.trim()) return { ok: false, error: "No user to note the sign-in for." };
  const { device, place } = sightingArgs(input);
  const answer = await callRest(config, "rpc/note_sign_in", {
    method: "POST",
    body: JSON.stringify({ ...place, p_device: device }),
  });
  const sighting = answer.ok ? sightingOf(answer.body) : null;
  if (sighting) return { ok: true, sighting };
  const error = answer.ok ? "note_sign_in answered something we do not read." : answer.error;
  tell(config, "sign-in", error);
  return { ok: false, error };
}

export interface SignInAlert {
  /** The person's name as the team knows it. */
  name: string;
  email?: string;
  role?: string;
  userId?: string;
  seen: Seen;
  sighting: Sighting;
  at?: Date;
  /** Defaults to Doha's. */
  timeZone?: string;
  /** Where the team can act on it: the person's page, the sessions list. */
  link?: { label: string; url: string };
  /** Defaults to the team. */
  to?: NotifyEvent["to"];
}

function whenOf(at: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(at);
  } catch {
    return at.toISOString();
  }
}

/** The card for a sign-in from somewhere new, ready for `notify` or the app's own sender. */
export function signInEvent(input: SignInAlert): NotifyEvent {
  const { firstSeen, newDevice, newCountry } = input.sighting;
  const what = newDevice && newCountry ? "from a new device and country" : newCountry ? "from a new country" : "from a new device";
  const place = placeOf(input.seen);
  return {
    to: input.to ?? "team",
    key: "login.new_device",
    emoji: "🔐",
    title: firstSeen ? `${input.name} signed in for the first time on record` : `${input.name} signed in ${what}`,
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

export interface WatchInput extends Omit<SignInAlert, "sighting" | "userId"> {
  userId: string;
  /** The `DEVICE_COOKIE` value; without it the device's kind stands in. */
  deviceId?: string;
}

/**
 * Notes a sign-in and, on the account's first sign-in or from a device or a
 * country new to it, sends the card through `send`: the kit's `notify`, or HQ's own
 * sender inside HQ. A card is never sent twice. One the sender refuses
 * (`ok: false`) or that reached no room (`sent: 0`) is handed back, and the
 * next sign-in from that device or country sends it. One that may have gone
 * out all the same (the sender threw, or answered `unsure: true` because the
 * line dropped) is not sent again: it is reported to `onError`. Call it
 * after the sign-in has succeeded, off the answer's path (`after()` in
 * Next.js). Never throws.
 *
 * `ok: false, alerted: true` means the card went out but could not be marked
 * told; it is still never sent again.
 *
 * ```ts
 * after(() => watchSignIn(db, { userId, name, email, seen: seenFrom(await headers()), deviceId },
 *   (event) => notify(hub, event)));
 * ```
 */
export async function watchSignIn(
  config: DbConfig,
  input: WatchInput,
  send: (event: NotifyEvent) => Promise<unknown>,
): Promise<{ ok: boolean; alerted: boolean; sighting?: Sighting; error?: string }> {
  const noted = await noteSighting(config, input);
  if (!noted.ok) return { ok: false, alerted: false, error: noted.error };
  const { sighting } = noted;
  if (!(sighting.firstSeen || sighting.newDevice || sighting.newCountry)) return { ok: true, alerted: false, sighting };
  const place = JSON.stringify(sightingArgs(input).place);
  const failed = await sendCard(send, signInEvent({ ...input, sighting }));
  if (failed?.unsure) {
    const error = `${failed.error} The card may have gone out, so it will not ring again.`;
    tell(config, "sign-in", error);
    return { ok: false, alerted: false, sighting, error };
  }
  if (failed === undefined) {
    const told = await callRest(config, "rpc/told_sign_in", { method: "POST", body: place });
    if (told.ok && told.body === true) return { ok: true, alerted: true, sighting };
    const error = told.ok ? "told_sign_in found no sighting to mark." : told.error;
    tell(config, "sign-in", error);
    return { ok: false, alerted: true, sighting, error };
  }
  const missed = await callRest(config, "rpc/missed_sign_in", { method: "POST", body: place });
  const kept = missed.ok && missed.body === true;
  const lost = missed.ok ? "missed_sign_in found no sighting to hand back." : missed.error;
  const error = kept ? failed.error : `${failed.error} The alert could not be handed back, so it will not ring again: ${lost}`;
  tell(config, "sign-in", error);
  return { ok: false, alerted: false, sighting, error };
}

/**
 * Why the card reached nobody, or undefined when it went out. `unsure` when
 * it may have gone out all the same: the sender threw, or said the line
 * dropped.
 */
async function sendCard(
  send: (event: NotifyEvent) => Promise<unknown>,
  event: NotifyEvent,
): Promise<{ error: string; unsure: boolean } | undefined> {
  let result: unknown;
  try {
    result = await send(event);
  } catch (caught) {
    return { error: errorText(caught), unsure: true };
  }
  if (!result || typeof result !== "object") return undefined;
  const { ok, sent, missing, error, unsure } = result as Record<string, unknown>;
  if (ok === false) return { error: String(error ?? "The sender said no."), unsure: unsure === true };
  if (sent !== 0) return undefined;
  const rooms = Array.isArray(missing) && missing.length ? ` (no ${missing.join(", no ")})` : "";
  return { error: `No room heard the card${rooms}.`, unsure: false };
}
