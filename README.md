# @socialize/team-kit

The plumbing every [Socialize](https://socialize.qa) project shares: WhatsApp
Cloud, Telegram and the Telegram hub, HQ's questions to an app, the AI
connection, the client's brain and Google reviews, Google index pings, email
fates, the hiring brain, countries, visit source, phone, money, the work log
and cron watching.

One copy of each pipe, so a Graph version bump or a template's parameter order
is fixed in one place for every project.

The package was called `@socialize/fleet-kit` before v2.0.0: the old install
address still works through GitHub's redirect, and `fleet-changelog` is an
alias of the `team-changelog` command.

## Install

```bash
pnpm add github:socializeqa/team-kit
```

`dist/` is committed and compiled with `pnpm compile`. There is deliberately
no `build`, `prepare` or install script: npm rebuilds any GitHub dependency
that has one, installing the kit's own dev tools on every consumer's install,
where a new major of one of them can break the consumer's CI. Change `src/`,
run `pnpm compile`, and commit `dist/` with it (CI refuses a stale `dist/`).

## Use

Configuration is passed in, never read from the environment — one of our
projects resolves credentials per branch at request time, and only the caller
knows which line is speaking.

```ts
import { whatsapp, telegram, phone, money } from "@socialize/team-kit";

const line = {
  token: process.env.META_SYSTEM_USER_TOKEN!,
  phoneNumberId: process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID!,
};

// Business-initiated: an approved template, outside the 24-hour window.
await whatsapp.sendTemplate(line, "+974 5500 0000", {
  name: "doc_ready",
  body: ["Sara", "invoice INV-2026-014", "QAR 1,200, due 15 Aug"],
  urlSuffix: publicToken,
});

await telegram.send({ token: process.env.TELEGRAM_BOT_TOKEN! }, {
  chatId: partnersRoom,
  emoji: "💰",
  title: "Payment received",
  lines: [{ label: "Invoice", value: "INV-2026-014" }],
});

phone.format("97455000000");   // "+974 5500 0000"
money.qarInWords(1250);        // "Qatari Riyals One Thousand Two Hundred Fifty Only"
money.qarInWordsAr(1250);      // "فقط ألف ومائتان وخمسون ريالاً قطرياً لا غير" (v2.9.0)
```

Nothing throws. Sends answer with `{ ok, id?, error? }` — a message that fails
must never take down the work that asked for it.

## Telling HQ (the Telegram hub)

An app does not keep a bot of its own. It tells Socialize HQ what happened,
and HQ's bot says it in the project's topic of our team group and in the
client's own group, where their owners and staff read it. Guests and
customers stay on WhatsApp. The key is made in HQ → Settings → Telegram →
Projects.

```ts
import { notify } from "@socialize/team-kit/notify";

await notify({ key: process.env.SOCIALIZE_NOTIFY_KEY! }, {
  to: "both",                  // "team" | "client" | "both"
  key: "booking.cancelled",    // the app's own name for the event
  emoji: "❌",
  title: "Booking cancelled by the guest",
  subtitle: "West Bay · Sam, 6 guests, tonight 9 PM",
  about: { kind: "booking", id: booking.id }, // later news of it answers under it
  follow: "reply",
});
```

`notify` answers `{ ok, sent, missing }`: `sent` counts the rooms Telegram
really took it in, and `missing` names each room that was not there or
refused it ("Example Grill has no group for money"). HQ books every
one of those as a failed message, so nothing is lost in silence.

**A client's groups per stream.** A client can keep money and hiring (an
applicant's phone and email) away from the floor staff with a group for
each, besides their group for all. Name the stream, or let the key's first
word decide (`payment.`, `invoice.`, `credit.`, `money.` → money; `hiring.`,
`application.` → hiring; the rest → ops). A stream with no group of its own
goes to the group for all.

```ts
const hub = { key: process.env.SOCIALIZE_NOTIFY_KEY! };
await notify(hub, { to: "client", key: "application.new", title: "New CV: Line cook" }); // → their hiring group
await notify(hub, { to: "client", key: "shift.swap", stream: "ops", title: "Sara swapped Friday" });
```

### A group per branch (v2.10.0)

A client with more than one branch keeps a Telegram group for each branch's
staff and one for management (owners and managers, all branches). HQ holds
the branch keys for the client (Settings → Telegram → Projects, the
project's branches); the app names the branch an event belongs to with
`scope`, using the same key: lowercase letters, digits and dashes
(`SCOPE_KEY`), usually the branch's own slug.

- **With a `scope`**: the branch's group hears it (its stream's group for
  that branch, else that branch's group for all) and so does management (its
  stream's group, else its group for all). Buttons go up in the branch's
  group only; management's copy says where they are.
- **With a `scope` and `branch_only: true`** (v2.18.0): the branch's group
  alone. For a branch's own roll-up when management gets one card for all
  branches (a noon summary per branch, and one for management), so
  management never reads the same news twice. A branch with no group yet is
  heard in management's, as before.
- **Without one**: management alone hears it, buttons and all. Use this for
  news that belongs to no branch (a broadcast finished, what's new in the
  app).
- A key HQ does not hold for the client is dropped (named in HQ's answer and
  told to our team) and the event goes as if it had none, so nothing is
  lost. A branch with no group yet is named in `missing`.

A restaurant, Example Grill, with branches in Al Sadd and West Bay:

```ts
const hub = { key: process.env.SOCIALIZE_NOTIFY_KEY! };

// Al Sadd's staff and management hear it; Confirm and Decline sit in Al Sadd's group.
await notify(hub, {
  to: "both",
  key: "booking.new",
  scope: booking.branch.slug, // "al-sadd"
  title: "New booking",
  subtitle: "Sam, 6 guests, tonight 9 PM",
  about: { kind: "booking", id: booking.id },
  buttons: [
    { label: "Confirm", action: "booking.confirm", payload: { booking: booking.id }, style: "go" },
    { label: "Decline", action: "booking.decline", payload: { booking: booking.id }, style: "stop" },
  ],
});

// One digest per branch, each to its own branch's group only...
for (const branch of branches) {
  await notify(hub, { to: "client", key: "digest.daily", scope: branch.slug, branch_only: true, title: `${branch.name} today`, tier: "silent" });
}
// ...and one for management with every branch on it.
await notify(hub, { to: "client", key: "digest.management", title: "Both branches today", tier: "silent" });

// No branch: management only.
await notify(hub, { to: "client", key: "broadcast.finished", title: "The October offer reached 1,240 guests" });
```

`missing` then names a branch's group the way HQ says it ("Example Grill
has no Al Sadd group for operations") and management's as "management
group", so an app that falls back to WhatsApp when its floor did not hear
can tell the two apart.

### One design for every card (v2.11.0)

HQ lays every Telegram message out the same way, the house's and every
app's: the emoji and a bold title, a one-line summary in italics, a fact a
line ("emoji, two spaces, the value"), the smart lines, the status in bold,
the long part folded away, the tags last. Never monospace. An event fills
the parts it has:

```ts
await notify(hub, {
  to: "both",
  key: "booking.new",
  scope: "west-bay",
  emoji: "🍽️",
  title: "New booking · West Bay",
  subtitle: "Table for 4, tonight at 20:30",
  lines: [
    { icon: "👤", label: "Sam Example" },             // a label alone stands bold
    { icon: "📞", value: "+974 5500 0000" },
    { icon: "👥", value: "4 guests · 🎂 birthday" },
    { icon: "💬", value: "“Window table if possible”" }, // in quotes: italics
  ],
  context: [
    { icon: "⭐", value: "Returning guest — 3rd visit, last on 12 Sep" },
    { icon: "📊", value: "Tonight at West Bay: 18 bookings · 64 guests" },
  ],
  status: "⏳ Waiting for approval",
  details: { title: "🧾 Guest history", lines: ["12 Sep — 2 guests, arrived", "28 Aug — 4 guests, arrived"] },
  about: { kind: "booking", id: booking.id },
});
```

which Telegram shows as

```
🍽️ New booking · West Bay
Table for 4, tonight at 20:30

👤  Sam Example
📞  +974 5500 0000
👥  4 guests · 🎂 birthday
💬  “Window table if possible”

⭐  Returning guest — 3rd visit, last on 12 Sep
📊  Tonight at West Bay: 18 bookings · 64 guests

⏳  Waiting for approval
┃ 🧾 Guest history            (folded until tapped)
┃ • 12 Sep — 2 guests, arrived
#ExampleGrill  #WestBay
```

`tags` adds hashtags after the client's (the branch's own comes from
`scope`). Sizes are cut, never trusted: six `context` lines, a 120-letter
`status`, 40 `details` lines of 300, four `tags`. A card past Telegram's
4,096 characters gives way from the folded part first.

### Living cards (v2.11.0)

Without it, every step of a booking is a new message. With `follow: "update"`
and the same `about`, HQ rewrites the card it already said in each room:
the update's `status` replaces the status line and its `timeline_line` is
added under the facts. A new status means the thing moved on, so the
buttons that asked about it come down (the links stay) unless the update
brings its own; an update with only a line keeps everything. With no card
to rewrite (none yet, or deleted by hand), the update is said as a card of
its own.

```ts
// Approved in the app: the card in Al Sadd's group, management's and our topic all say so.
await notify(hub, {
  to: "both",
  key: "booking.approved",
  scope: booking.branch.slug,
  title: "Booking approved",
  about: { kind: "booking", id: booking.id },
  follow: "update",
  status: "✅ Approved",
  timeline_line: `✅ Approved by ${staff.name} · ${clock(now)}`,
});

// A line only: the status and the buttons stay.
await notify(hub, { to: "client", key: "booking.reminded", scope, title: "Reminder sent", about, follow: "update", timeline_line: "📩 Reminder sent · 19:45" });
```

A press on the card settles it the same way: the app's answer becomes a
line of its timeline ("✅ Booking confirmed · Sam · 14:05").

### "I'll handle it" and escalation (v2.11.0)

`claim: true` adds a **🙋 I'll handle it** button where the buttons go (the
client's own group, the branch's when scoped). The first to press takes
it: the card's status becomes "🙋 Sam is handling it · 18:02" and the
button comes down. HQ answers it itself; the app is not called.

`escalate: { after_minutes }` (5 to 120, only with buttons or the claim)
says how long the card may wait for a press. Past it HQ posts one nudge
under the card ("⏰ Still waiting — 10 min"); after twice as long it tells
the client's management group (for a branch's card) and our team, without
buttons. A press, a claim or an update with a new status stops it. Never
in the client's quiet hours unless the event is `urgent`.

```ts
await notify(hub, {
  to: "both",
  key: "booking.new",
  scope: booking.branch.slug,
  title: "New booking",
  about: { kind: "booking", id: booking.id },
  buttons: [{ label: "Approve", action: "booking.approve", payload: { booking: booking.id }, style: "go" }],
  claim: true,
  escalate: { after_minutes: 10 },
});
```

### Buttons back to the app (v2.8.0)

An event can carry up to three buttons. When someone in the room presses
one, HQ posts the press to the app's **callback**, signed, and writes the
app's answer on the card: "✅ Booking confirmed · Sam · 14:05", the
buttons gone. Anyone who can see the message may press (the group is the
trust boundary); HQ names them in the press. A button works once, for a
week. The callback address and its secret are set in HQ → Settings →
Telegram → Projects (the secret is shown once: keep it as
`SOCIALIZE_PRESS_SECRET`). Without a callback, events still go out and
their buttons are dropped.

```ts
await notify(hub, {
  to: "both",
  key: "booking.new",
  title: "New booking",
  subtitle: "West Bay · Sam, 6 guests, tonight 9 PM",
  about: { kind: "booking", id: booking.id },
  buttons: [
    { label: "Confirm", action: "booking.confirm", payload: { booking: booking.id }, style: "go" },
    { label: "Decline", action: "booking.decline", payload: { booking: booking.id }, style: "stop" },
  ],
});
```

A label is at most 32 letters, an action is lowercase letters, digits,
dots, dashes and underscores (`booking.confirm`), and a payload is a JSON
object of at most 1 KB.

The callback, a Next.js route (`app/api/socialize/press/route.ts`):

```ts
import { verifyPress, type PressAnswer } from "@socialize/team-kit/press";

export async function POST(request: Request) {
  // The body exactly as it arrived: the signature is over these bytes.
  const raw = await request.text();
  const press = verifyPress(raw, request.headers, process.env.SOCIALIZE_PRESS_SECRET ?? "");
  if (!press) return Response.json({ ok: false }, { status: 401 });

  const by = `${press.by.name} via Telegram`;
  let answer: PressAnswer;
  switch (press.action) {
    case "booking.confirm": {
      const booking = await confirmBooking(String(press.payload.booking), { by, pressId: press.id });
      answer = booking ? { ok: true, text: "Booking confirmed" } : { ok: false, text: "That booking was already cancelled" };
      break;
    }
    case "booking.decline":
      await declineBooking(String(press.payload.booking), { by, pressId: press.id });
      answer = { ok: true, text: "Booking declined" };
      break;
    default:
      answer = { ok: false, text: "This app doesn't know that button" };
  }
  return Response.json(answer);
}
```

- **Answer within eight seconds**, `{ ok, text? }`. `ok: true` settles the
  message; `ok: false` keeps the buttons and shows `text` to the presser, so
  say why. No answer, a timeout or a non-2xx keeps the buttons too, tells the
  presser "Couldn't reach …" and reaches HQ's Sentry.
- **Make each action safe to repeat.** A press id comes once, but the same
  event said in two rooms has a button in each, and a person may press the
  second after the first. Keep `press.id` with what it did, or check the
  state before acting, as above.
- `verifyPress` checks the `x-socialize-signature` header (`sha256=` and the
  hex HMAC-SHA256 of the raw body with the secret, compared in constant
  time) and refuses a press older than five minutes by
  `x-socialize-timestamp` and by its own signed `at` (`maxAgeSeconds` to
  change it). It uses Node's crypto: call it from a server route.

### HQ asking the app (v2.12.0)

Some numbers live only in the client's app: the bookings a restaurant took,
the requests a company logged. HQ keeps no copy; when the monthly report is
prepared on the 5th it asks the app, and the app answers from its own
records. The question goes to `/api/hub/ask` on the host of the app's
callback, signed with the same callback secret as a press, and the answer
comes back as JSON within twenty seconds.

```ts
// app/api/hub/ask/route.ts
import { askedMonth, verifyAsk, BOOKINGS_QUESTION, type AskAnswer, type BookingRow } from "@socialize/team-kit/ask";

export async function POST(request: Request) {
  const raw = await request.text(); // before any JSON parsing: the signature is over these bytes
  const ask = verifyAsk(raw, request.headers, process.env.SOCIALIZE_HUB_CALLBACK_SECRET ?? "");
  if (!ask) return Response.json({ ok: false, error: "unsigned" }, { status: 401 });

  if (ask.question === BOOKINGS_QUESTION) {
    const month = askedMonth(ask.payload);
    if (!month) return Response.json({ ok: false, error: "no month" }, { status: 400 });
    const rows: BookingRow[] = await bookingsFor(month); // that month and the month before
    return Response.json({ ok: true, data: { rows } } satisfies AskAnswer);
  }
  return Response.json({ ok: false, error: `unknown question ${ask.question}` }, { status: 400 });
}
```

- **`report.bookings`**, payload `{ month: "2026-09" }`: the bookings made
  in that month and the month before (Doha time, by the day each was
  made), one `BookingRow` per month, branch, door and campaign tag. HQ adds
  them up for the report: by branch, by door, by campaign, and the cost of
  a booking from each paid door.
- Read-only, so answering the same question twice is harmless. Answer only
  aggregates: no guest's name, phone or email ever leaves the app.
- `verifyAsk` checks the signature and the clock the way `verifyPress`
  does (five minutes by default).

## Asking a model

An app with its own OpenRouter key asks with `askForJson`: strict JSON
against a schema, nothing kept or trained on, and a second model when the
first fails. The key and the kill switch come from the app.

```ts
import { askForJson, MODELS } from "@socialize/team-kit/ai";

const reply = await askForJson<{ text: string }>(
  { key: process.env.OPENROUTER_API_KEY ?? "", onError: report },
  { models: [MODELS.writer, MODELS.careful], system, prompt, schema },
);
if (!reply) return; // slow, broken or switched off: carry on without it
```

A client's app asks **through Socialize** instead, and holds no AI key: HQ
makes the call on its own account, records what it cost against the client
and bills it on their statement at cost + 30%. The key is the app's hub key;
`purpose` names the statement line. A large PDF goes as a
short-lived signed link, never as base64 (a function takes 4.5 MB).

```ts
import { askViaHq, MODELS } from "@socialize/team-kit/ai";

const read = await askViaHq<Screen>(
  { key: process.env.SOCIALIZE_NOTIFY_KEY ?? "", onError: report },
  { purpose: "CV screening", models: [MODELS.careful], system, prompt, schema,
    files: [{ filename: "cv.pdf", url: signedUrl }] },
);
```

Claude itself, on Anthropic's own API, goes through HQ's Claude door the same
way: the hub key, a `purpose` for the statement line, the cost booked against
the client. It takes a whole conversation (with pictures) and answers in plain
words, or in JSON when a schema is given. `CLAUDE.smart` (Opus) always thinks
first; `CLAUDE.quick` (Sonnet) can skip it with `noThinking` for a reply on a
clock. `maxTokens` is room for the thinking and the answer together.

```ts
import { askClaudeViaHq, CLAUDE } from "@socialize/team-kit/ai";

const result = await askClaudeViaHq(
  { key: process.env.SOCIALIZE_NOTIFY_KEY ?? "", onError: report },
  { purpose: "Instagram replies", model: CLAUDE.smart, effort: "low",
    system: [rules, rightNow], turns, maxTokens: 4000, timeoutMs: 8000 },
);
if (!result.ok) return fallback(result.timedOut ? "timeout" : result.error);
```

## Reading the client's brain

What we know about a client (rules, facts, voice, words never said, staff
names, answers) is kept once, in HQ's Brain room. An app reads its own
client's brain with the same key it tells HQ with; it can read no other.

```ts
import { readBrain } from "@socialize/team-kit/brain";

const brain = await readBrain({ key: process.env.SOCIALIZE_NOTIFY_KEY! }, { branch: "West Bay" });
const system = brain.ok ? `${houseRules}\n\n${brain.text}` : houseRules;
```

## Answering the client's Google reviews

HQ pulls each location's Google reviews through Metricool every half hour
and drafts every reply from the client's brain. A client's own panel reads
the same reviews with its hub key and answers them: every press names the
person who made it, and HQ's Reviews room sees the same rows.

```ts
import { pressReview, readReviews, monthlyScores } from "@socialize/team-kit/reviews";

const key = process.env.SOCIALIZE_NOTIFY_KEY!;
const { reviews = [] } = await readReviews({ key });
await pressReview({ key }, { action: "save", id, reply, lesson: "Never call the brunch cheap", by: "Sam" });
await pressReview({ key }, { action: "post", ids: [id], by: "Sam" }); // read back from Google before it says posted
const trend = monthlyScores(reviews.filter((r) => r.place === "West Bay"), 12);
```

## Telling Google a job page changed (v2.13.0)

Google reads a page again when it is told to, instead of on its next crawl
(the Indexing API). The robot allowed to tell it is HQ's, and its key stays
in HQ: an app asks with its hub key, and HQ pings addresses on that app's own
domain only. Google takes it for pages carrying `JobPosting` and nothing
else, and the whole house shares 200 pings a day, so ping an opening when it
opens, changes or closes, in each of its languages, never the whole site.

```ts
import { pingGoogle } from "@socialize/team-kit/search";

const key = process.env.SOCIALIZE_NOTIFY_KEY!;
await pingGoogle({ key }, { urls: ["https://example.qa/en/careers/sales-leasing-agent"] });
await pingGoogle({ key }, { urls: closedRoleUrls, gone: true }); // the page answers 404 now
```

## What became of an email (v2.13.0)

Every app sends through the house's Resend account and Resend reports to HQ.
An app keeps the id Resend answered each send with and asks HQ about it later:
HQ answers only for letters sent from that app's own domain.

```ts
import { FATE_WORDS, isTrouble, readFates } from "@socialize/team-kit/mail";

const { fates = {} } = await readFates({ key }, letters.map((l) => l.email_id));
for (const [id, { fate, why }] of Object.entries(fates)) {
  if (isTrouble(fate)) console.log(id, FATE_WORDS[fate], why); // "Bounced", the receiving server's words
}
```

## Hiring (v2.14.0)

One brain for every app's careers pages and hiring room: the stages and the
moves a panel offers from each, the checks a careers door makes and its
refusals in the reader's language, where papers are filed, the salary line,
the six letters (received, invited, trial, offer, hired, rejected) in English,
Arabic, French, Italian, Russian and Chinese, the interview's calendar file,
the AI's CV form fill and first read through HQ, when a file is erased,
Google's JobPosting and the spreadsheet. Each app keeps its own tables,
routes, careers design and mail dress, and hands in what differs.

```ts
import { buildLetter, hiringPapers, movesFrom, readCvFill, screenCandidate, dueForErasing } from "@socialize/team-kit/hiring";

const brand = { name: "Example Co", careersUrl: (locale) => `https://example.com/${locale}/careers`, keepMonths: 6 };
const letter = buildLetter("invited", { name: "Sam Example", role: "Office Manager", details: { day: "2026-11-02", time: "11:00", where: "The office" } }, "ar", brand);
// letter.subject, .title, .paragraphs, .facts, .dir ("rtl"), .summary (an English line for the story)

const papers = hiringPapers(); // drafts/<uuid>.pdf until the application claims it, then 2026/sam-example-cv-1a2b3c4d.pdf
movesFrom("interview"); // next, back, skip the trial, hire, let go (asks why)

// The app signs a short-lived link to the PDF and hands in its phone parser.
const fill = await readCvFill({ key }, { url: signedUrl, toPhone: (raw) => parsePhone(raw) });
const verdict = await screenCandidate({ key }, { org: "Example Co, a brokerage in Doha.", opening, application, files, today: "10 October 2026" });
dueForErasing({ stage: "rejected", stageAt, deletedAt: null, erasedAt: null, everHired: false }); // six months from the no itself
```

Nothing here reads a database or the environment: the app loads the rows,
saves the results and runs the erase on its own service key (`erasedRow()`
gives the values that blank a candidate).

### Interviews, kept in step (v2.15.0)

An interview is a real invitation, and the candidate is told when it
changes. `interviewIcs` takes an `organizer` (RFC 5546 asks for one on every
method) and the candidate as `attendee`: the file is then `METHOD:REQUEST`,
an invitation their calendar answers; the same `uid` with a higher
`sequence` moves it where they keep it, and `cancelled` sends
`METHOD:CANCEL`. `interviewAttachment` gives the email attachment, its
content type naming the method. `buildInterviewNotice("moved" | "cancelled"
| "reminder", …)` writes the three notices in all six languages, with the
same facts as the invitation. The invitation says how long it runs
(`details.minutes`, written by Intl: `sayLength`), a trial can carry a line
about pay (`details.paid`), and a regret thanks someone who came in
(`details.interviewed: "yes"`). An employer lays its own lines over the
house's with `brand.words` (Socialize's acknowledgement says it answers on
WhatsApp).

```ts
import { buildInterviewNotice, interviewAttachment } from "@socialize/team-kit/hiring";

const moved = buildInterviewNotice("moved", { name: "Sam Example", role: "Office Manager", startsAt, minutes: 45, where: "The office" }, "en", brand);
const file = interviewAttachment({ uid: `interview-${meetingId}@example.com`, title: "Interview, Example Co: Office Manager", startsAt, minutes: 45, prodId: "-//Example Co//Hiring//EN", organizer: { email: "hello@example.com", name: "Example Co" }, attendee: { email: "sam@example.com", name: "Sam" }, sequence: 1 });
// { filename: "invite.ics", content: <base64>, contentType: "text/calendar; charset=UTF-8; method=REQUEST" }
```

## Countries and where a visitor came from (v2.14.0)

```ts
import { matchesCountry, namedCountries } from "@socialize/team-kit/countries";
import { getCountries, getCountryCallingCode } from "libphonenumber-js";

const list = namedCountries(getCountries().map((iso) => ({ iso, dial: getCountryCallingCode(iso) })), "ar"); // Qatar first, named in Arabic
list.filter((c) => matchesCountry(c, "uae"));

import { rememberSource, sourceLabel, visitSource } from "@socialize/team-kit/source";
rememberSource("site-source"); // on the landing page, in the browser
form.set("source", JSON.stringify(visitSource("site-source")));
sourceLabel({ utm_source: "ig", utm_medium: "paid", utm_campaign: "hiring-oct" }); // "Instagram ad · hiring oct"
```

## Guarding the sign-in (v3.2.0)

Two server-only modules for a login door. Both keep their state in the app's
own Supabase and reach it over its REST door with the project's secret key
(`sb_secret_…`, sent on the `apikey` header; a legacy `service_role` key is
refused). Run [`sql/limit.sql`](sql/limit.sql) and
[`sql/sign-in.sql`](sql/sign-in.sql) once, in a migration; both are safe to run
again. Neither ever throws, and neither fails a sign-in because the database
is away: `onError` hears it instead.

**`/limit`** makes the wait grow with the tries. An account waits a minute
after 5 tries in the hour, a quarter of an hour after 10 and an hour after 15
(`LOGIN_STEPS`); an address gets looser steps (`ADDRESS_STEPS`: 20, 40, 60),
since an office or a phone network puts many people behind one address.

```ts
import {
  callerIp, deviceToken, LOGIN_DEVICE_COOKIE, passedLogin, takeLogin, trustedDevice, waitLabel,
} from "@socialize/team-kit/limit";

const db = {
  url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
  secretKey: process.env.SUPABASE_SECRET_KEY!,
  onError: (door: string, error: string) => Sentry.captureMessage(`limit ${door}: ${error}`),
};
const secret = process.env.LOGIN_DEVICE_SECRET!; // 32 characters or more, this app's own
const jar = await cookies();
const device = trustedDevice(secret, email, jar.get(LOGIN_DEVICE_COOKIE.name)?.value);
const attempt = { email, ip: callerIp(await headers()), device };

const verdict = await takeLogin(db, attempt);
if (!verdict.allowed) {
  return verdict.paused ? "Sign-in is paused for a moment." : `Too many tries. Try again ${waitLabel(verdict.waitSeconds)}.`;
}
const { error } = await supabase.auth.signInWithPassword({ email, password });
if (!error) {
  await passedLogin(db, attempt); // this browser's (or the account's) count is wiped; the address gets back only this try
  const token = deviceToken(secret, email);
  if (token) jar.set({ ...LOGIN_DEVICE_COOKIE, value: token });
}
```

A browser that has signed in to the account carries a sealed cookie, and its
tries are counted on their own. Somebody who knows a staff email can still
fill the account's count by typing wrong passwords, but that only stops
browsers that never signed in there, never the owner's own (OWASP's "device
cookies"). The seal is bound to the email and made with the app's secret, so
a cookie copied from another account or made up is ignored, and the browser
gets a fresh one at every good sign-in. Set it after a password reset too:
that is how an owner on a new browser gets past somebody guessing at their
email. A browser keeps one such cookie, so of two accounts used in one
browser only the last one signed in keeps the trust.

Every try is counted as it arrives, under a lock, so a thousand guesses fired
at once queue and each sees the ones before it. A refused try is not counted,
so waiting out the wait works. `passedLogin` never wipes the address's count:
somebody holding one good account could otherwise clear it between guesses at
others. The door stays open when the counter cannot be reached; pass
`{ failClosed: true }` to refuse instead (`paused` is then set: say "paused",
not "too many tries").

Other doors use the same count: ``takeAttempt(db, `two-step:${user.id}`)`` and
`clearAttempts` on success for a two-step code, `cap(20, 10)` for "20 tries in
10 minutes" on a public form, `firstInStretch(db, bucket, 86_400)` for a
warning told once a day. A nightly job calls `pruneAttempts(db)` (tries older
than 48 hours).

**`/signin`** tells the team when a staff account signs in from a device or a
country it has never used. Each sign-in is noted in `sign_in_sightings`: the
device and the country, never the address. An account's first sign-in is
told too, so a stolen password used first is not taken as "known"; the day an
app takes this up, each account rings once. One card goes out per new device
or country, even when two sign-ins arrive at the same
moment. A card the hub refuses, or that no room heard, is handed back, and the
next sign-in from that device or country sends it. A card that may have gone
out (the line dropped before HQ answered) is never sent again: it goes to
`onError` instead, so the team is never told the same thing twice.

```ts
import { DEVICE_COOKIE, newDeviceId, seenFrom, watchSignIn } from "@socialize/team-kit/signin";
import { notify } from "@socialize/team-kit/notify";

// After a good password (and the two-step code, if the door has one):
const jar = await cookies();
const deviceId = jar.get(DEVICE_COOKIE.name)?.value ?? newDeviceId();
jar.set(DEVICE_COOKIE.name, deviceId, DEVICE_COOKIE);

after(async () => {
  await watchSignIn(
    db,
    { userId: user.id, name: profile.name, email: user.email, role: profile.role, seen: seenFrom(requestHeaders), deviceId },
    (event) => notify(hub, event),
  );
});
// 🔐 Sam Example signed in from a new device
//    🕒 When: 20 Dec 2026, 14:05 · 📍 From: Doha, QA · 203.0.113.7 · 📱 Device: Windows · Edge
```

The device cookie holds a long random id, kept in the table as a hash.
Without it, the device's kind ("Windows · Chrome") stands in: a new kind of
device is noticed, a second laptop of the same kind is not. The place comes
from Vercel's `x-vercel-ip-country` and `x-vercel-ip-city` headers; off Vercel
there is no country and only the device is watched. The alert goes to the
team's room by default (`to: "client"` sends it to the client's own group).

## Checking for a human (v3.3.0)

**`/human`** asks Cloudflare Turnstile, on the server, whether a form was sent
by a person. The browser renders the widget with the form's `action` and
hands its token in; `verifyHuman` checks the token, the action and the site,
and retries once (with the same idempotency key) when Cloudflare is slow or
answers `internal-error`. When Cloudflare cannot be reached or refuses our own
key, the answer is open, so a real booking is not lost; `reason` says why, for
the error tracker. Pass `failClosed: true` where a bot costs more than a lost
form.

```ts
import { callerIp } from "@socialize/team-kit/limit";
import { HUMAN_PASS_SECONDS, isHumanPass, makeHumanPass, verifyHuman } from "@socialize/team-kit/human";

const ip = callerIp(await headers());
const human = await verifyHuman({
  secret: process.env.TURNSTILE_SECRET_KEY,
  token: form.get("human"),
  action: "booking",
  hostname: ["example.com", "www.example.com"],
  ip,
});
if (human.reason !== "passed") Sentry.captureMessage(`turnstile ${human.reason}`);
if (!human.ok) return { error: "Please confirm you are human." };
```

A chat should not show a widget on every message. After one good check, hand
the browser a pass, sealed with a secret of the app's own (32 characters or
more) and bound to the caller's address (an IPv6 caller by its /64; an
unknown address gets no pass, so the check runs every time):

```ts
const secret = process.env.HUMAN_PASS_SECRET!;
if (!isHumanPass(secret, jar.get("human_pass")?.value, ip)) {
  const human = await verifyHuman({ secret: process.env.TURNSTILE_SECRET_KEY, token: body.human, action: "chat", ip });
  if (!human.ok) return Response.json({ error: "human" }, { status: 403 });
  const pass = makeHumanPass(secret, ip);
  if (pass) jar.set("human_pass", pass, { httpOnly: true, secure: true, sameSite: "lax", maxAge: HUMAN_PASS_SECONDS });
}
```

## Keeping keys out of Sentry

Some addresses are keys: a client's paper, a customer's tracker, an invite
link. A report that keeps the address keeps the key. Each app names its
keyed addresses once and hands the scrubber to every `Sentry.init`.

```ts
import { onKeyedPage, scrubber, type ScrubRules } from "@socialize/team-kit/scrub";

const KEYED: ScrubRules = { paths: ["/track/", "/account/"], hosts: ["portal."], query: ["code", "token"] };
const scrub = scrubber(KEYED);

Sentry.init({ dsn, beforeSend: scrub, beforeSendTransaction: scrub });
// In the browser, film no replay where the address is the key:
if (!onKeyedPage(KEYED, window.location)) Sentry.addIntegration(Sentry.replayIntegration());
```

## Scheduled jobs

```ts
import { watched } from "@socialize/team-kit/cron";

return watched(
  { healthchecks: { pingKey: process.env.HEALTHCHECKS_PING_KEY ?? "" } },
  "socialize-finance-sweep",
  "0 5 * * *",
  () => run(),
);
```

`watched` pings Healthchecks.io at the start and the end of the run
(`/fail` on a throw or a 5xx) with one run id on both, so a job that never
starts, never finishes or fails raises an alert on the check. The check
itself — its cron schedule and grace — is created once through the
Healthchecks API; the slug here names it. Healthchecks is the only cron
watcher: Sentry's free plan keeps one cron monitor switched on per
organisation, so since v3.0.0 the kit sends Sentry nothing about crons
(the `dsn` option is gone; a caller still passing it sets up its
Healthchecks check and ping key first).

## The work log

Every project keeps its release notes in a file that ships in the same commit
as the work, and one command files them with HQ and guards the push:

```bash
node node_modules/@socialize/team-kit/bin/team-changelog.mjs check --base origin/main   # a feature branch; on a push to main, use the push's `before` commit
node node_modules/@socialize/team-kit/bin/team-changelog.mjs feed   # after a deploy, with CHANGELOG_TOKEN
```

`check` refuses a push that changes something a person sees unless the notes file is among the changed files
(`[skip changelog]` in the commit message lets it through); `feed` (a runner that reads a `.ts` notes file needs TypeScript installed) posts the
notes HQ does not hold yet and never fails a deploy. The file and its export
come from the project's `package.json`:
`"teamChangelog": { "path": "src/lib/changelog.ts", "export": "CHANGELOG" }`.

## What is deliberately not here

Anything with a look: the admin panel's interface lives in
[`@socialize/panel-kit`](https://github.com/socializeqa/panel-kit). This
package is the pipes, not the paint.

## House rules it encodes

- **Telegram is for us and our clients (owners and staff); WhatsApp is for
  their guests and customers.** Never the reverse.
- **Acceptance is not delivery.** A message id proves Meta took it, not that it
  arrived — confirm on the device or via the delivery webhook.
- Outside the 24-hour service window, only an **approved template** will send.
