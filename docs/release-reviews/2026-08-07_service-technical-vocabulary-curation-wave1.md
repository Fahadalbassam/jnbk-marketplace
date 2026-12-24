---
title: "Service Technical Vocabulary Curation — Wave 1 Review"
status: "CANDIDATE OVERLAY — NOT OWNER APPROVED"
date: "2026-08-07"
lane: "VNX1-B2A.2"
---

# Service technical vocabulary curation — wave 1

## Summary

Wave 1 delivers a non-runtime domain-curation overlay for the **222-record technical vocabulary slice** (tools, platforms, frameworks, programming languages, runtime) derived from the pinned 700-source legacy inventory. Base B2A candidate.2 bytes remain immutable.

## Artifact

| Field | Value |
|---|---|
| Release ID | `service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07` |
| Version | `0.1.0-candidate.1` |
| SHA-256 | `4580301b9f40040570bb19b1b2e70e8f464adf3ea02d21b1090c7facb50bdd6f` |
| `runtimeActive` | `false` |
| `ownerApproved` | `false` |
| `publishReady` | `false` |

## Scope counts

| Source type | Count |
|---|---:|
| tool | 133 |
| platform | 41 |
| framework | 28 |
| language | 19 |
| runtime | 1 |
| **Total** | **222** |

## Decision summary

| Metric | Value |
|---|---:|
| RESOLVED_CANDIDATE | 221 |
| DEFERRED_EDITORIAL | 1 (`skill_dax`) |
| Target ADD | 148 |
| Target AMEND | 0 |
| Target DEPRECATE | 0 |
| Relationship operations | 2 |

## Runtime disposition

`skill_node-js` → `framework.nodejs` (`frameworksSdks`). No thirteenth runtime registry.

## Editorial queue

| Source | Reason |
|---|---|
| `skill_dax` | `ANALYTICS_EXPRESSION_LANGUAGE_AMBIGUITY` |

## Claims not made

- Owner approval
- Arabic native approval
- Publication or runtime activation
- Provider migration

## Next safe action

Independent review of wave 1 overlay, then begin **VNX1-B2A.3** domain curation wave 2 (remaining topic/capability queue).
