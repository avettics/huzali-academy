# Huzali Academy

Public website for Huzali Academy, built with Next.js (App Router),
React, TypeScript and Tailwind CSS v4, with shadcn/ui primitives on Base UI.

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Checks

Run these before shipping changes. The build needs access to Google Fonts
when the font files are not cached.

```bash
npm run lint
npm run typecheck
npm run format:check
npm run test:e2e
```

`npm run format` applies Prettier, which is used with its default settings.

## Browser tests

`npm run test:e2e` makes a production build, starts it on port 3100 and tests
it with Playwright in Chromium, Firefox and WebKit (`playwright.config.ts`).
The browsers are downloaded once:

```bash
npx playwright install chromium firefox webkit
```

One browser, one file or one test:

```bash
npm run test:e2e -- --project=webkit
npm run test:e2e -- --project=chromium payments
npm run test:e2e -- --project=server-answers --no-deps
```

The API is simulated (`tests/support/api.ts`), so the tests never reach a real
API, database or payment, and any request to another address fails them. The
site's server and the browser each ask the API for different things:

- Tests change what the browser is told through the `api` fixture, which is
  separate for every test.
- What the site's server is told is shared, so only
  `tests/server-answers.spec.ts` changes it. That file runs last and alone.

Add new public pages to `tests/support/pages.ts`; the address, layout and
accessibility tests then include them. WebKit is Safari's engine, not Safari:
check real Apple devices by hand.

After running the tests, `.next` holds a build for the simulated API. Run
`npm run build` before using `npm run start` for anything else.

## Huzali API

Academy operations (intakes, applications, payments, administration) live in
the separate Huzali API (`../api`, deployed at api.huzali.com). This site
holds no database or authentication credentials and never imports backend
code. It talks to the API over HTTP through the typed client in
`lib/api/client.ts`; `npm run api:types` regenerates `lib/api/schema.ts` from
the API's `openapi.json`. Set `NEXT_PUBLIC_API_URL` (see `.env.example`).

## Routes

| Route                                                 | Page                                                                                |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `/`                                                   | Home                                                                                |
| `/academy`, `/academy/our-story`, `/academy/our-team` | The Academy                                                                         |
| `/courses`, `/courses/[slug]`                         | Courses and course pages                                                            |
| `/admissions`                                         | Every public intake (open, upcoming, full or closed, from the API) and how to apply |
| `/apply`, `/apply/application`                        | Application form, then the applicant's status and registration fee payment          |
| `/support`                                            | Support the Academy, with the contribution form                                     |
| `/gallery`, `/awards`                                 | Awaiting content                                                                    |
| `/partnerships`, `/partnerships/become-a-partner`     | Partnerships, and its partnership request form (sent to the admin's Enquiries)      |
| `/contact`                                            | Contact details and a message form (sent to the admin's Enquiries)                  |
| `/privacy-notice`                                     | Privacy notice (draft: needs the Academy's and a legal adviser's review)            |

Redirects (`next.config.ts`): `/student-life` goes to `/gallery`.
Unknown course slugs return 404 through `proxy.ts`; other unknown addresses
show `app/not-found.tsx`.
A page that crashes shows `app/(site)/error.tsx` inside the site's frame, or
`app/global-error.tsx` if the frame itself failed.

Search engines get `app/robots.ts` and `app/sitemap.ts` (add new public pages
to the sitemap). Every page's canonical address is set once, in
`app/(site)/layout.tsx`.

## Forms

The application, enquiry and contribution forms share their checks and API
error handling (`lib/forms.ts`), and their submit button, form error and
privacy checkbox (`components/forms/`). Next.js keeps a page's state when the
visitor moves on, so each form clears itself once sent.

## Where content lives

Page content is in code (no CMS). Intakes, programmes, fees and applications come from the Huzali API.

| Content                                   | File                                        |
| ----------------------------------------- | ------------------------------------------- |
| Courses                                   | `lib/courses.ts`                            |
| Partners                                  | `lib/partners.ts` (confirmed partners only) |
| Phone and email                           | `lib/contact.ts`                            |
| Navigation, footer links, social profiles | `components/layout/navigation.tsx`          |
| Team profiles                             | `components/academy/team-sections.tsx`      |
| Founding story                            | `components/academy/our-story.tsx`          |
| Academy photographs                       | `public/academy/`                           |

Everything under `public/` can be downloaded by its URL once deployed,
whether or not a page uses it.

Publish only confirmed facts: no invented names, fees, dates, qualifications
or outcomes. Social profile URLs are not yet confirmed; add each as `href`
in `socialNavigation`.

The approved visual design is protected: see `AGENTS.md`.
