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
export interface CronConfig {
    /**
     * The Healthchecks.io project's ping key. The job's slug names the check
     * inside that project. An empty key means no pings.
     */
    healthchecks?: {
        pingKey: string;
        base?: string;
    };
}
/**
 * Mark a job as started and return the run id for jobFinished. `schedule`
 * is the crontab line from vercel.json; Healthchecks already holds the
 * timetable on the check, so it is not sent, but every route passes it so
 * its timetable reads beside its slug.
 */
export declare function jobStarted(config: CronConfig, slug: string, schedule: string): Promise<string>;
/**
 * Close the loop. `ok: false` raises the job as failed rather than missed.
 * Pass the id jobStarted returned so the close lands on the same run
 * whatever order the pings arrive in.
 */
export declare function jobFinished(config: CronConfig, slug: string, ok: boolean, runId?: string): Promise<void>;
/**
 * Run a scheduled job with both ends reported, so the routes themselves
 * stay about the work and not about the watching.
 *
 * A job that throws is reported failed and then rethrown — swallowing it
 * here would turn a loud crash into a quiet one, which is the opposite of
 * the point. Anything that answers 5xx counts as failed too: sweeps tend to
 * return a 500 rather than throw when part of the night goes wrong.
 */
export declare function watched(config: CronConfig, slug: string, schedule: string, job: () => Promise<Response>): Promise<Response>;
