---
title: "External Source Authority Registry"
status: "ACTIVE CATALOG - REVALIDATE BEFORE USE"
owner: "Engineering / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-13"
---

# External source authority registry

This sanitized registry prevents implementation from memory. It stores source
references and permitted uses, not credentials, private contract text, portal
screenshots, customer data, or provider payloads. A lower trust tier may expose
a conflict but never silently override a higher tier. Runtime and sandbox proof
is environment-specific and must be recorded as such.

Trust descends from `T1_OWNER_PRODUCT_CONTRACT` through
`T10_DISCOVERY_ONLY`, with the current JNBK domain/security contract at T2,
current provider contracts or portal documentation at T3, official provider
repositories at T4, official public documentation at T5, sandbox/runtime proof
at T6, proven legacy behavior at T7, historical handoffs at T8, inspiration at
T9, and discovery inputs at T10.

## AUTHENTICA-001

- SOURCE_ID: `AUTHENTICA-001`
- PRODUCT_OR_PROJECT: Authentica OTP
- OWNER: Authentica Saudi Arabia; JNBK owns its purpose/evidence policy
- SOURCE_TYPE: current API reference, public documentation, official repository,
  provider-account portal, current JNBK contracts, and proven legacy references
- URL_OR_LOCAL_PATH: `https://docs.authentica.sa/`,
  `https://docs.authentica.sa/openapi.yaml`,
  `https://portal.authentica.sa/`,
  `https://github.com/AuthenticaSA/Authentica`,
  `docs/06-engineering/authentica-integration-plan.md`, and Git ref
  `21b1d60e2ab772cad7df429f9a192b22d7c7c3db`
- OFFICIAL_OR_THIRD_PARTY: official provider, current JNBK, and JNBK legacy
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T3_PROVIDER_CONTRACT_OR_CURRENT_PORTAL_DOCS`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: OpenAPI `2.0.0`; official repository
  `da2b3da72812e7c8d4e760a8d634fdaeaf920297`; JNBK baseline
  `f7c0659e7636581b5d70fec934767c86be167e31`
- ACCESSED_AT: `2026-08-13T22:42:04+03:00`
- JNBK_LANES: W1-PHONE1 only; activation remains blocked
- ALLOWED_USE: source-grounded phone normalization, provider-neutral challenge
  and evidence authority, and later adapter implementation after revalidation
- PROHIBITED_USE: authentication replacement, capability grants, beneficiary
  approval, live calls in tests, inferred provider behavior, or client-side keys
- LICENSE_STATUS: public documentation may be referenced; repository license
  must be rechecked before copying code; no provider code was copied
- CONFIDENTIALITY: public conclusions only; portal secrets/account data excluded
- NOTES: detailed evidence is in
  `docs/09-operations/authentica-source-evidence.md`
- LAST_REVALIDATION_REQUIRED: before production HTTP adapter, route activation,
  sandbox execution, or provider enablement

## CLOUDMERSIVE-001

- SOURCE_ID: `CLOUDMERSIVE-001`
- PRODUCT_OR_PROJECT: Cloudmersive Virus Scan API
- OWNER: Cloudmersive; JNBK owns upload governance
- SOURCE_TYPE: official API/portal documentation, generated Node.js client
  family, current v2 upload contracts, and legacy JNBK evidence
- URL_OR_LOCAL_PATH: `https://api.cloudmersive.com/docs/virus.asp`,
  `https://api.cloudmersive.com/`, `https://portal.cloudmersive.com/`,
  `docs/04-contracts/upload-contract.md`,
  `docs/06-engineering/upload-pipeline-v2.md`, and legacy Git refs
- OFFICIAL_OR_THIRD_PARTY: official provider plus current/legacy JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T3_PROVIDER_CONTRACT_OR_CURRENT_PORTAL_DOCS`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: public Virus Scan API identifies
  `v1`; SDK repository/commit not revalidated in this catalog pass
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: later upload/scanning lane
- ALLOWED_USE: future source discovery and reconciliation with v2 upload policy
- PROHIBITED_USE: implementation, portal/account access, live scan, or treating
  a generated SDK as security policy in W1-PHONE1
- LICENSE_STATUS: not reviewed; mandatory before code reuse
- CONFIDENTIALITY: public references only; portal contents not accessed
- NOTES: the owner-mentioned browser tab was not visible to this task; no deep
  audit was performed and no Node.js upstream was asserted without proof
- LAST_REVALIDATION_REQUIRED: before the upload/scanning implementation lane

## RESEND-001

- SOURCE_ID: `RESEND-001`
- PRODUCT_OR_PROJECT: Resend and React Email
- OWNER: Resend; React Email maintainers; JNBK owns notification policy
- SOURCE_TYPE: official documentation, official SDK repository, rendering docs,
  and legacy JNBK evidence
- URL_OR_LOCAL_PATH: `https://resend.com/docs`,
  `https://github.com/resend/resend-node`, `https://react.email/docs`,
  `docs/06-engineering/resend-integration-plan.md`, and legacy Git refs
- OFFICIAL_OR_THIRD_PARTY: official projects plus current/legacy JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`,
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: `resend-node`
  `47dcc087396e5a49f0f92b7fefd149200f469bd5`; package versions not audited
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: later notification-delivery lane
- ALLOWED_USE: later source-grounded SDK/delivery contract analysis
- PROHIBITED_USE: sending email, changing DNS, or implementation in W1-PHONE1
- LICENSE_STATUS: not reviewed; mandatory before code reuse
- CONFIDENTIALITY: public references only
- NOTES: React Email is rendering guidance, not delivery authority
- LAST_REVALIDATION_REQUIRED: before notification provider implementation

## SOCKETIO-001

- SOURCE_ID: `SOCKETIO-001`
- PRODUCT_OR_PROJECT: Socket.IO
- OWNER: Socket.IO maintainers; JNBK owns session/ticket/room authority
- SOURCE_TYPE: official documentation/repository, current v2 contracts, and
  legacy tests
- URL_OR_LOCAL_PATH: `https://socket.io/docs/v4/`,
  `https://github.com/socketio/socket.io`,
  `docs/04-contracts/socketio-events.md`,
  `docs/06-engineering/socketio-runtime.md`, and legacy Git refs
- OFFICIAL_OR_THIRD_PARTY: official project plus current/legacy JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`,
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: repository
  `ae7fb46e08c5ed964b4a1ea8b1703e816511598e`; runtime version not audited
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: later realtime runtime lane
- ALLOWED_USE: later transport implementation under current ticket/session rules
- PROHIBITED_USE: treating a socket connection as authorization or durable truth
- LICENSE_STATUS: not reviewed; mandatory before code reuse
- CONFIDENTIALITY: public references only
- NOTES: current JNBK contracts outrank examples and legacy tests
- LAST_REVALIDATION_REQUIRED: before realtime implementation or deployment

## CLOUDFLARE-001

- SOURCE_ID: `CLOUDFLARE-001`
- PRODUCT_OR_PROJECT: Cloudflare DNS/WAF/Access/R2 and cloudflared
- OWNER: Cloudflare; JNBK owns deployed architecture
- SOURCE_TYPE: official product documentation/repositories and current JNBK
  architecture contracts
- URL_OR_LOCAL_PATH: `https://developers.cloudflare.com/`,
  `https://github.com/cloudflare/cloudflared`, and JNBK infrastructure/upload/
  Admin architecture documents
- OFFICIAL_OR_THIRD_PARTY: official provider plus current JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`, and
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: `cloudflared`
  `e341ffbed387369ef051950cae34c9ff4fd4b5b5`; product versions not audited
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: later infrastructure/upload/Admin proof lanes
- ALLOWED_USE: product-specific source selection after architecture review
- PROHIBITED_USE: dashboard mutation or reintroducing Workers merely because
  `workers-sdk` exists
- LICENSE_STATUS: not reviewed; mandatory before code reuse
- CONFIDENTIALITY: public references only; dashboards/configuration excluded
- NOTES: choose a repository only when it matches the approved product
- LAST_REVALIDATION_REQUIRED: before any Cloudflare implementation or mutation

## MONGODB-001

- SOURCE_ID: `MONGODB-001`
- PRODUCT_OR_PROJECT: MongoDB server and Node.js driver
- OWNER: MongoDB; JNBK owns database contracts and repositories
- SOURCE_TYPE: official docs, application driver repository, server-internal
  repository, and current JNBK database contracts
- URL_OR_LOCAL_PATH: `https://www.mongodb.com/docs/`,
  `https://github.com/mongodb/node-mongodb-native`,
  `https://github.com/mongodb/mongo`, `docs/06-engineering/database-v2.md`, and
  `docs/06-engineering/repository-pattern.md`
- OFFICIAL_OR_THIRD_PARTY: official database project plus current JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`, and
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: Node.js driver repository
  `dce7939f86fb283e167ad709955abedb7bf23124`; installed driver remains package-lock
  authority; server repository commit not captured
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: database/repository/index work
- ALLOWED_USE: driver docs for app integration; server repo for internals only
- PROHIBITED_USE: using server internals as application API guidance or applying
  indexes to Atlas without an authorized operation
- LICENSE_STATUS: not reviewed for code reuse
- CONFIDENTIALITY: public references and local contracts only
- NOTES: installed driver/version and Next.js runtime constraints must be checked
- LAST_REVALIDATION_REQUIRED: before version-sensitive database work

## REACT-NATIVE-001

- SOURCE_ID: `REACT-NATIVE-001`
- PRODUCT_OR_PROJECT: React Native
- OWNER: Meta and React Native maintainers; JNBK owns mobile contracts
- SOURCE_TYPE: official documentation/repository and current mobile contracts
- URL_OR_LOCAL_PATH: `https://reactnative.dev/docs/getting-started`,
  `https://github.com/facebook/react-native`, and
  `docs/04-contracts/mobile-compatibility.md`
- OFFICIAL_OR_THIRD_PARTY: official project plus current JNBK
- TRUST_TIER: `T2_CURRENT_JNBK_DOMAIN_SECURITY_CONTRACT`,
  `T4_OFFICIAL_PROVIDER_SDK_OR_GITHUB_REPOSITORY`, and
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: repository
  `1291d7ce8e136bebca126b58b314f864fad0e979`; JNBKmobile version not inspected
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: mobile deferred
- ALLOWED_USE: future mobile UI/transport implementation after mobile authority
- PROHIBITED_USE: JNBKmobile edits or direct mobile provider calls in W1-PHONE1
- LICENSE_STATUS: not reviewed; mandatory before code reuse
- CONFIDENTIALITY: public references only
- NOTES: the official upstream is `facebook/react-native`
- LAST_REVALIDATION_REQUIRED: before any mobile implementation

## NEOLEAP-001

- SOURCE_ID: `NEOLEAP-001`
- PRODUCT_OR_PROJECT: NeoLeap / Al Rajhi payment integration
- OWNER: provider and contracting JNBK entity
- SOURCE_TYPE: private provider docs, commercial contract, legacy engine/tests,
  and environment-specific sandbox evidence
- URL_OR_LOCAL_PATH: authorized private location not supplied; legacy Git refs
- OFFICIAL_OR_THIRD_PARTY: private provider/owner contract plus JNBK legacy
- TRUST_TIER: `T1_OWNER_PRODUCT_CONTRACT`,
  `T3_PROVIDER_CONTRACT_OR_CURRENT_PORTAL_DOCS`,
  `T6_PROVEN_PROVIDER_SANDBOX_OR_RUNTIME_EVIDENCE`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: unknown; not accessed
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog record only)
- JNBK_LANES: later payment lane
- ALLOWED_USE: future authorized source reconciliation
- PROHIBITED_USE: payment implementation, live/sandbox calls, or copying private
  contract text into the repository
- LICENSE_STATUS: governed by private contract; not reviewed
- CONFIDENTIALITY: restricted; store only sanitized conclusions
- NOTES: ordinary phone evidence never approves a beneficiary or settlement
- LAST_REVALIDATION_REQUIRED: before payment design or implementation

## OTO-001

- SOURCE_ID: `OTO-001`
- PRODUCT_OR_PROJECT: OTO logistics API
- OWNER: OTO; contracting JNBK entity owns account/contract decisions
- SOURCE_TYPE: official API docs, signed contract/account configuration, legacy
  package/tests, and environment-specific sandbox evidence
- URL_OR_LOCAL_PATH: `https://apis.tryoto.com/`,
  `https://help.tryoto.com/en/support/solutions/folders/150000545667`, authorized
  private contract/account locations not supplied, and legacy Git refs
- OFFICIAL_OR_THIRD_PARTY: official/private provider plus JNBK legacy
- TRUST_TIER: `T1_OWNER_PRODUCT_CONTRACT`,
  `T3_PROVIDER_CONTRACT_OR_CURRENT_PORTAL_DOCS`,
  `T5_OFFICIAL_PUBLIC_DOCUMENTATION`,
  `T6_PROVEN_PROVIDER_SANDBOX_OR_RUNTIME_EVIDENCE`, and
  `T7_PROVEN_LEGACY_JNBK_IMPLEMENTATION_AND_TESTS`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: public documentation identifies API
  V2; exact account/contract version unknown
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: later logistics lane
- ALLOWED_USE: future contract/account/public-doc reconciliation
- PROHIBITED_USE: implementation, account changes, or provider calls here
- LICENSE_STATUS: public docs referenceable; private contract governs use
- CONFIDENTIALITY: private contract/configuration restricted and not copied
- NOTES: no OTO source was implemented or deep-audited
- LAST_REVALIDATION_REQUIRED: before logistics implementation or sandbox proof

## MARKETPLACE-INSPIRATION-001

- SOURCE_ID: `MARKETPLACE-INSPIRATION-001`
- PRODUCT_OR_PROJECT: Fiverr / Haraj public engineering inspiration
- OWNER: respective organizations and repository owners
- SOURCE_TYPE: public GitHub organizations/repositories when provenance exists
- URL_OR_LOCAL_PATH: `https://github.com/fiverr`; an official Haraj GitHub
  organization was not proven in this catalog pass
- OFFICIAL_OR_THIRD_PARTY: public sources of individually varying provenance
- TRUST_TIER: `T9_INSPIRATION_ONLY`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: not captured; catalog only
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: optional design research only
- ALLOWED_USE: general engineering ideas after per-repository review
- PROHIBITED_USE: production authority, taxonomy/dataset import, trade-dress
  copying, or proprietary behavior inference
- LICENSE_STATUS: unknown per repository; mandatory individual review
- CONFIDENTIALITY: public sources only
- NOTES: absence of a proven Haraj upstream must not be filled from memory
- LAST_REVALIDATION_REQUIRED: before citing or reusing any individual project

## HOMELAB-DISCOVERY-001

- SOURCE_ID: `HOMELAB-DISCOVERY-001`
- PRODUCT_OR_PROJECT: GitHub `homelab` topic
- OWNER: individual upstream maintainers
- SOURCE_TYPE: discovery index
- URL_OR_LOCAL_PATH: `https://github.com/topics/homelab`
- OFFICIAL_OR_THIRD_PARTY: third-party discovery only
- TRUST_TIER: `T10_DISCOVERY_ONLY`
- CURRENT_VERSION_OR_COMMIT_WHEN_AVAILABLE: not applicable
- ACCESSED_AT: `2026-08-13T22:59:00+03:00` (catalog only)
- JNBK_LANES: optional discovery
- ALLOWED_USE: locating candidate upstreams for separate review
- PROHIBITED_USE: direct architecture or production implementation authority
- LICENSE_STATUS: varies; mandatory per-project review
- CONFIDENTIALITY: public discovery only
- NOTES: official Ubuntu, Docker, nginx, Cloudflare, MongoDB, and Node.js docs
  remain authoritative for their deployed components
- LAST_REVALIDATION_REQUIRED: before selecting any discovered project
