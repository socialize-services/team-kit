# 02 · The exports

Every subpath in `package.json` `exports`, and what each export does. Usage
examples live in the root [`README.md`](../../README.md); the link on each
group goes to its section. Code reads from `src/`, and `dist/` is its compiled
twin.

The root import (`@socialize/team-kit`) re-exports every module below as a
namespace (`whatsapp`, `telegram`, `phone`, `money`, `cron`, `sentry`,
`changelog`, `notify`, `press`, `ask`, `ai`, `brain`, `reviews`, `scrub`,
`search`, `mail`, `hiring`, `countries`, `source`, `tap`, `limit`, `signin`,
`human`) plus the main config and result types. Three files are internal and have no
subpath: `hq` (the shared HQ caller, chapter 03), `signed` (the signature
check behind `press` and `ask`) and `rest` (the app's own Supabase over its
REST door, behind `limit` and `signin`).

## Senders

**`/whatsapp`** (WhatsApp Cloud API, Meta's Graph API). Server only; the
token is a system-user token.
- `sendTemplate(config, to, { name, language?, body?, urlSuffix? })` sends an
  approved template: the only message Meta carries outside the 24-hour service
  window. `body` fills the template's `{{n}}` in order, single-line;
  `urlSuffix` is the variable tail of a URL button.
- `sendText(config, to, text)` and `sendImage(config, to, url, caption?)` send
  free-form messages, which reach only someone who wrote to the line in the
  last 24 hours.
- `digitsOnly` is `phone.digits` under its old name.
- Types: `WhatsAppConfig` (`token`, `phoneNumberId`, optional `graphVersion`),
  `SendResult` (`ok`, `id?`, `error?`; the id proves Meta accepted it, not that
  it arrived), `TemplateMessage`.

**`/telegram`** (a bot of your own; an app normally uses `notify` instead).
- `send(config, post)` posts one message in the house layout to a chat or a
  forum topic, with an optional link button, silent or not.
- `render(post)` returns the HTML text the layout produces (bold title, italic
  summary, a fact per line, an italic note); only `& < >` are escaped.
- `visibleChats(config)` lists the chats a bot can see through `getUpdates`,
  the way a group's id is found.

## The doors into HQ

All use the app's hub key; chapter 03 has the URLs, timeouts and error shapes.

**`/notify`** ([README: Telling HQ](../../README.md#telling-hq-the-telegram-hub)).
- `notify(config, event)` tells HQ what happened; HQ's bot says it in our
  team's topic and in the client's groups. Answers `{ ok, sent?, missing? }`;
  a failure adds `unsure: true` when the line dropped or HQ's answer could
  not be read, since the card may have gone out and a retry could say it
  twice (`callHq`'s `markUnsure`).
- An event carries: `to` (`team`, `client`, `both`), `key`, `stream` (`ops`,
  `money`, `hiring`), `scope` and `branch_only` (a group per branch), `title`,
  `subtitle`, `lines`, `context`, `status`, `details` (folded), `tags`, `link`,
  `about`, `tier`, `urgent`, `follow` (`reply`, `edit`, `update`),
  `timeline_line`, `emoji`, `buttons`, `claim`, `escalate`. The kit sends the
  event as given and does not trim it; HQ applies the size limits (the README's
  design section lists them).
- `HUB_URL`, `SCOPE_KEY` (the pattern a branch key must match). Types:
  `NotifyConfig`, `NotifyEvent`, `NotifyResult`, `NotifyButton`, `NotifyLine`.

**`/press`** reads a button press HQ relays to the app's callback. Server only.
- `verifyPress(rawBody, headers, secret, { maxAgeSeconds = 300 })` returns the
  `Press` (`id`, `action`, `payload`, `by`, `at`) or `null` when the signature,
  the clock or the shape is wrong. Pass the body exactly as it arrived.
- Types: `Press`, `PressAnswer` (`{ ok, text? }`, what the callback answers).

**`/ask`** reads a question HQ posts to the app. Server only.
- `verifyAsk(rawBody, headers, secret, { maxAgeSeconds = 300 })` returns the
  `Ask` or `null`.
- `ASK_PATH` (`/api/hub/ask`), `BOOKINGS_QUESTION` (`report.bookings`),
  `askedMonth(payload)` (a valid `YYYY-MM` or `null`), types `Ask`,
  `AskAnswer`, `BookingRow`.

**`/ai`** ([README: Asking a model](../../README.md#asking-a-model)).
- `askForJson(config, ask)` asks OpenRouter for JSON that fits a strict schema,
  trying `ask.models` in order until one answers cleanly; returns the parsed
  answer or `null`. It sends `data_collection: deny`, `zdr: true`,
  `require_parameters: true`, temperature 0; images and PDFs (base64, or a
  short-lived link for a PDF) go with the prompt. `aiReady(config)` is the
  key-and-kill-switch test.
- `askViaHq(config, ask & { purpose })` is the same ask made by HQ on its own
  account, so the app holds no AI key; `purpose` names the statement line.
- `askClaudeViaHq(config, ask)` asks Claude through HQ with a whole
  conversation (text and pictures), plain words or JSON by schema; answers
  `{ ok: true, text, answer, usage, stopReason }` or `{ ok: false, error,
  status, timedOut }`.
- `MODELS` (`fast`, `careful`, `writer`: OpenRouter model ids) and `CLAUDE`
  (`smart`, `quick`: Anthropic model ids) are constants; changing one is a
  release. Types: `AiConfig`, `AiUsage`, `AskJson`, `HqAiConfig`, `ClaudeAsk`,
  `ClaudeModel`, `ClaudePart`, `ClaudeTurn`, `ClaudeUsage`, `ClaudeResult`.

**`/brain`** ([README](../../README.md#reading-the-clients-brain)).
- `readBrain(config, { branch? })` returns the client's brain as one text for a
  system prompt, plus its lines and when the newest one changed.
- `BRAIN_URL`; types `BrainConfig`, `BrainLine`, `BrainResult`.

**`/reviews`** ([README](../../README.md#answering-the-clients-google-reviews)).
- `readReviews(config)` returns the client's Google reviews and locations.
  `pressReview(config, press)` saves a reply (and a lesson for the brain),
  skips, restores, redrafts or posts replies; every press names who made it.
- Readers: `isOpen`, `averageStars`, `dohaMonth`, `monthlyScores`,
  `replyBytes`, `REPLY_LIMIT` (4,096 bytes, Google's cap, not characters),
  `REVIEW_STATUSES`, `REVIEW_STATUS_WORDS`, `REVIEWS_URL`.

**`/search`** ([README](../../README.md#telling-google-a-job-page-changed-v2130)).
- `pingGoogle(config, { urls, gone? })` tells Google a job page changed or is
  gone, through HQ's robot. `MAX_URLS` is 12 per ask; duplicates are dropped.
  `SEARCH_URL`.

**`/mail`** ([README](../../README.md#what-became-of-an-email-v2130)).
- `readFates(config, ids)` returns what became of each email id Resend gave
  the app (up to `MAX_IDS`, 100). `fateOf(events)` picks the most telling
  event; `isTrouble(fate)` is true for complained, bounced, failed and
  suppressed; `FATES`, `FATE_WORDS`, `MAIL_URL`.

## Money, phones and countries

**`/phone`**: `COUNTRIES` (30 entries, Gulf first), `DEFAULT_COUNTRY` (`QA`),
`digits(phone)` (digits only, what APIs want), `parse(phone)` (country and
national part; the longest dial code wins), `format(phone)` (`+974 5500 0000`;
a Qatari eight-digit number reads as two fours), `whatsappLink(phone, text?)`.

**`/money`**: `round2`, `formatQAR` (`QAR 1,250.00`), `formatAmount`
(`1,250.00`), `lineTotal(quantity, unitPrice)`, `qarInWords` (English; the
riyal is 100 dirhams) and `qarInWordsAr` (Arabic, with the noun the number
takes, `فقط … لا غير`).

**`/countries`** (pure, no dependency): `countryName(iso, locale)` and
`namedCountries(codes, locale, home = "QA")` name countries through the
runtime's own region list, home country first; `matchesCountry(country, typed)`
searches by name in either language, code, old name or dialling code;
`countryByName(name, countries)`; `COUNTRY_NAME_FIXES`, `COUNTRY_ALIASES`. The
app hands in the codes it knows (most use `libphonenumber-js`).

**`/source`**: where a visitor came from. In a browser, `rememberSource(key)`
keeps a landing's utm tags for the visit and `visitSource(key)` reads them.
Anywhere, `readSource(raw)` keeps only the known keys (utm tags, `fbclid`,
`referrer`, each cut at 200 characters), `sourceLabel(source)` says it in
words ("Instagram ad · hiring oct", "Direct") and `metaClickId(source)`
rebuilds Meta's `fbc` value.

## Money in: Tap card payments

**`/tap`** (Tap Payments; server only; the secret key alone decides sandbox or
live). Written from Tap's own documentation; the root README has no section
for it (chapter 05).
- `startCheckout(config, input)` opens a charge on Tap's hosted page (3D
  Secure on) and answers a charge with `transaction.url`; `saveCard: true`
  asks Tap to keep the card. `readCharge(config, id)` re-reads a charge.
- `savedCardOf(charge)` returns the three ids a later charge needs (customer,
  card, agreement) from a captured charge, or `null`.
- `chargeSavedCard(config, input)` charges a saved card with no one present:
  a one-use token first, then a merchant-initiated charge.
- `refund(config, input)` refunds all or part; `forgetCard(config, customerId,
  cardId)` deletes a saved card at Tap.
- `verifyWebhook(rawBody, headers, secretKey)` checks Tap's `hashstring`
  header (HMAC-SHA256 of the key fields) and returns the post or `null`. A good
  hash proves the sender, not the money: land money only through a claim that
  can happen once, and check the amount against what was asked.
  `hashInput` and `hashAmount` build the string Tap signs.
- `isTestKey`, `isOpen(status)`, `refusalWords(charge)` (a refusal in words a
  client can act on), `TAP_URL`, and the types `TapConfig`, `TapCharge`,
  `TapRefund`, `TapResult`, `TapPost`, `SavedCard`, `Payer`, `Reference`,
  `ChargeStatus`.
- A `Reference` carries `idempotent`: a repeat within 24 hours returns the
  first answer instead of charging twice.

## Guarding the sign-in

Both modules are server only and keep their state in the app's own Supabase
([README](../../README.md#guarding-the-sign-in-v320)). They take a `DbConfig`
(`url`, `secretKey`, `timeoutMs` 3 s, `onError(door, error)`): the key must be
a secret key (`sb_secret_…`, sent on the `apikey` header alone); a legacy
`service_role` key is refused (chapter 05). `onError` is told the door
("login", "two-step", "sign-in", "prune"), never the bucket or the user.

**`/limit`** (`sql/limit.sql`: the `auth_attempts` table, `take_attempt` and
`refund_attempt`).
- `takeAttempt(config, bucket, { steps?, windowMinutes?, failClosed? })`
  judges and counts one try under a lock on the bucket and answers a
  `Verdict`: `{ allowed: true }`, or `{ allowed: false, waitSeconds }`, with
  `paused: true` when `failClosed` was asked and the counter could not be
  reached. Open by default when it cannot be reached.
- `takeLogin(config, { email, ip, device?, door? })` counts the address with
  `ADDRESS_STEPS` (20, 40, 60 tries: a minute, 15 minutes, an hour), then the
  account with `LOGIN_STEPS` (5, 10, 15), or, when `device` is set, that
  browser alone with the same steps; a refused address never reaches the
  second count. `passedLogin` wipes the second count and refunds one try to
  the address (`refundAttempt`), never wiping it.
- `deviceToken(secret, email)` makes a browser's sealed cookie after a passed
  sign-in (a random id and an HMAC-SHA256 seal over the email and the id; null
  when the secret is under 32 characters); `trustedDevice(secret, email,
  token)` gives the id back only when the seal is right for that email, else
  null. `LOGIN_DEVICE_COOKIE` holds the cookie's name (`login_device`) and its
  options (400 days, `httpOnly`, `secure`, `sameSite: "lax"`, path `/`).
- `takeAll` (several buckets in order, stopping at the first refusal),
  `firstInStretch(config, bucket, seconds)` (true once a stretch),
  `clearAttempts(config, bucket | buckets)`, `pruneAttempts(config, hours = 48)`
  (never under 24), `cap(tries, minutes)`.
- `callerIp(headers)` (Vercel's `x-forwarded-for`, which Vercel overwrites;
  `x-vercel-forwarded-for` is never read, since a caller can send it when
  the app runs off Vercel),
  `addressKey(ip)` (IPv4 whole, IPv6 by its /64, `::ffff:` mapped to IPv4),
  `loginBuckets(attempt)` (`login:ip:…`, then `login:email:…` or
  `login:device:…`), `waitLabel(seconds)`, `WINDOW_MINUTES` (60). Types
  `DbConfig`, `Step`, `Verdict`, `TakeOptions`, `LoginTry`, `TrustedDevice`.

**`/signin`** (`sql/sign-in.sql`: the `sign_in_sightings` table,
`note_sign_in`, `told_sign_in` and `missed_sign_in`).
- `watchSignIn(config, input, send)` notes the sign-in and, on the account's
  first sign-in or when the device or the country is new, hands
  `signInEvent` to `send` (usually `notify`), then marks the sighting told
  (`told_sign_in`). `note_sign_in` takes the alert under the user's lock, so
  of two sign-ins from somewhere new at the same moment only one sends a
  card. A sender that answers `ok: false` or reached no room (`sent: 0`) is
  reported to `onError` and the alert is handed back (`missed_sign_in`), so
  the next sign-in from that device or country sends it. A sender that
  throws or answers `unsure: true` may have sent the card, so the alert is
  kept and only reported to `onError`. `ok: false, alerted: true` means the card went out but the mark did not
  land; it is still never sent twice. The call never throws.
- `noteSighting(config, { userId, seen, deviceId? })` alone answers
  `{ firstSeen, newDevice, newCountry }` under a lock on the user. The device
  is filed as a hash of its cookie, or its kind without one; the address is
  never stored.
- `signInEvent(alert)` builds the card (`login.new_device`, to the team by
  default; when, from, device, account, role).
- `seenFrom(headers)` (address, user agent, Vercel's city and country),
  `deviceOf(agent)` ("Windows · Edge"), `placeOf(seen)` ("Doha, QA"),
  `DEVICE_COOKIE` (`device_id`, 400 days, http-only, secure, lax),
  `newDeviceId()`. Types `Seen`, `Sighting`, `SignInAlert`, `WatchInput`.

**`/human`** (Cloudflare Turnstile on the server). Never throws; the secret
is passed in.
- `verifyHuman({ secret, token, action?, hostname?, ip?, timeoutMs?,
  failClosed?, fetch? })` asks siteverify with an `idempotency_key`, retries
  once with the same key when the call fails, answers with an HTTP error or
  without a yes or no, or Cloudflare answers `internal-error`, and checks `action` and `hostname` when given. It answers
  `{ ok, reason, codes }`: `passed`, `refused`, `no-token` (missing, empty or
  over 2048 characters), `wrong-action` and `wrong-host` are closed;
  `no-secret`, `unreachable` and `our-key` are open unless `failClosed`, so
  a person is not turned away when Cloudflare or our key fails. The app
  reports the reason to its error tracker.
- `makeHumanPass(secret, ip, now?, seconds?)` seals a pass after a good
  check (expiry and the caller's `addressKey`, HMAC-SHA256; null when the
  secret is under 32 characters, or the address is unknown, so one pass
  never covers every unknown caller); `isHumanPass(secret, value, ip, now?)`
  checks it. `HUMAN_PASS_SECONDS` (two hours), `TOKEN_MAX_LENGTH`,
  `SITEVERIFY_URL`. Types `HumanCheck`, `HumanReason`, `HumanVerdict`.

## Watching and scrubbing

**`/cron`** and **`/sentry`** are one module (`/sentry` is the v2.0 path kept
for old imports; new code uses `/cron`). See
[README: Scheduled jobs](../../README.md#scheduled-jobs).
- `watched(config, slug, schedule, job)` pings Healthchecks.io at the start
  and the end of a job with one run id; a throw or a 5xx response is reported
  failed (`/fail`), and a throw is then rethrown. `jobStarted` and
  `jobFinished` are the two halves. No ping key means no pings. The check
  itself (schedule and grace) is created once through the Healthchecks API;
  the slug names it.

**`/scrub`** ([README](../../README.md#keeping-keys-out-of-sentry)).
- `scrubber(rules)` returns a `beforeSend` for `Sentry.init` that deletes
  cookies and blanks every key its rules name, in every string of the event.
  `hideKeys(rules, text)` does one text. `onKeyedPage(rules, location)` says
  whether the page's address is itself a key, where no session replay should
  be recorded. `ScrubRules`: `paths` (the next segment is a key), `hosts` (the
  first path segment on that host), `query` (parameter names).

## The work log

**`/changelog`** and the `team-changelog` command (chapter 01).
- `feed(config)` posts the release notes HQ lacks, oldest first, never throws.
  A note counts as filed when HQ already holds a note with the same title.
  `max` (default 25) caps one run; `dry` prints instead of posting.
- `audit({ changed, changelogPath, alsoVisible?, alsoInvisible? })` answers
  whether a push may proceed. Files under `src/`, `app/`, `pages/`,
  `components/`, `lib/`, `public/`, `messages/`, `locales/` and `styles/` are
  user-visible; `.github/`, `docs/`, `supabase/migrations/`, `scripts/`,
  `node_modules/`, tests, markdown, lockfiles and logs are not.
- Types: `ChangelogEntry` (`date`, `title`, `areas?`, `points?`, `closes?`,
  `major?`), `FeedConfig`, `FeedResult`, `AuditConfig`, `AuditResult`.

## Hiring

**`/hiring`** ([README](../../README.md#hiring-v2140)): one brain for every
app's careers pages and hiring room. Pure functions plus two calls to HQ; the
app keeps its tables, routes, design and mail dress. Everything is exported
flat from `/hiring`; the source is one file per concern:
- `locale`: `LOCALES` (`en`, `ar`, `fr`, `it`, `ru`, `zh`), `isLocale`,
  `LANGUAGE_NAMES`, `DATE_TAGS`, `DEFAULT_TIME_ZONE` (`Asia/Qatar`),
  `pluralOf`, and `fill` (a `{blank}` template).
- `stages`: `APPLICATION_STAGES` (new, shortlist, invited, interview, trial,
  offer, hired, rejected), `OPEN_STAGES`, `stageLabel`, `stageShort`,
  `stageTone`, `nextStage`, `previousStage`, `wasHired`, `movesFrom(stage)`
  (the moves a panel offers: next, back, skip the trial, hire, let go, which
  of them ask first and which need a reason), `fitWord` and `FIT_BANDS`
  (Strong 75 and up, Possible 50 to 74, Weak under 50), `eventLine`.
- `checks`: the careers door's rules: `readAge` (18 to 70 by default),
  `readYesNo`, `asksYesNo`, `readAnswers`, `pairAnswers`, `readKey` (the draft
  key that makes a double press file one application), `callerIp`,
  `callerBucket` (an IPv6 address is counted by its /64), `AGE_BANDS`.
- `faults`: `CAREERS_FAULTS` (why a door says no, as codes), `faultWords`,
  `FAULT_WORDS` (the words in each language), `waitMinutes`, `isCareersFault`.
- `papers`: `hiringPapers({ prefix? })` gives `isDraft`, `draftPath`,
  `homePath` and `MAX_BYTES` for where a candidate's PDFs live in storage.
- `openings`: `EMPLOYMENT_TYPES`, `OPENING_STATUSES`, `openingChip`,
  `slugFrom`, `roleIn`, `roleLanguages`, `wordsIn`, `questionIn`, `salaryLine`,
  `MAX_QUESTIONS` (10), types `Question`, `Answer`, `RoleWords`.
- `counts`: `counted(n, span, locale)` says the spans in a letter (`reply`,
  `offer`, `keep`) with the language's own plural form.
- `calendar`: `momentIn`, `sayMoment`, `sayLength`, `icsMethod`,
  `interviewIcs` (an RFC 5545 file: `REQUEST`, `CANCEL` or `PUBLISH`; the same
  `uid` with a higher `sequence` moves it) and `interviewAttachment`.
- `letters`: `LETTERS` (received, invited, trial, offer, hired, rejected),
  `buildLetter(letter, input, locale, brand)` (structured plain text, never
  HTML), `letterNeeds`, `letterLabel`, `LETTER_FOR_STAGE`,
  `buildInterviewNotice` (`moved`, `cancelled`, `reminder`), `letterKey` (a
  Resend idempotency key made from the letter's own words), `letterName`. The
  six languages' words sit in an internal `letter-words` file; `brand.words`
  lays an employer's own lines over them.
- `fill`: `readCvFill(hq, { url, toPhone, ... })` has a model read the person's
  details off a CV through HQ; `cleanFill` checks each field before the form
  sees it; `FILL_SCHEMA`, `FILL_SYSTEM`.
- `screen`: `screenCandidate(hq, { org, opening, application, files, today })`
  returns a fit score and a short verdict through HQ; it shortlists and rejects
  nobody. `cleanScreening`, `screenPrompt`, `screenSystem`, `SCREEN_SCHEMA`.
- `erase`: `dueForErasing(application)` (`rejected` six months after the no,
  `deleted` one day after a delete, never someone ever hired), `eraseCutoffs`,
  `erasedRow()` (the values that blank a candidate), `KEEP_REJECTED_DAYS`
  (183), `KEEP_DELETED_DAYS` (1), `PLAIN_STORY_KINDS`.
- `seo`: `jobPostingLd(role, org)` builds Google's `JobPosting` markup;
  `ldScript` serialises it safely.
- `csv`: `candidatesCsv(rows, columns)` and `csvCell` write the shortlist
  spreadsheet; a cell that starts like a formula is written as text.
