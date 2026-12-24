#!/usr/bin/env node
/** Immutable, source-by-source W4 writing/language/education/coaching/local curation. */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const C = "data/taxonomy/services/curation/"
const candidateId =
  "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09"
const registryId =
  "b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09"
const review =
  "docs/release-reviews/2026-08-09_service-writing-education-local-vocabulary-wave4-review.md"
const migration = JSON.parse(
  readFileSync(
    `${C}service-vocabulary-source-migration-candidate-2026-08-06-2.json`,
    "utf8"
  )
)
const matrix = JSON.parse(
  readFileSync(
    "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json",
    "utf8"
  )
)
const vocabulary = JSON.parse(
  readFileSync(
    `${C}service-vocabularies-vnext-curation-candidate-2026-08-06-2.json`,
    "utf8"
  )
)
const predecessor = JSON.parse(
  readFileSync(
    `${C}service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json`,
    "utf8"
  )
)
const sourceIds = matrix.waves.find(
  (wave) => wave.waveId === "B2A3-W4"
).sourceSkillIds
const digest = createHash("sha256")
  .update([...sourceIds].sort().join("\n"))
  .digest("hex")
if (
  sourceIds.length !== 124 ||
  digest !== "638869b70f87a873e3866572be833998708a0d553c8c00865073336f98a1585c"
)
  throw new Error("W4 partition authority drift")

// One deliberately authored tuple per source: action, target, registry, role, reason, source-specific meaning.
const R = (action, targetId, registry, semanticRole, reasonCode, meaning) => ({
  action,
  targetId,
  registry,
  semanticRole,
  reasonCode,
  meaning,
})
const D = (reasonCode, meaning) => ({ defer: true, reasonCode, meaning })
const S = {
  "skill_academic-writing": R(
    "MAP",
    "skill.academic-writing",
    "skills",
    "capability",
    "ACADEMIC_WRITING_CAPABILITY",
    "writing scholarly prose, distinct from a subject or guaranteed academic outcome"
  ),
  "skill_ad-copy": R(
    "MAP",
    "deliverable.ad-copy",
    "deliverables",
    "deliverable",
    "AD_COPY_OUTPUT",
    "advertising copy as a concrete writing output, not campaign strategy"
  ),
  skill_algorithms: D(
    "ALGORITHMS_SUBJECT_CONTEXT_POLICY",
    "Algorithms names an education/technical subject; W4 has no approved subject-context registry and must not duplicate frozen technical authority"
  ),
  "skill_api-documentation": R(
    "MAP",
    "deliverable.api-documentation",
    "deliverables",
    "deliverable",
    "API_DOCUMENTATION_OUTPUT",
    "API documentation as a writing output while API engineering remains frozen technical authority"
  ),
  "skill_app-translation": R(
    "MAP",
    "skill.translation",
    "skills",
    "capability",
    "APP_TRANSLATION_CAPABILITY",
    "translation applied to app content; app is delivery/domain context rather than a new language identity"
  ),
  "skill_arabic-conversation": R(
    "MAP",
    "skill.conversation-practice",
    "skills",
    "capability",
    "ARABIC_CONVERSATION_COMPOSITION",
    "conversation practice composed with Arabic natural-language context"
  ),
  "skill_arabic-language": D(
    "ARABIC_SUBJECT_CONTEXT_POLICY",
    "Arabic Language is a natural-language/education subject noun, not by itself a provider capability; subject composition policy is required"
  ),
  "skill_arabic-proofreading": R(
    "MAP",
    "skill.proofreading",
    "skills",
    "capability",
    "ARABIC_PROOFREADING_COMPOSITION",
    "proofreading capability composed with Arabic output-language context"
  ),
  "skill_arabic-to-english": R(
    "MAP",
    "skill.translation",
    "skills",
    "capability",
    "ARABIC_ENGLISH_DIRECTIONAL_TRANSLATION",
    "translation with explicit Arabic source-language and English target-language roles"
  ),
  "skill_arabic-writing": R(
    "MAP",
    "skill.writing",
    "skills",
    "capability",
    "ARABIC_WRITING_COMPOSITION",
    "general writing capability composed with Arabic output-language context"
  ),
  "skill_article-writing": R(
    "MAP",
    "deliverable.article",
    "deliverables",
    "deliverable",
    "ARTICLE_OUTPUT",
    "an article as the selected writing output"
  ),
  "skill_assignment-help": D(
    "ASSIGNMENT_HELP_ACADEMIC_INTEGRITY_POLICY",
    "Assignment Help can mean legitimate tutoring or impermissible completion on a learner's behalf; academic-integrity policy must distinguish them"
  ),
  "skill_ats-resume": R(
    "MAP",
    "deliverable.ats-resume",
    "deliverables",
    "deliverable",
    "ATS_RESUME_OUTPUT",
    "an ATS-oriented resume deliverable without claiming platform acceptance or hiring outcome"
  ),
  "skill_birthday-party-planning": R(
    "MAP",
    "skill.birthday-party-planning",
    "skills",
    "capability",
    "BIRTHDAY_EVENT_PLANNING",
    "planning a birthday event as a local-service capability; location remains runtime composition"
  ),
  "skill_blog-writing": R(
    "MAP",
    "deliverable.blog-post",
    "deliverables",
    "deliverable",
    "BLOG_POST_OUTPUT",
    "a blog post as a general writing output, outside W2 content strategy"
  ),
  "skill_body-recomposition": D(
    "BODY_RECOMPOSITION_SAFETY_EVIDENCE_POLICY",
    "Body Recomposition may entail health, nutrition, and exercise guidance; evidence and safety policy must precede a provider capability"
  ),
  "skill_brand-voice": R(
    "MAP",
    "skill.brand-voice-writing",
    "skills",
    "capability",
    "BRAND_VOICE_WRITING_BOUNDARY",
    "applying a defined brand voice in copy; brand strategy remains W2 authority"
  ),
  "skill_budget-planning": D(
    "BUDGET_PLANNING_DOMAIN_BOUNDARY",
    "Budget Planning is ambiguous between personal lifestyle guidance and regulated/professional financial work; domain and evidence policy are required"
  ),
  "skill_budget-travel": R(
    "MAP",
    "specialization.budget-travel",
    "specializations",
    "specialization",
    "BUDGET_TRAVEL_SPECIALIZATION",
    "budget-conscious travel planning specialization without price guarantees"
  ),
  "skill_business-coaching": R(
    "MAP",
    "skill.business-coaching",
    "skills",
    "capability",
    "BUSINESS_COACHING_CAPABILITY",
    "business coaching as guidance rather than W2 consulting strategy or promised outcomes"
  ),
  skill_calculus: D(
    "CALCULUS_SUBJECT_CONTEXT_POLICY",
    "Calculus is an education subject, not a standalone provider capability; an approved subject relationship is absent"
  ),
  "skill_capsule-wardrobe": R(
    "MAP",
    "deliverable.capsule-wardrobe-plan",
    "deliverables",
    "deliverable",
    "CAPSULE_WARDROBE_OUTPUT",
    "a capsule wardrobe plan as a styling deliverable"
  ),
  "skill_career-coaching": R(
    "MAP",
    "skill.career-coaching",
    "skills",
    "capability",
    "CAREER_COACHING_CAPABILITY",
    "career coaching without credential or employment-outcome claims"
  ),
  "skill_career-guidance": R(
    "MAP",
    "skill.career-guidance",
    "skills",
    "capability",
    "CAREER_GUIDANCE_CAPABILITY",
    "career information and guidance, kept distinct from an ongoing coaching engagement"
  ),
  "skill_chemistry-tutoring": D(
    "CHEMISTRY_TUTORING_SUBJECT_POLICY",
    "Chemistry Tutoring combines tutoring with a subject identity, but current authority lacks a finite education-subject relationship"
  ),
  "skill_citation-formatting": R(
    "MAP",
    "skill.citation-formatting",
    "skills",
    "capability",
    "CITATION_FORMATTING_CAPABILITY",
    "formatting citations to a supplied style without asserting research authorship"
  ),
  "skill_color-analysis": R(
    "MAP",
    "skill.personal-color-analysis",
    "skills",
    "capability",
    "PERSONAL_COLOR_ANALYSIS",
    "personal styling color analysis, distinct from W1 production color grading"
  ),
  "skill_conversational-practice": R(
    "MAP",
    "skill.conversation-practice",
    "skills",
    "capability",
    "CONVERSATION_PRACTICE_CAPABILITY",
    "language conversation practice with the language selected separately"
  ),
  "skill_copy-editing": R(
    "MAP",
    "skill.copy-editing",
    "skills",
    "capability",
    "EXACT_COPY_EDITING_CAPABILITY",
    "the existing exact copy-editing capability"
  ),
  skill_copywriting: R(
    "MAP",
    "skill.copywriting",
    "skills",
    "capability",
    "GENERAL_COPYWRITING_CAPABILITY",
    "general copywriting execution while commercial content strategy remains W2"
  ),
  "skill_corporate-event": R(
    "MAP",
    "specialization.corporate-event-planning",
    "specializations",
    "specialization",
    "CORPORATE_EVENT_SPECIALIZATION",
    "corporate events as an event-planning specialization"
  ),
  "skill_corporate-events": R(
    "MERGE",
    "specialization.corporate-event-planning",
    "specializations",
    "specialization",
    "CORPORATE_EVENTS_LITERAL_VARIANT",
    "the plural lexical variant of the same corporate-event planning specialization"
  ),
  "skill_cover-letter": R(
    "MAP",
    "deliverable.cover-letter",
    "deliverables",
    "deliverable",
    "COVER_LETTER_OUTPUT",
    "a cover letter as a career-document output"
  ),
  "skill_cv-writing": R(
    "MAP",
    "skill.resume-writing",
    "skills",
    "capability",
    "CV_RESUME_WRITING_CAPABILITY",
    "CV/resume writing as one regional naming family"
  ),
  "skill_data-communications": D(
    "DATA_COMMUNICATIONS_SUBJECT_CONTEXT_POLICY",
    "Data Communications is a technical education subject; W4 must not duplicate the frozen technical vocabulary as a skill"
  ),
  "skill_data-structures": D(
    "DATA_STRUCTURES_SUBJECT_CONTEXT_POLICY",
    "Data Structures is a technical education subject; an approved tutoring-plus-subject composition is absent"
  ),
  skill_editing: R(
    "MAP",
    "skill.text-editing",
    "skills",
    "capability",
    "GENERAL_TEXT_EDITING",
    "general text editing, distinct from video/audio editing in W1"
  ),
  "skill_email-copy": R(
    "MAP",
    "deliverable.email-copy",
    "deliverables",
    "deliverable",
    "EMAIL_COPY_OUTPUT",
    "email copy as a writing output, not email-marketing strategy"
  ),
  "skill_english-conversation": R(
    "MAP",
    "skill.conversation-practice",
    "skills",
    "capability",
    "ENGLISH_CONVERSATION_COMPOSITION",
    "conversation practice composed with English natural-language context"
  ),
  "skill_english-language": D(
    "ENGLISH_SUBJECT_CONTEXT_POLICY",
    "English Language is a natural-language/education subject noun, not by itself a provider capability; subject composition policy is required"
  ),
  "skill_english-proofreading": R(
    "MAP",
    "skill.proofreading",
    "skills",
    "capability",
    "ENGLISH_PROOFREADING_COMPOSITION",
    "proofreading capability composed with English output-language context"
  ),
  "skill_english-to-arabic": R(
    "MAP",
    "skill.translation",
    "skills",
    "capability",
    "ENGLISH_ARABIC_DIRECTIONAL_TRANSLATION",
    "translation with explicit English source-language and Arabic target-language roles"
  ),
  "skill_english-tutoring": R(
    "MAP",
    "skill.tutoring",
    "skills",
    "capability",
    "ENGLISH_TUTORING_COMPOSITION",
    "tutoring capability composed with English natural-language context"
  ),
  "skill_english-writing": R(
    "MAP",
    "skill.writing",
    "skills",
    "capability",
    "ENGLISH_WRITING_COMPOSITION",
    "general writing capability composed with English output-language context"
  ),
  "skill_event-planning": R(
    "MAP",
    "skill.event-planning",
    "skills",
    "capability",
    "EVENT_PLANNING_CAPABILITY",
    "event planning capability; venue and locality remain contextual"
  ),
  "skill_fact-checking": R(
    "MAP",
    "skill.fact-checking",
    "skills",
    "capability",
    "FACT_CHECKING_CAPABILITY",
    "checking factual claims against supplied/identified sources without guaranteeing truth"
  ),
  "skill_family-travel": R(
    "MAP",
    "specialization.family-travel",
    "specializations",
    "specialization",
    "FAMILY_TRAVEL_SPECIALIZATION",
    "family travel planning specialization"
  ),
  "skill_fitness-coaching": D(
    "FITNESS_COACHING_SAFETY_EVIDENCE_POLICY",
    "Fitness Coaching can require safety screening and professional evidence; taxonomy cannot imply qualification before policy exists"
  ),
  "skill_flight-booking": R(
    "MAP",
    "skill.flight-booking-assistance",
    "skills",
    "capability",
    "FLIGHT_BOOKING_ASSISTANCE",
    "booking assistance without acting as carrier or guaranteeing fares/availability"
  ),
  skill_formatting: R(
    "MAP",
    "skill.document-formatting",
    "skills",
    "capability",
    "DOCUMENT_FORMATTING_CAPABILITY",
    "formatting written documents rather than an unspecified visual-production task"
  ),
  skill_ghostwriting: R(
    "MAP",
    "skill.ghostwriting",
    "skills",
    "capability",
    "GHOSTWRITING_CAPABILITY",
    "ghostwriting subject to later authorship disclosure in the engagement"
  ),
  "skill_goal-setting": R(
    "MAP",
    "skill.goal-setting-coaching",
    "skills",
    "capability",
    "GOAL_SETTING_COACHING",
    "facilitating goal definition without outcome guarantees"
  ),
  skill_grammar: D(
    "GRAMMAR_SUBJECT_CONTEXT_POLICY",
    "Grammar is a language subject/context noun; it needs finite teaching/assessment composition rather than a new standalone skill"
  ),
  "skill_home-workout": D(
    "HOME_WORKOUT_SAFETY_DELIVERABLE_POLICY",
    "Home Workout may mean a workout plan or live fitness instruction and carries safety implications; deliverable and evidence policy are unresolved"
  ),
  "skill_honeymoon-planning": R(
    "MAP",
    "skill.honeymoon-planning",
    "skills",
    "capability",
    "HONEYMOON_PLANNING_CAPABILITY",
    "honeymoon itinerary planning without booking or visa guarantees"
  ),
  "skill_hotel-booking": R(
    "MAP",
    "skill.hotel-booking-assistance",
    "skills",
    "capability",
    "HOTEL_BOOKING_ASSISTANCE",
    "lodging booking assistance without guaranteeing inventory or supplier performance"
  ),
  skill_ielts: D(
    "IELTS_EXAM_CONTEXT_POLICY",
    "IELTS is an exam identity, not a provider capability; W4 has no approved exam-context registry"
  ),
  "skill_ielts-speaking": D(
    "IELTS_SPEAKING_EXAM_CONTEXT_POLICY",
    "IELTS Speaking combines exam and section context with preparation; finite exam-section composition is not yet authoritative"
  ),
  "skill_interview-prep": R(
    "MAP",
    "skill.interview-preparation",
    "skills",
    "capability",
    "INTERVIEW_PREPARATION_CAPABILITY",
    "interview preparation without employment-outcome guarantees"
  ),
  skill_itinerary: R(
    "MAP",
    "deliverable.travel-itinerary",
    "deliverables",
    "deliverable",
    "TRAVEL_ITINERARY_OUTPUT",
    "a travel itinerary as an output"
  ),
  "skill_itinerary-planning": R(
    "MAP",
    "skill.itinerary-planning",
    "skills",
    "capability",
    "ITINERARY_PLANNING_CAPABILITY",
    "the planning capability, kept distinct from the itinerary deliverable"
  ),
  "skill_java-tutoring": R(
    "MAP",
    "skill.tutoring",
    "skills",
    "capability",
    "JAVA_TUTORING_TECHNICAL_CONTEXT",
    "tutoring composed with the frozen Java programming-language identity"
  ),
  "skill_javascript-tutoring": R(
    "MAP",
    "skill.tutoring",
    "skills",
    "capability",
    "JAVASCRIPT_TUTORING_TECHNICAL_CONTEXT",
    "tutoring composed with the frozen JavaScript programming-language identity"
  ),
  "skill_landing-page-copy": R(
    "MAP",
    "deliverable.landing-page-copy",
    "deliverables",
    "deliverable",
    "LANDING_PAGE_COPY_OUTPUT",
    "landing-page copy output while optimization/strategy remains W2"
  ),
  "skill_legal-translation": D(
    "LEGAL_TRANSLATION_EVIDENCE_POLICY",
    "Legal Translation may require jurisdiction-specific credentials; provider-evidence and regulatory policy must precede activation"
  ),
  "skill_life-coaching": R(
    "MAP",
    "skill.life-coaching",
    "skills",
    "capability",
    "LIFE_COACHING_CAPABILITY",
    "non-clinical life coaching without qualification or outcome claims"
  ),
  "skill_line-editing": R(
    "MAP",
    "skill.line-editing",
    "skills",
    "capability",
    "LINE_EDITING_CAPABILITY",
    "line-level prose editing, distinct from copy editing and proofreading"
  ),
  "skill_linear-algebra": D(
    "LINEAR_ALGEBRA_SUBJECT_CONTEXT_POLICY",
    "Linear Algebra is an education subject, not a provider capability; subject composition authority is absent"
  ),
  "skill_linkedin-optimization": R(
    "MAP",
    "skill.linkedin-profile-optimization",
    "skills",
    "capability",
    "LINKEDIN_PROFILE_OPTIMIZATION",
    "optimizing an existing LinkedIn profile as a capability, not the profile document itself"
  ),
  "skill_linkedin-profile": R(
    "MAP",
    "deliverable.linkedin-profile",
    "deliverables",
    "deliverable",
    "LINKEDIN_PROFILE_OUTPUT",
    "a LinkedIn profile text package as a deliverable, distinct despite the colliding Arabic source label"
  ),
  "skill_literature-review": R(
    "MAP",
    "deliverable.literature-review",
    "deliverables",
    "deliverable",
    "LITERATURE_REVIEW_OUTPUT",
    "a literature-review output without claiming original research findings"
  ),
  skill_localization: R(
    "MAP",
    "skill.localization",
    "skills",
    "capability",
    "EXACT_LOCALIZATION_CAPABILITY",
    "the existing exact localization capability; locale/language is relationship context"
  ),
  "skill_macro-tracking": D(
    "MACRO_TRACKING_HEALTH_DATA_POLICY",
    "Macro Tracking involves nutrition targets and potentially health data; scope, safety, and evidence policy are required"
  ),
  "skill_math-tutoring": D(
    "MATH_TUTORING_SUBJECT_POLICY",
    "Math Tutoring combines tutoring with a broad subject identity; the finite subject relationship is not yet authoritative"
  ),
  "skill_meal-plan": D(
    "MEAL_PLAN_NUTRITION_EVIDENCE_POLICY",
    "Meal Plan can be a general planning deliverable or regulated nutrition advice; evidence and safety boundaries are unresolved"
  ),
  "skill_medical-translation": D(
    "MEDICAL_TRANSLATION_EVIDENCE_POLICY",
    "Medical Translation is safety-sensitive and may require specialized evidence; taxonomy must not imply qualification"
  ),
  "skill_modest-fashion": R(
    "MAP",
    "specialization.modest-fashion",
    "specializations",
    "specialization",
    "MODEST_FASHION_SPECIALIZATION",
    "modest-fashion context as a styling specialization"
  ),
  "skill_muscle-gain": D(
    "MUSCLE_GAIN_SAFETY_EVIDENCE_POLICY",
    "Muscle Gain may entail exercise and nutrition prescriptions; provider evidence and safety policy are required"
  ),
  skill_networking: D(
    "NETWORKING_IDENTITY_AMBIGUITY",
    "Networking is ambiguous between professional relationship-building and computer networking education; the source cannot be safely canonicalized"
  ),
  "skill_nutrition-plan": D(
    "NUTRITION_PLAN_REGULATORY_POLICY",
    "Nutrition Plan may constitute regulated or safety-sensitive dietary advice; evidence/authorization policy is required"
  ),
  "skill_outfit-planning": R(
    "MAP",
    "skill.outfit-planning",
    "skills",
    "capability",
    "OUTFIT_PLANNING_CAPABILITY",
    "planning outfits as a styling service"
  ),
  "skill_personal-development": R(
    "MAP",
    "specialization.personal-development-coaching",
    "specializations",
    "specialization",
    "PERSONAL_DEVELOPMENT_COACHING_SPECIALIZATION",
    "personal-development context as a non-clinical coaching specialization"
  ),
  "skill_personal-styling": R(
    "MAP",
    "skill.personal-styling",
    "skills",
    "capability",
    "PERSONAL_STYLING_CAPABILITY",
    "personal styling capability; in-person availability remains delivery context"
  ),
  "skill_physics-tutoring": D(
    "PHYSICS_TUTORING_SUBJECT_POLICY",
    "Physics Tutoring combines tutoring with a subject identity, but no approved finite subject relationship exists"
  ),
  "skill_press-release": R(
    "MAP",
    "deliverable.press-release",
    "deliverables",
    "deliverable",
    "PRESS_RELEASE_OUTPUT",
    "a press-release writing output, not PR distribution or strategy"
  ),
  "skill_product-descriptions": R(
    "MAP",
    "deliverable.product-descriptions",
    "deliverables",
    "deliverable",
    "PRODUCT_DESCRIPTION_OUTPUT",
    "product-description copy as a writing deliverable"
  ),
  skill_productivity: R(
    "MAP",
    "skill.productivity-coaching",
    "skills",
    "capability",
    "PRODUCTIVITY_COACHING_CAPABILITY",
    "productivity coaching without guaranteed performance outcomes"
  ),
  skill_pronunciation: R(
    "MAP",
    "skill.pronunciation-coaching",
    "skills",
    "capability",
    "PRONUNCIATION_COACHING_CAPABILITY",
    "pronunciation instruction with language selected separately"
  ),
  skill_proofreading: R(
    "MAP",
    "skill.proofreading",
    "skills",
    "capability",
    "PROOFREADING_CAPABILITY",
    "general proofreading as a provider capability"
  ),
  "skill_public-speaking": R(
    "MAP",
    "skill.public-speaking-coaching",
    "skills",
    "capability",
    "PUBLIC_SPEAKING_COACHING",
    "public-speaking coaching without certification or outcome claims"
  ),
  "skill_python-tutoring": R(
    "MAP",
    "skill.tutoring",
    "skills",
    "capability",
    "PYTHON_TUTORING_TECHNICAL_CONTEXT",
    "tutoring composed with the frozen Python programming-language identity"
  ),
  "skill_quant-prep": D(
    "QUANT_PREP_EXAM_SCOPE_POLICY",
    "Quant Prep does not identify which exam or curriculum is intended; exam/subject scope must be resolved"
  ),
  skill_research: R(
    "MAP",
    "skill.research-methods",
    "skills",
    "capability",
    "RESEARCH_METHODS_CAPABILITY",
    "general research methods capability, not a guaranteed research result"
  ),
  "skill_research-writing": R(
    "MAP",
    "skill.research-writing",
    "skills",
    "capability",
    "RESEARCH_WRITING_CAPABILITY",
    "writing from research materials, distinct from performing the research itself"
  ),
  "skill_resume-writing": R(
    "MERGE",
    "skill.resume-writing",
    "skills",
    "capability",
    "RESUME_CV_WRITING_VARIANT",
    "the Resume naming variant of the same CV/resume writing capability"
  ),
  "skill_sales-copy": R(
    "MAP",
    "deliverable.sales-copy",
    "deliverables",
    "deliverable",
    "SALES_COPY_OUTPUT",
    "sales copy as a writing output while sales strategy remains W2"
  ),
  skill_sat: D(
    "SAT_EXAM_CONTEXT_POLICY",
    "SAT is an exam identity, not a provider capability; an approved exam-context registry is absent"
  ),
  skill_scriptwriting: R(
    "MAP",
    "skill.scriptwriting",
    "skills",
    "capability",
    "SCRIPTWRITING_CAPABILITY",
    "scriptwriting capability; audiovisual production remains W1"
  ),
  "skill_seo-writing": R(
    "MAP",
    "skill.seo-writing",
    "skills",
    "capability",
    "SEO_WRITING_EXECUTION_BOUNDARY",
    "writing optimized copy while SEO strategy and measurement remain W2"
  ),
  "skill_sop-documentation": R(
    "MAP",
    "deliverable.standard-operating-procedure",
    "deliverables",
    "deliverable",
    "SOP_DOCUMENTATION_OUTPUT",
    "a documented standard operating procedure as an output"
  ),
  "skill_speaking-practice": R(
    "MAP",
    "skill.speaking-practice",
    "skills",
    "capability",
    "SPEAKING_PRACTICE_CAPABILITY",
    "language speaking practice with language selected separately"
  ),
  "skill_strength-training": D(
    "STRENGTH_TRAINING_SAFETY_EVIDENCE_POLICY",
    "Strength Training may involve physical instruction and injury risk; delivery, screening, and evidence policy are required"
  ),
  skill_subtitling: R(
    "MAP",
    "skill.subtitling",
    "skills",
    "capability",
    "SUBTITLING_LANGUAGE_CAPABILITY",
    "creating timed subtitles as language work; video editing remains W1"
  ),
  skill_summarization: R(
    "MAP",
    "skill.summarization",
    "skills",
    "capability",
    "SUMMARIZATION_CAPABILITY",
    "producing concise summaries from supplied material"
  ),
  "skill_technical-translation": R(
    "MAP",
    "skill.technical-translation",
    "skills",
    "capability",
    "TECHNICAL_TRANSLATION_CAPABILITY",
    "translation of technical material without duplicating technical engineering capabilities"
  ),
  "skill_technical-writing": R(
    "MAP",
    "skill.technical-writing",
    "skills",
    "capability",
    "EXACT_TECHNICAL_WRITING_CAPABILITY",
    "the existing exact technical-writing capability"
  ),
  "skill_thesis-help": D(
    "THESIS_HELP_ACADEMIC_INTEGRITY_POLICY",
    "Thesis Help can mean legitimate coaching/editing or impermissible authorship; academic-integrity policy must distinguish them"
  ),
  "skill_time-management": R(
    "MAP",
    "skill.time-management-coaching",
    "skills",
    "capability",
    "TIME_MANAGEMENT_COACHING",
    "time-management coaching without productivity guarantees"
  ),
  skill_toefl: D(
    "TOEFL_EXAM_CONTEXT_POLICY",
    "TOEFL is an exam identity, not a provider capability; approved exam-context composition is absent"
  ),
  skill_transcription: R(
    "MAP",
    "skill.transcription",
    "skills",
    "capability",
    "TRANSCRIPTION_CAPABILITY",
    "transcribing recorded speech into text; language can be selected separately"
  ),
  skill_translation: R(
    "MAP",
    "skill.translation",
    "skills",
    "capability",
    "EXACT_TRANSLATION_CAPABILITY",
    "the existing exact general translation capability"
  ),
  "skill_travel-planning": R(
    "MAP",
    "skill.travel-planning",
    "skills",
    "capability",
    "TRAVEL_PLANNING_CAPABILITY",
    "travel planning without booking, visa, price, or availability guarantees"
  ),
  "skill_user-manuals": R(
    "MAP",
    "deliverable.user-manual",
    "deliverables",
    "deliverable",
    "USER_MANUAL_OUTPUT",
    "a user manual as a technical-writing deliverable"
  ),
  "skill_ux-microcopy": R(
    "MAP",
    "deliverable.ux-microcopy",
    "deliverables",
    "deliverable",
    "UX_MICROCOPY_OUTPUT",
    "interface microcopy as a writing output; UX design remains W1"
  ),
  "skill_ux-writing": R(
    "MAP",
    "skill.ux-writing",
    "skills",
    "capability",
    "UX_WRITING_CAPABILITY",
    "UX writing capability, distinct from UX design authority"
  ),
  "skill_vendor-coordination": R(
    "MAP",
    "skill.event-vendor-coordination",
    "skills",
    "capability",
    "EVENT_VENDOR_COORDINATION",
    "coordinating event vendors without representing supplier licensing or performance"
  ),
  "skill_visa-guidance": D(
    "VISA_GUIDANCE_LEGAL_AUTHORIZATION_POLICY",
    "Visa Guidance may cross into regulated immigration/legal advice; jurisdiction and authorization policy are required"
  ),
  "skill_wardrobe-audit": R(
    "MAP",
    "skill.wardrobe-audit",
    "skills",
    "capability",
    "WARDROBE_AUDIT_CAPABILITY",
    "reviewing an existing wardrobe as a styling capability"
  ),
  "skill_wardrobe-consultation": R(
    "MAP",
    "skill.wardrobe-consultation",
    "skills",
    "capability",
    "WARDROBE_CONSULTATION_CAPABILITY",
    "wardrobe consultation, kept distinct from the audit activity"
  ),
  "skill_website-copy": R(
    "MAP",
    "deliverable.website-copy",
    "deliverables",
    "deliverable",
    "WEBSITE_COPY_OUTPUT",
    "website copy as a writing output; website implementation remains W3"
  ),
  "skill_website-translation": R(
    "MAP",
    "skill.translation",
    "skills",
    "capability",
    "WEBSITE_TRANSLATION_PLATFORM_CONTEXT",
    "translation composed with existing web platform context"
  ),
  "skill_wedding-planning": R(
    "MAP",
    "skill.wedding-planning",
    "skills",
    "capability",
    "WEDDING_PLANNING_CAPABILITY",
    "wedding planning as a local-service capability; venue/location is separate context"
  ),
  "skill_weight-loss": D(
    "WEIGHT_LOSS_SAFETY_EVIDENCE_POLICY",
    "Weight Loss may involve medical, nutrition, and exercise guidance; safety and professional-evidence policy are required"
  ),
  "skill_writing-practice": R(
    "MAP",
    "skill.writing-practice",
    "skills",
    "capability",
    "WRITING_PRACTICE_CAPABILITY",
    "guided language-writing practice with language selected separately"
  ),
}
if (Object.keys(S).length !== 124 || sourceIds.some((id) => !S[id]))
  throw new Error("W4 requires one authored disposition per source")

const relationSpecs = {
  "skill_arabic-conversation": [
    [
      "arabic-conversation-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.conversation-practice", "natural-language.arabic"],
      "output-language",
    ],
  ],
  "skill_arabic-proofreading": [
    [
      "arabic-proofreading-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.proofreading", "natural-language.arabic"],
      "output-language",
    ],
  ],
  "skill_arabic-to-english": [
    [
      "arabic-english-source-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.translation", "natural-language.arabic"],
      "source-language",
    ],
    [
      "arabic-english-target-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.translation", "natural-language.english"],
      "target-language",
    ],
  ],
  "skill_arabic-writing": [
    [
      "arabic-writing-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.writing", "natural-language.arabic"],
      "output-language",
    ],
  ],
  "skill_english-conversation": [
    [
      "english-conversation-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.conversation-practice", "natural-language.english"],
      "output-language",
    ],
  ],
  "skill_english-proofreading": [
    [
      "english-proofreading-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.proofreading", "natural-language.english"],
      "output-language",
    ],
  ],
  "skill_english-to-arabic": [
    [
      "english-arabic-source-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.translation", "natural-language.english"],
      "source-language",
    ],
    [
      "english-arabic-target-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.translation", "natural-language.arabic"],
      "target-language",
    ],
  ],
  "skill_english-tutoring": [
    [
      "english-tutoring-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.tutoring", "natural-language.english"],
      "output-language",
    ],
  ],
  "skill_english-writing": [
    [
      "english-writing-language",
      "CAPABILITY_AND_NATURAL_LANGUAGE",
      ["skill.writing", "natural-language.english"],
      "output-language",
    ],
  ],
  "skill_java-tutoring": [
    [
      "java-tutoring-technical-context",
      "CAPABILITY_AND_TECHNICAL_CONTEXT",
      ["skill.tutoring", "programming-language.java"],
    ],
  ],
  "skill_javascript-tutoring": [
    [
      "javascript-tutoring-technical-context",
      "CAPABILITY_AND_TECHNICAL_CONTEXT",
      ["skill.tutoring", "programming-language.javascript"],
    ],
  ],
  "skill_linkedin-optimization": [
    [
      "linkedin-profile-optimization-platform",
      "CAPABILITY_AND_PLATFORM",
      ["skill.linkedin-profile-optimization", "platform.linkedin"],
    ],
  ],
  "skill_linkedin-profile": [
    [
      "linkedin-profile-deliverable-platform",
      "DELIVERABLE_AND_PLATFORM",
      ["deliverable.linkedin-profile", "platform.linkedin"],
    ],
  ],
  "skill_python-tutoring": [
    [
      "python-tutoring-technical-context",
      "CAPABILITY_AND_TECHNICAL_CONTEXT",
      ["skill.tutoring", "programming-language.python"],
    ],
  ],
  "skill_website-translation": [
    [
      "website-translation-web-platform",
      "CAPABILITY_AND_PLATFORM",
      ["skill.translation", "platform.web"],
    ],
  ],
}

const rows = new Map(
  migration.mappings.map((item) => [item.sourceSkillId, item])
)
const decisions = sourceIds.map((sourceSkillId) => {
  const row = rows.get(sourceSkillId)
  const spec = S[sourceSkillId]
  const relationships = (relationSpecs[sourceSkillId] ?? []).map(
    ([relationshipId, relationshipType, memberIds, contextRole]) => ({
      relationshipId,
      relationshipType,
      memberIds,
      ...(contextRole ? { contextRole } : {}),
    })
  )
  if (spec.defer) {
    const rationale = `${row.sourceLabels.en}: ${spec.meaning}. This remains deferred until the named policy can represent the marketplace meaning without implying capability, credential, authorization, or outcome.`
    return {
      ...row,
      legacySourceType: row.sourceType,
      previousAction: row.proposedAction,
      previousTargetIds: row.targetIds,
      decisionStatus: "DEFERRED_EDITORIAL",
      proposedAction: "REVIEW_REQUIRED",
      targetIds: [],
      targetRegistry: null,
      targetLayers: [],
      confidence: "EDITORIAL_REVIEW_REQUIRED",
      reasonCode: spec.reasonCode,
      rationale,
      evidenceKind: "EDITORIAL_JUDGMENT",
      evidenceReference: review,
      nativeReviewRequired: true,
      editorialReviewRequired: true,
      relationshipRequirements: [],
      notes: `W4 individual fail-closed decision (${spec.reasonCode}); Arabic remains native-review-gated.`,
    }
  }
  return {
    ...row,
    legacySourceType: row.sourceType,
    previousAction: row.proposedAction,
    previousTargetIds: row.targetIds,
    decisionStatus: "RESOLVED_CANDIDATE",
    proposedAction: spec.action,
    targetIds: [spec.targetId],
    targetRegistry: spec.registry,
    targetLayers: [
      {
        targetId: spec.targetId,
        registry: spec.registry,
        semanticRole: spec.semanticRole,
      },
    ],
    confidence: "MEDIUM",
    reasonCode: spec.reasonCode,
    rationale: `${row.sourceLabels.en} is individually curated as ${spec.meaning}. Context is composed relationally and is not promoted into a duplicate migration target.`,
    evidenceKind: "EDITORIAL_JUDGMENT",
    evidenceReference: review,
    nativeReviewRequired: true,
    editorialReviewRequired: false,
    relationshipRequirements: relationships,
    notes: `W4 individual semantic decision (${spec.reasonCode}); Arabic remains candidate wording.`,
  }
})

const existing = new Set(
  Object.values(vocabulary.registries)
    .flat()
    .map((item) => item.id)
)
const contributors = new Map()
for (const d of decisions.filter(
  (item) => item.decisionStatus === "RESOLVED_CANDIDATE"
))
  contributors.set(d.targetIds[0], [
    ...(contributors.get(d.targetIds[0]) ?? []),
    d.sourceSkillId,
  ])
const targetLabels = {
  "skill.conversation-practice": { en: "Conversation Practice", ar: "محادثة" },
  "skill.proofreading": { en: "Proofreading", ar: "تدقيق لغوي" },
  "skill.resume-writing": {
    en: "Resume and CV Writing",
    ar: "كتابة سيرة ذاتية",
  },
  "skill.tutoring": { en: "Tutoring", ar: "دروس خصوصية" },
  "skill.writing": { en: "Writing", ar: "كتابة" },
  "specialization.corporate-event-planning": {
    en: "Corporate Event Planning",
    ar: "تخطيط فعاليات الشركات",
  },
}
const targetOperations = [...contributors]
  .filter(([targetId]) => !existing.has(targetId))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([targetId, sourceDecisionIds]) => {
    const d = decisions.find(
      (item) => item.sourceSkillId === sourceDecisionIds[0]
    )
    const labels = targetLabels[targetId] ?? d.sourceLabels
    return {
      operation: "ADD",
      targetId,
      registry: d.targetRegistry,
      labels,
      aliases: { en: [], ar: [] },
      applicableCategoryKeys: [
        ...new Set(
          sourceDecisionIds.flatMap((id) => rows.get(id).categoryApplicability)
        ),
      ].sort(),
      nativeReviewRequired: true,
      provenance: d.provenance,
      sourceDecisionIds,
      reason: `${labels.en} is the source-order-independent W4 ${d.targetLayers[0].semanticRole} identity supported by the exact contributor set.`,
    }
  })
const relationshipOperations = Object.entries(relationSpecs).flatMap(
  ([sourceDecisionId, specs]) =>
    specs.map(([relationshipId, relationshipType, memberIds, contextRole]) => ({
      relationshipId,
      relationshipType,
      memberIds,
      ...(contextRole ? { contextRole } : {}),
      sourceDecisionIds: [sourceDecisionId],
      reason: `${rows.get(sourceDecisionId).sourceLabels.en} requires finite ${contextRole ?? relationshipType} composition without creating a context target.`,
    }))
)
const queue = decisions
  .filter((d) => d.decisionStatus === "DEFERRED_EDITORIAL")
  .map((d) => ({
    sourceSkillId: d.sourceSkillId,
    reasonCode: d.reasonCode,
    rationale: d.rationale,
    nativeReviewRequired: true,
  }))
const actionKeys = [
  "RETAIN_AS_CAPABILITY",
  "MAP",
  "MERGE",
  "SPLIT",
  "DEPRECATE",
  "REVIEW_REQUIRED",
]
const confidenceKeys = [
  "DETERMINISTIC",
  "HIGH",
  "MEDIUM",
  "LOW",
  "EDITORIAL_REVIEW_REQUIRED",
]
const summary = {
  sourceSkillCount: decisions.length,
  resolvedCandidateCount: decisions.filter(
    (d) => d.decisionStatus === "RESOLVED_CANDIDATE"
  ).length,
  deferredEditorialCount: queue.length,
  actionCounts: Object.fromEntries(
    actionKeys.map((k) => [
      k,
      decisions.filter((d) => d.proposedAction === k).length,
    ])
  ),
  confidenceCounts: Object.fromEntries(
    confidenceKeys.map((k) => [
      k,
      decisions.filter((d) => d.confidence === k).length,
    ])
  ),
  targetAddCount: targetOperations.length,
  targetAmendCount: 0,
  targetDeprecateCount: 0,
  relationshipOperationCount: relationshipOperations.length,
  arabicNativeReviewCount: decisions.length,
  editorialQueueCount: queue.length,
  publishReadyCount: 0,
}
const scope = {
  waveId: "B2A3-W4",
  domain:
    "Writing, Language, Education, Coaching, Lifestyle and Local Services",
  sourceTypes: ["topic"],
  sourceSkillIds: sourceIds,
  sourceSkillCount: sourceIds.length,
  sourceScopeDigestSha256: digest,
  sourceScopeDigestCanonicalization:
    "Extract sourceSkillId values, require ASCII, sort ascending by Unicode code unit, join with U+000A LF and no trailing newline, encode UTF-8, then emit lowercase SHA-256 hexadecimal.",
  technicalSourceScopeDigestSha256:
    predecessor.scope.technicalSourceScopeDigestSha256,
  mutableTargetRegistries: ["skills", "specializations", "deliverables"],
  contextualReferenceRegistries: [
    "naturalLanguages",
    "industries",
    "deliveryModes",
    "providerEvidenceTypes",
    "platforms",
    "programmingLanguages",
  ],
}
const common = {
  generatedAt: "2026-08-09",
  timezone: "Asia/Riyadh",
  ownerApproved: false,
  runtimeActive: false,
  publishReady: false,
  authority: predecessor.authority,
  scope,
}
const candidate = {
  schema: "service-vocabulary-topic-wave-curation/v1",
  release: {
    id: candidateId,
    version: "0.1.0-candidate.1",
    status: "candidate",
    generatedAt: common.generatedAt,
    timezone: common.timezone,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
  decisionRegistryId: registryId,
  authority: common.authority,
  baseVocabularyCandidateId: predecessor.baseVocabularyCandidateId,
  baseMigrationCandidateId: predecessor.baseMigrationCandidateId,
  structureCandidateId: predecessor.structureCandidateId,
  frozenTechnicalCandidateId: predecessor.frozenTechnicalCandidateId,
  scope,
  sourceDecisions: decisions,
  targetOperations,
  relationshipOperations,
  relationshipRetirements: [],
  unresolvedEditorialQueue: queue,
  summary,
}
const registry = {
  schema: "b2a3-wave4-writing-education-local-explicit-decision-registry/v1",
  id: registryId,
  candidateId,
  ...common,
  decisions,
  summary,
}
writeImmutableJson(`${C}${candidateId}.json`, candidate, {
  releaseId: candidateId,
})
writeImmutableJson(`${C}${registryId}.json`, registry, {
  releaseId: registryId,
})
console.log(
  JSON.stringify({ candidateId, registryId, digest, summary }, null, 2)
)
