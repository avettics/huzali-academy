# Checks on GitHub

`../workflows/checks.yml` starts for every pull request and for `main` and `staging`. It deploys nothing, writes nothing
and knows no secret.

| Part       | Runs when                    | What                                                                                                                                                       |
| ---------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository | Always                       | Secrets, packages with known faults, these files                                                                                                           |
| Academy    | `academy/` or `api/` changed | Types of pages, types, ESLint, Prettier, API types, production build, browser tests in Chromium, Firefox and WebKit against a simulated API, accessibility |
| API        | `api/` changed               | Types, ESLint, Prettier, API description, migrations, build, unit and HTTP tests, tests on a real PostgreSQL 18                                            |
| Admin      | `admin/` or `api/` changed   | Types, ESLint, Prettier, API types, unit tests, component tests in Chrome, three production builds with signed-out browser tests                           |
| All checks | Always, also after a failure | Reads the results of the others                                                                                                                            |

A change in `.github/` or in a folder that nobody knows runs everything. A push to `main` or `staging` and a start by hand do too.

## The one that counts

**`All checks`** is the only name that should be made required for `main`. It is red if a part failed, was cancelled, is missing,
or was skipped although its application changed. Do not require the others by name: an application that did not change
has none, and GitHub would wait for it for ever. For the same reason the workflow itself has no filter for paths.

GitHub starts no check while a pull request conflicts with its target, or if its commit says `[skip ci]`. A required check then
stays open and nothing can be merged.

## What makes a part red

- A test that is skipped, marked `todo`, focused with `.only`, or passes only the second time. `report.mjs` reads the report of each run.
  The one exception is named in `admin.yml`: it saves screenshots and checks nothing.
- No tests, no report, a browser that did not run, or no PostgreSQL 18.
- A lockfile that does not fit its `package.json`.
- A known fault of high or critical weight in a production package. `exceptions.json` can accept one until a day:
  `{ "application": "api", "id": "GHSA-…", "package": "…", "reason": "…", "until": "2027-02-01" }`. Faults of development packages
  are listed and do not stop anything. For a pull request the list says which ones are new.
- An audit that did not answer. Start it again; it is never taken for "no faults".
- Anything that looks like a secret, in any commit up to this one. Only exact invented values are left out (`gitleaks.toml`). **Whatever
  was pushed once is public: replace the secret, removing the line is not enough.**

## What these checks do not say

- **Nobody signs in to the Admin.** `npm run test:e2e:signed-in` and `npm run test:e2e:live` need the Clerk development instance and test
  accounts. A person runs them before a release that touches the Admin or its permissions, and writes the result down.
- The Academy's browser tests talk to a simulated API. Real payments, emails and the hosted database are checked on staging.

## On your own computer

`node --test ".github/checks/*.test.mjs"` tests the programs here. `actionlint` and `zizmor --config .github/zizmor.yml .github` read the workflows; `tool.sh` names
the versions. Every other step is a command that you can copy.

## Newer versions

Actions are fixed to a commit, tools to a checksum, Node to a version (`node-version`). Read what changed before you replace one.
