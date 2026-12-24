---
title: "JNBK Taxonomy vNext Ontology Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Taxonomy / Search / Trust and Safety / Mobile"
last_reviewed: "2026-08-02"
---

# JNBK taxonomy vNext ontology

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

The current Shop and Services candidates remain unchanged and authoritative for
candidate review. Files under `data/taxonomy/proposals/` are research inputs
only. They are not valid inputs to `lib/taxonomy/**`, browse, Gig validation,
APIs, publication tooling, or JNBKmobile.

## Problem statement

Current Services candidate data calls 700 heterogeneous records “skills” even
though they include topics, tools, platforms, frameworks, programming languages,
and a runtime. Current Shop data correctly begins to separate category, aspect,
brand, and model, but compatibility and sellable-unit semantics need stronger
contracts. vNext must keep browse identity small and stable while allowing deep,
category-appropriate discovery and provider/listing evidence.

## Ontology layers

| Layer | Purpose | Examples | Not a substitute for |
|---|---|---|---|
| Category tree | Stable browse/navigation intent: root, group, selectable leaf | Mobile app development, Video editing, Smartphones | Skill, brand, model, tool, condition |
| Skills | Knowledge or capability a provider can apply | Swift, Arabic copywriting, Excel modeling | Software installation or credential |
| Tools/software | Named software used to perform work | Xcode, Figma, Excel, DaVinci Resolve | Category or skill proficiency |
| Platforms | Target or ecosystem | iOS, Android, Web, Salla, Shopify, AWS | Programming language |
| Programming languages | Code languages | Swift, Kotlin, TypeScript, Python | Natural language |
| Natural languages | Human language and locale proficiency | Arabic, English, Urdu | Translation direction or programming language |
| Specializations | Cross-cutting practice focus | Mobile, frontend, DevOps, color grading, bookkeeping | Browse root |
| Industries | Client/problem context | Retail, healthcare, construction, education | Regulated authorization |
| Deliverables | Concrete output | MVP, brand guide, edited video, financial model | Verified completion |
| Delivery mode | How/where the service occurs | Remote, on-site, hybrid, digital delivery, live session, recurring | Compliance approval |
| Engagement model | Commercial/collaboration form | Package, fixed, fixed-unit, hourly, milestone, consultation, retainer, subscription | JNBK payment truth |
| Provider evidence | Typed proof required or displayed | Portfolio, certification, professional license, facility license | Broad verification badge |
| Compliance classification | Category × mode × provider/entity/location gate | Deferred health advice, licensed engineering | Legal advice or runtime eligibility by itself |

Skills answer “what can the provider do?” Tools answer “what do they use?”
Platforms answer “where does it run?” Deliverables answer “what will be handed
over?” These layers may relate, but they retain independent stable IDs.

## Stable identity and labels

- IDs are immutable ASCII kebab-case and never derived from localized labels.
- Public routes use `{domain, categoryKey}`; label changes do not change identity.
- EN and AR labels are versioned content. Newly researched Arabic labels remain
  `nativeReviewRequired` until a native taxonomy review approves them.
- The facet proposals deliberately expose 279 Services and 114 Shop option
  labels whose Arabic value is still an English research fallback. Their
  machine-readable localization gates are `BLOCKED_FOR_PUBLICATION_AND_MOBILE`;
  label presence is not translation approval, and no release generator may
  pass while an unapproved fallback remains.
- Aliases support search and migration, never authorization.
- Removed concepts remain in the migration registry with `DEPRECATE`, reason,
  replacements, and retention window; keys are not silently reused.
- A taxonomy release is immutable. Corrections create a new release and explicit
  aliases/mappings.

## Category-tree rules

1. A tree has `root -> group -> selectable leaf`. A root/group is not directly
   selectable unless a future release explicitly and consistently permits it.
2. Every node has one parent except roots; parents exist in the same artifact;
   cycles and duplicate keys are invalid.
3. A leaf expresses durable user intent broad enough to support multiple
   providers/listings and stable enough for routes, moderation, analytics, and
   migration.
4. Do not create a category for a software tool, brand, model, language, color,
   size, condition, delivery mode, engagement model, or evidence type.
5. Cross-links and search synonyms do not create multiple parents.
6. Regulated leaves carry a gate reference; ancestor visibility never grants
   child launchability.
7. Category-specific form/facet applicability references immutable IDs and a
   policy/schema release.

## Services vNext direction

The proposal retains stable keys where practical, introduces group structure,
and expands toward remote digital work before on-site or regulated work. All ten
current roots and 68 current leaves receive an explicit mapping action:
`KEEP`, `RENAME`, `MOVE`, `SPLIT`, `MERGE`, or `DEPRECATE`.

Recommended root direction:

- retain and refine Graphics & Design, Digital Marketing, Writing & Translation,
  Video & Animation, Music & Audio, Programming & Tech, Data & AI, Business &
  Consulting, and Education & Coaching;
- separate Photography, Finance & Accounting, Architecture & Engineering,
  Admin & Customer Support, and Local/Events/Personal Services where stable
  browse intent and regulation justify it; and
- split/deprecate the broad Lifestyle root only through aliases and complete
  current-to-vNext mapping.

Key normalization examples:

| Current concept | Proposed action | Ontology result |
|---|---|---|
| `programming-tech.mobile-apps` | `RENAME`/`MOVE` with stable alias | Mobile app development leaf; platform/language/framework/tool become facets |
| `programming-tech.wordpress` | `MERGE` | CMS development leaf; WordPress becomes platform/tool value |
| `video-animation.short-form-reels` | `MERGE` | Video editing leaf; format, platform and aspect ratio become facets |
| `data.dashboards` | `MERGE` | BI/data visualization intent; dashboard becomes deliverable |
| `business.virtual-assistant` | `MOVE` | Admin & Customer Support |
| `business.accounting-bookkeeping` | `MOVE` | Finance & Accounting plus evidence/compliance gate |
| `lifestyle.fitness-nutrition` | `SPLIT` | Non-clinical fitness and separately gated nutrition/health branches |
| `tutoring-education.academic-help` | `RENAME` | Academic skills/research methods with ghostwriting prohibited |

The proposal JSON is the complete machine-readable mapping authority for this
research pack; this summary does not replace it.

The current 700-record mixed Services vocabulary is also accounted for
machine-readably. The skills proposal records a digest and partitions every
source ID exactly once: 91 normalized-label matches require target review, and
609 records enter a preservation-first semantic curation queue. No queued
record may be dropped; each must later receive an explicit `MAP`, `ALIAS`,
`MERGE`, or `DEPRECATE` decision before a release candidate exists.

## Services facets

Facet definitions are reusable, typed vocabularies. Applicability profiles bind
facets to category leaves and set requirement, cardinality, option source,
visibility, and validation notes. Deep profiles cover:

- mobile: platform, programming language, framework/SDK, tool, deliverable,
  feature, maturity, and store-submission scope;
- web: product/site type, layer, language, framework, CMS/commerce platform,
  cloud, integration, accessibility, localization, and performance;
- AI/data: task, data type/sensitivity, model/provider, framework, deployment,
  evaluation, deliverable, and human-review level;
- video: format, duration, aspect ratio, platform, footage volume, resolution,
  captions/languages, color/audio/VFX, and source-file delivery;
- design: design type, brand maturity, style, dimensions, output medium/formats,
  source files, accessibility, and rights;
- marketing: objective, channel/platform, stage, geography/language, assets,
  analytics, client-reported media budget, and regulated-ad vertical;
- writing/translation: content type, source/target natural language and locale,
  domain, word count, tone, SEO, certification/notarization, and AI disclosure;
- Excel/productivity: outcome, platform, Power Query/DAX/VBA/Office Scripts,
  data scale, sources, confidentiality, and deliverables;
- consulting: discipline, industry, decision scope, deliverable, seniority,
  engagement model, evidence, and regulatory flag;
- education/coaching: subject, learner level/age, curriculum/exam, language,
  group size, accessibility, integrity class, and child-safety gate; and
- event/food/local: activity, location radius, venue, date/headcount, permits,
  insurance, staff credentials, allergens, equipment, safety and cancellation.

## Shop vNext direction

The current 134-node candidate remains unchanged. The proposal retains all
current keys and explicitly maps every node. It expands review coverage for
beauty/personal care, baby/children, automotive parts/accessories, tools/home
improvement, musical instruments, office/business equipment, collectibles,
toys/hobbies, pet supplies, and food/grocery. Digital products remain deferred
behind a separate product and policy decision.

Category and facet distinctions:

| Concept | Model |
|---|---|
| Category | Stable browse tree node |
| Brand | Catalog reference with governed “other/proposal” path |
| Model | Brand/domain-scoped catalog reference |
| Condition | Versioned listing/sellable-unit aspect |
| Product type | Category-specific aspect when it does not justify durable navigation |
| Compatibility | Structured relation to product family/model/version plus reviewed exception |
| Variant | Listing-relative combination of option values |
| Inventory | Quantity/hold/commit ledger for a sellable SKU |
| Fulfillment | Sellable-unit/package class and approved method; not taxonomy identity |

Moving the existing `tools-diy`, `office-supplies`, or `printers-office` groups
in a future taxonomy can retain their stable keys while changing parent and
recording a `MOVE`. Descendant routes continue to use stable keys. Publication
must test breadcrumbs, aliases, search, analytics and mobile navigation.

## Proposal artifact contracts

Every proposal JSON has top-level:

```json
{
  "status": "proposal",
  "runtimeActive": false,
  "published": false,
  "mobileActive": false
}
```

The proposal set is:

- `services-taxonomy-vnext.proposal.json`: tree, complete mappings, regulated
  classifications and official source register;
- `services-skills-vnext.proposal.json`: separated vocabulary registries;
- `services-facets-vnext.proposal.json`: typed definitions and deep profiles;
- `shop-taxonomy-vnext.proposal.json`: expanded tree and complete mappings; and
- `shop-facets-vnext.proposal.json`: category/facet rules, sellable-unit model,
  definitions and profiles.

Deterministic ordering is lexical by stable ID/key after top-level metadata.
References point only to IDs in the same proposal pack or documented current
candidate; no runtime module imports the directory.

## Mobile feasibility

Mobile navigation remains root → group → leaf and uses stable identity, not
labels. Facets load separately after leaf selection. Initial mobile payloads
need version, domain, roots, child index, labels, selectable status, gate-safe
visibility and alias handling; they do not need the entire skill/tool registry.
Offline data may render previously approved public taxonomy but cannot publish,
authorize a regulated category, or submit stale eligibility decisions.

The current mobile fixture is not regenerated in this milestone.

## Ontology acceptance gates

- unique stable IDs and unique EN/AR labels within each semantic layer;
- explicit relationships and layer-qualified display for intentional cross-layer
  homonyms;
- valid parents, no cycles, and selectable leaves only;
- no tool/brand/model/language/condition disguised as a category;
- complete current-node mappings with no silent loss;
- no duplicate skill/tool/platform/language/facet IDs;
- category/facet/evidence/compliance references resolve;
- official-source citations for every regulated classification;
- native Arabic review and RTL/browse proof;
- mobile payload/route feasibility;
- immutable release, alias, rollback and historical-reference behavior; and
- owner, product, legal/compliance, security, operations and mobile approval.

Passing proposal validation is not publication approval.
