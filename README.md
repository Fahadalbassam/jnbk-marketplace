# JNBK

JNBK is a Saudi online marketplace for products and services, in Arabic and
English. I designed and built it alone.

**It never launched.** There are no real customers, sellers or orders. The
listings, providers and prices you see in the app are sample data.

This is the second version, which I rebuilt from scratch. It is a clean copy of
my private repository, with internal notes and private details taken out, so it
does not carry the full commit history. Some documents mention branches or
commits that are only in the private one.

| Home, dark mode | Featured listings |
|---|---|
| ![The JNBK home page in dark mode](docs/screenshots/jnbk-home.png) | ![Sample products on the home page](docs/screenshots/jnbk-listings.png) |
| **Featured services** | **Setting up service packages** |
| ![Sample services with their providers](docs/screenshots/jnbk-services.png) | ![A provider setting the price and contents of a package](docs/screenshots/jnbk-service-packages.png) |

## What the app does

- Public pages for the home page, shop, services and provider profiles, in
  Arabic (right to left) and English, in light and dark mode
- Browsing, searching and filtering, with sample products and a cart that keeps
  a shortlist
- Sign-in with Auth0, plus first-time setup, profile, addresses, sessions and
  security settings
- Provider onboarding, a provider agreement, and private service drafts
- An inbox between clients and providers with live updates over Socket.IO

## Written and tested, but switched off

- Custom offers, message attachments, client requirements and a service checkout
  with packages and extras. These only run in test mode, and the checkout stops
  before payment.
- Publishing a service. It needs the file storage and scanning services to be
  set up first.
- Phone verification, file storage and malware scanning clients. They are off
  until you add your own keys.

## Payments and shipping

This version **does not take payments or create shipments**.

I built the neoleap (Al Rajhi Bank) payment gateway, SMSA and OTO integrations
in the earlier private version. They are not part of this code. What is here
from OTO is a small client that gets an access token and looks up a Saudi short
address. No page uses it yet. The neoleap setting in the config is only an
on/off flag with nothing behind it.

## Security

The security work is guided by OWASP. It includes CSRF protection, rate limits,
strict input checks, extra sign-in checks for sensitive changes, encrypted bank
details, and private data kept out of logs. It has not had an outside security
audit. The design notes are in [docs/07-security](docs/07-security/README.md).

## Built with

- Next.js 16, React 19 and TypeScript
- Tailwind CSS 4 and shadcn components on Base UI
- MongoDB
- Auth0
- Socket.IO on a custom Node server
- Zod for validation
- Vitest for tests
- Docker

## Run it

You need Node 22 and a MongoDB database. The server connects to the database
when it starts, so it will not run without one. Use a replica set, because the
app uses transactions.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Before you start it, fill in the database address and the secrets in
`.env.local`. Sign-in also needs your own Auth0 application. Then open
<http://localhost:3000>.

## Tests

```bash
npm test
npm run typecheck
npm run lint
```

There are more than 450 unit test files in `tests/unit`. The tests in
`tests/integration` need a real MongoDB database, and some were written for my
own test server.

## Folders

| Folder | What is in it |
|---|---|
| `app` | Pages and API routes |
| `components` | Interface components |
| `features` | Browsing, cart, checkout and inbox screens |
| `lib` | Business rules, database access, security and outside services |
| `data` | Categories, skills and the provider agreement |
| `scripts` | Database, category and checking tools |
| `tests` | Unit and integration tests |
| `docs` | Design notes. They include plans that were never built. |

## Rights

All rights reserved. Shown as a portfolio piece.
