# @socialize/team-kit, explained

A handbook for the people who change the kit and the people who build apps on
it. The kit is the plumbing every Socialize app shares: the WhatsApp and
Telegram senders, the doors into Socialize HQ (the Telegram hub, the AI
connection, the client brain, Google reviews, index pings, email fates), the
hiring brain, Tap card payments, cron watching, the work-log tools, and the
phone and money helpers a Qatari agency needs. It is pipes, not paint: the
admin screens live in `@socialize/panel-kit`.

Read chapter 01 once. After that, each chapter stands alone.

| Chapter | What it answers |
|---|---|
| [01 · What it is and how an app uses it](01-what-it-is-and-how-an-app-uses-it.md) | The habits every module shares, how an app installs, pins and updates it, what is deliberately not in the kit |
| [02 · The exports](02-the-exports.md) | Every subpath and what each export does, one line each, grouped |
| [03 · The HQ doors and keys](03-the-hq-doors-and-keys.md) | Which module calls which door, with which key, how long it waits, and how HQ calls an app back |
| [04 · Releasing a version](04-releasing.md) | Compile, version, tag, what CI proves, how apps take the new tag |
| [05 · Known gaps](05-known-gaps.md) | What is missing, inconsistent or unconfirmed |

## Who uses it

Every app the house builds that sends a message, talks to HQ or files release
notes: the house's own panel, the client apps, the POS and the owner's
personal app. Each app pins a tag
in its own `package.json`. List the pins with a search for
`@socialize/team-kit` in the apps' `package.json` files; this handbook keeps
no copy of them, because a pin changes with every bump.

## Where each fact lives

| Fact | Its one home |
|---|---|
| How to call a module, with examples | [`README.md`](../../README.md) at the repo root; this handbook links to its section |
| What a version added | The git tag and its commit message; the README marks newer features "(vX.Y.Z)" |
| Which subpaths exist | `exports` in `package.json` |
| What a function does when it fails | `src/*.ts` and the tests beside them |
| The kit's own rules (no install scripts, committed `dist/`) | Chapter 01 and chapter 04 |

When the code and this handbook disagree, one of them is a bug. Fix whichever
is wrong the same day.
