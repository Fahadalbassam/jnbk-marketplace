# Service vNext B2B candidate.2 lossless authority review

Lane: VNX1-B2B.1
Verdict: candidate.2 preserves accepted B2B semantics in serialized authority form.

Candidate.1 remains immutable historical evidence. It correctly composed 92
active relationships in memory but serialized only seven compatibility-shaped
cross-registry entries. Its final migration rows also did not persist source
authority ownership, reason codes, decision status, or topic-wave semantic
trace. Candidate.2 is a B2B-specific envelope that closes both serialization
gaps without modifying B2A decisions.

The new vocabulary has 12 unchanged registries, a compatibility-only
`crossRegistryRelationships` projection, 92 active `semanticRelationships`, and
one explicit retirement trace. Each relationship carries exact member IDs,
type, optional context role/value, and accepted authority/decision source trace.
The final migration authority has 700 rows with a single pinned accepted owner,
full source decision trace, final action/targets/category applicability, reason
code, decision status, and topic-only target-layer/relationship requirements.

Validation compares the complete normalized serialized relationship set to the
sealed composed input set and rejects relationship omission, extras, context or
source-trace drift. It also rejects missing or fabricated source ownership,
migration trace loss, authority SHA drift, deprecated relationship members,
summary drift, and manifest SHA mismatch.

Counts are unchanged: 700 source rows, 635 resolved, 65 deferred, 733 targets,
732 active targets, and 92 active semantic relationships. B2B candidate.2 is
not owner-approved, runtime-active, or publish-ready. Release bundle and runtime
pointers remain unchanged. The next safe lane is VNX1-C after final gates; no
automatic independent review is scheduled.
