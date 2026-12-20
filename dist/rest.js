import { errorText } from "./error-text.js";
const SECRET_KEY = /^sb_secret_/;
/**
 * One call to `/rest/v1/<path>`. Never throws: a refusal, a lost line or a
 * body that is not JSON comes back as `ok: false` with Supabase's own words.
 */
export async function callRest(config, path, init) {
    const key = config.secretKey?.trim();
    if (!config.url || !key)
        return { ok: false, error: "No Supabase address or secret key." };
    if (!SECRET_KEY.test(key))
        return { ok: false, error: "The key is not a Supabase secret key (sb_secret_…)." };
    try {
        const base = new URL(config.url);
        const response = await fetch(new URL(`rest/v1/${path}`, `${base.origin}/`), {
            ...init,
            headers: { apikey: key, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
            signal: AbortSignal.timeout(config.timeoutMs ?? 3000),
        });
        const text = await response.text();
        let body = null;
        if (text) {
            try {
                body = JSON.parse(text);
            }
            catch {
                if (response.ok)
                    return { ok: false, error: `Supabase answered ${response.status} with a page that is not JSON.` };
            }
        }
        if (!response.ok) {
            const message = body && typeof body === "object" && "message" in body ? String(body.message) : "";
            return { ok: false, error: `Supabase answered ${response.status}${message ? `: ${message}` : "."}` };
        }
        return { ok: true, body };
    }
    catch (error) {
        return { ok: false, error: errorText(error) };
    }
}
/** Hands an error to the app's `onError`, which must never break the door that called it. */
export function tell(config, door, error) {
    try {
        config.onError?.(door, error);
    }
    catch {
        // A reporter that throws is not worth a failed sign-in.
    }
}
