<h1 align="center">
  <img src="docs/banner.svg" alt="appDaddy Studios" width="560">
</h1>

<h4 align="center">The appDaddy Studios website, where small businesses see the apps I have shipped and ask for one.</h4>

<p align="center">
  <img src="https://img.shields.io/github/last-commit/fontezbrooks/appdaddystudios?style=flat-square" alt="Last commit">
  <img src="https://img.shields.io/github/license/fontezbrooks/appdaddystudios?style=flat-square&amp;label=licence&amp;color=blue" alt="Licence: GPL-3.0">
  <a href="https://www.appdaddystudios.com"><img src="https://img.shields.io/website?url=https%3A%2F%2Fwww.appdaddystudios.com&amp;style=flat-square&amp;label=site&amp;up_message=live&amp;down_message=down&amp;up_color=brightgreen" alt="Site: live or down"></a>
</p>

<p align="center">
  <a href="#status">Status</a>&nbsp;•
  <a href="#limits">Limits</a>&nbsp;•
  <a href="#run-it">Run it</a>&nbsp;•
  <a href="#how-it-is-built">How it is built</a>&nbsp;•
  <a href="#testing">Testing</a>&nbsp;•
  <a href="#docs">Docs</a>&nbsp;•
  <a href="#licence">Licence</a>
</p>

---

<table><tr><td>

**appDaddy Studios** is my one-person studio, and this is its whole site on one page: a headline, a carousel of four apps in phone frames, and a form that sends me an email. Next.js builds it, Vercel serves it, and Playwright tests it in Chromium and WebKit.

<img src="docs/home.png" width="100%" alt="The home page: the white app daddy studios logo, the headline Your business finally gets an app, and the heading Apps we've shipped, on a plum to orange background">
<p align="right"><sub>The live home page on 17 December 2026, at 1440 × 900.</sub></p>

</td></tr></table>

## Status

**Live** at [www.appdaddystudios.com](https://www.appdaddystudios.com). `appdaddystudios.com` redirects there, and `appdaddystudios.vercel.app` serves the same build.

Vercel deploys each push to `main` and makes a preview for each pull request. On 17 December 2026 the production deployment was the latest commit on `main`, and I loaded the live page at desktop and phone width. I did not send the contact form.

## Limits

- **One page.** `/styleguide`, a page of type samples, is public too but not linked.
- **The contact form has no automated test.** The server route only checks that name, business name and email are filled in. There is no rate limit or spam check.
- **On a phone the headline fills the first screen**, one word a line. It has one size for every screen.
- **The apps in the carousel do not link anywhere.** `lib/apps.ts` has room for a link, but the carousel does not use it.
- **No `robots.txt`, sitemap or share picture.**

## Run it

1. Install [Bun](https://bun.sh) (I used 1.4.5) and Node.js 20.9 or newer.
2. Get the code and start it:

   ```sh
   git clone https://github.com/fontezbrooks/appdaddystudios.git
   cd appdaddystudios
   bun install
   bun run dev
   ```

3. Open [http://localhost:3000](http://localhost:3000). The page reloads when you change `app/page.tsx`.

> [!NOTE]
> The contact form needs `RESEND_API_KEY` in `.env.local`. Without it, sending shows an error.

## How it is built

Next.js 16.2 (App Router) and React 19.2 in TypeScript, Tailwind CSS 4, Framer Motion and Resend, with Bun.

- **One page, drawn in the browser.** `app/page.tsx` is a client component that holds the form's state. ([`page.tsx`](app/page.tsx))
- **The mail key stays on the server.** The form posts to `/api/contact`, which sends one plain-text email through Resend with the visitor as reply-to. The key is read only there, from `RESEND_API_KEY`. Nothing is stored. ([`route.ts`](app/api/contact/route.ts))
- **The carousel is a list.** To add an app, add an entry to `lib/apps.ts` and a WebP screenshot to `public/apps/`. It moves every 4 seconds, stops while you hover, focus or drag, and stays still when the system asks for reduced motion. ([`apps.ts`](lib/apps.ts), [`AppCarousel.tsx`](components/showcase/AppCarousel.tsx))
- **Dark mode follows the system.** A small script in `app/layout.tsx` sets it before the page paints. There is no switch. ([`layout.tsx`](app/layout.tsx))
- **Fonts come from the site itself.** Ubuntu is downloaded from Google Fonts at build time; OZIK Soft and Vulf Mono are in `public/fonts/`.

Before each build, `scripts/prepare-logo.ts` turns the white logo into `components/brand/LogoMark.tsx`. The home page shows the PNG `public/logo-ads-fancywhite.png`; the generated component is only used by its tests today.

```text
app/page.tsx              the home page and the contact form
app/api/contact/route.ts  sends the form by email
app/styleguide/page.tsx   type samples
components/showcase/      the carousel of shipped apps
lib/apps.ts               the apps in the carousel
e2e/                      Playwright tests
docs/                     design notes, the logo, and the pictures in this README
```

## Testing

The suite is **owned by the maintainer**, not the designer. Keep tests
**resilient**: assert on behavior and semantic queries (`getByRole`,
`aria-label`) — never on DOM structure, generated SVG internals
(`components/brand/LogoMark.tsx` is auto-generated), or exact copy. This keeps
tests stable across cosmetic redesigns where behavior is unchanged.

| Command | What it runs |
| --- | --- |
| `bun run test` | Unit/component tests (Vitest + Testing Library, jsdom) |
| `bun run test:watch` | Vitest in watch mode |
| `bun run test:e2e` | E2E + a11y tests (Playwright, runs against a production build) |
| `bun run test:e2e:ui` | Playwright UI mode (local debugging) |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run lint` | ESLint |

On 17 December 2026 all 43 unit tests in 6 files passed. The 16 E2E tests run in both browsers: 31 of the 32 runs passed, and touch swipe is skipped in WebKit because it needs Chromium. `test:e2e` builds the site and starts it on `localhost:3000`, or outside CI uses a server already running there. It never opens the live site and never sends the form.

**Layout**

- Unit/component: colocated `*.test.ts(x)` (`lib/`, `components/`, `scripts/`)
- E2E + accessibility: `e2e/*.spec.ts` (Chromium + WebKit, axe-core)
- Pure logic is extracted for testability — e.g. `scripts/transform-logo.ts`
  holds the SVG→component transform; `scripts/prepare-logo.ts` is the CLI wrapper.

First run needs browsers: `bunx playwright install chromium webkit`.

### Continuous integration

`.github/workflows/ci.yml` runs on every PR to `main` (and pushes to `main`):
`lint`, `typecheck`, `unit`, `build`, and `e2e` jobs on `bun`. These are
intended to be **required status checks** — enable branch protection on `main`
once the pipeline has one green baseline run so a PR cannot merge with a
failing check. A flaky test is treated as a bug (no retries-into-green).
On 17 December 2026 `main` has no branch protection yet.

## Docs

- [Design spec](docs/design-spec.md): colours, type and motion of the first version, April 2026. Parts are out of date; it still describes the older logo.
- [Carousel requirements](docs/design_updates/requirements-app-showcase.md): what the app carousel must do.
- [Carousel prompt](docs/design_updates/design_updates.md): the component brief the carousel started from.
- [Tailwind colours](docs/tailwind-v4-colors.md): the colour scales as Tailwind 4 variables.
- [The logo](docs/app_daddy_logo.svg), also as a [PNG](docs/app_daddy_logo.png).

## Licence

[GPL-3.0](LICENSE)

Part of [appDaddy Studios](https://www.appdaddystudios.com)
