/** How an app reaches one of HQ's doors: its hub key, and the door when a test points elsewhere. */
export interface HubConfig {
    /** The app's key from HQ (Settings → Telegram → Projects), the same for every door. */
    key: string;
    /** HQ's door; the live one unless a test points elsewhere. */
    url?: string;
    /** How long to wait for HQ, in milliseconds. */
    timeoutMs?: number;
}
/**
 * One call to an HQ door with the app's hub key. Never throws: a refusal, a
 * page that is not JSON or a lost line comes back as `ok: false` with HQ's
 * own words when it sent any, and the rest of what it sent beside them.
 * With `markUnsure`, a lost line or an answer that is not HQ's own also says
 * `unsure: true`: HQ may have done the work before the answer went missing.
 */
export declare function callHq<T extends {
    ok: boolean;
    error?: string;
}>(url: string | URL, key: string, init: RequestInit, timeoutMs: number, markUnsure?: boolean): Promise<T>;
