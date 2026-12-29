# Huzali Admin

The Huzali administration app: an independent Next.js frontend for the Huzali API (`../api`), served at `admin.huzali.com` (locally on port 3001). It holds no database connection or backend secret. Every action goes through the API, and the API decides what each administrator may do.

## Stack

Next.js 16 (App Router, Cache Components) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui on **Base UI** (`base-maia` style, no Radix) · Lucide · Clerk · TanStack Query · TanStack Table v9 · openapi-fetch with generated OpenAPI types · react-hook-form with Zod · next-themes · Vitest · Playwright.

The shell is the shadcn `sidebar-07` block, adapted:

- The team switcher is replaced by the Huzali wordmark.
- Navigation is permission-aware.
- The account menu shows the real administrator.
- The header is sticky and has a theme control.
- When the sidebar is collapsed to icons, a module's pages open in a menu (in the block they're unreachable until the sidebar is expanded).

## Getting started

```bash
cp .env.example .env.local   # fill in the Clerk DEVELOPMENT instance keys
npm install
npm run dev                  # http://localhost:3001 (the API runs on :4000)
```

No API running? `npm run stub:api` starts a stand-in on port 4100 with synthetic records (`tests/e2e/stub`). It enforces permissions like the real one, but does not verify who you are: any account of the Clerk development instance gets in, with every permission.

```bash
npm run stub:api
NEXT_PUBLIC_API_URL=http://127.0.0.1:4100 npm run dev
```

Without Clerk keys, every page shows "Sign-in isn't available" and nothing protected renders. There is no bypass.

Production keys (`pk_live_…`) are refused on localhost. Clerk's keyless mode is disabled, so the app never creates a temporary Clerk application.

Clerk keys and `NEXT_PUBLIC_*` values are read **at build time**, so they must be present when `next build` runs.

## How access works

1. **`proxy.ts`:** every route except `/sign-in` and `/sign-up` requires a Clerk session.
2. **`app/(dashboard)/layout.tsx`:** on the server, calls `GET /v1/admin/me` with the session token. The result decides what renders:
   - **200:** the shell, with that administrator's identity and permissions.
   - **401:** "Your session couldn't be verified", with sign-out.
   - **403:** "You don't have access", with sign-out. This covers non-administrators and suspended or removed administrators, and gives no reason.
   - **5xx, timeout or network failure:** "Service unavailable", with a reference ID and retry.
3. **In the browser:** requests wait until Clerk has this administrator's session, and never carry anyone else's token (`lib/auth/session-token.ts`). The identity refreshes every five minutes and on focus. Any 401 or 403 from the API makes the server re-check access. When permissions change, data fetched under the old ones is dropped (`hooks/use-permission-sync.ts`).

Hiding a page or button is presentation only: the API authorises every request again.

`/sign-up` is for accepting invitations only. Administrators are invited through the API, and the Clerk instance should be invite-only.

## Structure

```
app/
  (auth)/          sign-in, sign-up (Clerk components)
  (dashboard)/     server access gate + pages inside the shell
components/
  ui/              shadcn Base UI components (generated; not hand-edited)
  layout/          sidebar-07 shell: brand, navigation, account, header (notification bell,
                   theme), breadcrumbs
  shared/          page patterns (Page, PageHeader, PageSection, DetailList, Reference),
                   states (empty, error, access denied, unavailable, loading),
                   DetailFallback (a detail page's loading / not found / error), StaleNotice, StatusBadge
  academy/         Academy and admissions dialogs; administration/: administrator dialogs
  data-table/      DataTable (TanStack Table v9), column header, pagination, toolbar, row actions, FilterTabs
  forms/           FormDialog, FormField, SubmitButton, FormError, ConfirmDialog, applyApiErrors
  auth/            not-configured and access screens
lib/
  academy/         Academy reads (queries.ts), status labels, form schemas
  administration/  administrators, settings and audit reads; settings catalogue
  dashboard/       the overview summary (dashboard and notification bell)
  support/         support contribution reads
  website/         enquiry reads and labels
  api/             typed client, ApiError, generated schema.ts
  auth/            Clerk configuration guard, server access resolution
  permissions/     hasPermission, navigation config and filtering, breadcrumbs
  query/           query client defaults, administrator-scoped keys, RESOURCES, paging, mutations
  format.ts        KSh amounts, Nairobi times, calendar dates, phone numbers
hooks/             identity, permission changes, list state in the address, server form errors
providers/         theme, per-administrator API client and query cache
```

## Conventions

**Navigation.** Pages are declared in `lib/permissions/navigation.ts`, in sections (Academy, Beauty, Platform), each with `ready: false` until it is built. A page appears only when it is ready **and** the administrator holds one of its permissions. Empty modules and sections disappear. A module marked `unavailable` is a planned area: shown greyed out, never a link.

**Permissions.** A page's content sits inside `<RequirePermission>`. A query that needs another permission than its page's is made only when `useCan(...)` allows it, and a link to a page only when the administrator may open it, so no screen makes requests the API would refuse.

**Server state.**

- Every query key starts with `["admin", adminUserId]` (`adminKeys(id)`).
- The cache belongs to one administrator. It is cleared on sign-out and when the Clerk user changes. Both also load a new page (`lib/auth/leave.ts`), because Next.js keeps recently visited screens hidden in the document; and the provider is remounted for a different administrator.
- Reads retry only transient failures, at most twice.
- **Mutations never retry automatically**, and nothing is updated optimistically.
- Changes use `useAdminMutation`: name every resource the change affects in `invalidates` (the audit log and overview are always refreshed). After a conflict, or an answer that was lost, those resources are fetched again, since the change may have been made.
- A change started straight from a button passes `failure`, so its error is shown as a notification. Forms and dialogs show their own.
- Information already on screen stays when a refresh fails, under a `StaleNotice`. Only a first load that fails shows an error instead.

**Idempotency.** `useIdempotencyKey()` is ready for actions that must not be repeated (such as future refunds): one key per intended submission, reused on retry, reset only after success. Nothing uses it yet.

**Tables.** There is no row selection and no bulk actions: records change one at a time.

- _Complete lists_ (programmes, intakes, locations, editions, administrators): pass `data`; sorting, search and paging happen in the browser.
- _Lists paged by the API_ (applications, students, enquiries, contributions): `useListState` keeps the filter, page and page size in the address, and `server={{ pagination, onPaginationChange, hasNextPage }}` hands them to the table. The API returns no total, so one row more than the page is requested to learn whether another follows. **No sorting here**: the browser holds one page only. Search text is never put in the address, because it is usually personal data.
- Registration payments are the API's latest 200; the page says so when there are more.
- Keep `data` and `columns` stable (`useMemo`), or the table recalculates on every render.

**Forms.**

- Use react-hook-form with a Zod resolver and `FormField`, which wires the label, required marker, description and error to the input.
- Submit with `useServerForm`: it never sends twice at once and puts the API's field errors on the fields.
- `applyApiErrors` maps the API's field issues onto form fields.
- Forms open in dialogs (`FormDialog`); a detail page loads with `if (!query.data) return <DetailFallback … />`.

**Colour.** Huzali purple is reserved for primary actions, active navigation, focus and selected states. Status colours are semantic tokens (`success`, `warning`, `info`, `destructive`) and always carry text. Text on its own tint must keep a contrast of 4.5:1 in both themes.

**shadcn/ui.** Add components with `npx shadcn@latest add <name>`. Those in `components/ui` match the official `base-maia` registry except for a few deliberate changes (control radius, outline button, input fill, tab contrast, table scroll focus): compare with `npx shadcn@latest add <name> --diff` before updating one, and don't overwrite.

## API contract

`lib/api/schema.ts` is generated from the API's OpenAPI document; it is never edited by hand.

```bash
(cd ../api && npm run openapi)   # after an API change: regenerate api/openapi.json
npm run api:types                 # regenerate lib/api/schema.ts
npm run api:types:check           # fails if schema.ts is out of date (run in CI)
```

TypeScript then flags every screen affected by a contract change.

## Checks

```bash
npm run typecheck && npm run lint && npm run format:check && npm run api:types:check
npm test                    # unit and component (jsdom)
npm run test:browser        # shell and patterns in Chrome with fixture data
npm run test:e2e            # production builds without a session: no keys, fixture key, pk_live refusal
npm run test:e2e:signed-in  # the whole dashboard, signed in, in Chromium, Firefox and WebKit
npm run test:e2e:live       # sign-in and access against a real API (local or staging)
npm run build
```

| Suite                  | Clerk                          | API                              | Needs                                                                                                                         |
| ---------------------- | ------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `test`, `test:browser` | replaced                       | fixtures                         | system Chrome (browser suite)                                                                                                 |
| `test:e2e`             | configuration only             | none                             | system Chrome                                                                                                                 |
| `test:e2e:signed-in`   | **real**, development instance | **simulated** (`tests/e2e/stub`) | Clerk development keys in `.env.local`, test accounts in `.env.e2e.local`, `openssl`, `npx playwright install firefox webkit` |
| `test:e2e:live`        | **real**, development instance | **real**                         | a running app and API, test accounts                                                                                          |

`.env.e2e.local` (never committed) holds development test accounts with `+clerk_test` addresses:

- `E2E_CLERK_EMAIL`/`_PASSWORD`: an active administrator.
- `E2E_LIMITED_…`: an administrator who is suspended in the real API.
- `E2E_NOACCESS_…`: not an administrator.
- `E2E_BASE_URL`: the app the live suite opens. Production addresses are refused.

The signed-in and live suites stop with an error when something they need is missing; they never skip. To run part of one: `npm run test:e2e:signed-in -- --project=webkit lists`.

## Known limits

- The API's lists have no total and no sorting, so neither do their tables.
- WebKit in Playwright is not Safari on an Apple device; check those by hand.
- The accessibility scan (axe) finds only part of what WCAG 2.2 AA requires.
