---
title: "shadcn Component Policy"
status: "H1 EXECUTED — CENTRAL CATALOG INSTALLED (UNCOMMITTED)"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-26"
---

# shadcn component policy

## Supersession notice

**Effective H0 (2026-07-26):** The G4-era rule *“do not install every shadcn
component”* is **superseded** for **central availability**. Historical context
remains in [shadcn governance](shadcn-governance.md) and
[shadcn preset candidates](shadcn-preset-candidates.md), marked explicitly there.

This document is the canonical policy for component installation and feature
admission.

## Central availability (registry)

| Rule | Policy |
|---|---|
| What may be installed centrally | Every **compatible official** component from the **pinned authoritative registry** (`components.json` / shadcn CLI default for the locked preset) |
| What is forbidden | Community registries, forked copies, or invented substitutes merely to “complete the list” |
| H0 action | **Install nothing** — policy documentation only |
| H1 action | **Executed** — `npx shadcn@4.14.1 add --all -y` without `--overwrite`; see [component inventory](shadcn-component-inventory.md) |
| Overwrite | Existing owned/generated primitives must **not** be blindly overwritten by bulk CLI updates |

### Authoritative registry

- Preset: `bkXUzkZ6W` (Base UI, RTL, pointer).
- CLI: `shadcn@^4` as pinned in `package.json`.
- `components.json` `registries` must reference only official shadcn sources.

### Conversational / notification components

Components such as Attachment, Bubble, Marker, Message, Message Scroller, and
Toast are centrally approved **only when** the pinned official registry actually
provides them at install time. Do not vendor unofficial chat UI under shadcn
names.

### Notification system

Exactly **one** notification/toast system may be mounted application-wide.
Current foundation uses **Sonner** (`components/ui/sonner.tsx`). The Base UI
**Toast** primitive (`components/ui/toast.tsx`) is centrally available from H1
but is **deprecated for mounting** — do not mount alongside Sonner.

## Feature admission (selective use)

Central availability does **not** mean every page imports every primitive.

| Layer | Rule |
|---|---|
| `components/ui/*` | May exist centrally after reviewed install |
| `components/jnbk/*` | Required semantic wrapper when product state, a11y, or RTL repetition exists |
| `features/*` | Import JNBK components; primitives only inside JNBK or reviewed low-level composition |
| Home (H1–H6) | Import only primitives with a **concrete purpose** per pass |

### Admission checklist (per feature slice)

1. Concrete use in an approved pass (H1–H6 or vertical slice).
2. Base UI/shadcn API and generated source reviewed.
3. Arabic/English, RTL/LTR, keyboard, focus, screen-reader, reduced-motion, zoom,
   responsive, bundle, and security implications recorded.
4. JNBK semantic wrapper defined when needed.
5. Tests and rollback point before dependent routes ship.

## Base UI composition invariant (H3-NAV)

1. Read installed source under `components/ui/`.
2. Use official shadcn hierarchy and API from documentation.
3. Compose Next.js `Link` with Base UI `render` — never Radix `asChild`.
4. Do not recreate official primitives with raw elements or custom Tailwind.
5. Do not edit generated `components/ui/*` ad hoc.
6. JNBK wrappers map route data and translations only.

Public desktop navigation: `NavigationMenu` → `NavigationMenuList` →
`NavigationMenuItem` → `NavigationMenuLink` with `navigationMenuTriggerStyle()`.
Future grouped routes: `NavigationMenuTrigger` + `NavigationMenuContent` only
when registry data enables a group.

## Recipes (not registry primitives)

These are **documented compositions**, not single `shadcn add` primitives:

| Recipe | Documentation home | Notes |
|---|---|---|
| Data Table | [component inventory](shadcn-component-inventory.md#recipes-not-registry-primitives); future `docs/05-web/data-table-recipe.md` | `OFFICIAL_COMPONENT_UNAVAILABLE` in `base-mira`; compose from `table`, pagination, etc. |
| Date Picker | [component inventory](shadcn-component-inventory.md#recipes-not-registry-primitives); future `docs/05-web/date-picker-recipe.md` | `OFFICIAL_COMPONENT_UNAVAILABLE` in `base-mira`; compose from `calendar` + `popover` |

Recipes require the same admission checklist as features.

## Generated-source overwrite rules

| Action | Allowed |
|---|---|
| Hand-edited primitive fix with recorded diff | Yes, with review |
| `shadcn add` for a new official component | Yes, when checklist passes |
| `shadcn add --overwrite` on all files | **No** without file-by-file diff and regression proof |
| Blind CLI refresh after preset upgrade | **No** |

Generated files are owned source after admission. Updates are reviewed like
hand-written code.

## Home primitive budget (planned)

H1–H6 admit primitives incrementally. Illustrative Home needs (not an install
order):

| Primitive | Home purpose |
|---|---|
| `button` | CTAs, search submit |
| `input` | Search field |
| `navigation-menu` or `sheet` | Primary nav / mobile nav |
| `dropdown-menu` | Categories, Trust & Safety groups, account (not binary locale/theme) |
| `select` or `tabs` | Search scope (Shop / Services) |
| `card` | Opaque discovery cards (via JnbkResultCard) |
| `skeleton` | Loading states |
| `separator` | Section dividers |
| `sonner` | Global toast (single mount) |

Exact install list is per-pass owner scope.

## Related documents

- [shadcn governance](shadcn-governance.md) — layers, import policy, change process
- [design system](design-system.md) — semantic catalog and state vocabulary
- [Home overview](../03-features/home/overview.md) — component hierarchy

## Gate

H1 central catalog install is complete (uncommitted). Inventory:
[shadcn component inventory](shadcn-component-inventory.md). Feature admission and
global provider mounting remain gated per pass.
