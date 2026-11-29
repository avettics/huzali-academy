# Huzali Beauty Academy

Public website for Huzali Beauty Academy, built with Next.js (App Router),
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
npx tsc --noEmit
npx prettier --check app components lib "*.ts" "*.mjs"
npm run build
```

There are no automated tests yet. Prettier is used with its default settings.

## Routes

| Route | Page |
|---|---|
| `/` | Home |
| `/academy`, `/academy/our-story`, `/academy/our-team` | The Academy |
| `/courses`, `/courses/[slug]` | Courses and course pages |
| `/admissions` | Admissions information |
| `/gallery`, `/partnerships`, `/contact` | Gallery, Partnerships, Contact |

Redirects (`next.config.ts`): `/apply` goes to `/admissions` (temporary, as
online applications are not open yet) and `/student-life` goes to `/gallery`.
Unknown course slugs return 404 through `proxy.ts`; other unknown addresses
show `app/not-found.tsx`.

## Where content lives

Content is in code; no CMS or backend is connected.

| Content | File |
|---|---|
| Courses | `lib/courses.ts` |
| Partners | `lib/partners.ts` (placeholder logos until confirmed) |
| Phone and email | `lib/contact.ts` |
| Navigation, footer links, social profiles | `components/layout/navigation.tsx` |
| Team profiles | `components/academy/team-sections.tsx` |
| Founding story | `components/academy/our-story.tsx` |
| Academy photographs | `public/academy/` |

Everything under `public/` can be downloaded by its URL once deployed,
whether or not a page uses it.

Publish only confirmed facts: no invented names, fees, dates, qualifications
or outcomes. Social profile URLs are not yet confirmed; add each as `href`
in `socialNavigation`.

The approved visual design is protected: see `AGENTS.md`.
