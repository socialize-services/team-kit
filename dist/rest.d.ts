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
export type RestAnswer = {
    ok: true;
    body: unknown;
} | {
    ok: false;
    error: string;
};
/**
 * One call to `/rest/v1/<path>`. Never throws: a refusal, a lost line or a
 * body that is not JSON comes back as `ok: false` with Supabase's own words.
 */
export declare function callRest(config: DbConfig, path: string, init: RequestInit): Promise<RestAnswer>;
/** Hands an error to the app's `onError`, which must never break the door that called it. */
export declare function tell(config: DbConfig, door: string, error: string): void;
