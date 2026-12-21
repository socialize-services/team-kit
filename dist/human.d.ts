/** Cloudflare's siteverify endpoint. */
export declare const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** The longest token Cloudflare issues. */
export declare const TOKEN_MAX_LENGTH = 2048;
/** How long a human pass lasts by default: two hours. */
export declare const HUMAN_PASS_SECONDS: number;
/**
 * Why the check answered as it did.
 * - `passed`: Cloudflare said yes, for this action and host.
 * - `no-secret`: no secret was given, so nothing was asked (a local copy).
 * - `unreachable`: Cloudflare did not answer, or answered `internal-error`, twice.
 * - `our-key`: Cloudflare turned our secret down; fix the key.
 * - `no-token`: the browser sent no token, or not one Cloudflare could have made.
 * - `refused`: Cloudflare said no (expired, used, forged); `codes` says why.
 * - `wrong-action`: the token was made for another form.
 * - `wrong-host`: the token was made on another site.
 */
export type HumanReason = "passed" | "no-secret" | "unreachable" | "our-key" | "no-token" | "refused" | "wrong-action" | "wrong-host";
/** The answer: `ok` is whether to let the request through. */
export interface HumanVerdict {
    ok: boolean;
    reason: HumanReason;
    /** Cloudflare's `error-codes`, when it gave any. */
    codes: string[];
}
export interface HumanCheck {
    /** The widget's secret key. Empty or missing: nothing is asked. */
    secret: string | null | undefined;
    /** What the browser sent as its Turnstile token. */
    token: unknown;
    /** The form's action, as the widget was rendered with it. Checked when given. */
    action?: string;
    /** The site or sites the widget may run on. Checked when given. */
    hostname?: string | readonly string[];
    /** The caller's address (`limit.callerIp`); "unknown" is not sent. */
    ip?: string;
    /** Each call's limit, 10 seconds by default. A retry may take a second one. */
    timeoutMs?: number;
    /** Refuse instead of letting through when Cloudflare or our key fails. */
    failClosed?: boolean;
    /** For tests. */
    fetch?: typeof fetch;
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
export declare function verifyHuman(check: HumanCheck): Promise<HumanVerdict>;
/**
 * A human pass for the caller who just passed `verifyHuman`: when it ends
 * and a seal over that time and the caller's address (an IPv6 caller by its
 * /64), made with a secret of the app's own (32 characters or more). Null
 * when the secret is shorter: set no cookie, check each time. Null too when
 * the address is unknown, so one pass never covers every unknown caller.
 */
export declare function makeHumanPass(secret: string, ip: string, now?: number, seconds?: number): string | null;
/** Whether the cookie is a pass this secret sealed, for this address, still in date. */
export declare function isHumanPass(secret: string, value: string | null | undefined, ip: string, now?: number): boolean;
