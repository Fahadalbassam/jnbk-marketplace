---
title: "VNX1-B2A.3 remaining topic/capability domain partition and curation-wave plan"
run_id: "2026-08-08_1109"
timezone: "Asia/Riyadh"
mode: "AUDIT_AND_PLAN_ONLY"
runtime_active: false
owner_approved: false
---

# VNX1-B2A.3 remaining topic/capability domain partition plan

## Verdict

VNX1_B2A_3_DOMAIN_PARTITION_PLAN_READY

The exact remaining source authority is 478 topic/capability rows with source-ID digest
4f1f7a2d3beef9f3b223e40a789da2c776506f79eea221fc9fbc0157cfb0e95a.
They are partitioned once each into four semantic waves of 126, 98, 130, and
124 rows. The recommended first implementation unit is B2A3-W1, Creative
Design, UI/UX, Video, Animation and Audio. It is coherent, has 126 rows, has the
strongest current target reuse, and contains zero B1.1 SPLIT-review blockers.

This document and its companion matrix are planning evidence only. No taxonomy
candidate, runtime, validator, test, release pointer, mobile export, package,
environment, database, or provider state was changed.

## 1. Pre-flight

The mandated pre-flight passed before repository/domain inspection.

| Check | Result |
|---|---|
| git fetch origin | exit 0 |
| Branch | v2/main |
| Starting HEAD | d1f95f4676ced39b19d5da07d2da6acef03266f0 |
| origin/v2/main | d1f95f4676ced39b19d5da07d2da6acef03266f0 |
| Ahead/behind | 0/0 |
| Staged paths | none |
| Unstaged tracked paths | none |
| Untracked paths | none |
| git diff --check | clean |
| git diff --cached --check | clean |

The repository was clean at the audit boundary. The only changes introduced by
this run are the two permitted docs/agent-runs planning artifacts.

## 2. Frozen authority and source derivation

### 2.1 Pinned inputs

| Authority | Path | SHA-256 / identity |
|---|---|---|
| Legacy 700-source release | data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json | eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14 |
| Legacy 700-ID digest | Same release, skills[].id | bfbd8cc893ff13a4dc095bb04c13abea9f2592376167448bcd24071f96d20605 |
| Authoritative B2A candidate.2 migration | data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json | 5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a |
| B1.1 structure/applicability authority | data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json | f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6 |
| Base twelve-layer vocabulary | data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json | ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61 |
| Frozen technical candidate.1 | data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json | 4580301b9f40040570bb19b1b2e70e8f464adf3ea02d21b1090c7facb50bdd6f |
| Frozen technical candidate.2 | data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json | 55a4213687ad336c9145cee5dd51c1c3240f732db0fd74e0891db66158359c39 |
| Frozen technical candidate.3 | data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json | d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311 |
| Frozen explicit decision registry | data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json | c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f |
| Frozen ADD disposition map | data/taxonomy/services/curation/b2a2-wave1-candidate1-add-disposition-map-2026-08-07.json | 7b89d2685afad7dd1d2bdaf7cc04e56e09adbe0edd7857753755ecdae5cb1283 |
| Frozen technical seal | data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json | 9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3 |

All frozen hashes match repository bytes. No candidate.4 exists or was created.

### 2.2 Executable set derivation

The authoritative migration has exactly 700 unique mappings. Candidate.3 has an
exact, unique 222-ID technical scope whose digest is
27b771a2ae5998fa5ab313d4a24578d28631e6d90ca1c3613c4217c8e3ccbf1b.
That scope is exactly every source whose legacy sourceType is tool, platform,
framework, language, or runtime:

| Frozen source type | Count |
|---|---:|
| tool | 133 |
| platform | 41 |
| framework | 28 |
| language | 19 |
| runtime | 1 |
| Total | 222 |

The remaining authority is candidate.2 mappings minus candidate.3 scope.
Independently, it is exactly every candidate.2 row whose sourceType is topic.

| Set | Count | Stable source-ID digest |
|---|---:|---|
| Total migration inventory | 700 | bfbd8cc893ff13a4dc095bb04c13abea9f2592376167448bcd24071f96d20605 |
| Frozen technical scope | 222 | 27b771a2ae5998fa5ab313d4a24578d28631e6d90ca1c3613c4217c8e3ccbf1b |
| Remaining topic/capability scope | 478 | 4f1f7a2d3beef9f3b223e40a789da2c776506f79eea221fc9fbc0157cfb0e95a |

Digest canonicalization follows repository authority: require ASCII IDs, sort
ascending by Unicode code unit, join with U+000A LF and no trailing LF, encode
UTF-8, and emit lowercase SHA-256 hexadecimal.

The four deferred technical records remain in the excluded 222-source scope:

- skill_node-js
- skill_html
- skill_css
- skill_dax

B2A.3 may curate adjacent applied capabilities, but it must not create substitute
targets or policy that silently resolves these four records.

### 2.3 Exact remaining-row state

| Dimension | Count |
|---|---:|
| sourceType topic | 478 |
| Current MAP | 25 |
| Current REVIEW_REQUIRED | 453 |
| Current HIGH confidence | 25 |
| Current EDITORIAL_REVIEW_REQUIRED confidence | 453 |
| Empty target list | 451 |
| Single-target row | 25 |
| Two-target ambiguity | 2 |
| pending-native-review | 474 |
| collision-isolated | 4 |
| nativeReviewRequired=true | 478 |
| Rows with EN aliases | 23 |
| Rows with AR aliases | 0 |

The two multi-target rows are skill_bookkeeping and skill_color-grading. The
four Arabic collision rows are skill_linkedin-optimization,
skill_linkedin-profile, skill_sfx, and skill_sound-effects.

The companion matrix records all 478 rows with:

- sourceSkillId, sourceSlug, and sourceType;
- English and Arabic labels;
- English and Arabic aliases;
- legacy sourceCategoryKeys for audit context;
- exact B1.1 categoryApplicability;
- current B2A candidate action, target IDs, target registry, and confidence;
- Arabic review state, native-review gate, proposed Arabic label, and notes;
- legacy related slugs;
- one primary wave and its assignment basis.

B1.1 categoryApplicability is authoritative. Legacy sourceCategoryKeys is not a
substitute.

## 3. Partition method

The partition is semantic, not numerical. It preserves coherent reviewer
vocabulary, shared target-registry decisions, and bounded one-commit rollback
units. Each wave is within the preferred 80–140 range. The implementation order
also increases B1.1 SPLIT-review load gradually: 0, 8, 24, then 40.

Most rows follow their repository semantic root family. Cross-root or misleading
root cases receive one explicit primary placement while retaining every B1.1
applicability key:

| Source | Primary wave | Boundary reason |
|---|---|---|
| skill_data-storytelling | B2A3-W3 | Data communication capability; review beside dashboards and data visualization. |
| skill_data-entry | B2A3-W2 | Administrative capability; data is the work object, not an engineering identity. |
| skill_mobile-ui | B2A3-W1 | UI/UX design capability; mobile is context. |
| skill_pitch-deck | B2A3-W1 | Presentation-design output; business is use context. |
| skill_presentation | B2A3-W1 | Co-locate the presentation/design/output cluster despite business and education applicability. |
| skill_voice-over | B2A3-W1 | Audiovisual/audio production capability. |
| skill_copywriting | B2A3-W4 | Writing capability; marketing is applicability context. |
| skill_cv-writing | B2A3-W4 | Career-document writing capability. |
| skill_research | B2A3-W4 | General research/knowledge-work capability; specialized research remains in its domain. |
| skill_scriptwriting | B2A3-W4 | Writing capability; video is use context. |

## 4. Wave summary

| Wave | Domain | Count | Source digest | B1.1 SPLIT rows | Key risks | Dependencies |
|---|---|---:|---|---:|---|---|
| B2A3-W1 | Creative Design, UI/UX, Video, Animation and Audio | 126 | 34327a29e62983b2f7056372b7970eb8db7d11a0bdaeb17a99d8582faed7dd22 | 0 | Capability/deliverable clusters; color-grading dual target; SFX collision; language/platform context | Frozen technical references and natural-language relationship policy only |
| B2A3-W2 | Business, Administration, Finance, Marketing, Sales and Commerce | 98 | 91433ae32a200dd6f9190ad317f4edd08822b195972806eff5913c4fa454a25b | 8 | Bookkeeping and SEO layer policy; methodology/output distinctions; marketing analytics | HR/recruiting SPLIT review; W3 analytics and W4 content boundary |
| B2A3-W3 | Software, Web, Data, AI, IT, QA, Security and DevOps | 130 | 1d72658ee0a114de82aa9185d9279cc293036732aaa0f151a704b4f6644bc553 | 24 | Frozen technical collisions; standards/protocol weak fit; web/data/DevOps dual layers | Website/cloud SPLIT review; composed 273+149 target collision authority |
| B2A3-W4 | Writing, Language, Education, Coaching, Lifestyle and Local Services | 124 | 638869b70f87a873e3866572be833998708a0d553c8c00865073336f98a1585c | 40 | Natural-language identity; subjects/exams; regulated/local policy; LinkedIn Arabic collision | Lifestyle SPLIT review; language, evidence, location and safety policy |

Exact sourceSkillIds for all four waves are at $.waves[*].sourceSkillIds in the
companion matrix. Each row also repeats its primaryWaveId.

## 5. Wave details

### 5.1 B2A3-W1 — Creative Design, UI/UX, Video, Animation and Audio

Count: 126

Digest: 34327a29e62983b2f7056372b7970eb8db7d11a0bdaeb17a99d8582faed7dd22

Exact sourceSkillIds:

    skill_2d-animation
    skill_3d-animation
    skill_3d-logo
    skill_3d-modeling
    skill_3d-rendering
    skill_3d-rigging
    skill_ambience
    skill_animation-principles
    skill_arabic-subtitles
    skill_arabic-voice-over
    skill_audio-branding
    skill_audio-cleanup
    skill_audio-editing
    skill_audio-mixing
    skill_audio-sync
    skill_banner-design
    skill_beat-making
    skill_brand-guidelines
    skill_brand-identity
    skill_brand-mark
    skill_brand-style-guide
    skill_brand-templates
    skill_brochure-design
    skill_business-card
    skill_captions
    skill_character-design
    skill_character-rigging
    skill_childrens-book-illustration
    skill_cmyk-print
    skill_color-grading
    skill_color-palette
    skill_component-library
    skill_cutout-animation
    skill_design-system
    skill_design-tokens
    skill_dielines
    skill_digital-illustration
    skill_english-subtitles
    skill_english-voice-over
    skill_explainer-animation
    skill_explainer-video
    skill_flyer-design
    skill_foley
    skill_frame-by-frame-animation
    skill_game-audio
    skill_heuristic-evaluation
    skill_icon-design
    skill_illustration
    skill_infographic-slides
    skill_infographics
    skill_information-architecture
    skill_instagram-posts
    skill_instagram-stories
    skill_interaction-design
    skill_invoice-template
    skill_ivr-recording
    skill_jingle
    skill_label-design
    skill_letterhead
    skill_lighting
    skill_lip-sync
    skill_logo-concepts
    skill_logo-design
    skill_logo-redesign
    skill_logo-usage-rules
    skill_logotype
    skill_lottie-animation
    skill_mascot-logo
    skill_mastering
    skill_menu-design
    skill_minimalist-logo
    skill_mobile-ui
    skill_monogram-logo
    skill_motion-graphics
    skill_music-composition
    skill_music-production
    skill_noise-reduction
    skill_packaging-design
    skill_pitch-deck
    skill_podcast-editing
    skill_podcast-intro
    skill_podcast-outro
    skill_podcast-video
    skill_poster-design
    skill_prepress
    skill_presentation
    skill_presentation-design
    skill_print-ready-files
    skill_prototyping
    skill_reels-editing
    skill_roll-up-banner
    skill_sfx
    skill_short-form-video
    skill_show-notes
    skill_slide-master
    skill_social-media-design
    skill_sound-design
    skill_sound-effects
    skill_sound-logo
    skill_srt-files
    skill_stationery-design
    skill_storyboard
    skill_storyboard-animation
    skill_storyboarding-slides
    skill_subtitles
    skill_texturing
    skill_tiktok-editing
    skill_tiktok-thumbnails
    skill_typography
    skill_typography-system
    skill_ui-design
    skill_usability-testing
    skill_user-flows
    skill_user-research
    skill_ux-audit
    skill_ux-design
    skill_vector-art
    skill_vector-tracing
    skill_video-editing
    skill_video-transitions
    skill_voice-over
    skill_vtt-files
    skill_web-ui
    skill_wireframing
    skill_youtube-editing
    skill_youtube-thumbnails

Major B1.1 applicability incidences are graphics-design 68, video-animation 34,
music-audio 25, business 2, programming-tech 1, and tutoring-education 1.
There are no B1.1 SPLIT-review rows.

Likely semantic layers:

- Primary target mutation: skills, specializations, deliverables.
- Relationship/context only: naturalLanguages and platforms.
- Immutable reference only: the frozen toolsSoftware authority.

Current target state:

| State | Count |
|---|---:|
| MAP | 9 |
| REVIEW_REQUIRED | 117 |
| Empty targets | 116 |
| Single target | 9 |
| Multiple targets | 1 |

Existing exact reuse candidates:

| Source | Current candidate target |
|---|---|
| skill_design-system | deliverable.design-system |
| skill_digital-illustration | skill.digital-illustration |
| skill_information-architecture | skill.information-architecture |
| skill_motion-graphics | specialization.motion-graphics |
| skill_sound-design | skill.sound-design |
| skill_ui-design | skill.ui-design |
| skill_user-research | skill.user-research |
| skill_ux-design | skill.ux-design |
| skill_video-editing | skill.video-editing |
| skill_color-grading | skill.color-grading and specialization.color-grading; unresolved |

Likely additional reuse candidates, requiring explicit semantic review, include
skill.motion-design, skill.voice-performance, specialization.branding,
specialization.podcast-production, specialization.ui-ux,
specialization.video-post-production, deliverable.brand-guide,
deliverable.caption-file, deliverable.edited-video,
deliverable.illustration-set, deliverable.logo-package,
deliverable.mix-master, deliverable.motion-graphics-video,
deliverable.presentation-deck, deliverable.prototype,
deliverable.ux-research-report, and deliverable.voice-over-audio.

Target pressure:

- ADD: high, but 116 empty target lists do not imply 116 ADDs.
- MERGE/alias: high for SFX, format variants, logo/brand clusters,
  presentation assets, voice/subtitle variants, and platform-specific outputs.
- SPLIT/decomposition: moderate where one legacy topic mixes capability,
  specialization, deliverable, language, or platform context.
- DEFER: low-to-moderate and localized to explicit policy/native-review cases.

Mandatory semantic review:

1. skill_color-grading: capability, specialization, or intentional dual
   registration.
2. skill_sfx and skill_sound-effects: exact EN alias collision and identical AR
   label; no automatic merge before native review.
3. Presentation cluster: skill_presentation, skill_presentation-design,
   skill_pitch-deck, infographic slides, slide master, and presentation deck.
4. Design-system cluster: design system, component library, design tokens, and
   typography system as capability versus deliverable.
5. UI/UX cluster: mobile UI, web UI, interaction design, usability, research,
   flows, wireframes, prototypes, audits, and the specialization.ui-ux context.
6. Caption/subtitle cluster: generic subtitles, language-qualified subtitles,
   captioning, SRT, and VTT as capability, file/output, and language context.
7. Voice cluster: voice performance, generic and language-qualified voice-over,
   IVR, and the voice-over-audio deliverable.
8. Motion/video cluster: motion design, motion-graphics specialization,
   edited-video and motion-graphics-video deliverables.
9. Branding/logo cluster: brand capability/specialization versus brand-guide and
   logo-package outputs.
10. Platform-specific assets: Instagram, TikTok, YouTube, Reels, and social
    design should reference frozen platforms rather than duplicate them.

Arabic/native review:

- All 126 rows remain nativeReviewRequired.
- 124 are pending-native-review.
- skill_sfx and skill_sound-effects are collision-isolated.
- Language-qualified voice/subtitle labels require native review and explicit
  natural-language relationships; English labels are not approval evidence.

Why this boundary is coherent:

The wave uses one production vocabulary across design, brand, presentation,
UI/UX, animation, video, audio, podcast, subtitles, and voice. Tangible outputs
make evidence and reviewer decisions comparatively objective. Tool and platform
identities are already frozen references. Most importantly, there is no B1.1
category-SPLIT dependency, so a failed or rejected wave can be rolled back as
one bounded candidate without entangling later category decisions.

### 5.2 B2A3-W2 — Business, Administration, Finance, Marketing, Sales and Commerce

Count: 98

Digest: 91433ae32a200dd6f9190ad317f4edd08822b195972806eff5913c4fa454a25b

The exact 98 IDs are in the matrix wave B2A3-W2. Major B1.1 applicability
incidences are digital-marketing 50, business 48, admin-customer-support 9,
finance-accounting 8, and data 1.

Likely primary layers are skills, specializations, and deliverables. Industries,
provider evidence, and platforms are contextual. Technical tools and platforms
remain immutable references.

Current state is 6 MAP, 92 REVIEW_REQUIRED, 91 empty target rows, 6 single-target
rows, and one two-target row. All 98 require native review. There are eight
B1.1 HR/recruiting SPLIT-review rows.

Existing reuse includes skill.accounting, deliverable.business-plan,
skill.content-strategy, deliverable.financial-model, skill.project-management,
specialization.seo, and the unresolved skill.bookkeeping /
specialization.bookkeeping pair.

Key review areas are bookkeeping, SEO, marketing analytics, e-commerce,
project-management methods versus outputs, content marketing, market/business
research, generic CRM capability, finance evidence/compliance, and whether
business-analysis techniques justify an umbrella capability. This wave depends
on explicit HR/recruiting applicability and shares boundary questions with W3
for analytics/web performance and W4 for writing/copy.

The boundary is coherent because organization operations and customer
acquisition form one commercial lifecycle: strategy, research, finance, people,
projects, CRM, content, channel execution, measurement, conversion, and
retention. The business and marketing legacy roots would each be materially
undersized as standalone waves.

### 5.3 B2A3-W3 — Software, Web, Data, AI, IT, QA, Security and DevOps

Count: 130

Digest: 1d72658ee0a114de82aa9185d9279cc293036732aaa0f151a704b4f6644bc553

The exact 130 IDs are in the matrix wave B2A3-W3. Major B1.1 applicability
incidences are programming-tech 100, data 29, admin-customer-support 2, and
graphics-design 1.

Likely primary layers are skills, specializations, and deliverables. The frozen
tools, platforms, frameworks/SDKs, and programming languages are contextual
references only unless a separate B2B policy explicitly authorizes otherwise.

Current state is 6 MAP, 124 REVIEW_REQUIRED, 124 empty target rows, and 6
single-target rows. All 130 require native review. There are 24 B1.1 SPLIT
reviews: 14 website-development and 10 cloud/DevOps.

Existing reuse includes skill.android-development,
deliverable.app-store-submission, skill.data-analysis,
skill.data-visualization, skill.ios-development, and skill.machine-learning.
Likely broad reuse pressure includes skill.api-design, skill.qa-engineering,
skill.security-testing, skill.performance-testing, skill.data-engineering,
skill.database-design, skill.devops, skill.cloud-architecture,
specialization.data-engineering, specialization.devops, specialization.qa,
specialization.cybersecurity, specialization.web, and multiple technical
deliverables.

Key risks:

- skill_openapi aliases Swagger, while frozen tool.swagger uses Swagger and
  OpenAPI identities. Do not amend the frozen target or infer capability-to-tool
  equivalence.
- Data pipeline/pipelines and automation-testing/test-automation need merge
  review.
- Linux, APNs, FCM, GraphQL, gRPC, OAuth/OIDC/JWT, WAF, ISO 27001, NIST,
  OWASP Top 10, and PCI DSS are weak-fit technical nouns, standards, or
  protocols. Reformulate as applied capability or defer; do not extend sealed
  technical registries heuristically.
- Data engineering, DevOps, web, QA, security, and AI/ML can span skill and
  specialization context.
- Node.js, HTML, CSS, and DAX remain outside the wave and unresolved.

The boundary is coherent because build, integrate, operate, test, secure, and
analyze work shares technical context and evidence, while the source set itself
contains only applied topic/capability rows and zero frozen source identities.

### 5.4 B2A3-W4 — Writing, Language, Education, Coaching, Lifestyle and Local Services

Count: 124

Digest: 638869b70f87a873e3866572be833998708a0d553c8c00865073336f98a1585c

The exact 124 IDs are in the matrix wave B2A3-W4. Major B1.1 applicability
incidences are tutoring-education 74, writing-translation 52, local-services 40,
digital-marketing 1, and video-animation 1.

Likely primary layers are skills, specializations, and deliverables.
naturalLanguages, industries, deliveryModes, and providerEvidenceTypes supply
relationships or context. Frozen programming-language identities are referenced
for programming tutoring, not recreated.

Current state is 4 MAP, 120 REVIEW_REQUIRED, 120 empty targets, and 4
single-target rows. All 124 require native review; skill_linkedin-profile and
skill_linkedin-optimization are collision-isolated. There are 40 B1.1 lifestyle
SPLIT-review rows, nine of which also carry the nested fitness/nutrition split.

Existing reuse includes skill.copy-editing, skill.localization,
skill.technical-writing, and skill.translation. Likely broader reuse includes
skill.research-methods, specialization.coaching, directional natural-language
relationships, research/documentation deliverables, and delivery/evidence
context.

Key review areas are:

- Arabic/English Language as natural-language identity plus teaching capability,
  not duplicate language targets.
- Translation directions as relationships between natural-language IDs.
- Subjects and exams as skills versus subject/exam facets.
- Programming tutoring versus frozen programming-language identities.
- General, literature, market, user, keyword, and web research.
- Academic integrity for assignment help, ghostwriting, thesis help, and
  research writing.
- Legal and medical translation as capability plus domain/industry context.
- Fitness/nutrition and visa guidance as regulated or evidence-gated services.
- Corporate-event/events and itinerary/itinerary-planning merge candidates.
- LinkedIn Profile versus LinkedIn Optimization: shared Arabic label, different
  B1.1 applicability, so no automatic merge.

The boundary is coherent because language-mediated work, teaching/coaching, and
human/local services share language, delivery, evidence, location, safety, and
policy context. It deliberately contains the full lifestyle split family rather
than scattering one policy dependency across waves.

## 6. Cross-wave dependency and ambiguity register

No duplicate EN primary labels exist among the 478 sources. No remaining-source
EN alias equals a primary label in a different proposed wave. Two exact alias
boundaries still matter:

- skill_sound-effects alias SFX equals skill_sfx in W1.
- skill_openapi alias Swagger collides with frozen tool.swagger outside B2A.3.

The main semantic couplings are:

| Concept | Waves and representative sources | Review question |
|---|---|---|
| Web | W3 web/API/commerce topics; W1 web-ui; W2 Core Web Vitals and technical SEO; W4 website copy/translation | Separate capability, deliverable, platform.web, and specialization.web without losing use context. |
| SEO | W2 SEO/SEM/local/on-page/technical SEO; W4 SEO writing; W3 performance/security; frozen SEO tools | Decide skill.seo versus specialization.seo and keep writing/tool/platform context relational. |
| Data engineering | W3 ETL, ELT, pipelines, warehouse, modeling | Merge duplicate-like pipeline sources and decide umbrella skill/specialization versus granular capabilities. |
| Analytics | W3 data/KPI/dashboard/statistics; W2 conversion/ROAS/pixels/UTM; W1 infographics | Distinguish general data analysis, marketing analytics, data visualization, and creative output. |
| DevOps | W3 CI/CD, observability, monitoring, recovery, security; frozen tools/platforms | Decide umbrella skill.devops / specialization.devops and resolve 10 B1.1 cloud splits without touching technical identities. |
| Education | W4 tutoring/exams/coaching/languages | Keep industry.education and evidence.education distinct from capabilities and subject/exam facets. |
| Bookkeeping | W2 skill_bookkeeping | Decide skill.bookkeeping, specialization.bookkeeping, or intentional dual registration. |
| Marketing analytics | W2 conversion tracking, pixels, ROAS, UTM | Reuse skill.marketing-analytics where justified; platform-specific rows should not become platform identities. |
| Content marketing | W2 strategy/calendar/creation/repurposing; W4 copy/blog/SEO writing; W1 social design | Preserve marketing objective and writing/design craft without duplicate canonicals. |
| UI/UX | W1 core design cluster; W3 checkout/e-commerce/dashboard/responsive UI; W2 landing optimization | Compose skill.ui-design, skill.ux-design, specialization.ui-ux, deliverables, and platform context. |
| E-commerce | W3 development/integration; W2 marketing/order operations; W1 UI/assets; W4 copy | Distinguish capability, specialization.ecommerce, industry.retail-ecommerce, and frozen commerce platforms. |
| Business analysis | W2 SWOT, canvas, market sizing, risk, pricing, interviews | Decide whether an umbrella business-analysis skill is warranted or whether techniques remain distinct. |
| Project management | W2 exact project-management map plus Agile/Scrum/Kanban/Gantt/project plan | Separate capability, methodology-like detail, and deliverable. |
| AI/data | W3 ML/classification/CV/NLP/training/evaluation/deployment | Relate skill.machine-learning, specialization.ai-ml, existing AI skills, and granular applied capabilities. |
| Research | W4 general/literature; W2 market/customer/competitor; W1 user research; W3 web research | Do not collapse domain-specific research or reports solely on stem similarity. |

Likely MERGE or alias-review clusters include:

- skill_sfx and skill_sound-effects;
- skill_data-pipeline and skill_data-pipelines;
- skill_automation-testing and skill_test-automation;
- skill_corporate-event and skill_corporate-events;
- skill_itinerary and skill_itinerary-planning;
- OAuth and OAuth2;
- brand-guidelines and brand-style-guide;
- presentation, presentation-design, and pitch-deck;
- captions, subtitles, SRT, and VTT;
- generic and language-qualified voice-over;
- logo style variants and platform-specific editing variants.

These are review candidates, not decisions. In particular, directional
translations must not merge, LinkedIn rows must not merge only because Arabic
collides, and social-media design/marketing/strategy are distinct capabilities.

Likely one-to-many SPLIT/decomposition reviews include skill_presentation,
skill_mobile-ui, skill_voice-over, skill_research, skill_bookkeeping,
skill_color-grading, and language-qualified subtitle/voice records. A split
must preserve one source identity and all reviewed target/context relationships;
it must not be used to discard the source.

## 7. Current registry fit

The current vocabulary has twelve layers and 273 base target IDs. Frozen
candidate.3 adds 149 technical targets. Every B2A.3 collision/reuse check must
compose both authorities, giving an effective 422-target inventory before any
new topic-wave ADD. Checking only the base 273 would miss OpenAPI/Swagger and
other frozen target relationships.

| Layer | Fit for the remaining sources |
|---|---|
| skills | Strong primary fit for applied capabilities; highest ADD/MERGE pressure. |
| specializations | Strong for practice-area focus, not every granular action. Capability-versus-specialization policy remains necessary. |
| deliverables | Strong for buyer-facing outputs such as audits, plans, decks, dashboards, files, reports, packages, documentation, and migrations. |
| naturalLanguages | Strong referenced identity for translation, writing, voice, and instruction; not an automatic target for language-service rows. |
| industries | Secondary domain context for finance, education, legal/medical translation, travel, commerce, and other vertical work. |
| deliveryModes | Context/facet only; no remaining topic should become a delivery-mode identity. |
| engagementModels | Context/facet only. |
| providerEvidenceTypes | Evidence identity only; standards or capability labels must not become evidence types. |
| toolsSoftware | Frozen reference for B2A.3; topic capabilities must not duplicate or amend tools. |
| platforms | Frozen reference for platform-specific capabilities and outputs. |
| frameworksSdks | Frozen reference for technical capability composition. |
| programmingLanguages | Frozen reference for development and tutoring context. |

The twelve layers are broadly sufficient. No thirteenth layer is proposed.
Many granular details already fit inert facets: subject, curriculum/exam,
translation source/target language, platform, framework, tool, integration,
content/design type, SEO scope, and deliverable.

Poor-fit concepts requiring B2B policy rather than taxonomy invention:

1. Capability versus specialization dual registration.
2. Capability versus deliverable multi-layer SPLIT semantics.
3. Alias-only disposition, because the implemented action vocabulary has no
   ALIAS action despite older ontology prose.
4. Missing relationship types for skill-to-tool, skill-to-platform,
   skill-to-language, skill-to-deliverable, and skill-to-industry.
5. Standards, protocols, methodologies, and compliance knowledge.
6. Educational subjects, curricula, and exams.
7. Language-direction and locale relationships.
8. Local/regulated fitness, nutrition, visa, event, and travel services.
9. Composition of the frozen 149-target technical overlay with later waves.
10. Category applicability changes after B1.1 SPLIT decisions.

The current technical domain types/validator cannot be reused verbatim:

- Its schema and scope are hard-coded to wave1-technical and 222 non-topic
  sources.
- A decision has one targetRegistry, so cross-layer SPLIT is not expressible.
- Allowed relationships cover only four pairings.
- ADD operations cannot embed cross-registry relationships.
- Wave validation composes the base 273 plus its own ADDs, not the frozen
  candidate.3 overlay.
- B1.1 applicability is currently required to equal the inherited candidate.2
  union exactly.

B2A.3 therefore needs a separate or safely generalized topic-wave contract that
leaves all B2A.2 files, constants, artifacts, hashes, and tests unchanged.

## 8. Recommended first implementation wave

Recommended wave: B2A3-W1

Source count: 126

Source digest: 34327a29e62983b2f7056372b7970eb8db7d11a0bdaeb17a99d8582faed7dd22

### 8.1 Why first

- Zero B1.1 SPLIT-review dependency versus 8, 24, and 40 later.
- Nine exact MAPs plus one bounded dual-target ambiguity.
- Strongly shared creative-production language and tangible outputs.
- No dependency on Node.js, HTML, CSS, or DAX.
- Known alias/Arabic collision is localized to one two-row cluster.
- Target additions can be restricted to skills, specializations, and
  deliverables; technical layers remain immutable references.
- Exact authority is readily testable with one count, one digest, and one
  126-row decision registry.

### 8.2 Suggested evidence policy

1. REPOSITORY_EXACT for inherited source fields, B1.1 applicability, exact base
   target reuse, and frozen target references.
2. REPOSITORY_SEMANTIC for ontology layer definitions, sibling-source cluster
   analysis, aliases, and category context. If the existing evidence enum is
   retained, encode this as explicit repository evidence rather than heuristic
   inference.
3. OFFICIAL_SOURCE only when an external primary standard/product authority is
   actually necessary to distinguish a format or technical identity.
4. EDITORIAL_JUDGMENT only with the unresolved question, alternatives, and
   reviewer rationale. It must not receive HIGH confidence.
5. MERGE requires semantic equivalence plus preserved legacy aliases/redirect
   evidence.
6. SPLIT requires lossless target/context semantics and explicit target
   cardinality.
7. DEFER requires a concrete policy or native-review blocker.
8. Arabic approval remains separate from semantic mapping approval.

### 8.3 Recommended artifact shape

Create no implementation artifact in this audit. A later implementation should
use a new immutable topic-wave candidate and exact decision registry containing:

- base vocabulary, migration, and structure IDs/hashes;
- frozen technical seal and candidate.3 hashes;
- exact 126-ID scope, count, digest, and canonicalization;
- inherited source snapshot including aliases and B1.1 applicability;
- current B2A candidate action/targets/confidence/Arabic state;
- explicit final action, targets, registry/layer, rationale, evidence, and
  confidence for every source;
- target ADD/AMEND/DEPRECATE operations;
- explicit relationship operations and deferred editorial queue;
- recalculated summaries;
- ownerApproved=false, runtimeActive=false, publishReady=false.

Do not route topic rows through the B2A.2 technical schema. Add a separate or
backward-compatible topic-wave type/validator/generator while keeping the
technical seal byte-for-byte intact.

### 8.4 Validator invariants

- Scope equals the exact 126 IDs and exact digest.
- Every source exists in the 478-source remaining authority.
- No source is duplicated, omitted, fabricated, or in the frozen 222 scope.
- Every inherited source field equals candidate.2 exactly.
- Every B1.1 applicability list equals structure candidate.2 exactly for W1;
  W1 has zero splitBridgeReview rows.
- Exactly one explicit decision per source.
- Action/decision/target cardinality is fail-closed.
- Every referenced target exists in base vocabulary, frozen overlay, or exactly
  one wave ADD.
- Every target operation has a source backreference; every backreference
  resolves.
- W1 target mutations are limited to skills, specializations, and deliverables.
- No technical registry target or frozen target is amended/deprecated.
- Alias/primary collisions and reciprocal cycles are checked across the base,
  frozen overlay, and proposed W1 overlay.
- Cross-registry homonyms require explicit relationships and layer-qualified
  context.
- skill_sfx / skill_sound-effects and skill_color-grading receive explicit
  non-default dispositions.
- All 126 rows remain native-review-gated and runtime-inert.
- Summary counts are recomputed, not trusted.
- Candidate/registry digests and runtime-isolation boundaries are pinned.

### 8.5 Recommended tests

1. Exact 126-ID count/digest, lexical ordering, and one-decision-per-source.
2. Full row equality against migration candidate.2.
3. Zero overlap with technical scope and exact frozen hash pins.
4. Base 273 plus frozen 149 target composition and collision scan.
5. Missing, extra, duplicate, fabricated, and digest-tampered source failures.
6. Invalid action/target cardinality and cross-layer targetRegistry failures.
7. Unknown target, duplicate ADD, orphan ADD, and broken backreference failures.
8. Forbidden technical registry mutation.
9. Alias cycle, alias-to-primary collision, and incomplete homonym relationship
   failures.
10. Explicit SFX/sound-effects and color-grading disposition tests.
11. Arabic/native-review and publishReady fail-closed tests.
12. B1.1 category applicability equality and zero-W1-SPLIT proof.
13. Candidate summary recalculation.
14. Runtime import-closure, review-pointer, four-component bundle, and mobile
    isolation regression tests.
15. Existing B2A/B2A.1/B2A.2 seal tests remain green unchanged.

### 8.6 Recommended documentation and commit scope

Document the immutable candidate identity/hash, exact decision ledger, evidence
policy, unresolved queue, Arabic gate, and independent release review. A single
rollback-safe implementation commit should contain only:

- W1 topic candidate and explicit decision registry;
- deterministic generator;
- new/generalized topic-wave types, validation, and evidence policy;
- focused W1 tests;
- release review and run documentation.

Exclude base vocabulary mutations outside the explicit overlay, all frozen
technical artifacts, runtime pointers, release-bundle structure, mobile export,
packages, environment, database, provider, and deployment changes.

## 9. Model/execution recommendation

SOL_HIGH_IMPLEMENTATION_RECOMMENDED

Reason: 117 of the 126 first-wave sources still require substantive semantic
review, and capability/specialization/deliverable, alias/MERGE, language/context,
and relationship decisions materially change the candidate. Once an explicit
126-row semantic decision matrix is independently approved, later deterministic
artifact regeneration may be suitable for a more mechanical implementation
model. Ultra is not recommended for implementation.

## 10. Independent partition verification

The companion matrix recalculates and records:

| Invariant | Result |
|---|---|
| Sum of wave counts | 478 |
| Wave union equals exact remaining set | PASS |
| Every pairwise wave intersection | Empty |
| Technical overlap | 0 |
| Unknown/fabricated source IDs | 0 |
| Missing source IDs | 0 |
| Duplicate assignments | 0 |
| Remaining set equals all topic rows | PASS |
| Recommended W1 exact count/digest/list | PASS |

The matrix itself must be re-parsed and these invariants rerun before handoff.

## 11. Activity ledger and next action

Files permitted and created:

- docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-plan.md
- docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json

No files were staged, committed, or pushed. No VM, SSH, Docker runtime, Atlas,
MongoDB, Auth0 tenant, NeoLeap/Al Rajhi, OTO, R2, Cloudmersive, Authentica,
Resend, provider, production, staging, deployment, or JNBKmobile activity
occurred.

Next safe action: return this plan and matrix for independent review before
implementing B2A3-W1.
