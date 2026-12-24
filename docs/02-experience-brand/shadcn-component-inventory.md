---
title: "shadcn Component Inventory"
status: "H1 EXECUTED — OWNER REVIEW (UNCOMMITTED)"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-26"
---

# shadcn component inventory

## Audit metadata

| Field | Value |
|---|---|
| Pass | H1 — central catalog availability |
| Branch | `v2/main` |
| Starting HEAD | `efacc79187b5ef1bb9bc3cf379ea620b6eb92494` (post-H0) |
| CLI version | `4.14.1` (`npx shadcn@4.14.1`) |
| Component base | Base UI (`@base-ui/react`) |
| Preset / style | `bkXUzkZ6W` / `base-mira` |
| Registry source | Official shadcn default (`https://ui.shadcn.com/r/styles/base-mira/`) |
| Install command | `npx shadcn@4.14.1 add --all -y` (no `--overwrite`) |
| Dry-run command | `npx shadcn@4.14.1 add --all --dry-run -y` |
| Page imports | **None** — no `app/**` changes |
| Global providers mounted | **None** — no TooltipProvider, Toaster, SidebarProvider, etc. |
| Visual change | **None** — Home remains `FoundationPlaceholder` |

## Official registry items offered (`add --all`)

The authoritative registry offered **61 install targets** (60 UI primitives + `hooks/use-mobile.ts`):

`accordion`, `alert`, `alert-dialog`, `aspect-ratio`, `attachment`, `avatar`,
`badge`, `breadcrumb`, `bubble`, `button`, `button-group`, `calendar`, `card`,
`carousel`, `chart`, `checkbox`, `collapsible`, `combobox`, `command`,
`context-menu`, `dialog`, `direction`, `drawer`, `dropdown-menu`, `empty`,
`field`, `form`, `hover-card`, `input`, `input-group`, `input-otp`, `item`,
`kbd`, `label`, `marker`, `menubar`, `message`, `message-scroller`,
`native-select`, `navigation-menu`, `pagination`, `popover`, `progress`,
`radio-group`, `resizable`, `scroll-area`, `select`, `separator`, `sheet`,
`sidebar`, `skeleton`, `slider`, `spinner`, `switch`, `table`, `tabs`,
`textarea`, `toast`, `toggle`, `toggle-group`, `tooltip`

`sonner` is available separately via `npx shadcn@4.14.1 add sonner` (pre-existing;
dry-run: skip identical).

## Pre-existing components (preserved — 27 UI files)

Installed in G4.1; **skipped as identical** during H1 (`--overwrite` not used):

| File | Registry name |
|---|---|
| `components/ui/alert-dialog.tsx` | alert-dialog |
| `components/ui/avatar.tsx` | avatar |
| `components/ui/badge.tsx` | badge |
| `components/ui/button.tsx` | button |
| `components/ui/card.tsx` | card |
| `components/ui/checkbox.tsx` | checkbox |
| `components/ui/command.tsx` | command |
| `components/ui/dialog.tsx` | dialog |
| `components/ui/dropdown-menu.tsx` | dropdown-menu |
| `components/ui/form.tsx` | form (G4.1 manual; registry item empty for `base-mira`) |
| `components/ui/input-group.tsx` | input-group |
| `components/ui/input.tsx` | input |
| `components/ui/label.tsx` | label |
| `components/ui/pagination.tsx` | pagination |
| `components/ui/popover.tsx` | popover |
| `components/ui/radio-group.tsx` | radio-group |
| `components/ui/scroll-area.tsx` | scroll-area |
| `components/ui/select.tsx` | select |
| `components/ui/separator.tsx` | separator |
| `components/ui/sheet.tsx` | sheet |
| `components/ui/skeleton.tsx` | skeleton |
| `components/ui/sonner.tsx` | sonner |
| `components/ui/switch.tsx` | switch |
| `components/ui/table.tsx` | table |
| `components/ui/tabs.tsx` | tabs |
| `components/ui/textarea.tsx` | textarea |
| `components/ui/tooltip.tsx` | tooltip |

## Newly added components (36 files)

| File | Registry name |
|---|---|
| `components/ui/accordion.tsx` | accordion |
| `components/ui/alert.tsx` | alert |
| `components/ui/aspect-ratio.tsx` | aspect-ratio |
| `components/ui/attachment.tsx` | attachment |
| `components/ui/breadcrumb.tsx` | breadcrumb |
| `components/ui/bubble.tsx` | bubble |
| `components/ui/button-group.tsx` | button-group |
| `components/ui/calendar.tsx` | calendar |
| `components/ui/carousel.tsx` | carousel |
| `components/ui/chart.tsx` | chart |
| `components/ui/collapsible.tsx` | collapsible |
| `components/ui/combobox.tsx` | combobox |
| `components/ui/context-menu.tsx` | context-menu |
| `components/ui/direction.tsx` | direction |
| `components/ui/drawer.tsx` | drawer |
| `components/ui/empty.tsx` | empty |
| `components/ui/field.tsx` | field |
| `components/ui/hover-card.tsx` | hover-card |
| `components/ui/input-otp.tsx` | input-otp |
| `components/ui/item.tsx` | item |
| `components/ui/kbd.tsx` | kbd |
| `components/ui/marker.tsx` | marker |
| `components/ui/menubar.tsx` | menubar |
| `components/ui/message.tsx` | message |
| `components/ui/message-scroller.tsx` | message-scroller |
| `components/ui/native-select.tsx` | native-select |
| `components/ui/navigation-menu.tsx` | navigation-menu |
| `components/ui/progress.tsx` | progress |
| `components/ui/resizable.tsx` | resizable |
| `components/ui/sidebar.tsx` | sidebar |
| `components/ui/slider.tsx` | slider |
| `components/ui/spinner.tsx` | spinner |
| `components/ui/toast.tsx` | toast |
| `components/ui/toggle-group.tsx` | toggle-group |
| `components/ui/toggle.tsx` | toggle |
| `hooks/use-mobile.ts` | sidebar dependency hook |

## OFFICIAL_COMPONENT_UNAVAILABLE

Not present in the authoritative `base-mira` registry at CLI `4.14.1`. **No
substitute was created.**

| Owner catalog name | Registry slug tested | Status |
|---|---|---|
| Data Table | `data-table` | `OFFICIAL_COMPONENT_UNAVAILABLE` |
| Date Picker | `date-picker` | `OFFICIAL_COMPONENT_UNAVAILABLE` |
| Typography | `typography` | `OFFICIAL_COMPONENT_UNAVAILABLE` |

## Recipes (not registry primitives)

| Recipe | Primitives available | Documentation |
|---|---|---|
| Data Table | `table`, `pagination`, `dropdown-menu`, `checkbox`, `button` | Recorded here; future `docs/05-web/data-table-recipe.md` |
| Date Picker | `calendar`, `popover`, `button`, `field` | Recorded here; future `docs/05-web/date-picker-recipe.md` |

## Notification systems

| Component | Central availability | Mount status | Notes |
|---|---|---|---|
| Sonner (`components/ui/sonner.tsx`) | Yes (pre-existing) | **Not mounted** in H1 | Single approved future mount |
| Toast (`components/ui/toast.tsx`) | Yes (added H1) | **Must not mount** | Deprecated relative to Sonner; Base UI toast primitive available for reference only |

Exactly one notification system may be mounted application-wide. H1 adds Toast
source centrally but does **not** mount it. Sonner remains the designated mount.

## Dependencies added (H1)

| Package | Version (lockfile) | Introduced by |
|---|---|---|
| `@shadcn/react` | `^0.2.1` | chart, conversational primitives |
| `date-fns` | `^4.4.0` | calendar |
| `embla-carousel-react` | `^8.6.0` | carousel |
| `input-otp` | `^1.4.2` | input-otp |
| `react-day-picker` | `^10.0.1` | calendar |
| `react-resizable-panels` | `^4.12.2` | resizable |
| `recharts` | `^3.8.0` | chart |

Existing packages (`@base-ui/react`, `cmdk`, `sonner`, `next-themes`, etc.) were
not removed or manually upgraded.

## Files overwritten

**None.** H1 used `add --all` without `--overwrite`. Twenty-five registry items
were skipped as identical to owned files.

## Rollback manifest

To revert H1 before commit:

1. Delete the 35 new `components/ui/*.tsx` files listed in **Newly added** (excluding pre-existing).
2. Delete `hooks/use-mobile.ts`.
3. Restore `package.json` and `package-lock.json` from `efacc791`.
4. Run `npm ci`.

H0 documentation commit `efacc791` is independent and already pushed.

## Related documents

- [shadcn component policy](shadcn-component-policy.md)
- [shadcn governance](shadcn-governance.md)
- H1 agent run

## Gate

H1 catalog install is complete pending owner review. **Do not commit** until owner
authorizes. Feature admission and global provider mounting remain future passes.
