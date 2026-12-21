/**
 * The plumbing every Socialize project shares.
 *
 * What belongs here: the pipes — sending, formatting, parsing. Things that
 * behave identically whichever client's software they serve.
 *
 * What does not: anything with a look. The admin panel's interface lives in
 * `@socialize/panel-kit`.
 */
export * as whatsapp from "./whatsapp.js";
export * as telegram from "./telegram.js";
export * as phone from "./phone.js";
export * as money from "./money.js";
export * as cron from "./cron.js";
/** The same module as `cron`, under its older name. */
export * as sentry from "./sentry.js";
export * as changelog from "./changelog.js";
/** The Telegram hub: tell HQ, and HQ's bot tells our team and the client's own group. */
export * as notify from "./notify.js";
/** A press on an app's Telegram button, relayed by HQ and signed (server only). */
export * as press from "./press.js";
/** A question HQ asks the app, signed like a press: the month's bookings for the report (server only). */
export * as ask from "./ask.js";
/** The one way an app talks to a model: strict JSON, nothing kept, a backup model. */
export * as ai from "./ai.js";
/** The client's brain, kept once in HQ and read by every writer that speaks for them. */
export * as brain from "./brain.js";
/** The client's Google reviews, kept in HQ: read them, answer them, post them. */
export * as reviews from "./reviews.js";
/** What a Sentry report never carries: cookies, and the keys some addresses hold. */
export * as scrub from "./scrub.js";
/** Tell Google a job page is new or gone, through HQ's robot (server only). */
export * as search from "./search.js";
/** What became of an email after it left: delivered, bounced, marked as spam. */
export * as mail from "./mail.js";
/** Hiring: the stages, the careers checks, the six letters, the AI form fill and first read, erasing, JobPosting. */
export * as hiring from "./hiring.js";
/** Countries for public forms: names in every language, search, the home country first. */
export * as countries from "./countries.js";
/** Where a visitor came from, kept for the office and said in words. */
export * as source from "./source.js";
/** Tap card payments: a hosted checkout, a saved card charged monthly, refunds, the webhook check (server only). */
export * as tap from "./tap.js";
/** How often a door may be tried: the login lockout, two-step codes, resets, public forms (server only; `sql/limit.sql`). */
export * as limit from "./limit.js";
/** A staff sign-in from a new device or country, told to the team (server only; `sql/sign-in.sql`). */
export * as signin from "./signin.js";
/** Is a person behind this form: Cloudflare Turnstile checked on the server, and a sealed pass (server only). */
export * as human from "./human.js";
