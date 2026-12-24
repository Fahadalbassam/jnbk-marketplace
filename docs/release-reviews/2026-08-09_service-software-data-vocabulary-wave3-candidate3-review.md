# VNX1-B2A.3 W3 candidate.3 boundary-correction review

Date: 2026-08-09
Timezone: Asia/Riyadh
Status: candidate-only; not owner-approved, published, pointer-selected, or runtime-active

## Authority

- Candidate: `service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3`
- Candidate SHA-256: `73a8f748fed6c62592c953dcec1b9a0ae204f8bd3587445449d3984db19e3a83`
- Registry: `b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3`
- Registry SHA-256: `a8c4adb31929080c4b430c9eaf0b39cdb12c32334a3ceedb771c967e7821ef32`
- Immutable predecessor: `service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2`
- Predecessor SHA-256: `e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153`
- Historical registry.2 SHA-256: `bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7`

Candidate.2 and registry.2 remain byte-immutable. Candidate.3 changes semantic content only for the exact six historical `MERGE` rows and removes the now-forbidden `Speed Optimization` literal alias from the shared target operation. The other 124 source decisions retain candidate.2 semantic content.

## Exact six-row inventory and disposition

All source aliases are `{ en: [], ar: [] }`.

| Source ID | English label | Target | Candidate.2 paired/shared contributors | Candidate.2 reason code | Candidate.2 rationale | Candidate.3 disposition |
| --- | --- | --- | --- | --- | --- | --- |
| `skill_automation-testing` | Automation Testing | `skill.test-automation` | `skill_automation-testing`, `skill_test-automation` | `TEST_AUTOMATION_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MERGE`: reversed word order using the same capability terms; interchangeable with no useful provider/client distinction lost. |
| `skill_test-automation` | Test Automation | `skill.test-automation` | `skill_automation-testing`, `skill_test-automation` | `TEST_AUTOMATION_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MERGE`: reversed word order using the same capability terms; interchangeable with no useful provider/client distinction lost. |
| `skill_data-pipeline` | Data Pipeline | `skill.data-pipeline-engineering` | `skill_data-pipeline`, `skill_data-pipelines` | `DATA_PIPELINE_SINGULAR_PLURAL_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MERGE`: singular/plural inflection only; interchangeable with no useful provider/client distinction lost. |
| `skill_data-pipelines` | Data Pipelines | `skill.data-pipeline-engineering` | `skill_data-pipeline`, `skill_data-pipelines` | `DATA_PIPELINE_SINGULAR_PLURAL_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MERGE`: plural/singular inflection only; interchangeable with no useful provider/client distinction lost. |
| `skill_performance-optimization` | Performance Optimization | `skill.performance-optimization` | `skill_app-performance`, `skill_performance-optimization`, `skill_speed-optimization` | `PERFORMANCE_OPTIMIZATION_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MAP`: direct canonical capability mapping; not asserted as a literal alias of speed optimization. |
| `skill_speed-optimization` | Speed Optimization | `skill.performance-optimization` | `skill_app-performance`, `skill_performance-optimization`, `skill_speed-optimization` | `PERFORMANCE_OPTIMIZATION_DUPLICATE` | Generic recognizable-capability assignment; no literal-equivalence statement. | `MAP`: speed is one performance dimension, so shared-target mapping preserves meaning without synonym assertion. |

Candidate.3 therefore has four true literal `MERGE` rows, two nonliteral shared-target `MAP` rows, and zero new distinct targets. Summary action counts are recalculated to `MAP=101`, `MERGE=4`, and `REVIEW_REQUIRED=25`; the 25 accepted W3 deferrals are unchanged.

## Verification posture

Executable validation inventories the exact six historical rows, requires explicit singular/plural or word-order equivalence for every surviving `MERGE`, requires nonliteral performance/speed sharing to use `MAP`, rejects a hidden `Speed Optimization` alias, pins both predecessor artifacts, and checks exact candidate.3/registry.3 binding. The successor remains outside runtime and release pointers.

Verdict: W3 MERGE equivalence boundary finding closed for B2B readiness inspection. This review does not authorize B2B implementation.
