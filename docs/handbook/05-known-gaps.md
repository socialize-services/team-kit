# 05 · Known gaps

What is missing, inconsistent or unconfirmed in the kit. Each line says what
the code does and what is left open. A line leaves this page when it is fixed.

## Where the code falls short of its own habits

Chapter 01 names the habits; these are the places that do not keep them.

- **`changelog.feed` has no timeout.** Both its fetches (reading HQ's notes,
  posting each one) carry no abort signal, so an HQ that never answers holds the
  deploy step until the runner's own limit. The command is built never to fail
  a deploy, not to be quick.
- **`telegram.visibleChats` has no timeout** on its `getUpdates` fetch.
- **`feed` counts any 2xx answer as posted.** A note whose `closes` names an
  id HQ does not know is answered by HQ with 207 and the unknown ids listed
  (as the house's notes record it; HQ's side is not in this repo). The kit
  reads no body from a post, so the run logs "posted" and exits 0 and the
  request stays open. Open question: should `feed` read the answer and fail on
  ids HQ could not close?
- **`feed` files a note by its title alone.** HQ's list is read into a set of
  titles, and a note whose title is already there is skipped, so two different
  notes that share a title never both land.
- **`readBrain` can throw.** It builds `new URL(config.url ?? BRAIN_URL)`
  outside its `try`, so a malformed `url` override throws. Nothing else in the
  kit throws out of a call except `cron.watched`'s deliberate rethrow.
- **The two AI doors disagree on the wait.** `askClaudeViaHq` waits
  `ask.timeoutMs ?? config.timeoutMs ?? 90 s` and tells HQ the same number.
  `askViaHq` waits `config.timeoutMs ?? 90 s` locally and only sends
  `ask.timeoutMs` to HQ in the body, so `readCvFill` and `screenCandidate`,
  which set 30 s and 60 s on the ask, can wait longer than that locally. Open
  question: does HQ's `/api/ai` use the `timeoutMs` it is sent?
- **Two ways to call HQ.** `notify`, `brain`, `reviews`, `search` and `mail` go
  through `callHq` (`src/hq.ts`); `ai` and `changelog` make their own
  `fetch` with matching wording. They agree today and can drift.
- **`whatsapp` pins a Graph version** in a constant (`DEFAULT_GRAPH_VERSION`)
  while its comment says "newest by default". Open question: whether that
  constant is the newest version each time a release is cut; the rule is to
  read Meta's changelog before every release that touches `whatsapp`.
- **`phone.COUNTRIES` is 30 countries, Gulf first, with no Romania.** `parse`
  and `format` know only those. An app outside the Gulf can give its own list
  to a picker, but `phone.parse` still splits a stored number against this
  list (so does `panel-kit`'s `parseDialNumber`). Open question: widen the
  list, or let `parse` take a list.
- **No `engines` field.** The code needs global `fetch`, `AbortSignal.timeout`
  and `globalThis.crypto` (`randomUUID`, `subtle`); CI runs Node 22. Open
  question: the lowest Node an app may run.
- **No test holds the "no install scripts" rule.** `panel-kit` has one
  (`test/package.test.ts`); this repo relies on the README and habit.

- **`limit` and `signin` refuse a legacy `service_role` key.** Supabase's API
  keys pages say how to send a secret key (the `apikey` header) and the pages
  read for v3.2.0 do not confirm the headers a legacy JWT key needs on the
  REST door, so the kit takes `sb_secret_…` keys only. Every house app holds
  one today.
- **A delete is not read back.** `clearAttempts` and `pruneAttempts` count
  any 2xx answer as done; PostgREST answers a delete with no rows by default,
  so a delete that matched nothing looks the same as one that removed rows.
  Under the secret key no row rule can block it.
- **`sign-in.sql` is in no app yet.** Before v3.2.0 shipped, it ran on an
  in-memory Postgres 19 (PGlite 0.6.3), 38 checks: first sign-in told, new
  device, new country, a second sign-in at the same moment kept quiet, a card
  that failed, was handed back and rang again, a card marked told never sent
  again, and only `service_role` able to call the three functions. It has not
  run on a Supabase project. The first app that takes up `signin` proves it
  there and records it here.
- **`refund_attempt` is new.** The house apps that already count sign-in
  tries hold `auth_attempts` and `take_attempt` but not `refund_attempt` until
  they run `sql/limit.sql` again. Until then `passedLogin` reports the missing
  function to `onError` and the address keeps the try (stricter, never looser).
- **`signin` watches the device and the country, never the address.** A
  sign-in from a new address on a known device in a known country is not
  told. Without the device cookie, a second device of the same kind is not
  told either. A card is never
  sent twice. It is lost only when the server stops between taking the alert
  and sending the card, when a failed card cannot be handed back, or when
  the line to HQ drops after HQ may have sent it; that sighting then stays
  `sending`, `onError` hears it, and it does not ring again. A delivery id
  HQ checks before sending would let the kit retry safely; HQ has none yet.
- **A new browser can still be kept out.** Somebody who knows a staff email
  can fill the account's count by typing wrong passwords. A browser holding a
  good `login_device` cookie is counted on its own and is never stopped by
  that, but a browser that has not signed in to the account yet waits like
  the guesser does (OWASP's "device cookies" page names the same gap). The
  way past it is the app's password reset: setting the cookie after a reset
  lets the owner in. A browser keeps one such cookie, so of two accounts used
  in one browser only the last one signed in keeps the trust.
- **Off Vercel there is no country.** `seenFrom` reads Vercel's
  `x-vercel-ip-country` and `x-vercel-ip-city`; `callerIp` trusts
  `x-forwarded-for`, which only Vercel is documented to overwrite.

## Documentation

- **No `CHANGELOG`.** What a version added lives in the tag's commit message
  and in the README's "(vX.Y.Z)" marks. There is no single list of versions
  and what each changed.
- **The README has no section for `tap`.** The module is described in its code
  comments and the `package.json` description only; chapter 02 is the only
  prose summary.
- **The README names the callback secret two ways**: `SOCIALIZE_PRESS_SECRET`
  in the press example and `SOCIALIZE_HUB_CALLBACK_SECRET` in the ask example.
  HQ makes one secret per app for both, and the kit reads neither name, so
  both are an app's own choice. Open question: pick one name for the README.
- **The README's install line has no tag** (`pnpm add github:socializeqa/team-kit`);
  apps pin `#vX.Y.Z`.
- **The README is in a public repository and describes how HQ bills a client's
  AI use, including the markup.** Open question for the owner: keep it or move
  it out of the public file.
- **Tag types differ.** `v3.1.0` is a lightweight tag; `v1.0.0`, `v2.18.0` and
  `v3.0.0` are annotated.

## Things the house expects of the kit that it does not hold

- **Preflight and backup scripts are not in the kit.** The house rule is that
  a script every repo needs lives once in the kit; today each app carries its
  own `scripts/preflight.mjs` and backup scripts, and the preflight exists in
  several versions. Nothing in `src/` or `bin/` covers them. Open question:
  which behaviour is the right one to move in.
- **The release-notes workflow is copied into each app.** The copies agree in
  behaviour (the copies read differ only in the wording of three comment
  lines) and nothing checks that they keep agreeing. An app with no copy files
  no notes.

## Branches that are not on `main`

- **`stage0-wps`** (also on the remote): one commit, a WPS salary-file module
  labelled v2.2.0 and "not yet published". `main` is past that number. Open
  question: port it onto a current tag or delete the branch.
- **`tidy/clean-code`** (checked out in a local worktree, not on the remote):
  two commits, one merging repeated HQ, error and slug code and one updating
  the README and description. Based on an older `main`. Open question: merge or
  drop.

## Unconfirmed in this read

- The npm trap in chapter 01 (a plain `npm install` after editing a git tag
  can keep the old commit) is the house's recorded experience; it was not
  reproduced here. The version read-back in `node_modules` is the safe step
  either way.
- Everything HQ does after a call lands (limits, caps, card layout, the 8 and
  20 second answer windows) is HQ's code, not this repo's.
- The test suite was not run in this read. The package typechecks, and a fresh
  compile of `src/` matches the committed `dist/` apart from line endings.
