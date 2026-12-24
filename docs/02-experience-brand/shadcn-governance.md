---
title: "shadcn/ui Governance"
status: "G4.1 EXECUTED — OWNER REVIEW"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-26"
---

# shadcn/ui governance

> **H1 update (2026-07-26):** Central catalog installed per
> [shadcn component inventory](shadcn-component-inventory.md). CLI `4.14.1`,
> `add --all` without `--overwrite`. Feature admission unchanged.
> **H0 supersession (2026-07-26):** The rule *“Do not install every component”*
> in **Component admission policy** below is **superseded for central registry
> availability**. Canonical policy:
> [shadcn component policy](shadcn-component-policy.md). Feature-level admission
> remains selective; Home imports only primitives with concrete purpose.

## Decision

G4 uses shadcn as an owned web primitive source with the approved Next.js,
Base UI, RTL, pointer, non-monorepo, and npm inputs. A preset or generated
component is never the finished JNBK design system. The locked input and curated
baseline are recorded in
[shadcn preset candidates](shadcn-preset-candidates.md).

The approved command is:

```bash
npx shadcn@latest init --preset bkXUzkZ6W --template next --rtl --pointer
```

It was executed in G4.1 on `v2/main`. G3 performed no source initialization.

### Repository boundary

- One non-monorepo Next.js application repository.
- npm is the package manager.
- The initialization runs once at the application root during an authorized G4
  pass.
- Proposed generated primitive ownership is `components/ui/`.
- Proposed JNBK semantic ownership is `components/jnbk/`.
- Mobile remains in the separate JNBKmobile repository and shares contracts and
  design intent, not web component source.

## Layers

The required layers are:

```text
web primitive layer               reviewed shadcn/Base UI-derived primitives
JNBK semantic component layer     product states, accessibility, RTL, tokens
feature composition layer         domain-specific compositions
page/layout layer                 routes, shells, navigation
```

The semantic layer shields features from generated-file churn and carries JNBK
truth labels, state vocabulary, authorization-aware action descriptors,
accessibility, localization, and RTL behavior.

## Import policy

- Pages and features prefer `components/jnbk/*` components.
- Direct primitive imports are allowed only for building approved JNBK components or genuinely one-off low-level composition.
- No application code edits generated primitives ad hoc without recording the change.
- Use a lint/import-boundary rule when practical.

## Base UI composition invariant (H3-NAV)

Use installed `components/ui/*` primitives with official hierarchy and API.
Next.js `Link` composes through Base UI `render`, not Radix `asChild`. JNBK
wrappers (`components/jnbk/*`) may adapt route data and translations only — no
custom visual or interaction model replacing an installed official component.
Do not edit generated primitives ad hoc.

A preset may establish initial radius, typography and color direction. It does
not authorize inconsistent per-page overrides. All accepted preset values are
translated into the documented semantic tokens in
[design system](design-system.md). Unknown values remain unknown until the G4
generated output is inspected.

### Component admission policy

> **Superseded for central install (H0):** Every compatible official shadcn
> component may be installed centrally from the pinned registry. The checklist
> below applies to **feature admission and JNBK semantic wrapping**, not to
> blocking central primitive availability. See
> [shadcn component policy](shadcn-component-policy.md).

A primitive is **used by a feature** only when:

1. an approved proof or near-term vertical slice has a concrete use;
2. the Base UI/shadcn API and generated source are reviewed;
3. Arabic/English, RTL/LTR, keyboard, focus, screen-reader, reduced-motion,
   zoom/reflow, responsive, bundle and security implications are recorded;
4. a JNBK semantic wrapper is defined when product state or repeated usage
   exists;
5. tests and a rollback point are present.

The initial candidate set is limited to the curated baseline in
[shadcn preset candidates](shadcn-preset-candidates.md). Adding calendar,
command, accordion, drawer, chart, carousel, pagination, toast, or another
component requires its own demonstrated need and review.

## Variant policy

Example button variants:

```text
primary
secondary
quiet
destructive
link
```

Do not create `blueButton`, `greenButton` or screen-specific variants.

## Change process

1. Identify a repeated product need and owning vertical slice.
2. Record primitive/component version and generated diff.
3. Define semantic states, truth classification, Arabic/English behavior,
   accessibility, RTL and responsive behavior.
4. Implement or update the JNBK component layer.
5. Add tests and bilingual visual baselines.
6. Migrate callers in a bounded change.
7. Record breaking changes, debt and rollback.

Generated files are owned source after admission. Updates are reviewed like
hand-written code; a bulk CLI overwrite is not accepted without a file-by-file
diff and regression proof.

## G4 initialization record

The authorized G4 pass must record:

- active branch and starting commit;
- exact command and resolved CLI version;
- stdout/stderr with secrets and machine-specific data excluded;
- generated and modified files, `components.json`, package and lockfile diff;
- preset token output and accepted/rejected mappings;
- build, lint, typecheck and baseline component proof results;
- Arabic/English, RTL/LTR, pointer, keyboard and focus results;
- rollback action and owner/reviewer decision.

Initialization success is tool execution evidence, not design-system approval.
Feature adoption begins only after the relevant proof set passes.

## Legacy transfer rule

Legacy dashboard, inbox, notification, settings, admin, and Order Hub
presentation may be adapted only through the
dashboard and inbox transfer plan.
No shadcn component choice authorizes copying legacy hooks, APIs, MongoDB
models, sessions, authorization assumptions, Socket.IO room logic, provider
calls, or peer-commerce state.

## Prohibited shortcuts

- copying full page templates without adapting product semantics;
- hardcoded direction-sensitive spacing;
- uncontrolled arbitrary colors;
- nested dialogs or conflicting interaction patterns;
- UI-only entitlement or authorization gating.
- treating `cursor: pointer` as an accessible name, keyboard interaction, or
  authorization signal;
- exposing unverified participant claims as JNBK-controlled truth;
- adding peer checkout, payment, shipping, refund, payout, receipt, escrow, or
  ledger presentation;
- running the initialization command during G3.

## Binary header controls (H3-BINARY-CONTROLS)

Public locale and theme each have exactly two states. Use official `Button` for
one-click actions — not `DropdownMenu`. Language is navigation (`ع`/`EN` with
full action `aria-label`); theme icons describe the switch action (Sun → light,
Moon → dark). Reserve `dropdown-menu` for three-or-more-choice or richer menus.

## Verification and rollback

At minimum, each admitted component or composition has:

- unit/interaction tests for states and controlled behavior;
- keyboard and screen-reader evidence;
- RTL/LTR and directional-icon evidence;
- 200% zoom, responsive and reduced-motion evidence;
- safe text/URL handling for user content;
- security-negative tests for any action, sensitive field, upload, admin or
  realtime composition;
- a clean removal/revert boundary before dependent feature slices.

The command remains unexecuted until G4. No application, package, environment,
provider, database, DNS, or runtime mutation is authorized by this document.
