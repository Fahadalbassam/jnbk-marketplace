# Service writing, education and local vocabulary — Wave 4 review

Date: 2026-08-09
Status: candidate review; not owner-approved, published, or runtime-active

## Scope and disposition

W4 contains exactly 124 topic sources from `B2A3-W4`. The canonical sorted-ID digest is `638869b70f87a873e3866572be833998708a0d553c8c00865073336f98a1585c`; overlap with the frozen technical scope and W1/W2/W3 is zero. All sources have an individually authored decision: 92 resolved candidates and 32 source-specific deferrals. There is no generic editorial fallback.

Actions are 90 `MAP`, 2 exact `MERGE`, 32 `REVIEW_REQUIRED`, and zero `SPLIT`, `DEPRECATE`, or retained legacy capability. The candidate adds 73 canonical targets and 17 finite relationships. Every Arabic label remains candidate wording with `nativeReviewRequired=true`.

## Semantic review

- Writing work is classified as capability or output. Copywriting/scriptwriting remain W4; marketing strategy stays W2 and audiovisual production stays W1.
- Natural languages are context. Arabic/English proofreading, writing, conversation, tutoring, and directional translation use existing natural-language identities; no language skill is created. `source-language` and `target-language` are the minimum finite directional roles.
- Education subject and exam nouns fail closed where no finite subject/exam authority exists. Java, JavaScript, and Python tutoring use generic tutoring plus frozen programming-language relationships.
- Coaching targets describe marketplace guidance only and make no credential or outcome claim.
- Locality and delivery mode are not migration targets. Resolved event, travel, and styling capabilities do not imply on-site availability, geolocation, supplier performance, or authorization.
- Health/nutrition/fitness, legal/medical translation, visa guidance, academic-integrity, and ambiguous financial work remain source-specifically deferred pending the named safety, evidence, regulatory, or integrity policy.

## LinkedIn collision

`skill_linkedin-optimization` maps to capability `skill.linkedin-profile-optimization`; `skill_linkedin-profile` maps to deliverable `deliverable.linkedin-profile`. Both relate to existing `platform.linkedin`. Their shared Arabic source label remains collision-isolated across distinct target registries and is not treated as synonym evidence.

## Exact prior SPLIT-review accounting

| Source ID                     | Label                   | Candidate.1 state      | Final action    | Target                                       | Context | Reason                                       |
| ----------------------------- | ----------------------- | ---------------------- | --------------- | -------------------------------------------- | ------- | -------------------------------------------- |
| skill_birthday-party-planning | Birthday Party Planning | REVIEW_REQUIRED / none | MAP             | skill.birthday-party-planning                | none    | BIRTHDAY_EVENT_PLANNING                      |
| skill_body-recomposition      | Body Recomposition      | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | BODY_RECOMPOSITION_SAFETY_EVIDENCE_POLICY    |
| skill_budget-planning         | Budget Planning         | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | BUDGET_PLANNING_DOMAIN_BOUNDARY              |
| skill_budget-travel           | Budget Travel           | REVIEW_REQUIRED / none | MAP             | specialization.budget-travel                 | none    | BUDGET_TRAVEL_SPECIALIZATION                 |
| skill_business-coaching       | Business Coaching       | REVIEW_REQUIRED / none | MAP             | skill.business-coaching                      | none    | BUSINESS_COACHING_CAPABILITY                 |
| skill_capsule-wardrobe        | Capsule Wardrobe        | REVIEW_REQUIRED / none | MAP             | deliverable.capsule-wardrobe-plan            | none    | CAPSULE_WARDROBE_OUTPUT                      |
| skill_career-coaching         | Career Coaching         | REVIEW_REQUIRED / none | MAP             | skill.career-coaching                        | none    | CAREER_COACHING_CAPABILITY                   |
| skill_color-analysis          | Color Analysis          | REVIEW_REQUIRED / none | MAP             | skill.personal-color-analysis                | none    | PERSONAL_COLOR_ANALYSIS                      |
| skill_corporate-event         | Corporate Event         | REVIEW_REQUIRED / none | MAP             | specialization.corporate-event-planning      | none    | CORPORATE_EVENT_SPECIALIZATION               |
| skill_corporate-events        | Corporate Events        | REVIEW_REQUIRED / none | MERGE           | specialization.corporate-event-planning      | none    | CORPORATE_EVENTS_LITERAL_VARIANT             |
| skill_event-planning          | Event Planning          | REVIEW_REQUIRED / none | MAP             | skill.event-planning                         | none    | EVENT_PLANNING_CAPABILITY                    |
| skill_family-travel           | Family Travel           | REVIEW_REQUIRED / none | MAP             | specialization.family-travel                 | none    | FAMILY_TRAVEL_SPECIALIZATION                 |
| skill_fitness-coaching        | Fitness Coaching        | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | FITNESS_COACHING_SAFETY_EVIDENCE_POLICY      |
| skill_flight-booking          | Flight Booking          | REVIEW_REQUIRED / none | MAP             | skill.flight-booking-assistance              | none    | FLIGHT_BOOKING_ASSISTANCE                    |
| skill_goal-setting            | Goal Setting            | REVIEW_REQUIRED / none | MAP             | skill.goal-setting-coaching                  | none    | GOAL_SETTING_COACHING                        |
| skill_home-workout            | Home Workout            | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | HOME_WORKOUT_SAFETY_DELIVERABLE_POLICY       |
| skill_honeymoon-planning      | Honeymoon Planning      | REVIEW_REQUIRED / none | MAP             | skill.honeymoon-planning                     | none    | HONEYMOON_PLANNING_CAPABILITY                |
| skill_hotel-booking           | Hotel Booking           | REVIEW_REQUIRED / none | MAP             | skill.hotel-booking-assistance               | none    | HOTEL_BOOKING_ASSISTANCE                     |
| skill_itinerary               | Itinerary               | REVIEW_REQUIRED / none | MAP             | deliverable.travel-itinerary                 | none    | TRAVEL_ITINERARY_OUTPUT                      |
| skill_itinerary-planning      | Itinerary Planning      | REVIEW_REQUIRED / none | MAP             | skill.itinerary-planning                     | none    | ITINERARY_PLANNING_CAPABILITY                |
| skill_life-coaching           | Life Coaching           | REVIEW_REQUIRED / none | MAP             | skill.life-coaching                          | none    | LIFE_COACHING_CAPABILITY                     |
| skill_macro-tracking          | Macro Tracking          | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | MACRO_TRACKING_HEALTH_DATA_POLICY            |
| skill_meal-plan               | Meal Plan               | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | MEAL_PLAN_NUTRITION_EVIDENCE_POLICY          |
| skill_modest-fashion          | Modest Fashion          | REVIEW_REQUIRED / none | MAP             | specialization.modest-fashion                | none    | MODEST_FASHION_SPECIALIZATION                |
| skill_muscle-gain             | Muscle Gain             | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | MUSCLE_GAIN_SAFETY_EVIDENCE_POLICY           |
| skill_nutrition-plan          | Nutrition Plan          | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | NUTRITION_PLAN_REGULATORY_POLICY             |
| skill_outfit-planning         | Outfit Planning         | REVIEW_REQUIRED / none | MAP             | skill.outfit-planning                        | none    | OUTFIT_PLANNING_CAPABILITY                   |
| skill_personal-development    | Personal Development    | REVIEW_REQUIRED / none | MAP             | specialization.personal-development-coaching | none    | PERSONAL_DEVELOPMENT_COACHING_SPECIALIZATION |
| skill_personal-styling        | Personal Styling        | REVIEW_REQUIRED / none | MAP             | skill.personal-styling                       | none    | PERSONAL_STYLING_CAPABILITY                  |
| skill_productivity            | Productivity            | REVIEW_REQUIRED / none | MAP             | skill.productivity-coaching                  | none    | PRODUCTIVITY_COACHING_CAPABILITY             |
| skill_public-speaking         | Public Speaking         | REVIEW_REQUIRED / none | MAP             | skill.public-speaking-coaching               | none    | PUBLIC_SPEAKING_COACHING                     |
| skill_strength-training       | Strength Training       | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | STRENGTH_TRAINING_SAFETY_EVIDENCE_POLICY     |
| skill_time-management         | Time Management         | REVIEW_REQUIRED / none | MAP             | skill.time-management-coaching               | none    | TIME_MANAGEMENT_COACHING                     |
| skill_travel-planning         | Travel Planning         | REVIEW_REQUIRED / none | MAP             | skill.travel-planning                        | none    | TRAVEL_PLANNING_CAPABILITY                   |
| skill_vendor-coordination     | Vendor Coordination     | REVIEW_REQUIRED / none | MAP             | skill.event-vendor-coordination              | none    | EVENT_VENDOR_COORDINATION                    |
| skill_visa-guidance           | Visa Guidance           | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | VISA_GUIDANCE_LEGAL_AUTHORIZATION_POLICY     |
| skill_wardrobe-audit          | Wardrobe Audit          | REVIEW_REQUIRED / none | MAP             | skill.wardrobe-audit                         | none    | WARDROBE_AUDIT_CAPABILITY                    |
| skill_wardrobe-consultation   | Wardrobe Consultation   | REVIEW_REQUIRED / none | MAP             | skill.wardrobe-consultation                  | none    | WARDROBE_CONSULTATION_CAPABILITY             |
| skill_wedding-planning        | Wedding Planning        | REVIEW_REQUIRED / none | MAP             | skill.wedding-planning                       | none    | WEDDING_PLANNING_CAPABILITY                  |
| skill_weight-loss             | Weight Loss             | REVIEW_REQUIRED / none | REVIEW_REQUIRED | none                                         | none    | WEIGHT_LOSS_SAFETY_EVIDENCE_POLICY           |

## Risks and next boundary

The 32-entry editorial queue remains mandatory work for later policy/native review; validation is not semantic approval. Candidate and registry are inert, the services bundle stays at four components, and all review/published/runtime pointers remain unchanged. After W4 gate completion, stop B2A.3 implementation and return for the consolidated B2A.3 → B2B phase-boundary review; do not begin B2B.
