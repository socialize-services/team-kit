/**
 * Tell Healthchecks.io that a scheduled job ran, and whether it worked.
 *
 * A cron that stops firing is the quietest failure there is: nothing errors,
 * nothing 500s, the logs simply have one fewer line each night and nobody
 * reads logs for absences. A client's autopost job sat switched off for
 * seventeen days before anyone noticed.
 *
 * Healthchecks is the team's only cron watcher. Each check (its schedule and
 * grace) is created once through Healthchecks' API; the job only pings it by
 * slug. Sentry Crons is not used: its free plan keeps one cron monitor
 * switched on for the whole organisation.
 *
 * Nothing here ever throws or blocks: a job that ran but could not report
 * beats a job that failed because its reporting did.
 */
const HC_BASE = "https://hc-ping.com";
/**
 * `https://hc-ping.com/<ping-key>/<slug>[/start|/fail][?rid=<uuid>]`. The
 * run id pairs a start with its finish, so Healthchecks measures the real
 * duration even when two runs overlap; a finish without one still lands.
 */
function pingUrl(config, slug, signal, runId) {
    const pingKey = config.healthchecks?.pingKey?.trim();
    if (!pingKey)
        return null;
    const base = (config.healthchecks?.base ?? HC_BASE).replace(/\/+$/, "");
    const suffix = signal === "success" ? "" : `/${signal}`;
    const rid = runId ? `?rid=${encodeURIComponent(runId)}` : "";
    return `${base}/${encodeURIComponent(pingKey)}/${encodeURIComponent(slug)}${suffix}${rid}`;
}
async function send(url) {
    try {
        // A slow ping must never hold up the work it is reporting on.
        await fetch(url, { method: "POST", signal: AbortSignal.timeout(5000) });
    }
    catch {
        // Losing a ping is not worth failing the job over.
    }
}
/**
 * Mark a job as started and return the run id for jobFinished. `schedule`
 * is the crontab line from vercel.json; Healthchecks already holds the
 * timetable on the check, so it is not sent, but every route passes it so
 * its timetable reads beside its slug.
 */
export async function jobStarted(config, slug, schedule) {
    const runId = crypto.randomUUID();
    const url = pingUrl(config, slug, "start", runId);
    if (url)
        await send(url);
    return runId;
}
/**
 * Close the loop. `ok: false` raises the job as failed rather than missed.
 * Pass the id jobStarted returned so the close lands on the same run
 * whatever order the pings arrive in.
 */
export async function jobFinished(config, slug, ok, runId) {
    const url = pingUrl(config, slug, ok ? "success" : "fail", runId);
    if (url)
        await send(url);
}
/**
 * Run a scheduled job with both ends reported, so the routes themselves
 * stay about the work and not about the watching.
 *
 * A job that throws is reported failed and then rethrown — swallowing it
 * here would turn a loud crash into a quiet one, which is the opposite of
 * the point. Anything that answers 5xx counts as failed too: sweeps tend to
 * return a 500 rather than throw when part of the night goes wrong.
 */
export async function watched(config, slug, schedule, job) {
    const runId = await jobStarted(config, slug, schedule);
    try {
        const response = await job();
        await jobFinished(config, slug, response.status < 500, runId);
        return response;
    }
    catch (caught) {
        await jobFinished(config, slug, false, runId);
        throw caught;
    }
}
