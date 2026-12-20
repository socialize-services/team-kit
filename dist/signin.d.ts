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
import type { NotifyEvent } from "./notify.js";
import { type DbConfig } from "./rest.js";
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
export declare function seenFrom(headers: Pick<Headers, "get">): Seen;
/** "iPhone · Safari" from a user agent; null when it says nothing we know. */
export declare function deviceOf(agent: string | null | undefined): string | null;
/** "Doha, QA", "QA", or null. */
export declare function placeOf(seen: Pick<Seen, "city" | "country">): string | null;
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
export declare const DEVICE_COOKIE: {
    readonly name: "device_id";
    /** 400 days, the longest a browser keeps a cookie. */
    readonly maxAge: number;
    readonly httpOnly: true;
    readonly secure: true;
    readonly sameSite: "lax";
    readonly path: "/";
};
export declare function newDeviceId(): string;
type SightingInput = {
    userId: string;
    seen: Seen;
    deviceId?: string;
};
/**
 * Notes one sign-in and says whether its device or country is new for the
 * account. A sighting that says new holds the alert: send its card, then
 * `told_sign_in`, or `missed_sign_in` when it did not go out (`watchSignIn`
 * does all three). Never throws.
 */
export declare function noteSighting(config: DbConfig, input: SightingInput): Promise<{
    ok: true;
    sighting: Sighting;
} | {
    ok: false;
    error: string;
}>;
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
    link?: {
        label: string;
        url: string;
    };
    /** Defaults to the team. */
    to?: NotifyEvent["to"];
}
/** The card for a sign-in from somewhere new, ready for `notify` or the app's own sender. */
export declare function signInEvent(input: SignInAlert): NotifyEvent;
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
export declare function watchSignIn(config: DbConfig, input: WatchInput, send: (event: NotifyEvent) => Promise<unknown>): Promise<{
    ok: boolean;
    alerted: boolean;
    sighting?: Sighting;
    error?: string;
}>;
