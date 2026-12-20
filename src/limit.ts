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
 * Server only. Never throws: when the counter cannot be reached the door
 * stays open (locking everybody out because a table is down is the worse
 * failure) unless it was asked to fail closed, and `onError` hears it either
 * way, since an open door nobody knows about is a lock that quietly stopped
 * working.
 */

import { callRest, tell, type DbConfig } from "./rest.js";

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
export type Verdict = { allowed: true } | { allowed: false; waitSeconds: number; paused?: true };

export interface TakeOptions {
  /** Defaults to the password door's `LOGIN_STEPS`. */
  steps?: readonly Step[];
  /** Tries older than this stop counting. Defaults to `WINDOW_MINUTES`. */
  windowMinutes?: number;
  /** Refuse instead of letting the try through when the counter cannot be reached. */
  failClosed?: boolean;
}

/** A minute after 5 tries, a quarter of an hour after 10, an hour after 15. */
export const LOGIN_STEPS: readonly Step[] = [
  { after: 5, waitSeconds: 60 },
  { after: 10, waitSeconds: 15 * 60 },
  { after: 15, waitSeconds: 60 * 60 },
];

/**
 * An address's steps on a password door: a minute after 20 tries in the
 * hour, a quarter of an hour after 40, an hour after 60. Looser than an
 * account's, since an office or a phone network puts many people behind one
 * address, and a passed sign-in gives its try back (`passedLogin`).
 */
export const ADDRESS_STEPS: readonly Step[] = [
  { after: 20, waitSeconds: 60 },
  { after: 40, waitSeconds: 15 * 60 },
  { after: 60, waitSeconds: 60 * 60 },
];

export const WINDOW_MINUTES = 60;

/** The functions' names, as `sql/limit.sql` makes them. */
const TAKE = "rpc/take_attempt";
const REFUND = "rpc/refund_attempt";

/** The door a bucket belongs to, its first word: what `onError` is told instead of the bucket. */
function doorOf(bucket: string): string {
  return bucket.split(":")[0] || "limit";
}

/**
 * One try at a door, judged and counted in one step. Never throws.
 *
 * ```ts
 * const verdict = await takeAttempt(db, `two-step:${user.id}`);
 * if (!verdict.allowed) return `Too many tries. Try again ${waitLabel(verdict.waitSeconds)}.`;
 * ```
 */
export async function takeAttempt(config: DbConfig, bucket: string, options: TakeOptions = {}): Promise<Verdict> {
  const steps = options.steps ?? LOGIN_STEPS;
  const answer = await callRest(config, TAKE, {
    method: "POST",
    body: JSON.stringify({
      p_bucket: bucket,
      p_window_minutes: Math.ceil(options.windowMinutes ?? WINDOW_MINUTES),
      p_after: steps.map((step) => Math.floor(step.after)),
      p_wait_seconds: steps.map((step) => Math.ceil(step.waitSeconds)),
    }),
  });
  const wait = answer.ok ? Number(answer.body ?? 0) : Number.NaN;
  if (!Number.isFinite(wait)) {
    tell(config, doorOf(bucket), answer.ok ? "take_attempt answered something that is not a number." : answer.error);
    return options.failClosed ? { allowed: false, waitSeconds: 0, paused: true } : { allowed: true };
  }
  return wait > 0 ? { allowed: false, waitSeconds: Math.ceil(wait) } : { allowed: true };
}

/**
 * Several buckets for one try, in order, stopping at the first refusal, so a
 * refused try is counted nowhere further. Put the widest bucket first (the
 * address, then the account): a flood from one address is stopped there and
 * never fills a real person's own count. `loginBuckets` gives that order.
 */
export async function takeAll(config: DbConfig, buckets: readonly string[], options: TakeOptions = {}): Promise<Verdict> {
  for (const bucket of buckets) {
    const verdict = await takeAttempt(config, bucket, options);
    if (!verdict.allowed) return verdict;
  }
  return { allowed: true };
}

/**
 * True the first time in a stretch, false after: a warning told once a day,
 * not once an event. The same locked count as a door's, so two calls at the
 * same moment cannot both be first. True when the counter cannot be read.
 */
export async function firstInStretch(config: DbConfig, bucket: string, seconds: number): Promise<boolean> {
  const verdict = await takeAttempt(config, bucket, {
    steps: [{ after: 1, waitSeconds: seconds }],
    windowMinutes: Math.ceil(seconds / 60),
  });
  return verdict.allowed;
}

/** Signed in, so the slate is wiped: one bucket or several. Never throws. */
export async function clearAttempts(config: DbConfig, buckets: string | readonly string[]): Promise<{ ok: boolean; error?: string }> {
  const list = typeof buckets === "string" ? [buckets] : buckets;
  const errors: string[] = [];
  await Promise.all(
    list.map(async (bucket) => {
      const query = new URLSearchParams({ bucket: `eq.${bucket}` });
      const answer = await callRest(config, `auth_attempts?${query}`, { method: "DELETE" });
      if (!answer.ok) {
        tell(config, doorOf(bucket), answer.error);
        errors.push(answer.error);
      }
    }),
  );
  return errors.length ? { ok: false, error: errors[0] } : { ok: true };
}

/**
 * Gives back a bucket's newest try (`refund_attempt`, under the same lock as
 * the count): the try that just passed costs nothing, while the failures
 * around it keep counting. Never throws.
 */
export async function refundAttempt(config: DbConfig, bucket: string): Promise<{ ok: boolean; error?: string }> {
  const answer = await callRest(config, REFUND, { method: "POST", body: JSON.stringify({ p_bucket: bucket }) });
  if (answer.ok) return { ok: true };
  tell(config, doorOf(bucket), answer.error);
  return { ok: false, error: answer.error };
}

/**
 * Deletes tries older than `olderThanHours` (48 by default), for a nightly
 * job: refused, counted and forgotten tries alike. Never under 24 hours,
 * since a reset door counts by the day. Never throws.
 */
export async function pruneAttempts(config: DbConfig, olderThanHours = 48): Promise<{ ok: boolean; error?: string }> {
  if (!(olderThanHours >= 24)) return { ok: false, error: "Tries are kept at least 24 hours." };
  const before = new Date(Date.now() - olderThanHours * 60 * 60 * 1000).toISOString();
  const query = new URLSearchParams({ at: `lt.${before}` });
  const answer = await callRest(config, `auth_attempts?${query}`, { method: "DELETE" });
  if (answer.ok) return { ok: true };
  tell(config, "prune", answer.error);
  return { ok: false, error: answer.error };
}

/**
 * The steps and window for "`tries` per `minutes`" on an ordinary door (a
 * chat, a public form): `takeAttempt(db, bucket, cap(20, 10))`.
 */
export function cap(tries: number, minutes: number): TakeOptions {
  return { steps: [{ after: tries, waitSeconds: minutes * 60 }], windowMinutes: minutes };
}

/**
 * The address a request came from. On Vercel `x-forwarded-for` is the
 * caller's own address: Vercel's request headers page says it overwrites the
 * header and forwards no outside address, to stop spoofing. Behind another
 * proxy it is whatever that proxy sent.
 */
export function callerIp(headers: Pick<Headers, "get">): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * An address as one bucket counts it: IPv4 whole, IPv6 by its /64, since
 * one home or one server is handed a whole /64 and could walk through it.
 */
export function addressKey(ip: string): string {
  const trimmed = ip.trim().toLowerCase().slice(0, 64);
  const withPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(trimmed);
  if (withPort?.[1]) return withPort[1];
  const address = trimmed.replace(/^\[|\]$/g, "").split("%")[0] ?? "";
  if (!address.includes(":")) return address || "unknown";
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mapped?.[1]) return mapped[1];
  const [head = "", tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * A password door's two buckets, widest first, as `takeLogin` takes them:
 * the address, so a list of accounts cannot be walked, then the account, so
 * one inbox cannot be worked through from many addresses. Each has its own
 * word (`ip:`, `email:`), so nothing typed into the email box can land in an
 * address's bucket and lock somebody else out.
 */
export function loginBuckets(email: string, ip: string, door = "login"): [string, string] {
  return [`${door}:ip:${addressKey(ip)}`, `${door}:email:${email.trim().toLowerCase().slice(0, 320)}`];
}

/** One try at a password door: the email typed and the caller's address (`callerIp`). */
export interface LoginTry {
  email: string;
  ip: string;
  /** The door's word, first in each bucket. Defaults to "login". */
  door?: string;
}

/**
 * A password try, counted by the address (`ADDRESS_STEPS`) and then by the
 * account (`LOGIN_STEPS`). An address that is refused never reaches the
 * account's count, so a flood from one place cannot lock a real person out;
 * a try the account refuses still counts against its address. Never throws.
 *
 * ```ts
 * const attempt = { email, ip: callerIp(await headers()) };
 * const verdict = await takeLogin(db, attempt);
 * if (!verdict.allowed) return `Too many tries. Try again ${waitLabel(verdict.waitSeconds)}.`;
 * // ...the password was right:
 * await passedLogin(db, attempt);
 * ```
 */
export async function takeLogin(config: DbConfig, attempt: LoginTry, options: Pick<TakeOptions, "failClosed"> = {}): Promise<Verdict> {
  const [address, account] = loginBuckets(attempt.email, attempt.ip, attempt.door);
  const verdict = await takeAttempt(config, address, { steps: ADDRESS_STEPS, failClosed: options.failClosed });
  if (!verdict.allowed) return verdict;
  return takeAttempt(config, account, { steps: LOGIN_STEPS, failClosed: options.failClosed });
}

/**
 * The password was right: the account's count is wiped, and the address gets
 * back only the try this sign-in cost. Wiping the address too would let
 * somebody who holds one good account clear it between guesses at others.
 * Never throws.
 */
export async function passedLogin(config: DbConfig, attempt: LoginTry): Promise<{ ok: boolean; error?: string }> {
  const [address, account] = loginBuckets(attempt.email, attempt.ip, attempt.door);
  const results = await Promise.all([refundAttempt(config, address), clearAttempts(config, account)]);
  const failed = results.find((result) => !result.ok);
  return failed ? { ok: false, error: failed.error } : { ok: true };
}

/** "in about a minute" reads better than "in 63 seconds". */
export function waitLabel(seconds: number): string {
  if (seconds <= 90) return "in about a minute";
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `in about ${minutes} minutes`;
  return "in about an hour";
}
