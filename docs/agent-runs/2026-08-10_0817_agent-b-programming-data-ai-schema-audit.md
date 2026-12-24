---
title: "VNX1-C Batch 0 — Agent B programming/data/AI schema audit"
run_id: "2026-08-10_0817"
timezone: "Asia/Riyadh"
status: "READ-ONLY RECOMMENDATION"
scope: "programming-tech and data selectable leaves only"
---

# Programming, data, and AI schema audit

## Result and authority boundary

The structure candidate contains **30** assigned selectable leaves: **19** under
`programming-tech` and **11** under `data` (not merely the expected count).
Every one is `STANDARD_POLICY_REVIEW` except
`programming-tech.blockchain-development`, which is
`REQUIRES_LEGAL/COMPLIANCE_DECISION`. This report is a schema recommendation,
not a release, migration, payment, runtime, storage, deployment, or support
decision.

Read authorities: structure
`service-taxonomy-vnext-structure-candidate-2026-08-06-2`; frozen legacy Gig
`service-gig-schema-legacy-candidate-2026-08-01`; frozen legacy Brief
`service-brief-schema-legacy-candidate-2026-07-30`; and B2B candidate.2
vocabulary, migration, and manifest (`service-vocabularies-vnext-semantic-candidate-2026-08-09-2`,
`service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2`,
`service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2`).

The B2B composer unions category applicability only from accepted source
decisions. Its generator/validators/tests pin bytes, preserve 700 migration
sources and 65 targetless deferrals, and prove B2B is not runtime imported.
Candidate.2 is `ownerApproved: false`, `runtimeActive: false`, and
`publishReady: false` (733 targets / 732 active; 635 resolved / 65 deferred).
The technical deferrals `skill_css`, `skill_html`, `skill_dax`, and
`skill_node-js` remain targetless. No recommendation below promotes or resolves
any B2B deferral or creates a vocabulary target.

## Profiles referenced by every row

| Profile | Provider metadata — required / optional / augment | Pricing, package rows, extras | Service type | Brief required / files |
|---|---|---|---|---|
| `WEB` | R website-type, pages-count or features-modules; O deployment/tests/docs/support; A language/framework/database/API | packages; pages/features/backend/tests/docs; pages/API/tests/docs/support/deployment extras | required `dev-scope`: landing-site, web-app | R need, overview, scope, deliverables, timeline, budget, languages, tools; references file R, design assets O |
| `MOB` | R screens-count, features-modules; O backend/tests/docs/deployment/support; A mobile stack/database/auth/cloud | packages; screens/features/backend/tests/docs; screens/API/tests/docs/support/deployment extras | required `dev-scope`: mobile-app | R common technical fields; references R, design assets O |
| `API` | R features-modules (endpoints); O tests/docs/deployment/support; A integration target/API/auth/language | packages; endpoints/tests/docs/deployment; API/tests/docs/support/deployment extras | required `dev-scope`: api-integration | R common technical fields + integrations; references R, sanitized contract O |
| `OPS` | R delivery-artifact or bounded scope; O docs/deployment/support; A cloud/devops/security/platform as relevant | packages; artifact/docs/deployment/support; docs/support/priority/deployment extras only if scoped | `dev-scope` only where stated | R need, overview, scope, deliverables, timeline, budget; references R, sanitized logs/config O |
| `DATA` | R data-sources-count, delivery-artifact; O dashboard-pages/refresh/docs/support; A data tools/sources/industry/dashboard type | packages; sources/artifact/pages/refresh/docs/support; additional-source/dashboard/refresh/handover extras | none unless stated | R need, overview, scope, deliverables, timeline, budget; references R, redacted sample data O |
| `UNIT` | R delivery-artifact; O none; A source type/template/quality | fixed-unit; deliverable-format; priority-support only | none | R common data fields; references R, redacted template O |
| `ML` | R data-sources-count, delivery-artifact; O docs/support/deployment; A framework/problem/metric/source | packages; sources/artifact/docs; sources/docs/handover/support extras | none | R common data fields + problem, metric, labels/features; references R, redacted sample data O |

For every row: all altered labels/options retain `translationReviewRequired` and
need native Arabic review; B2B labels retain their own native-review status.
Files are governed attachment references only: never raw credentials, secrets,
storage keys, production dumps, private URLs, or contact data. Access, hosting,
deployment, refresh, integration, and support are optional scope descriptors or
declared deliverables—not customer-environment execution, managed operations,
SLA/availability, account ownership, payment, or runtime claims. Provider text
is subject to contact/payment-redirection blocking. `B2B:` names resolved
context only; `—` means no direct resolved target and no target is proposed.

## Per-leaf audit

| Exact selectable leaf | Legacy source; action; definition | Profile; resolved B2B context | Boundary/risk |
|---|---|---|---|
| `programming-tech.automation-integrations` | `programming-tech.apis-integrations`; **REKEY**; bounded workflow/integration design/build, not autonomous operation | `API`; `skill.automation-design`, `skill.api-integration`, `skill.webhook-integration`, `deliverable.automation-workflow` | No credentials, payment-provider access, or monitoring promise. |
| `programming-tech.backend-api-development` | `programming-tech.apis-integrations`; **SPLIT_CHILD**; backend/API definition | `API`; `skill.backend-development`, `skill.api-design`, `deliverable.api`, `deliverable.api-documentation` | Deployment/support remain optional; no production operation. |
| `programming-tech.blockchain-development` | no legacy leaf; **NET_NEW**; non-custodial software only after legal decision | `OPS`; B2B — | No wallet keys, seed phrases, transaction authorization, financial advice, or deployment claim. |
| `programming-tech.cloud-architecture` | `programming-tech.cloud-devops`; **SPLIT_CHILD**; architecture/assessment | `OPS`; `skill.cloud-architecture`, `specialization.cloud`, `platform.aws`, `platform.google-cloud` | Output is design/documentation; account access/deployment optional. |
| `programming-tech.cms-development` | `programming-tech.wordpress`; **SPLIT_CHILD**; CMS implementation beyond WordPress | `WEB`; `platform.wordpress` | No CMS admin credentials or production publishing. |
| `programming-tech.code-review` | nearest `programming-tech.qa-testing`; **SPLIT_CHILD**; supplied-code review/findings | `OPS`; `skill.code-review`, `skill.secure-code-review`, `deliverable.codebase` | No certification, production access, or remediation promise. |
| `programming-tech.cybersecurity` | `programming-tech.cybersecurity`; **DIRECT_REUSE** | `OPS`; `specialization.cybersecurity`, `skill.security-auditing`, `skill.security-testing`, `skill.threat-modeling`, `deliverable.security-assessment` | Explicit authorization/scope; no secrets, exploits, live intrusion, or guarantee. |
| `programming-tech.database-development` | `data.data-engineering` + APIs; **MERGE**; database/data-model implementation | `API`; `skill.database-design`, `skill.data-modeling`, `deliverable.data-model` | Schema/sample requirements only; no connection strings/live exports. |
| `programming-tech.desktop-applications` | no legacy leaf; **NET_NEW**; packaged desktop application | `MOB` (screens relabeled windows); B2B — | Signing/distribution/deployment optional; no device access/runtime claim. |
| `programming-tech.devops-platform-engineering` | `programming-tech.cloud-devops`; **REKEY**; CI/CD/infrastructure config/platform deliverables | `OPS`; required `dev-scope: devops`; `skill.devops`, `specialization.devops`, `deliverable.maintenance-plan` | No CI/cloud secrets or production changes by default. |
| `programming-tech.ecommerce-development` | `programming-tech.ecommerce-development`; **DIRECT_REUSE** | `WEB`; `platform.shopify-admin-api`, `deliverable.website` | Payments becomes optional platform context, never processing/merchant credentials. |
| `programming-tech.embedded-iot` | no legacy leaf; **NET_NEW**; firmware/embedded integration to supplied spec | `OPS`; B2B — | No hardware control, safety claim, remote access, signing key, or deployment. |
| `programming-tech.frontend-development` | `programming-tech.website-development`; **SPLIT_CHILD**; interface implementation | `WEB`; `skill.frontend-development`, `specialization.frontend`, `deliverable.website` | Design files governed; deployment/support optional. |
| `programming-tech.full-stack-development` | website + APIs; **MERGE**; bounded client/server application | `WEB` + `API`; required `dev-scope: web-app`; `skill.full-stack-development`, `specialization.full-stack`, `deliverable.full-application` | Explicit split prevents hidden operations/data-access/deployment scope. |
| `programming-tech.game-development` | no legacy leaf; **NET_NEW**; scoped prototype/application | `MOB`; B2B — | Publishing, telemetry, live ops, child-data handling excluded. |
| `programming-tech.mobile-app-development` | `programming-tech.mobile-apps`; **REKEY** | `MOB`; required `dev-scope: mobile-app`; `skill.mobile-architecture`, `specialization.mobile`, `deliverable.mobile-mvp` | Store accounts, signing keys, submissions, post-release support optional/excluded. |
| `programming-tech.qa-testing` | `programming-tech.qa-testing`; **DIRECT_REUSE** | `OPS`; required `dev-scope: qa-testing`; `specialization.qa`, `skill.test-automation`, `skill.manual-testing`, `skill.api-testing`, `deliverable.test-plan` | Sanitized test access; findings are not a quality/security warranty. |
| `programming-tech.software-architecture` | website + APIs + cloud/DevOps; **MERGE**; design/decision-record definition | `OPS`; `skill.backend-development`, `skill.cloud-architecture`, `deliverable.codebase` | No infrastructure credential/system-authority implication. |
| `programming-tech.technical-support` | no legacy leaf; **NET_NEW**; bounded diagnostic/advisory support, not tutoring/managed ops | `OPS`; B2B — | Technical tutoring is Agent D boundary context; no tutoring leaf claimed. No remote-control, credential, or SLA. |
| `data.ai-agents-automation` | `data.machine-learning` + APIs; **SPLIT_CHILD**; agent/workflow design/evaluation | `ML` + `API`; `skill.ai-evaluation`, `skill.automation-design`, `deliverable.automation-workflow` | No model/API secrets, impersonation, background execution, or operational guarantee. |
| `data.business-intelligence` | `data.dashboards`; **REKEY**; reporting/decision-support dashboards | `DATA`; required `data-scope: dashboard`; `skill.dashboard-design`, `skill.data-visualization`, `deliverable.dashboard` | Refresh/permissions optional scope, not a managed-data-service promise. |
| `data.data-analysis` | `data.data-analysis`; **DIRECT_REUSE** | `DATA`; `skill.data-analysis`, `skill.statistical-analysis`, `deliverable.data-model` | Redacted samples; no medical/legal/financial decision authority. |
| `data.data-engineering` | `data.data-engineering`; **DIRECT_REUSE** | `DATA`; `skill.data-engineering`, `specialization.data-engineering`, `skill.data-pipeline-engineering`, `skill.data-warehousing` | Source/destination/refresh optional; no connection credentials/pipeline-operation promise. |
| `data.data-governance` | nearest `data.data-engineering`; **SPLIT_CHILD**; policy/documentation definition | `DATA`; B2B — | Assessment/deliverable only, not legal certification or sensitive-data custody. |
| `data.data-labeling` | nearest `data.data-entry`; **SPLIT_CHILD**; labeled dataset to taxonomy/instructions | `UNIT`; `deliverable.labeled-dataset` | Redacted samples only; prohibit biometric/child/medical/identity data absent policy. |
| `data.data-science` | analysis + machine learning; **MERGE**; experimental/statistical modeling | `ML`; `skill.data-analysis`, `skill.machine-learning`, `skill.model-training` | Metrics/interpretability requirements, no prediction guarantee/regulatory advice/deployment. |
| `data.data-visualization` | `data.data-visualization`; **DIRECT_REUSE** | `DATA`; `skill.data-visualization`, `skill.data-storytelling`, `deliverable.dashboard` | Viewer access/refresh optional; source data governed. |
| `data.generative-ai-applications` | nearest `data.machine-learning`; **SPLIT_CHILD**; application integration/evaluation | `ML` + `API`; `skill.ai-model-integration`, `skill.ai-evaluation`, `skill.model-deployment` | No confidential prompts/provider secrets/model-output or availability claim. |
| `data.machine-learning-ai` | `data.machine-learning`; **REKEY** | `ML`; `skill.machine-learning`, `specialization.ai-ml`, `skill.model-training` | Keep deployment/support optional; require redacted data/evaluation metric. |
| `data.model-integration` | machine learning + APIs; **MERGE**; integration-interface/evaluation deliverables | `API` + `ML`; `skill.ai-model-integration`, `skill.model-deployment`, `deliverable.api` | No provider/API keys, hosted inference, deployment, or continual-monitoring promise. |

## Disposition and gates

The retained legacy schema has 14 technical/data category specifications and
does not cover all 30 vNext leaves. Reuse a profile only after recording the
definition action above; it must not silently make deployment/support or legacy
payment/access concepts mandatory. The only Batch-0 fixed-unit recommendation
is `data.data-labeling`; all others are packages. `fixed` is not recommended:
it would hide material scope variation.

Risks requiring gate closure: the legacy Brief's required
`references-attachments` must be governed file references, never access notes;
new definitions/options need Arabic editorial/native review; B2B's four
technical deferrals cannot be required picker choices; blockchain remains
blocked by its structure gate; and cybersecurity, blockchain, AI, and labeling
need authorization/legality, safety, privacy, and credentials-prohibition
controls. No tests were run because this was an isolated read-only audit. No
runtime, release pointer, migration, manifest, or other artifact changed.
