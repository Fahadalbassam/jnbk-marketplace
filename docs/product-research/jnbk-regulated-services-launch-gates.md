---
title: "JNBK Regulated Services Launch Gates Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Legal / Compliance / Trust and Safety / Product / Security"
last_reviewed: "2026-08-02"
---

# JNBK regulated services launch gates

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This research is not legal advice or release approval. It changes no taxonomy,
provider onboarding, evidence collection, runtime, database, API, UI, or mobile
behavior. A competitor listing a category is never evidence that JNBK may
launch it in Saudi Arabia.

## Classification vocabulary

| Classification | Meaning in this proposal |
|---|---|
| `LAUNCHABLE` | No category below receives this classification; general marketplace, identity, privacy, commercial, moderation, and operations gates would still apply |
| `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Potentially supportable only after counsel confirms JNBK's role and the platform can verify scoped, current person/entity/facility evidence and operate the listed controls |
| `REQUIRES_LEGAL/COMPLIANCE_DECISION` | The activity boundary or JNBK platform role is unclear; no activation until a written decision and operational contract exist |
| `DEFER` | Material regulatory, safety, platform-license, clinical, financial, or operational dependencies make inclusion unsafe for the proposed early waves |
| `PROHIBITED_OR_UNSUPPORTED` | Prohibited by law/policy or outside JNBK's supported model; deny listing and related claims |

Every classification defaults to the more restrictive result when category,
credential scope, delivery mode, geography, provider type, age, facility,
advertising claim, or evidence is missing or ambiguous.

## Conservative gate matrix

| Category | Classification | Minimum gate before any later activation | Official sources | Key uncertainty |
|---|---|---|---|---|
| Physical therapy | `DEFER` | Active SCFHS registration, practice authority, licensed facility/telehealth privilege, specialty match, indemnity, clinical governance, emergency and sensitive-data design | H1, H2, H3, H4, P1 | Exact marketplace/referral and remote-care model requires MOH/SCFHS counsel confirmation |
| Medical/health advice | `DEFER` | Same person/facility gates; no emergency, diagnosis, prescription, or treatment marketplace until clinical governance is approved | H1, H2, H3, H4, P1 | Profession-specific scope and telehealth document currency |
| Mental-health services | `DEFER` | Licensed practitioner/facility, specialty/privilege, crisis escalation, safeguarding, emergency routing, high-sensitivity data and adverse-event operations | H1, H2, H3, H4, P1 | Remote matching and crisis responsibility need written regulatory confirmation |
| Nutrition | `REQUIRES_LEGAL/COMPLIANCE_DECISION` | Split clinical dietetics/medical nutrition from general wellness/meal planning; clinical branch remains deferred and licensed; prohibit diagnosis/treatment claims in general branch | H1, H2, H3, P1 | Boundary between regulated clinical care and general education |
| Personal training | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Identity, applicable sports-professional role/license, facility license when used, first-aid/insurance and on-site safety; prohibit diagnosis, rehabilitation and clinical nutrition claims | S1, S2, MC1 | Independent home/remote coaching and evolving professional-license coverage |
| Legal consulting | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Active practicing-lawyer/license registry match, entity/scope validation, advertising/referral/fee-sharing review, confidentiality and conflict controls | L1, L2, MC1 | JNBK advertising, referral and fee model needs Saudi legal decision |
| Accounting/tax | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Match provider to exact SOCPA license scope for accounting, audit, zakat/tax, VAT or financial consulting; business registration and professional-independence controls | A1, MC1 | Boundary for clerical bookkeeping and platform referral arrangements |
| Financial/investment consulting | `DEFER` | CMA/SAMA-authorized entity/person and activity-specific scope; default-deny securities advice, signals, portfolio management, broking, financing and guarantees | F1, F2, MC1 | Educational/general information exemptions are fact-specific and unsafe as a broad leaf |
| Engineering consulting | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | SCE practitioner/office license, discipline and scope, CR, insurance, document/sign-off controls; separate non-regulated drafting/rendering | E1, E2, MC1 | Boundary between regulated engineering judgment/sign-off and production assistance |
| Educational tutoring | `REQUIRES_LEGAL/COMPLIANCE_DECISION` | Decide one-to-one tutoring boundary; licensed/accredited provider for regulated programs/courses; trainer/teacher evidence, child safety, academic integrity, no ghostwriting | T1, T2, MC1 | Informal tutoring versus regulated course/program and minor-safeguarding duties |
| Childcare | `DEFER` | Licensed childcare center/entity, municipal/Civil Defense/facility approvals, staff/background and safeguarding controls, age/capacity/emergency policy, insurance and incident operations | C1, C2, MC2, P1 | Referral-only platform role and home/mobile center rules need confirmation |
| Food preparation/catering | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Activity-specific CR/municipal food license, worker health certificates, food-safety/allergen/temperature controls, delivery permission where applicable, insurance and complaint/recall operations | M1, M2, M3, MC1 | Activity and municipality-specific requirements; packaged food may add SFDA gates |
| Beauty/personal care | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Municipal activity license and required worker health certificates, hygiene/incident controls and insurance; exclude invasive, injectable, medical and unlicensed device procedures | M1, M2, P1 | Exact activity classification and medical-versus-cosmetic boundary |
| Home maintenance | `LAUNCHABLE_WITH_PROVIDER_EVIDENCE` | Identity, CR/activity-specific municipal or craft evidence, insurance, location minimization and on-site safety; separately gate electrical, gas, structural and other high-risk trades | M2, MC1, P1 | Trade-specific credentialing and responsibility vary by activity/location |
| Transportation | `DEFER` | TGA platform/activity authorization, licensed operator/driver/vehicle, insurance, route/safety/incident and complaint operations | TR1, TR2, MC1, P1 | JNBK's exact mediation/platform classification and activity-specific rules |
| Events | `REQUIRES_LEGAL/COMPLIANCE_DECISION` | Split planning advice from regulated execution; GEA/municipal/activity permits, venue approval, supplier evidence, crowd/safety/emergency/insurance controls | EV1, EV2, EV3, MC1 | Non-entertainment events and mixed authorities vary by activity/site |
| Real-estate services | `DEFER` | FAL/provider scope, electronic-platform classification/license/integration, per-ad licenses, identity, record retention and advertising verification | R1, R2, R3, MC1 | Provider evidence alone may be insufficient for JNBK as an electronic platform |

## Required compliance engine

The future evaluator is default-deny and resolves:

```text
category leaf
x service specialization
x delivery mode (remote / on-site / hybrid)
x engagement model
x provider person/entity type
x facility requirement
x geography
x client age/vulnerability
x advertising/claim class
x current evidence and scope
x JNBK platform authorization
```

It returns `eligible`, `manual-review`, `defer`, or `prohibited`, plus actor-safe
reason, policy version, required evidence types, expiry/recheck time, and audit
correlation. The client cannot override it. A broad parent category never
authorizes a regulated child.

## Provider evidence and operations

Evidence records require type, issuer, registry/source, subject, activity and
specialty scope, geography/facility scope, issue/expiry, verification method,
reviewer, status, private document reference, and immutable history. States are
`self-asserted`, `submitted`, `verified`, `rejected`, `expired`, `revoked`, and
`superseded`.

- Store documents in a private evidence vault with encryption, quarantine,
  malware scanning, purpose-scoped access, reveal/download audit, retention and
  legal hold.
- Public profiles expose only approved derived labels with definition and
  expiry where safe. They never expose license numbers, identity documents,
  health information, exact address, or internal rejection/risk reasons.
- Revalidate time-bounded licenses and facility relationships. Expiry/revocation
  blocks new work and creates an operations case; history remains auditable.
- Category reviewers need source-specific playbooks, conflict-of-interest
  controls, second review for ambiguous/high-risk cases, appeal, SLA, and
  regulator-update ownership.
- On-site categories additionally need address minimization, participant safety,
  emergency/escalation policy, insurance decision, incident reporting, blocks,
  and protected-minor/vulnerable-person controls.

## Cross-cutting launch gates

1. Written Saudi legal decision on JNBK's marketplace, advertising, referral,
   commercial, payment and regulated-category role.
2. Activity-matched commercial registration or other lawful professional route
   and all prior regulator approvals.
3. PDPL data map, legal basis, notices/consent where applicable, minimization,
   access, correction, deletion/export, retention/legal hold, processor and
   cross-border decisions, breach response, and DPIA for high-risk processing.
4. Identity, account state, capability and category-specific evidence evaluator.
5. Prohibited-service and prohibited-claim policy with EN/AR moderation rules.
6. Private evidence/upload pipeline, staff least privilege, immutable audit,
   incident response and regulator-update process.
7. Provider/entity/facility re-verification, expiry jobs, restriction, appeal,
   and customer remediation.
8. Consumer disclosures, terms, privacy, complaint handling, cancellation and
   refund boundary matching JNBK's actual product truth.
9. Mobile/web parity through the same API; no client-side credential decision.
10. Owner approval and an immutable published taxonomy/policy release. Proposal
    files themselves can never activate a category.

## Prohibited or unsupported examples

Regardless of parent category, deny illegal activity, unlicensed regulated
practice, emergency medical response, diagnosis/treatment by unqualified
providers, investment signals or portfolio management by unauthorized parties,
academic ghostwriting/impersonation, invasive or medical beauty procedures
without lawful scope, unlicensed passenger/goods transport, unlicensed childcare,
misleading credential claims, controlled/prohibited goods, trafficking, weapons,
fraud, harassment, sexual exploitation, and evasion of platform safeguards.
The final prohibited-services policy requires separate legal approval.

## Official Saudi source register

Every row records `SOURCE`, `SOURCE_TYPE`, `ACCESS_DATE`, `OBSERVED_PATTERN`,
`JNBK_RELEVANCE`, `DO_NOT_COPY_NOTE`, and uncertainty. Access date is
2026-08-02. Official text is not reproduced and these notes are not legal advice.

| ID | Source | Source type | Observed pattern | JNBK relevance | Do-not-copy note | Uncertainty |
|---|---|---|---|---|---|---|
| H1 | [Law of Practicing Healthcare Professions](https://laws.boe.gov.sa/BoeLaws/Laws/LawDetails/f1de206c-eef4-4a76-904a-a9a700f2899a/2) | Official Saudi law portal | Health-profession practice is licensed and subject to professional duties | Hard person/scope gate for health leaves | Use as evidence only; do not reproduce law or imply advice | Profession-specific application needs counsel |
| H2 | [SCFHS professional registration service](https://my.gov.sa/en/services/2708705) | Official Saudi service portal | Qualifications/experience are verified for professional registration | Candidate practitioner evidence source | Do not imply registration proves all privileges | Registration may not prove current facility privilege |
| H3 | [MOH health licensing services](https://www.moh.gov.sa/en/eservices/licences/pages/default.aspx) | Official regulator service page | Health facilities and practitioners have licensing processes | Require person and facility evidence where applicable | Do not copy requirements or promise approval | Exact marketplace role needs MOH/legal confirmation |
| H4 | [MOH telehealth regulations](https://www.moh.gov.sa/en/Ministry/Rules/Documents/Legal-Regulations-for-Telehealth-Services.pdf) | Official regulator PDF | Remote health service requires licensed/credentialed practice within specialty/facility authority | Remote health cannot be ordinary video consulting | Do not reproduce text or treat as current legal opinion | Document currency must be confirmed before launch |
| S1 | [Ministry of Sport professional licensing announcement](https://www.mos.gov.sa/en/media/news/2025/04/14/sportssector) | Official ministry news | Professional-license program covers training/fitness roles | Evidence gate for personal training | Do not copy role list as permanent scope | Program coverage is evolving |
| S2 | [Sports halls and centers licensing](https://my.gov.sa/en/services/2159458) | Official Saudi service portal | Sports facilities require ministry license and company CR | Facility gate for on-site training | Do not imply facility license covers every trainer/service | Independent home/remote scope unclear |
| L1 | [Ministry of Justice legal profession system](https://www.moj.gov.sa/English/Ministry/Departments/Mohammah/Pages/legalSystem.aspx) | Official regulator page | Legal consultancy is within regulated law practice | Verify active practicing scope | Do not reproduce legal requirements or imply endorsement | Advertising/referral/fee-sharing needs review |
| L2 | [Saudi Bar Association licensed lawyers](https://sba.gov.sa/licensed-lawyers/) | Official professional body registry/service | Provides an official route to identify licensed lawyers | Registry-match input | Do not expose identifiers or claim universal verification | Registry availability and matching need operational proof |
| A1 | [SOCPA licensed accountants](https://socpa.org.sa/Socpa/Licenses-and-Quality/Licensed-Accountants.aspx) | Official professional body page | Distinct licenses exist across accounting/tax/financial-consulting scopes | Gate leaves to exact license scope | Do not collapse scopes or reproduce registry data | Clerical bookkeeping boundary needs confirmation |
| F1 | [CMA Securities Business Regulations](https://cma.org.sa/en/RulesRegulations/Regulations/Documents/Amended%20Securities%20Business%20Regulations.pdf) | Official regulator PDF | Securities advising is regulated subject to authorization/exemptions | Default-deny investment advice | Do not paraphrase exemptions as permission | General education boundary is fact-specific |
| F2 | [SAMA licensed entities](https://sama.gov.sa/en-US/Supervision/LicenseEntities/Pages/LicensedEntities.aspx) | Official regulator registry | Financial activities are organized by licensed entity/activity | Entity/activity verification input | Do not imply one license covers all financial advice | Exact service may sit under CMA or SAMA |
| E1 | [Engineering consulting-office license](https://my.gov.sa/en/services/21446) | Official Saudi service portal | SCE licenses engineering consulting offices | Verify office and activity | Do not imply CAD work equals regulated approval | Practitioner/sign-off boundary needs confirmation |
| E2 | [SCE engineering practice law](https://www.saudieng.sa/Admin/NPSCERules/PracticeSystemNEW-en.pdf) | Official professional body PDF | Engineering practice has professional categories and controls | Scope and credential gate | Do not reproduce statutory language | Discipline-specific application requires review |
| T1 | [National eLearning Center executive rules](https://nelc.gov.sa/en/regulations-and-standards/elearning-executive-rules) | Official regulator rules | Online programs/courses have licensing and eligible-provider rules | Gate regulated education offerings | Do not copy rules or imply informal tutoring is decided | One-to-one tutoring boundary remains unclear |
| T2 | [TVTC private-training FAQ](https://tvtc.gov.sa/En/ContactUS/FAQs/Pages/default.aspx) | Official regulator help | Private training facilities/programs and certified trainers have licensing/accreditation limits | Provider/program evidence and advertising scope | Do not copy course limits or treat ToT as practice license | Applicability varies by training form |
| C1 | [HRSD childcare center license](https://www.hrsd.gov.sa/en/ministry-services/services/%D8%A5%D8%B5%D8%AF%D8%A7%D8%B1-%D8%AA%D8%B1%D8%AE%D9%8A%D8%B5-%D9%85%D8%B1%D8%A7%D9%83%D8%B2-%D8%B6%D9%8A%D8%A7%D9%81%D8%A9-%D8%A7%D9%84%D8%A3%D8%B7%D9%81%D8%A7%D9%84) | Official ministry service | Childcare centers require entity/person and facility licensing inputs | Hard entity/facility/safeguarding gate | Do not copy requirements or imply peer childcare is allowed | Referral-platform treatment requires confirmation |
| C2 | [HRSD childcare controls](https://www.hrsd.gov.sa/knowledge-centre/decisions-and-regulations/regulation-and-procedures/70137) | Official ministry regulation page | Childcare operations are subject to dedicated regulatory controls | Safety/operations gate | Do not reproduce controls or present as checklist advice | Current version and center type must be verified |
| M1 | [Balady health certificate](https://balady.gov.sa/en/services/issuance-health-certificate) | Official municipal service | Workers in food and public-health activities such as restaurants and barbershops may require health certificates | Worker evidence for food/beauty | Do not generalize one certificate to all activities | Requirements vary by activity/city |
| M2 | [Balady commercial license](https://balady.gov.sa/en/services/11010) | Official municipal service | Commercial activity/location may require municipal and safety/government approvals | Entity/facility gate for food, beauty and home services | Do not copy steps or imply instant eligibility | Activity/locality-specific approvals vary |
| M3 | [SFDA food hygiene requirements](https://www.sfda.gov.sa/sites/default/files/2020-12/FoodHygieneRequirementsEn.pdf) | Official regulator PDF | Food establishments/products are subject to hygiene and licensing controls | Food-safety and facility evidence | Do not reproduce requirements or imply all catering has one path | Exact local preparation/platform model varies |
| TR1 | [TGA transport services](https://www.tga.gov.sa/en/ActivitiesServices/TGAServices/Service/4) | Official transport regulator service | Transport is licensed by activity | Default-defer generic transport | Do not generalize across passenger/goods/platform activities | Exact platform classification is activity-specific |
| TR2 | [TGA delivery-app regulation](https://www.tga.gov.sa/ar/Regulations/Regulation/4803) | Official regulator rule | Delivery mediation/apps have dedicated regulatory treatment | JNBK platform-role decision | Do not copy obligations or assume applicability | Current scope and JNBK role need counsel |
| EV1 | [GEA license list](https://www.gea.gov.sa/en/list-of-licenses/) | Official regulator page | Venues, events, shows and suppliers have distinct licenses/permits | Split planning from execution and verify activity | Do not copy categories as permanent taxonomy | Non-entertainment events may use other authorities |
| EV2 | [GEA licensing regulation](https://gea.gov.sa/wp-content/uploads/2023/07/Regulation-for-Licensing-and-Supervising-Entertainment-and-Support-Activities-2023.pdf) | Official regulator PDF | Entertainment and support activities have supervision/safety obligations | Activity, supplier and safety gate | Do not reproduce regulation text | Current amendments must be checked before launch |
| EV3 | [Balady event-site permit](https://balady.gov.sa/en/services/event-site-permit-service) | Official municipal service | Event sites may require property and agency approvals | Venue/site gate | Do not copy steps or imply event approval | Requirements vary by activity/site |
| R1 | [REGA Real Estate Brokerage Law](https://rega.gov.sa/en/laws-and-decisions/regulations-and-by-laws/rules/real-estate-brokerage-law/) | Official regulator law page | Brokerage, marketing, advertising, auctions, analysis and consultancy are regulated | Broad real-estate root must default defer | Do not reproduce law or infer a generic license | Each service has distinct scope |
| R2 | [REGA electronic-platform licensing announcement](https://rega.gov.sa/en/media-center/news-announcements/rega-licenses-28-electronic-real-estate-platforms/) | Official regulator news | Electronic real-estate platforms are licensed and technically integrated | Provider evidence alone may be insufficient for JNBK | Do not infer JNBK classification from another platform | Obtain direct REGA classification |
| R3 | [REGA advertisement-license inquiry](https://rega.gov.sa/en/rega-services/real-estate-enquiries/inquiry-about-real-estate-advertisement-license/) | Official regulator service | Real-estate ads have license inquiry/verification | Per-ad evidence concept | Do not cache or expose more registry data than allowed | Integration/usage terms need confirmation |
| P1 | [Saudi PDPL](https://sdaia.gov.sa/en/SDAIA/about/Documents/Personal%20Data%20English%20V2-23April2023-%20Reviewed-.pdf) | Official law PDF | Health, biometric, criminal and related data receive sensitive-data treatment and general personal-data duties apply | Evidence vault, minimization, access logs, retention and DPIA | Do not reproduce law or imply this document completes compliance | Full legal basis, processor and cross-border analysis required |
| MC1 | [Ministry of Commerce CR issuance](https://mc.gov.sa/en/eservices/Pages/ServiceDetails.aspx?sID=38) | Official ministry service | Activities/e-commerce are recorded and prior regulator approval is required for licensed activities | Business/activity matching | Do not imply CR alone authorizes regulated work | Other lawful professional routes may apply |
| MC2 | [Ministry of Commerce e-store standards](https://mc.gov.sa/en/mediacenter/News/Pages/09-09-25-01.aspx) | Official ministry announcement | E-stores are assessed against disclosure, privacy, shipping, complaint and licensing standards | Cross-cutting marketplace operating controls | Do not copy checklist as complete legal advice | Current detailed implementation requires counsel |

## Research conclusion

The proposal intentionally contains no unconditional `LAUNCHABLE` regulated
category. Early vNext discovery should prioritize remote, non-regulated digital
services. Regulated, on-site, child-facing, clinical, financial, transport, and
real-estate categories stay gated or deferred until evidence and operations are
real, current, tested, and owner-approved.
