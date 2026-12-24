---
title: "Services Release R1.2 Owner Review Pack"
status: "R1.2 TECHNICAL REVIEW FOUNDATION COMPLETE — OWNER EDITORIAL AND 68-ROW AVAILABILITY APPROVAL REQUIRED"
owner: "Founder / Product"
last_reviewed: "2026-08-05"
---

# Services release R1.2 owner review pack

> **R1.2 owner review pack — superseded for runtime authority by R1.3 (2026-08-06).** The 68-row matrix remains the provisional legacy-core review pack. R1.3 added immutable bundle selection, executable availability gates, and access-mode-aware resolvers. Owner approval is not requested yet. No `published` artifacts.

## Status

- PR-RELEASES: **R1.3 TECHNICAL RUNTIME FOUNDATION COMPLETE — OWNER APPROVAL NOT YET REQUESTED; WAITING FOR VNEXT CANDIDATE**
- R2: **BLOCKED PENDING OWNER APPROVAL**
- T2B3: **BLOCKED** on PR-RELEASES R2, PR-PRICING, PR-RETENTION

<a id="standard-digital-proposed-allowlist" />

## standard-digital-proposed-allowlist

Explicit curated category keys proposed as `ENABLED` for owner review only. Absence defaults to `COMING_SOON`.

- `business.business-plans`
- `business.hr-recruiting`
- `business.market-research`
- `business.presentations`
- `business.project-management`
- `business.virtual-assistant`
- `data.dashboards`
- `data.data-analysis`
- `data.data-engineering`
- `data.data-entry`
- `data.data-visualization`
- `data.machine-learning`
- `digital-marketing.analytics-tracking`
- `digital-marketing.content-marketing`
- `digital-marketing.email-marketing`
- `digital-marketing.marketing-strategy`
- `digital-marketing.paid-ads`
- `digital-marketing.seo`
- `digital-marketing.social-media-marketing`
- `graphics-design.brand-style-guides`
- `graphics-design.illustration`
- `graphics-design.logo-design`
- `graphics-design.packaging-labels`
- `graphics-design.presentation-design`
- `graphics-design.print-design`
- `graphics-design.social-media-design`
- `graphics-design.ui-ux-design`
- `lifestyle.fashion-style`
- `lifestyle.personal-development`
- `lifestyle.travel-planning`
- `music-audio.jingles-intros`
- `music-audio.mixing-mastering`
- `music-audio.music-production`
- `music-audio.podcast-editing`
- `music-audio.sound-design`
- `music-audio.voice-over`
- `programming-tech.apis-integrations`
- `programming-tech.cloud-devops`
- `programming-tech.cybersecurity`
- `programming-tech.ecommerce-development`
- `programming-tech.mobile-apps`
- `programming-tech.qa-testing`
- `programming-tech.website-development`
- `programming-tech.wordpress`
- `video-animation.2d-animation`
- `video-animation.3d-animation`
- `video-animation.explainer-videos`
- `video-animation.motion-graphics`
- `video-animation.short-form-reels`
- `video-animation.subtitles-captions`
- `video-animation.video-editing`
- `writing-translation.articles-blog-posts`
- `writing-translation.copywriting`
- `writing-translation.cv-resume-cover`
- `writing-translation.proofreading-editing`
- `writing-translation.research-summaries`
- `writing-translation.technical-writing`
- `writing-translation.translation`

<a id="fail-closed-defaults" />

## fail-closed-defaults

Categories absent from the explicit allowlist remain `COMING_SOON`, `selectableUnderState=false`, and `ownerReviewRequired=true`.

## Owner availability matrix (68 leaves)

| Category key | English label | Arabic label | Proposed state | Selectable after approval | Policy classification | Regulated-risk decision | On-site-risk decision | Credential posture | Evidence/review source | Rationale | Owner decision |
|---|---|---|---|---|---|---|---|---|---|---|---|
| business.accounting-bookkeeping | Accounting & Bookkeeping | محاسبة ومسك دفاتر | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Accounting & Bookkeeping is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| business.business-plans | Business Plans | خطط عمل | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Business Plans; owner mapping approval still required. | [ ] |
| business.hr-recruiting | HR & Recruiting | موارد بشرية وتوظيف | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for HR & Recruiting; owner mapping approval still required. | [ ] |
| business.market-research | Market Research | أبحاث سوق | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Market Research; owner mapping approval still required. | [ ] |
| business.presentations | Presentations | عروض تقديمية للأعمال | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Presentations; owner mapping approval still required. | [ ] |
| business.project-management | Project Management | إدارة مشاريع | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Project Management; owner mapping approval still required. | [ ] |
| business.virtual-assistant | Virtual Assistant | مساعد افتراضي | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Virtual Assistant; owner mapping approval still required. | [ ] |
| data.dashboards | Dashboards | لوحات معلومات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Dashboards; owner mapping approval still required. | [ ] |
| data.data-analysis | Data Analysis | تحليل بيانات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Data Analysis; owner mapping approval still required. | [ ] |
| data.data-engineering | Data Engineering | هندسة بيانات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Data Engineering; owner mapping approval still required. | [ ] |
| data.data-entry | Data Entry | إدخال بيانات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Data Entry; owner mapping approval still required. | [ ] |
| data.data-visualization | Data Visualization | تصور بيانات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Data Visualization; owner mapping approval still required. | [ ] |
| data.machine-learning | Machine Learning | تعلم الآلة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Machine Learning; owner mapping approval still required. | [ ] |
| digital-marketing.analytics-tracking | Analytics & Tracking | تحليلات وتتبع | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Analytics & Tracking; owner mapping approval still required. | [ ] |
| digital-marketing.content-marketing | Content Marketing | تسويق بالمحتوى | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Content Marketing; owner mapping approval still required. | [ ] |
| digital-marketing.email-marketing | Email Marketing | تسويق عبر البريد الإلكتروني | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Email Marketing; owner mapping approval still required. | [ ] |
| digital-marketing.marketing-strategy | Marketing Strategy | استراتيجية تسويق | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Marketing Strategy; owner mapping approval still required. | [ ] |
| digital-marketing.paid-ads | Paid Ads (SEM) | إعلانات مدفوعة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Paid Ads (SEM); owner mapping approval still required. | [ ] |
| digital-marketing.seo | SEO | تحسين محركات البحث | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for SEO; owner mapping approval still required. | [ ] |
| digital-marketing.social-media-marketing | Social Media Marketing | تسويق عبر السوشيال ميديا | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Social Media Marketing; owner mapping approval still required. | [ ] |
| graphics-design.brand-style-guides | Brand Style Guides | دليل الهوية البصرية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Brand Style Guides; owner mapping approval still required. | [ ] |
| graphics-design.illustration | Illustration | رسوم توضيحية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Illustration; owner mapping approval still required. | [ ] |
| graphics-design.logo-design | Logo Design | تصميم شعارات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Logo Design; owner mapping approval still required. | [ ] |
| graphics-design.packaging-labels | Packaging & Labels | تصميم تغليف وملصقات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Packaging & Labels; owner mapping approval still required. | [ ] |
| graphics-design.presentation-design | Presentation Design | تصميم عروض تقديمية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Presentation Design; owner mapping approval still required. | [ ] |
| graphics-design.print-design | Print Design | تصميم مطبوعات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Print Design; owner mapping approval still required. | [ ] |
| graphics-design.social-media-design | Social Media Design | تصميم للسوشيال ميديا | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Social Media Design; owner mapping approval still required. | [ ] |
| graphics-design.ui-ux-design | UI/UX Design | تصميم واجهات وتجربة المستخدم | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for UI/UX Design; owner mapping approval still required. | [ ] |
| lifestyle.coaching | Coaching | تدريب وإرشاد | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | review-required | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Coaching is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| lifestyle.events | Events | تنظيم فعاليات | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | review-required | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Events is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| lifestyle.fashion-style | Fashion & Style | موضة وأناقة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Fashion & Style; owner mapping approval still required. | [ ] |
| lifestyle.fitness-nutrition | Fitness & Nutrition | لياقة وتغذية | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | review-required | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Fitness & Nutrition is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| lifestyle.personal-development | Personal Development | تطوير ذاتي | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Personal Development; owner mapping approval still required. | [ ] |
| lifestyle.travel-planning | Travel Planning | تخطيط سفر | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Travel Planning; owner mapping approval still required. | [ ] |
| music-audio.jingles-intros | Jingles & Intros | جينجل/مقدمات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Jingles & Intros; owner mapping approval still required. | [ ] |
| music-audio.mixing-mastering | Mixing & Mastering | ميكس وماستر | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Mixing & Mastering; owner mapping approval still required. | [ ] |
| music-audio.music-production | Music Production | إنتاج موسيقي | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Music Production; owner mapping approval still required. | [ ] |
| music-audio.podcast-editing | Podcast Editing | تحرير بودكاست | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Podcast Editing; owner mapping approval still required. | [ ] |
| music-audio.sound-design | Sound Design | تصميم صوت | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Sound Design; owner mapping approval still required. | [ ] |
| music-audio.voice-over | Voice Over | تعليق صوتي | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Voice Over; owner mapping approval still required. | [ ] |
| programming-tech.apis-integrations | APIs & Integrations | واجهات برمجية وتكامل | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for APIs & Integrations; owner mapping approval still required. | [ ] |
| programming-tech.cloud-devops | Cloud & DevOps | سحابة وDevOps | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Cloud & DevOps; owner mapping approval still required. | [ ] |
| programming-tech.cybersecurity | Cybersecurity | الأمن السيبراني | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Cybersecurity; owner mapping approval still required. | [ ] |
| programming-tech.ecommerce-development | E-commerce Development | تطوير متاجر إلكترونية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for E-commerce Development; owner mapping approval still required. | [ ] |
| programming-tech.mobile-apps | Mobile Apps | تطبيقات جوال | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Mobile Apps; owner mapping approval still required. | [ ] |
| programming-tech.qa-testing | QA & Testing | اختبار وضمان الجودة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for QA & Testing; owner mapping approval still required. | [ ] |
| programming-tech.website-development | Website Development | تطوير مواقع | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Website Development; owner mapping approval still required. | [ ] |
| programming-tech.wordpress | WordPress | ووردبريس | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for WordPress; owner mapping approval still required. | [ ] |
| tutoring-education.academic-help | Thesis & Academic Help | مساعدة أكاديمية | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Thesis & Academic Help is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| tutoring-education.career-guidance | Career Guidance | إرشاد مهني | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Career Guidance is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| tutoring-education.exam-prep | Exam Prep | تحضير اختبارات | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Exam Prep is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| tutoring-education.language-learning | Language Learning | تعلم لغات | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Language Learning is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| tutoring-education.programming-tutoring | Programming Tutoring | تعليم برمجة | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Programming Tutoring is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| tutoring-education.tutoring | Tutoring | دروس خصوصية | COMING_SOON | no | FAIL_CLOSED_PENDING_OWNER_REVIEW | review-required | none | POLICY_EVIDENCE_REQUIRED | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults | Fail-closed R1.2 review overlay: Tutoring is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement. | [ ] |
| video-animation.2d-animation | 2D Animation | أنيميشن ثنائي الأبعاد | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for 2D Animation; owner mapping approval still required. | [ ] |
| video-animation.3d-animation | 3D Animation | أنيميشن ثلاثي الأبعاد | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for 3D Animation; owner mapping approval still required. | [ ] |
| video-animation.explainer-videos | Explainer Videos | فيديوهات توضيحية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Explainer Videos; owner mapping approval still required. | [ ] |
| video-animation.motion-graphics | Motion Graphics | موشن جرافيك | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Motion Graphics; owner mapping approval still required. | [ ] |
| video-animation.short-form-reels | Short Form / Reels | مقاطع قصيرة (ريلز) | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Short Form / Reels; owner mapping approval still required. | [ ] |
| video-animation.subtitles-captions | Subtitles & Captions | ترجمة وكتابة نصوص للفيديو | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Subtitles & Captions; owner mapping approval still required. | [ ] |
| video-animation.video-editing | Video Editing | مونتاج فيديو | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Video Editing; owner mapping approval still required. | [ ] |
| writing-translation.articles-blog-posts | Articles & Blog Posts | مقالات ومدونات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Articles & Blog Posts; owner mapping approval still required. | [ ] |
| writing-translation.copywriting | Copywriting | كتابة إعلانية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Copywriting; owner mapping approval still required. | [ ] |
| writing-translation.cv-resume-cover | CV/Resume & Cover Letters | سيرة ذاتية وخطابات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for CV/Resume & Cover Letters; owner mapping approval still required. | [ ] |
| writing-translation.proofreading-editing | Proofreading & Editing | تدقيق ومراجعة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Proofreading & Editing; owner mapping approval still required. | [ ] |
| writing-translation.research-summaries | Research & Summaries | أبحاث وملخصات | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Research & Summaries; owner mapping approval still required. | [ ] |
| writing-translation.technical-writing | Technical Writing | كتابة تقنية | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Technical Writing; owner mapping approval still required. | [ ] |
| writing-translation.translation | Translation | ترجمة | ENABLED | yes | STANDARD_DIGITAL_PROPOSED_ALLOWLIST | none | none | NONE | docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist | Explicit standard-digital proposed allowlist entry for Translation; owner mapping approval still required. | [ ] |
