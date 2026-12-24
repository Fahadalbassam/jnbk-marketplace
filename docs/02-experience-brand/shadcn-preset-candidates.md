---
title: "shadcn Preset Candidates"
status: "G4.1 EXECUTED — OWNER REVIEW"
owner: "UX / Web Engineering / Accessibility"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-26"
---

# Approved shadcn G4 input

> **H0 supersession (2026-07-26):** The **Curated baseline** section’s
> *“Do not install every shadcn component”* rule is **superseded** for central
> registry availability. G4.1 installed primitives remain valid. New central
> installs follow [shadcn component policy](shadcn-component-policy.md).
> Feature admission stays selective.

| Field | Recorded value |
|---|---|
| Decision ID | `SHADCN-G4-001` |
| Preset code | `bkXUzkZ6W` |
| Framework | Next.js |
| Component base | Base UI |
| RTL | Enabled |
| Pointer on buttons | Enabled |
| Repository | One non-monorepo application |
| Package manager | npm |
| Status | `EXECUTED_G4_1` |
| CLI action in G3 | None |
| CLI action in G4.1 | Executed on `v2/main`; see agent run `2026-07-24_0833_g4-1-application-foundation.md` |

The approved initialization command is recorded exactly:

```bash
npx shadcn@latest init --preset bkXUzkZ6W --template next --rtl --pointer
```

This command is a G4 input. It must not be executed during G3. Recording the
command does not create application source, install a package, decode the
preset, approve every generated value, or authorize installing every component.

## Established and decoded values (G4.1)

| Preset property | Generated value |
|---|---|
| style | `base-mira` |
| base color | `mauve` |
| theme / accent | CSS variables in `app/globals.css`; semantic mapping still required |
| chart color | generated chart tokens in `app/globals.css` |
| body typography | `Geist` (`--font-sans`) |
| heading typography | `Noto Sans` (`--font-heading`) |
| radius | `0.875rem` (`--radius`) |
| icon library | `lucide` |
| menu accent / color | `subtle` / `default` in `components.json` |

## Locked foundation and proof obligations

Base UI is the approved primitive base for the G4 initialization. Approval of
the base does not waive component-level proof:

| Criterion | Required G4 evidence |
|---|---|
| Accessibility semantics | keyboard and assistive-technology evidence for every admitted primitive and composed JNBK component |
| RTL / logical layout | direction switching, keyboard movement, placement, overlay/drawer origins, and directional-icon inventory |
| Controlled/uncontrolled state | deterministic forms, filters, dialogs, sheets, menus, tabs, and combobox behavior with reset/error cases |
| Dashboard density | table, column menu, bulk bar, sidebar, breadcrumb, dialog, 200% zoom, and mobile-card proof |
| Inbox behavior | split pane, mobile drawer, scroll/focus retention, composer menus, reconnect and incoming-event behavior |
| Marketplace cards | image ratio, truthful badges, user-entered price/scope, save/message actions, menus, and skeletons |
| Bundle/performance | representative routes, not isolated primitive demos |
| Legacy transfer | dependency map and security/product-truth review before any source selection is adapted |

## Curated baseline

> **Historical G4 context (partially superseded H0):** G4 initialized a curated
> proof set. H0 allows all official compatible registry primitives centrally;
> features still admit components selectively per
> [shadcn component policy](shadcn-component-policy.md).

G4 initialized the foundation with components needed by the G4.1 proof slice.

| Group | Initial candidates | Reason |
|---|---|---|
| form/actions | button, input, textarea, label, checkbox, radio group, select, switch | identity, profile, settings, search, safe mutations |
| feedback/state | alert, badge, progress, skeleton | loading, empty, blocked, error, scan and lifecycle states |
| structure | card, separator, avatar, tabs | public cards, dashboard summaries, identity and navigation |
| overlays/navigation | dialog, alert dialog, sheet, dropdown menu, popover, tooltip | responsive shell, confirmations, row actions, help text |
| data/inbox | table, scroll area | dashboard/admin lists and conversation layout |

**Superseded (H0):** “Do not install every shadcn component” no longer blocks
central registry installs. Calendar, command, accordion, drawer, chart,
carousel, pagination, toast, and other official primitives may exist centrally
when installed per component policy; **feature use** still requires a scheduled
slice, concrete requirement, and accessibility/RTL review. Recipes (Data Table,
Date Picker) are documented separately from registry primitives.

## Accessibility and RTL acceptance

- Arabic locale sets the document and application shell to `dir="rtl"`; English sets `dir="ltr"`.
- User-generated strings use `dir="auto"` inside the locale-directed shell and are rendered as plaintext or safely sanitized rich text.
- Direction-sensitive spacing, chevrons, progress, carousels, drawers, popovers, tables, charts, keyboard arrows, and motion origins use logical behavior.
- Dialog/sheet focus traps, escape behavior, initial focus, return focus, field labels, errors, live regions, and reduced motion require keyboard and screen-reader evidence.
- Both high-density desktop tables and mobile card/list transformations require 200% zoom and reflow review.

## Compatibility proof set

Implementation acceptance requires side-by-side Arabic and English examples for:

1. public Shop/Services search and marketplace cards;
2. dashboard shell/navigation and responsive sidebar;
3. inbox/conversation list, composer, attachment state, and mobile drawer;
4. External Deal/Engagement Workspace timeline, proposals, summaries, participant-reported states, evidence, and safety actions, using reusable Order Hub presentation without receipt/shipment truth;
5. admin table/filter/bulk-action/PII-reveal dialog;
6. settings forms, OTP flow, destructive confirmation, loading/empty/error/blocked/success states.

Generated tokens may be promoted into the JNBK semantic system only after those
proofs. The approved input cannot authorize copying a page template, preserving
insecure backend wiring, or replacing mature presentation without a concrete
accessibility, consistency, performance, or product reason.
