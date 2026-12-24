# P4.2 publication transaction review

Final status: `P4_2_IMPLEMENTED_REVIEWED_READY_FOR_GIT_CLOSEOUT`.
All three independent final-candidate reviews report no findings; required code
gates passed. This is code/review readiness, not physical or production proof.

Historical entry status: `P4_2_BLOCKED_WITH_EXACT_FINDINGS`.
The original entry-stop evidence below is preserved. Fresh implementation
candidate review and corrections are appended later in this same record.

Prepared: 2026-09-06 20:55 Asia/Riyadh (`UTC+03:00`).

This historical section reviews the implementation-entry blockers and unchanged
source. At that point no P4.2 source/test implementation candidate existed. It is not a
post-implementation GO, physical proof, or Git-closeout approval.

## Candidate identity and coverage

Base HEAD: `f7ebe4dee8f56045295b1a8ee9add2f37fba6e53`, branch
`v2/main`; freshly fetched origin is identical, ahead/behind `0/0`.

Task-owned changed source/test manifest: empty. The table below records all
18 frozen task paths, including the 11 absent paths, plus four existing
dependency files needed to reproduce the two findings. Existing bytes are
SHA-256 hashed; `ABSENT` is an explicit state, not an empty-file digest.

Bounded source-audit fingerprint:
`19328723b1f29830a14ad15bca0706078ad444319ddf8a3d414609f13012f36d`.

Fingerprint algorithm: sort the table by repository-relative path using ordinal
ASCII order, encode each `path + " " + digestOrABSENT + "\n"` in UTF-8,
concatenate, and SHA-256 hash. The trailing LF is included for every row.
This fingerprint covers unchanged source/dependency evidence, not a completed
P4.2 implementation. No owner-local files or secrets are included.

| Path | SHA-256 or absence |
| --- | --- |
| `lib/db/repositories/provider-profile-document.ts` | `25a4629a4207a9231a78e3968855707dab819f4d93b8f8880e04fce9906c9ace` |
| `lib/db/repositories/provider-profile.repository.ts` | `bdc721c1438db1a46348c0bc0f0925655d25827e3da2f6631c38ca88169cd623` |
| `lib/db/repositories/service-gig-governance.repository.ts` | `faf2288e467d40fda22aacfa07b98e11071b5407f61bd211401a3b9c85c39f95` |
| `lib/db/repositories/service-gig-transaction.ts` | `f8c3b44758a4b6d1eae34d747ca6a71c3060dfafddad3c7451b790ba51f782f4` |
| `lib/db/repositories/service-gig.repository.ts` | `bc3fbf3e5d850d29a27c6aaaf46af913bc5e7c7dd568a3de19d8c0bfac34e533` |
| `lib/db/repositories/service-publication-fence-document.ts` | `3c10e4934c2705a4be75f69d1d8cb993d5365f88bfea1bc3f321b292fc518455` |
| `lib/db/repositories/service-publication-fence.repository.ts` | `9741e57e53d0c546be8912d49aba94f9279f098173265a2e9b409c5f75e435d2` |
| `lib/db/repositories/service-publication.repository.ts` | `b5b8d3aca0a44104014fa92ffc3b2a6b246c7ff2255766f01a9a84cf38003d64` |
| `lib/db/repositories/upload.repository.ts` | `693236a1f39ca04b376c18ad0b24d4b3f6ad5212ef392f6f39992de3023082de` |
| `lib/domain/services/gigs/lifecycle.ts` | `388b7ef722b0bdb5df7e90e571aa1209169b982fff659fa3366a1e59aee7f92e` |
| `lib/services/gigs/service-publication-application.ts` | `ABSENT` |
| `lib/services/gigs/service-publication-reconciliation.ts` | `ABSENT` |
| `lib/services/gigs/service-publication-runtime.ts` | `ABSENT` |
| `lib/uploads/service-publication-transaction-participant.ts` | `ABSENT` |
| `tests/integration/service-publication-transaction-participant.integration.test.ts` | `ABSENT` |
| `tests/integration/service-publication-transaction.integration.test.ts` | `ABSENT` |
| `tests/unit/services/gigs/lifecycle.test.ts` | `25852eb223f39cd9df99e6bdf9057206b1fa7adedcc65adbeb7976a9875df8e8` |
| `tests/unit/services/gigs/service-publication-application.test.ts` | `ABSENT` |
| `tests/unit/services/gigs/service-publication-concurrency.test.ts` | `ABSENT` |
| `tests/unit/services/gigs/service-publication-reconciliation.test.ts` | `ABSENT` |
| `tests/unit/services/gigs/service-publication-runtime.test.ts` | `ABSENT` |
| `tests/unit/uploads/service-publication-transaction-participant.test.ts` | `ABSENT` |

## Exact findings and required amendment

### F1 — Missing current tier read

Severity: High implementation-entry blocker; no activated runtime is claimed.

`ProviderProfileRepository.findByOwner` at
`lib/db/repositories/provider-profile.repository.ts:58` passes the session
to Mongo at line 69, but the projection omits `verificationTier`.
`findActivePublicByHandle` at line 76 also omits it. The durable field exists
at `lib/db/repositories/provider-profile-document.ts:49`; owner/public
projections at lines 109 and 137 do not expose it. No alternate current-tier
read was found.

The lock requires the current tier after taking the provider fence (sections
6.1, 10, 12). Missing tier may not be supplied by caller booleans or defaulted
from profile activation, readiness, or an old snapshot.

Exact source amendment: `lib/db/repositories/provider-profile.repository.ts`
only. Add a callable `findPublicationTierByOwner` class method with a
publication-only internal projection, requiring
`TransactionalRepositoryContext`, exact provider ID and owner ID, and
`findOne` with the identical session and only
`{_id:1,userId:1,verificationTier:1,version:1}`. Validate identity, exact
allowed tier, and positive safe version; missing/malformed/unavailable facts
fail closed. Declare its narrow type/projection/parser in this repository.
Keep existing owner/public projections, schema, mutations, and DTOs unchanged.

### F2 — Missing nonmutating fence read

Severity: High implementation-entry blocker; no activated runtime is claimed.

`ServicePublicationFenceRepository` exposes only `advanceProviderFence`
at `lib/db/repositories/service-publication-fence.repository.ts:51`.
The operation at line 76 upserts/increments and returns the provisional
post-write state. There is no nonmutating read for exact current/absent fence
facts required by the lock's section 11 baseline and reconciliation.

Exact source amendment:
`lib/db/repositories/service-publication-fence.repository.ts` only.
Add `findProviderFence(context: RepositoryContext, {providerProfileId})`
returning `RepositoryResult<ServicePublicationFenceDocument | null>`.
Use exact `_id`, the existing projection/parser, and `context.session`.
Null means confirmed absence only. Invalid/foreign/malformed/unavailable
results fail closed and Mongo transaction-control labels propagate.
Transactional callers must use the same live transaction context.

No schema/document/index change is needed. Advance-then-abort, subtracting an
epoch, a caller-supplied Boolean, or direct collection access from application
code is not a replacement for this read.

### Amendment boundary and regression proof

Only these two source paths need to be added to the existing 18-path manifest.
This note proposes the amendment; it does not authorize or apply it. The
decision lock and both protected repositories remain unchanged.

The already-authorized application/concurrency/reconciliation unit-test paths
can prove exact filter/projection/session, no writes during reads, absent
versus malformed facts, invalid/foreign IDs, transaction requirements,
transaction-label propagation, read ordering after the fence, standard limit
two/verified limit five, and exact/absent/regressed/mixed fence evidence.
The integration paths remain the original two P4.2 paths; physical execution
still requires separate P4.4 authorization.

## Review identities and evidence

- Parent: sole repository writer; exact runtime model/effort not attested.
  Owner requested GPT-6 Astra / Ultra. Agent tools and native multi-agent
  orchestration are observed; no global setting/model switch was made.
- Report A: `/root/audit_authority`, inherited parent selection, read-only
  current-authority/session audit. Confirmed F1 and real session propagation
  for the other authority repositories.
- Report B: `/root/audit_upload`, inherited parent selection, read-only
  upload replacement audit. No additional upload/schema amendment found.
- Report C: `/root/audit_recovery`, inherited parent selection, read-only
  transaction/idempotency/reconciliation audit. Confirmed F2.
- Report D: parent test/privacy inspection, not independent review.
  Default Vitest includes only `tests/unit/**/*.test.{ts,tsx}`;
  replica-set proof scripts and live provider commands were not invoked.
  Secret-scan CLI scans the Git index, so uncommitted documentation requires
  an additional direct `scanContent` check.
- Fresh reviewer: `/root/review_entry_stop`, dispatched through the native
  agent control with `gpt-5.6-sol` / `high`. It reads actual source;
  this is a separate context from A/B/C and the parent.
  Final coverage: `ENTRY_STOP_ONLY / 22_OF_22_FINGERPRINT_VERIFIED / F1_F2_REPRODUCED`.
  The reviewer independently recomputed the complete fingerprint, including
  all 11 absent paths, with zero mismatches, and inspected the actual two
  tracker diffs plus this note and the run note. It confirmed both High
  implementation-entry blockers and the exact two-source-path amendment;
  no third source path was supported. Runtime model/effort are recorded from
  the parent's accepted spawn arguments, not self-attested by the reviewer.

The fresh reviewer corrected the profile session citation from line 70 to 69
and clarified that the new tier read must be a callable class method with a
publication-only internal projection, not a TypeScript private member.
The parent made both documentation corrections and the reviewer rechecked
them before its final report. No source/test bytes changed.

Reports A/B/C are retained as native agent artifacts in this task. No
subagent wrote repository files or spawned nested agents. Three read-only
subagents ran concurrently; the host has four total slots including parent.

## Review result

Final independent entry-stop verdict: `STOP_SCOPE_AMENDMENT_REQUIRED`.
`POST_IMPLEMENTATION_GO: NO`.

F1 and F2 require `STOP_SCOPE_AMENDMENT_REQUIRED` under the user's explicit
Batch 1 rule and decision-lock Wave P4.2. Source/test implementation remains
`NOT_IMPLEMENTED`. Upload delta, v2 write, durable baseline, causal replay,
and adversarial proof work inside the existing manifest remains outstanding.

Missing contact/retention production values are activation blockers, not
additional reasons to stop isolated implementation after the read ports are
authorized. P3.4 physical proof is closed and was not rerun.

## Owner-authorized continuation and implementation candidate

The owner accepted the historical entry stop and authorized exactly paths 19
and 20: the narrow current-tier read and nonmutating provider-fence read.
The parent resumed this same run without repeating Batch 1. The preceding
entry-stop report is historical evidence; its GO remains `ENTRY_STOP_ONLY`.

Current phase: `IMPLEMENTED_CANDIDATE_UNDER_FRESH_REVIEW`. Runtime remains
`HARD_OFF`; production policy remains `ZERO_MEDIA_ONLY`. Governed-media positive
coverage uses an explicitly injected TEST policy only. No production selector,
provider runtime, index, route, or dependency was changed.

Base HEAD remains `f7ebe4dee8f56045295b1a8ee9add2f37fba6e53` on `v2/main`.
Candidate source/test fingerprint: `b03c321119076e1d902e306ddd4d2316e7dd89752b9d1dc14fe61ba1b0275715`.
Algorithm: the same ordinal path + space + lowercase SHA-256 + LF encoding
specified above, now applied to exactly these 20 amended manifest paths.
All newly created untracked task source/tests are included. Three unchanged
allowed paths remain included for complete manifest binding. Docs and unrelated
owner-local files are excluded from this implementation fingerprint.

| Source/test path | SHA-256 |
| --- | --- |
| `lib/db/repositories/provider-profile.repository.ts` | `3e2daf8b24ca234196e60223fded0e7837bf2a8e4055f3b6418c252d29db2cef` |
| `lib/db/repositories/service-gig-governance.repository.ts` | `d9182d5343602bd0532d1c6965a5be44e1e966793a6796b19575ca55e6f70d74` |
| `lib/db/repositories/service-gig-transaction.ts` | `f8c3b44758a4b6d1eae34d747ca6a71c3060dfafddad3c7451b790ba51f782f4` |
| `lib/db/repositories/service-gig.repository.ts` | `adb3eeda3c4e30dc143962e5d881d1f514a058f5fd64c0099129073eb3f96636` |
| `lib/db/repositories/service-publication-fence.repository.ts` | `2cace015a50694c66d96348bced2b862e29538963c349800c600865b47e886f2` |
| `lib/db/repositories/service-publication.repository.ts` | `47e2c7f4cddccf3b24e3aec6afa78bf3e48c919141d3d9e1006122601a2fa13c` |
| `lib/db/repositories/upload.repository.ts` | `1621fba92d3edd79a78ac4a7343969d8a5bcf6bd4fe16d0aa68aa9ddb1c725fe` |
| `lib/domain/services/gigs/lifecycle.ts` | `388b7ef722b0bdb5df7e90e571aa1209169b982fff659fa3366a1e59aee7f92e` |
| `lib/services/gigs/service-publication-application.ts` | `7a077da437baab7b4b05bf21fc49e5dae6ed70e26cca66f0e8a3978e6616efee` |
| `lib/services/gigs/service-publication-reconciliation.ts` | `301d90cc1c364a154bde624a88be904091935192d8d5aac5e8610c482814bbe4` |
| `lib/services/gigs/service-publication-runtime.ts` | `0c4a1787874644249964777e873514e6bfd9c782bbbf7a14e46a47ebbfb43c09` |
| `lib/uploads/service-publication-transaction-participant.ts` | `b8e8b347d1cd34433d393c956c8f6e7b59185a567837ef4db84d887d99d88575` |
| `tests/integration/service-publication-transaction-participant.integration.test.ts` | `f068fcd275440a0af4e660276bb0007cebc0fad70af21268c9925e0d14625deb` |
| `tests/integration/service-publication-transaction.integration.test.ts` | `548949e197f463458599a39f4c4ca91f10d69d1862e19733712806712cfa692c` |
| `tests/unit/services/gigs/lifecycle.test.ts` | `25852eb223f39cd9df99e6bdf9057206b1fa7adedcc65adbeb7976a9875df8e8` |
| `tests/unit/services/gigs/service-publication-application.test.ts` | `01f907880c3d03c1d97abfae5ee0266d0dd8a892f0b3aa2ebf6f47ab281bd4fa` |
| `tests/unit/services/gigs/service-publication-concurrency.test.ts` | `cc08c267e79c436ab5a421f4996ccea6308e17709461c8a9751266cfb5f8ed27` |
| `tests/unit/services/gigs/service-publication-reconciliation.test.ts` | `5b763fbf67dcd7f106510f18060dff92922c32b29631cf3b2d7b46b18c7c0e19` |
| `tests/unit/services/gigs/service-publication-runtime.test.ts` | `2ce8091fbe368a473479c5c168171112f3d22783883e37829b5476f7ef86fab7` |
| `tests/unit/uploads/service-publication-transaction-participant.test.ts` | `1db34dde67a2ca87312025a9baa3ab8ddf501386ab0d38e6bfbd9b21fbe53968` |

Fresh authorization/privacy, concurrency, and recovery/media reviews are being
dispatched against these actual bytes. Results and any corrected candidate
fingerprints will be appended here before a final implementation verdict.

## Corrected final source/test candidate

Final source/test fingerprint:
`639c63d39ab8a0291e824ce2a41de6da8eb48877ec0444b586f3566454ae0745`.

Base remains `f7ebe4dee8f56045295b1a8ee9add2f37fba6e53`.
The encoding and exact amended 20-path scope are unchanged. The manifest below
supersedes the earlier implementation candidate for final review only; both the
historical entry-stop record and the first review candidate remain evidence.

| Source/test path | Final SHA-256 |
| --- | --- |
| `lib/db/repositories/provider-profile.repository.ts` | `3e2daf8b24ca234196e60223fded0e7837bf2a8e4055f3b6418c252d29db2cef` |
| `lib/db/repositories/service-gig-governance.repository.ts` | `d35f5cccf05cbae80b15f59d20e2dbd85dd2e17df62c6b3cf7fd01332efcb160` |
| `lib/db/repositories/service-gig-transaction.ts` | `f8c3b44758a4b6d1eae34d747ca6a71c3060dfafddad3c7451b790ba51f782f4` |
| `lib/db/repositories/service-gig.repository.ts` | `68a963b9b574c4f0c1fee5530dd8744a8de1cbc1c04fdbe1eba951159462444c` |
| `lib/db/repositories/service-publication-fence.repository.ts` | `2cace015a50694c66d96348bced2b862e29538963c349800c600865b47e886f2` |
| `lib/db/repositories/service-publication.repository.ts` | `1c281f85c9f2ed3dbdda15e2558bc935cc9bbd21b85059ffd104f0a8e04b99e2` |
| `lib/db/repositories/upload.repository.ts` | `1621fba92d3edd79a78ac4a7343969d8a5bcf6bd4fe16d0aa68aa9ddb1c725fe` |
| `lib/domain/services/gigs/lifecycle.ts` | `388b7ef722b0bdb5df7e90e571aa1209169b982fff659fa3366a1e59aee7f92e` |
| `lib/services/gigs/service-publication-application.ts` | `d025406b08dfd1741ed5381064c9bfebbf867cdfe9ed7129cdcc3aaf0063dfbc` |
| `lib/services/gigs/service-publication-reconciliation.ts` | `301d90cc1c364a154bde624a88be904091935192d8d5aac5e8610c482814bbe4` |
| `lib/services/gigs/service-publication-runtime.ts` | `0c4a1787874644249964777e873514e6bfd9c782bbbf7a14e46a47ebbfb43c09` |
| `lib/uploads/service-publication-transaction-participant.ts` | `b8e8b347d1cd34433d393c956c8f6e7b59185a567837ef4db84d887d99d88575` |
| `tests/integration/service-publication-transaction-participant.integration.test.ts` | `f068fcd275440a0af4e660276bb0007cebc0fad70af21268c9925e0d14625deb` |
| `tests/integration/service-publication-transaction.integration.test.ts` | `548949e197f463458599a39f4c4ca91f10d69d1862e19733712806712cfa692c` |
| `tests/unit/services/gigs/lifecycle.test.ts` | `25852eb223f39cd9df99e6bdf9057206b1fa7adedcc65adbeb7976a9875df8e8` |
| `tests/unit/services/gigs/service-publication-application.test.ts` | `62fbd0b0b7403d92c5a601ecb6d184d9b7fef7b56b2a9d1e02043877f68c5e59` |
| `tests/unit/services/gigs/service-publication-concurrency.test.ts` | `afafa4aeaac09ccd9bfcef8b379ccbff167dc93537af66c07fe1390e591828c7` |
| `tests/unit/services/gigs/service-publication-reconciliation.test.ts` | `5b763fbf67dcd7f106510f18060dff92922c32b29631cf3b2d7b46b18c7c0e19` |
| `tests/unit/services/gigs/service-publication-runtime.test.ts` | `2ce8091fbe368a473479c5c168171112f3d22783883e37829b5476f7ef86fab7` |
| `tests/unit/uploads/service-publication-transaction-participant.test.ts` | `1db34dde67a2ca87312025a9baa3ab8ddf501386ab0d38e6bfbd9b21fbe53968` |

### Independent findings and bounded corrections

The first implementation review independently verified all 20 bytes under
`b03c321119076e1d902e306ddd4d2316e7dd89752b9d1dc14fe61ba1b0275715`.
Concurrency and recovery/media reported no findings on that candidate.
Authorization/privacy reported two High findings:

1. A target-scope idempotency conflict bypassed fresh disclosure authority.
   Both conflict branches now share a fresh transaction: authorize the current
   actor, then read the exact requested owner/provider Service before disclosure.
2. Full-record head/publication reads filtered only by identity before loading
   foreign payload. Full projections now have exact owner/provider scope and,
   for publication rows, the exact Service scope in the Mongo filter.

Recovery re-review caught a regression in correction 2: a scoped publication
miss could conceal a reserved-ID collision and falsely prove exact absence.
The final implementation retains scoped full projections, then makes only an
`{ _id: 1 }` existence probe on a scoped miss. A collision is unavailable/
uncertain; only true identity absence becomes null. No foreign publication
payload is materialized. Requested Service IDs still give the same bounded
result for foreign and absent Services.

Fourteen new application tests cover both conflict branches under current
allowed/denied/unavailable/missing/foreign authority; actual repository filter,
session and projection behavior; no foreign payload materialization; owned
corruption and retry labels; initial-command nonenumeration; and reserved-ID
collision recovery without reacquire or business rerun.

Final changed-file lint also removed unused concurrency fixture scaffolding.
The initial full-unit gate caught a forbidden repository-to-API hash import;
the repository now uses the existing pure canonical hash, removing its prefix
for the fixed validated ASCII request shapes. Both independent reviewers
confirmed serialization equivalence. The other initial full-unit failure was
an existing temporary-directory subprocess's inability to resolve `@next/env`.
The final invocation supplies only the workspace `node_modules` in process-local
`NODE_PATH`; no source/dependency/environment-file edit was made for that test.

Corrected focused proof: five P4.2 files / 71 tests PASS, plus the two failed
regression files / seven tests PASS. Final typecheck and lint of all 17 changed
source/test files PASS. The one-worker full unit rerun is in progress.

Final reviewer fingerprint confirmations and remaining gates follow below.

### Final independent review confirmations

All three fresh read-only reviewers independently recomputed all 20 hashes and
the final aggregate `639c63d39ab8a0291e824ce2a41de6da8eb48877ec0444b586f3566454ae0745`
against base `f7ebe4dee8f56045295b1a8ee9add2f37fba6e53`, with zero mismatches.

| Reviewer | Accepted model / effort | Coverage | Final findings |
| --- | --- | --- | --- |
| `/root/review_p42_authorization` | `gpt-5.6-sol / high` | Fresh disclosure, exact scope, authority/session/minimization, current-time retry, collision privacy, hard-off | None; both prior High findings closed |
| `/root/review_p42_concurrency` | `gpt-5.6-sol / high` | Transaction order, fence/quota, same-session serial reads, combined media CAS, rollback/retries, collision/hash correction | None |
| `/root/review_p42_recovery` | `gpt-5.6-sol / high` | Exact absence, collision uncertainty, immutable audit/result proof, causal descendants, complete bindings/roots, media overlap/freeze | None; correction regression closed |

`REVIEW_COVERAGE`: `FINAL_SOURCE_TEST_20_OF_20 / THREE_INDEPENDENT_REVIEWS`.
`INDEPENDENT_FINDINGS`: zero open Critical/High/Medium findings.
The reviewers read the actual final source/tests and interactions. Their
verdicts do not claim physical Mongo proof or replace the parent's final gates.
No reviewer wrote files or delegated; the final correction pass ran no reviewer
tests while the parent suite was active.

Deferred activation dependencies are explicit: future tier mutation must share
the provider fence and receive downgrade-race proof; future lifecycle audit
producers must persist exact prior/next head digests atomically for descendant
replay. Existing unsupported historical audit sequences remain uncertain.

### Final gate closeout

Parent final-source gates passed: focused P4.2 71 tests; correction regressions
seven tests; relevant regressions 134 tests; full unit 382 files / 6141 tests
with one worker; DB contract 52 files / 857 tests; typecheck; exact 17-path lint;
Next.js 16.3.0 build; Markdown 14 files; indexed and 21-working-file secret
scans; environment examples; and diff checks. The two initial full-unit
failures and their corrections remain recorded above.

All 420 original owner-file metadata records are preserved. The current
untracked set adds only the 13 authorized new task files; the exact Git
closeout recommendation contains 21 task paths and excludes all owner work.
Final fetch confirms unchanged HEAD/origin
`f7ebe4dee8f56045295b1a8ee9add2f37fba6e53`, ahead/behind `0/0`.
The same run note contains the full final gate/handoff table and path list.

Final verdict: `P4_2_IMPLEMENTED_REVIEWED_READY_FOR_GIT_CLOSEOUT`.
Physical integration execution remains `NOT_RUN_P4_4_DEPENDENCY`.
Production stays `HARD_OFF`; publication ready/public delivery remain NO.
No staging, commit, push, deployment, index application, database mutation,
provider call or runtime enablement is authorized by this review.
