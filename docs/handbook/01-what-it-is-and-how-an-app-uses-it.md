# 01 · What it is and how an app uses it

## What belongs in the kit

The kit holds code that behaves the same whichever client's software uses it:
sending, signing, formatting, parsing, and the calls into Socialize HQ. It
holds nothing with a look. A restaurant's panel and a decoration company's
panel are meant to differ, so admin screens, tokens and fonts live in
`@socialize/panel-kit`, and the kit never imports it. The reverse does hold:
`panel-kit` imports `@socialize/team-kit/phone` and asks the app to install
`team-kit` itself.

Before writing a helper in an app, look here first. A second copy drifts.

## The habits every module shares

These hold across `src/`, and a new module keeps them.

1. **Configuration is passed in.** No module in `src/` reads `process.env`. The
   caller hands over the key, token or URL, because one app picks its WhatsApp
   line per branch at request time and only the caller knows which line is
   speaking. The one place that reads the environment is the `team-changelog`
   command (`CHANGELOG_TOKEN`, `CHANGELOG_URL`, `SHA`), since a command has no
   caller.
2. **Nothing throws.** A send or call answers `{ ok, ... error? }`, or `null`
   or an empty list where a value was asked for. A message that fails must not
   take down the work that asked for it. One deliberate exception:
   `cron.watched` reports a throwing job as failed and then rethrows it, so a
   loud crash stays loud.
3. **Outgoing calls carry a timeout with a default.** Chapter 03 lists them.
   Two calls have none; chapter 05 names them.
4. **A hub key opens HQ's doors.** One key per app, made in HQ under Settings,
   Telegram, Projects. It opens that app's own client and no other. The key
   travels as a bearer token; nothing in the kit logs or stores it.
5. **Server or browser is stated.** `press`, `ask` and `tap` use `node:crypto`
   and run on a server only. `source.rememberSource` and `source.visitSource`
   read the page and tab storage and run in a browser. Everything else is
   plain `fetch` and plain functions. Tokens and keys never go to a browser.
6. **Results are small and named.** Each module exports its own config type and
   result type, so a caller can handle `{ ok: false, error }` without
   guessing.

## Installing and pinning

The kit is a public GitHub repository, so any machine installs it with no
login. An app pins a tag in its own `package.json`:

```json
"@socialize/team-kit": "github:socializeqa/team-kit#v3.1.1"
```

Add it with `pnpm add github:socializeqa/team-kit#vX.Y.Z` (every app but
one uses pnpm; that one uses npm). An app never tracks a branch: a
tag is the contract, and a bump is a change the app's own gate checks.

`dist/` is committed and is what an app runs: `package.json` points `main`,
`types` and every `exports` subpath at `./dist/*.js`. There is deliberately
**no `build`, `prepare`, `prepack` or install script**: npm prepares any git
dependency that has one by running a full install of the kit's own dev tools
inside the app's install, and that once turned a client's CI red. The compile
script is named `compile`. Chapter 04 covers it.

The package ships `dist` and `bin` only (`files` in `package.json`), so this
handbook and the sources are not part of an install.

### Importing

Two forms, and they differ:

- `import { whatsapp, notify, money } from "@socialize/team-kit"` gives
  **namespaces**. `notify` there is the whole module, so the call is
  `notify.notify(...)`.
- `import { notify } from "@socialize/team-kit/notify"` gives the module's own
  names, so the call is `notify(...)`. Use the subpath form in app code: it
  pulls in only what is used, and server-only modules stay out of browser
  bundles.

The `exports` map lists 21 paths: the root and 20 subpaths. Chapter 02 names
each. Any other path (the internal `hq` and `signed` files) is refused by the
package's `exports`.

### Peer requirement

`typescript` (`>=5`) is an optional peer. Only the `team-changelog` command
needs it, and only when the app's release-notes file is `.ts` (it transpiles
that one file in memory). An app whose notes file is plain JavaScript needs
nothing.

The code uses global `fetch`, `AbortSignal.timeout` and `crypto.randomUUID`;
CI runs Node 22. `package.json` has no `engines` field (chapter 05).

## Updating an app to a new tag

1. Read the new tag's commit message and, for a feature, the README's section
   for it. A major version removes or renames an option (the cron `dsn` option
   went in 3.0.0); a minor version only adds.
2. Change the pin, install, and read the installed version back from
   `node_modules/@socialize/team-kit/package.json`. With npm, a plain
   `npm install` after editing the tag can keep the old commit in
   `node_modules`; install by name instead:
   `npm install "@socialize/team-kit@github:socializeqa/team-kit#vX.Y.Z"`. The
   read-back is what proves the bump.
3. Run the app's typecheck, tests and build. The kit compiles with `strict`
   and `noUncheckedIndexedAccess`, so a changed type surfaces there.
4. An app on an old pin keeps working, and simply lacks what came later: a
   pin older than 2.16.0 files release notes with no Small/Major mark; a pin
   older than 2.18.0 has no `branch_only` on `notify`.

## The work-log command

`bin/team-changelog.mjs` is installed as `team-changelog` (and, for old
workflows, as `fleet-changelog`). An app's GitHub workflow calls it as
`node node_modules/@socialize/team-kit/bin/team-changelog.mjs`, which works
the same under pnpm and npm. Two commands:

- `feed [--dry]` files the release notes HQ does not hold. It reads
  `CHANGELOG_TOKEN`, optionally `CHANGELOG_URL` and `SHA`, and **never exits
  non-zero**: a note that cannot be filed must not fail a deploy that already
  succeeded.
- `check [--base <ref>]` exits 1 when a push changes user-visible files and
  the notes file has no change, unless the newest commit message contains
  `[skip changelog]`. It diffs `<base>...HEAD`; a base it cannot diff against
  (a shallow clone, a first commit) skips the check and exits 0.

The app tells the command where its notes live in its own `package.json`:

```json
"teamChangelog": { "path": "src/lib/changelog.ts", "export": "CHANGELOG" }
```

The defaults are `lib/changelog.ts` and `CHANGELOG`; the older key
`fleetChangelog` is still read. The workflow file itself lives in each app
(`.github/workflows/worklog.yml`); the kit supplies the command, not the
workflow. What counts as user-visible is in `changelog.audit` (chapter 02).

## What is deliberately not in the kit

- **Admin screens, tokens, fonts, motion.** `@socialize/panel-kit`.
- **Preflight and backup scripts.** Each app keeps its own copy under
  `scripts/`. The kit holds no `preflight` or backup code (a search of `src/`
  and `bin/` finds none). Chapter 05 lists this as a gap.
- **The release-notes workflow.** A copy in each app that uses it.
- **A database, a framework or a UI.** The hiring module is pure functions:
  the app loads rows, saves results and runs its own erase.
- **Anything that reads the environment on its own.** See habit 1.
