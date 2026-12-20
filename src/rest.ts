import { errorText } from "./error-text.js";

/**
 * The app's own Supabase, reached over its REST door (PostgREST) with the
 * project's secret key. Plain `fetch`, so the kit carries no Supabase client
 * and an app's generated database types never fight the kit's.
 *
 * Server only: the secret key passes every row rule.
 */
export interface DbConfig {
  /** The project's address, `https://<ref>.supabase.co`. */
  url: string;
  /**
   * The project's secret key (`sb_secret_…`). Supabase's API keys page: send
   * it on the `apikey` header, never on `Authorization: Bearer`. A legacy
   * `service_role` key is refused: the pages read for v3.2.0 do not say which
   * headers it needs here, and every house app holds a secret key.
   */
  secretKey: string;
  /** How long to wait for the database, in milliseconds. Defaults to 3 s: a sign-in waits on it. */
  timeoutMs?: number;
  /**
   * Told when the database could not be reached or refused a call: the door
   * ("login", "sign-in") and the error. Never the bucket or the user, which
   * hold an email or an address; hand it to Sentry.
   */
  onError?: (door: string, error: string) => void;
}

export type RestAnswer = { ok: true; body: unknown } | { ok: false; error: string };

const SECRET_KEY = /^sb_secret_/;

/**
 * One call to `/rest/v1/<path>`. Never throws: a refusal, a lost line or a
 * body that is not JSON comes back as `ok: false` with Supabase's own words.
 */
export async function callRest(config: DbConfig, path: string, init: RequestInit): Promise<RestAnswer> {
  const key = config.secretKey?.trim();
  if (!config.url || !key) return { ok: false, error: "No Supabase address or secret key." };
  if (!SECRET_KEY.test(key)) return { ok: false, error: "The key is not a Supabase secret key (sb_secret_…)." };
  try {
    const base = new URL(config.url);
    const response = await fetch(new URL(`rest/v1/${path}`, `${base.origin}/`), {
      ...init,
      headers: { apikey: key, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
      signal: AbortSignal.timeout(config.timeoutMs ?? 3000),
    });
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        if (response.ok) return { ok: false, error: `Supabase answered ${response.status} with a page that is not JSON.` };
      }
    }
    if (!response.ok) {
      const message = body && typeof body === "object" && "message" in body ? String((body as { message: unknown }).message) : "";
      return { ok: false, error: `Supabase answered ${response.status}${message ? `: ${message}` : "."}` };
    }
    return { ok: true, body };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

/** Hands an error to the app's `onError`, which must never break the door that called it. */
export function tell(config: DbConfig, door: string, error: string): void {
  try {
    config.onError?.(door, error);
  } catch {
    // A reporter that throws is not worth a failed sign-in.
  }
}
