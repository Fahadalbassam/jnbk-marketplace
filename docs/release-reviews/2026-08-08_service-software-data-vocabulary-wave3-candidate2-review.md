---
title: "Service software/data vocabulary W3 candidate.2 review"
status: "CANDIDATE_REVIEWED_LOCAL_GATES_GREEN"
date: "2026-08-08"
---

# Service software/data vocabulary W3 candidate.2 review

## Verdict

`service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2` is the current reviewed W3 authority candidate. It corrects candidate.1's incomplete generic fail-closed pass without overwriting that evidence. It is not owner-approved, Arabic/native-approved, published, runtime-active, or pointer-selected.

## Scope and binding

| Field | Value |
|---|---|
| Wave | `B2A3-W3` |
| Domain | Software, Web, Data, AI, IT, QA, Security and DevOps Capabilities |
| Source count | 130 |
| Source digest | `1d72658ee0a114de82aa9185d9279cc293036732aaa0f151a704b4f6644bc553` |
| Candidate.2 SHA-256 | `e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153` |
| Registry.2 SHA-256 | `bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7` |
| Candidate/registry binding | Exact scope, decision, and summary equality |

The validator proves zero missing, fabricated, duplicate, cross-wave, and frozen-technical source overlap.

## Decision summary

| Decision | Count |
|---|---:|
| Resolved candidate | 105 |
| Deferred editorial | 25 |
| MAP | 99 |
| MERGE | 6 |
| SPLIT | 0 |
| REVIEW_REQUIRED | 25 |
| HIGH | 6 |
| MEDIUM | 99 |
| EDITORIAL_REVIEW_REQUIRED | 25 |
| Target ADD | 73 |
| Relationship ADD | 11 |
| Arabic/native review required | 130 |

No AMEND, DEPRECATE, LOW, or DETERMINISTIC decision is present.

## Cluster review

| Cluster | Reviewed disposition |
|---|---|
| Web/mobile | Development, accessibility, integration, rendering, responsiveness, performance, notifications, linking, purchase, plugin, and theme services resolve as capabilities or deliverables; bare protocols/technical identities remain deferred. |
| Commerce | Payment and shipping integration, checkout work, product feed/page work, Shopify applied work, WooCommerce setup/API work, and WordPress migration resolve; bare Payment Gateway remains entity/service ambiguous. |
| Data/analytics | Analysis and visualization preserve existing targets; cleaning, modeling, pipelines, storytelling, warehousing, statistics, KPI, dashboard, and spreadsheet-analysis concepts resolve without duplicate canonicals. |
| AI/ML | Machine Learning preserves the existing target; classification and model evaluation reuse exact broader authority; computer vision, deep learning, NLP, feature engineering, training, and deployment receive explicit capability/specialization targets. |
| QA | QA Engineering and Performance Testing are reused; manual, automation, integration, end-to-end, regression, unit, API/Postman testing, bug report, and test plan semantics are explicit. |
| Security | Applied audit, hardening, code review, penetration testing, assessment/scanning, network/web security, threat modeling, incident response, rate limiting, DDoS, WAF, IAM, zero trust, SAST, and DAST semantics resolve. Standards/frameworks and ambiguous SIEM/SOC identities remain deferred. |
| DevOps/operations | CI/CD maps to DevOps; backup, recovery, monitoring, observability, log management, and reverse-proxy configuration resolve. Linux remains environment identity only. |

## Deferral policy

The 25 deferred rows are APNs, Custom Visuals, FCM, GraphQL, gRPC, ISO 27001, JWT, Linux, Microservices, NIST, OAuth, OAuth Callback, OAuth2, OpenAPI, OpenID Connect, OWASP Top 10, Payment Gateway, PCI DSS, REST API, SIEM, SMS OTP, SOC, SSL/TLS, Webhook, and WebSockets. Each has a unique reason code and a rationale naming the unresolved semantic problem, the current authority limitation, and the later policy needed to resolve it.

## Regression and release posture

Tests reject generic fallback, malformed deferral rationale, candidate/registry drift, duplicate targets, wrong layers, contributor drift, alias collision, cross-wave overlap, technical-layer mutation, summary drift, and editorial-queue drift. All 24 prior SPLIT-review rows are explicitly accounted for without treating context as a migration split.

Candidate.1/registry.1 hashes, W1 candidate.1/candidate.2 hashes, and the B2A.2 seal remain pinned. The release bundle stays at four components; pointers do not move; runtime does not import W3 artifacts.

The final local verification passed focused W3 and W1 suites, the broader historical taxonomy/release/mobile/browse/Service Gig regressions, 1,602 full-unit tests, typecheck, lint, DB contract, production build, Markdown, secret scan, environment-example validation, and diff check. Vitest timeouts and global configuration were not changed.
