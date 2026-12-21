/**
 * How many times something may be tried before the door closes for a while:
 * a password, a two-step code, a reset mail, a public form.
 *
 * The count lives in the app's own Supabase, in `auth_attempts`, judged and
 * written in one call (`take_attempt`) under a lock on the bucket, so a burst
 * of parallel tries queues and each sees the ones before it. Memory would not
 * do: each serverless request may be a different machine, and an in-memory
 * counter resets itself for an attacker every few tries. The table and the
 * function are in `sql/limit.sql`; most of the house apps already hold
 * them.
 *
 * The wait grows with the tries: a person who mistypes twice notices
 * nothing, while somebody working through a password list is stopped within
 * seconds and kept out for an hour. A refused try is not counted, so waiting
 * out the wait works, and a door that counts only failures clears its
 * buckets when the try succeeds, so a good password costs nothing.
 *
 * A password door counts the account, so somebody who knows a staff email
 * could keep its owner out by typing wrong passwords. A browser that has
 * signed in to the account carries a sealed cookie (`deviceToken`), and its
 * tries count on their own (`trustedDevice`), so wrong passwords typed
 * anywhere else never lock its owner out: OWASP's "device cookies".
 *
 * Server only. Never throws: when the counter cannot be reached the door
 * stays open (locking everybody out because a table is down is the worse
 * failure) unless it was asked to fail closed, and `onError` hears it either
 * way, since an open door nobody knows about is a lock that quietly stopped
 * working.
 */
import { type DbConfig } from "./rest.js";
export type { DbConfig } from "./rest.js";
/** After `after` tries in the window, wait `waitSeconds` from the newest. */
export interface Step {
    after: number;
    waitSeconds: number;
}
/**
 * Go ahead (the try is counted), or wait. `paused` marks a door asked to
 * fail closed whose counter could not be reached: say so in your own words,
 * not "too many tries".
 */
export type Verdict = {
    allowed: true;
} | {
    allowed: false;
    waitSeconds: number;
    paused?: true;
};
export interface TakeOptions {
    /** Defaults to the password door's `LOGIN_STEPS`. */
    steps?: readonly Step[];
    /** Tries older than this stop counting. Defaults to `WINDOW_MINUTES`. */
    windowMinutes?: number;
    /** Refuse instead of letting the try through when the counter cannot be reached. */
    failClosed?: boolean;
}
/** A minute after 5 tries, a quarter of an hour after 10, an hour after 15. */
export declare const LOGIN_STEPS: readonly Step[];
/**
 * An address's steps on a password door: a minute after 20 tries in the
 * hour, a quarter of an hour after 40, an hour after 60. Looser than an
 * account's, since an office or a phone network puts many people behind one
 * address, and a passed sign-in gives its try back (`passedLogin`).
 */
export declare const ADDRESS_STEPS: readonly Step[];
export declare const WINDOW_MINUTES = 60;
/**
 * One try at a door, judged and counted in one step. Never throws.
 *
 * ```ts
 * const verdict = await takeAttempt(db, `two-step:${user.id}`);
 * if (!verdict.allowed) return `Too many tries. Try again ${waitLabel(verdict.waitSeconds)}.`;
 * ```
 */
export declare function takeAttempt(config: DbConfig, bucket: string, options?: TakeOptions): Promise<Verdict>;
/**
 * Several buckets for one try, in order, stopping at the first refusal, so a
 * refused try is counted nowhere further. Put the widest bucket first (the
 * address, then the account): a flood from one address is stopped there and
 * never fills a real person's own count. `loginBuckets` gives that order.
 */
export declare function takeAll(config: DbConfig, buckets: readonly string[], options?: TakeOptions): Promise<Verdict>;
/**
 * True the first time in a stretch, false after: a warning told once a day,
 * not once an event. The same locked count as a door's, so two calls at the
 * same moment cannot both be first. True when the counter cannot be read.
 */
export declare function firstInStretch(config: DbConfig, bucket: string, seconds: number): Promise<boolean>;
/** Signed in, so the slate is wiped: one bucket or several. Never throws. */
export declare function clearAttempts(config: DbConfig, buckets: string | readonly string[]): Promise<{
    ok: boolean;
    error?: string;
}>;
/**
 * Gives back a bucket's newest try (`refund_attempt`, under the same lock as
 * the count): the try that just passed costs nothing, while the failures
 * around it keep counting. Never throws.
 */
export declare function refundAttempt(config: DbConfig, bucket: string): Promise<{
    ok: boolean;
    error?: string;
}>;
/**
 * Deletes tries older than `olderThanHours` (48 by default), for a nightly
 * job: refused, counted and forgotten tries alike. Never under 24 hours,
 * since a reset door counts by the day. Never throws.
 */
export declare function pruneAttempts(config: DbConfig, olderThanHours?: number): Promise<{
    ok: boolean;
    error?: string;
}>;
/**
 * The steps and window for "`tries` per `minutes`" on an ordinary door (a
 * chat, a public form): `takeAttempt(db, bucket, cap(20, 10))`.
 */
export declare function cap(tries: number, minutes: number): TakeOptions;
/**
 * The address a request came from. On Vercel `x-vercel-forwarded-for` and
 * `x-forwarded-for` both hold the caller's own address: Vercel's request
 * headers page says it overwrites them to stop spoofing, and that only
 * `x-forwarded-for` can be rewritten by a proxy put in front of Vercel, so
 * Vercel's own header is read first. Off Vercel it is whatever the proxy sent.
 */
export declare function callerIp(headers: Pick<Headers, "get">): string;
/**
 * An address as one bucket counts it: IPv4 whole, IPv6 by its /64, since
 * one home or one server is handed a whole /64 and could walk through it.
 */
export declare function addressKey(ip: string): string;
/**
 * The cookie that marks a browser which has signed in to an account, set
 * after every passed sign-in with a fresh `deviceToken`. Not `DEVICE_COOKIE`
 * from `/signin`, which tells devices apart for the alert and proves nothing.
 *
 * ```ts
 * const token = deviceToken(process.env.LOGIN_DEVICE_SECRET!, email);
 * if (token) (await cookies()).set({ ...LOGIN_DEVICE_COOKIE, value: token });
 * ```
 */
export declare const LOGIN_DEVICE_COOKIE: {
    readonly name: "login_device";
    /** 400 days, the longest a browser keeps a cookie. */
    readonly maxAge: number;
    readonly httpOnly: true;
    readonly secure: true;
    readonly sameSite: "lax";
    readonly path: "/";
};
/** A device id that `trustedDevice` found sealed for the account being tried. */
export type TrustedDevice = string & {
    readonly __trusted: "trustedDevice";
};
/**
 * A new device cookie for the account that just signed in: a random id and
 * its seal, made with a secret of the app's own (32 characters or more) and
 * bound to the email, so it vouches for that account alone and nobody without
 * the secret can make one. Null when the secret is shorter: set no cookie.
 */
export declare function deviceToken(secret: string, email: string): string | null;
/**
 * The device's id when its cookie was sealed with this secret for this email,
 * otherwise null (no cookie, another account's, a forged or a broken one):
 * pass it to `takeLogin` as `device`.
 */
export declare function trustedDevice(secret: string, email: string, token: string | null | undefined): TrustedDevice | null;
/** One try at a password door: the email typed and the caller's address (`callerIp`). */
export interface LoginTry {
    email: string;
    ip: string;
    /**
     * What `trustedDevice` read from the browser's `LOGIN_DEVICE_COOKIE`: its
     * tries are counted on their own instead of the account's.
     */
    device?: TrustedDevice | null;
    /** The door's word, first in each bucket. Defaults to "login". */
    door?: string;
}
/**
 * A password door's two buckets, widest first, as `takeLogin` takes them:
 * the address, so a list of accounts cannot be walked, then the account, so
 * one inbox cannot be worked through from many addresses, or, from a browser
 * that has signed in to the account, that browser alone. Each has its own
 * word (`ip:`, `email:`, `device:`), so nothing typed into the email box can
 * land in another bucket and lock somebody else out.
 */
export declare function loginBuckets(attempt: LoginTry): [string, string];
/**
 * A password try, counted by the address (`ADDRESS_STEPS`) and then by the
 * account (`LOGIN_STEPS`), or by the browser alone when it has signed in to
 * the account before (`device`). An address that is refused never reaches
 * the second count, so a flood from one place cannot lock a real person out;
 * a try the second count refuses still counts against its address. Never
 * throws.
 *
 * ```ts
 * const secret = process.env.LOGIN_DEVICE_SECRET!;
 * const jar = await cookies();
 * const device = trustedDevice(secret, email, jar.get(LOGIN_DEVICE_COOKIE.name)?.value);
 * const attempt = { email, ip: callerIp(await headers()), device };
 * const verdict = await takeLogin(db, attempt);
 * if (!verdict.allowed) return `Too many tries. Try again ${waitLabel(verdict.waitSeconds)}.`;
 * // ...the password was right:
 * await passedLogin(db, attempt);
 * const token = deviceToken(secret, email);
 * if (token) jar.set({ ...LOGIN_DEVICE_COOKIE, value: token });
 * ```
 */
export declare function takeLogin(config: DbConfig, attempt: LoginTry, options?: Pick<TakeOptions, "failClosed">): Promise<Verdict>;
/**
 * The password was right: the count the try was taken from (the account's,
 * or the browser's) is wiped, and the address gets back only the try this
 * sign-in cost. Wiping the address too would let somebody who holds one good
 * account clear it between guesses at others, and a sign-in from a known
 * browser leaves the account's count alone, so whoever is guessing elsewhere
 * gets no fresh start. Never throws.
 */
export declare function passedLogin(config: DbConfig, attempt: LoginTry): Promise<{
    ok: boolean;
    error?: string;
}>;
/** "in about a minute" reads better than "in 63 seconds". */
export declare function waitLabel(seconds: number): string;
