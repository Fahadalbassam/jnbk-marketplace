# Service vNext R2 Publication Review — 2026-08-17

## Scope

Source-only publication of the reviewed VNX1-E3 semantic authorities into immutable **published** runtime successors under the existing **exact-four** Services release contract. No deploy, DB mutation, provider-profile migration, or provider-language runtime framework.

## Starting repository state

| Field | Value |
|---|---|
| Branch | `v2/main` |
| Starting HEAD | `48d373365118df8e16b7da1a449f8ce05e45a5a0` |
| Base commit subject | VNX1-E3: resolve skill applicability, taxonomy Arabic corrections, Gig payments removal, provider languages, and Brief help text |

## E3 source SHA verification (pre-write)

| Artifact | SHA-256 | Status |
|---|---|---|
| `service-taxonomy-vnext-structure-candidate-2026-08-17` | `2023fb9f17e3e0b29ca54c7beb389a7e513d88c7b44131692f43f6e62cd71f45` | VERIFIED |
| `service-gig-schema-vnext-candidate-2026-08-17` | `a10242a5bfea5278444eb17bca50e47e86c55a5a5a247b565851a49c27667ca0` | VERIFIED |
| `service-brief-schema-vnext-candidate-2026-08-17` | `f119923f44b4a0577b61c2e89edf55a48f63f2857ecd633a6626f85ff510fcd3` | VERIFIED |
| `service-vocabularies-vnext-semantic-candidate-2026-08-17` | `685213a2572b48a75483ccb3ebbfab90de65b9d0aee50b9f330d940cf8f91422` | VERIFIED |
| `service-provider-languages-vnext-candidate-2026-08-17` | `1a90361f6a1b241f84f39a808c6d4c611f911f47fa19ef0837b21fb472d6c66d` | VERIFIED |
| `service-release-bundle-vnext-review-candidate-2026-08-17` | `0279b45267ed9df1d689cb233c9c35a7abb33781a3c47cb67008f0efcddfbba1` | VERIFIED |
| `service-launch-availability-vnext-candidate-2026-08-10` | (unchanged VNX1-D authority) | VERIFIED 35 ENABLED / 101 COMING_SOON |

## Published successors

| Component | ID | SHA-256 |
|---|---|---|
| Taxonomy | `service-taxonomy-published-vnext-2026-08-17` | `f6941f4ebebcb75cf7199e16562a3238fa16b6df76b332d6f7732204be9d560b` |
| Gig schema | `service-gig-schema-published-vnext-2026-08-17` | `9992f902b6c9bd11904c36f7650d950164aa6aee4b6b69f056e3a7799bdb401e` |
| Brief schema | `service-brief-schema-published-vnext-2026-08-17` | `36e39f9b23d8f4f270ec6c97350b898e632eb571ea200655ec8a775c9e6a4b4f` |
| Availability | `service-launch-availability-published-vnext-2026-08-17` | `5627838e5e263a5c79826f7a56f971685026dc4886cd29da66805fbe7cb3c9b6` |
| Exact-four bundle | `service-release-bundle-published-vnext-2026-08-17` | `23c37db5f9950f59f60c8087f27c536d23861b1109a98568464bded93fdfb6f3` |

## Taxonomy materialization

- **Method:** deterministic generator `scripts/taxonomy/generate-r2-published-runtime-release.mjs`
- **Categories:** E3 structure candidate (`2023fb9f…`)
- **Skills:** E3 B2B vocabulary `skills` registry (`685213a…`) mapped into runtime `ServiceSkill` contract
- **Counts:** 198 categories, 136 selectable leaves, 278 skills, 0 empty applicability
- **Preserved:** SFX merge, color-grading retirement, LinkedIn Arabic collision fix, aliases, EN/AR labels

## Manifest publication

Published pointers advanced; review pointers preserved:

| Manifest | `currentPublished*` | `currentReview*` |
|---|---|---|
| Taxonomy | `service-taxonomy-published-vnext-2026-08-17` | `service-taxonomy-legacy-core-candidate-2026-07-30` |
| Gig | `service-gig-schema-published-vnext-2026-08-17` | `service-gig-schema-legacy-candidate-2026-08-01` |
| Brief | `service-brief-schema-published-vnext-2026-08-17` | `service-brief-schema-arabic-editorial-candidate-2026-08-05` |
| Availability | `service-launch-availability-published-vnext-2026-08-17` | `service-launch-availability-review-candidate-2026-08-05-3` |
| Bundle | `service-release-bundle-published-vnext-2026-08-17` | `service-release-bundle-review-candidate-2026-08-06` |

Historical candidate entries retained additively. Frozen VNX1-C/D authority `pointerGuard` bytes unchanged.

## Provider languages

No supplemental published manifest/registry pattern exists for finite provider-language runtime authority. **Deferred to UX1B.**

## Security / release review

| Check | Result |
|---|---|
| BLOCKER | 0 |
| HIGH | 0 |
| MEDIUM | 0 |
| CANDIDATE_FALLBACK_IN_PRODUCTION | NO |
| PUBLISHED_BUNDLE_EXACT_FOUR | YES |
| PUBLISHED_TAXONOMY_STRUCTURE_ONLY | NO |
| PUBLISHED_SKILL_EMPTY_APPLICABILITY | 0 |
| PAYMENTS_FIELD_REINTRODUCED | NO |
| AVAILABILITY_CHANGED | NO |
| DATABASE_MUTATED | NO |
| DEPLOYED | NO |

## Tests

- Focused: `tests/unit/taxonomy/service-release-r2-publication.test.ts` (11 tests)
- Full unit gate: `npm run test:unit` (2828 tests); default Vitest worker pool may flake on subprocess-heavy Windows runs — isolated rerun with `npx vitest run --maxWorkers=4` passed cleanly
- `npm run typecheck`, `npm run lint`, `npm run check:db-contract`, `npm run build`, `npm run check:markdown`, `npm run check:secrets`, `npm run check:env-examples`, `git diff --check` — pass

## Next safe action

Rerun **UX1B1** provider-candidate onboarding against the new published Services authority.
