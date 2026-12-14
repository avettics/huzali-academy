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
3. **In the browser:** the identity refreshes every five minutes and on focus. Any 401 or 403 from the API makes the server re-check access.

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
                   DetailFallback (a detail page's loading / not found / error), StatusBadge
  academy/         Academy and admissions dialogs; administration/: administrator dialogs
  data-table/      DataTable (TanStack Table v9), column header, pagination, toolbar, row actions
  forms/           FormDialog, FormField, SubmitButton, FormError, ConfirmDialog, applyApiErrors
  auth/            not-configured and access screens
lib/
  academy/         Academy reads (queries.ts), status labels, form schemas
  administration/  administrators, settings and audit reads; settings catalogue
  dashboard/       the overview summary (dashboard and notification bell)
  website/         enquiry reads and labels
  api/             typed client, ApiError, generated schema.ts
  auth/            Clerk configuration guard, server access resolution
  permissions/     hasPermission, navigation config and filtering, breadcrumbs
  query/           query client defaults, administrator-scoped keys, RESOURCES, mutations
  format.ts        KSh amounts, Nairobi times, calendar dates, phone numbers
hooks/             identity, idempotency key, server form errors
providers/         theme, per-administrator API client and query cache
```

## Conventions

**Navigation.** Pages are declared in `lib/permissions/navigation.ts`, top to bottom in sections (Academy, Finance, Website, Administration), each with `ready: false` until it is built. A page appears only when it is ready **and** the administrator holds one of its permissions. Empty modules and sections disappear, and module groups start open.

**Server state.**

- Every query key starts with `["admin", adminUserId]` (`adminKeys(id)`).
- The cache belongs to one administrator. It is cleared on sign-out and when the Clerk user changes, and the provider is remounted for a different administrator.
- Reads retry only transient failures, at most twice.
- **Mutations never retry automatically.**

**Idempotency.** Non-repeatable actions (such as future refunds) use `useIdempotencyKey()`: one key per intended submission, reused when the same submission is retried, and reset only after success. Payments themselves are only ever recorded from Paystack's verified answer, never entered here.

**Tables.** There is no row selection and no bulk actions. Records change one at a time from their detail page, with `ConfirmDialog`. For server-side lists, pass `server={{ rowCount, pagination, onPaginationChange, sorting, onSortingChange }}`.

**Forms.**

- Use react-hook-form with a Zod resolver and `FormField`, which wires the label, required marker, description and error to the input.
- `applyApiErrors` maps the API's field issues onto form fields.
- Forms open in dialogs (`FormDialog`); a detail page loads with `if (!query.data) return <DetailFallback … />`.

**Colour.** Huzali purple is reserved for primary actions, active navigation, focus and selected states. Status colours are semantic tokens (`success`, `warning`, `info`, `destructive`) and always carry text.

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
npm run typecheck && npm run lint && npm run format:check
npm test                  # unit (jsdom)
npm run test:browser      # real shell components in Chrome with fixture data, saves screenshots
npm run test:e2e          # production builds: no keys, fixture key (unreachable host), pk_live refusal
npm run build
```

The browser and end-to-end suites use system Chrome (`channel: "chrome"`).

The browser suite renders components with **fixture** data and does not exercise Clerk or the API. The `authenticated` Playwright project signs in for real. It runs only when `E2E_BASE_URL`, `E2E_CLERK_EMAIL` and `E2E_CLERK_PASSWORD` point at the Clerk **development** instance and a running API.
