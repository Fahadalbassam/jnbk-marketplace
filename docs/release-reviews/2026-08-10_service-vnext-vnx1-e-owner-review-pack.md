# VNX1-E Services vNext owner, native-Arabic, editorial, and policy review pack

Status: **prepared, not reviewed, not approved, not published, not runtime-active**
Prepared: 2026-08-10 (Asia/Riyadh)
Input phase: VNX1-D immutable candidate authorities

## Executive summary

This pack presents the inert VNX1-D candidate set for explicit VNX1-E decisions. It recommends 35 leaves as `ENABLED` candidates and 101 as `COMING_SOON`; those recommendations do not create publication or runtime authority. Every one of the 136 leaves still requires owner review. Effective runtime activation and selectability remain false for every leaf.

## Exact immutable artifacts

| Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- |
| `service-taxonomy-vnext-composition-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json` | `c064a8f3aa96621be33d06bec774375dc49dd2178c981d9f6c8c158e89c3d42e` |
| `service-launch-availability-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json` | `51fd2b4e40c8c5526db94438093e0d9f927c6fe6a600fbaf7b82446a780b4aee` |
| `service-public-facets-vnext-candidate-2026-08-10` | `0.1.0-candidate.1` | `data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json` | `1ef070ff26480b5a27715d2c3cec2bdd89fd5517a446b3bf2a02b1bcfcf45ad4` |
| `service-taxonomy-vnext-mobile-development-candidate-2026-08-10` | `0.1.0-candidate.1` | `data/taxonomy/mobile/service-taxonomy-vnext-mobile-development-candidate-2026-08-10.json` | `3cb6018d7c0d6e9336d4776a3de53599daedd707cc8e69755a9e49bf5af9569f` |
| `service-release-bundle-vnext-review-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-release-bundle-vnext-review-candidate-2026-08-10.json` | `f34acb2fc311b1c559dff03e816d8f136ecc826f312f29e88ddc90c29fd1f147` |
| `service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10` | `0.1.0-candidate.1` | `data/taxonomy/services/curation/service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10.json` | `a3645810d81feb7e81885adb567fa0525307b478f3d6b63065599a3fc7a813ef` |

The review bundle has exactly four components: taxonomy composition, Gig schema, private Client Brief schema, and availability. Facets and the mobile export are supplemental authorities, not fifth components.

## Exact bound inputs and exact-four bundle components

| Input role | Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- | --- |
| `structureCandidate` | `service-taxonomy-vnext-structure-candidate-2026-08-06-2` | `0.2.0-candidate.2` | `data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json` | `f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6` |
| `b2bVocabularyCandidate` | `service-vocabularies-vnext-semantic-candidate-2026-08-09-2` | `0.2.0-candidate.2` | `data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json` | `fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e` |
| `b2bMigrationCandidate` | `service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2` | `0.2.0-candidate.2` | `data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json` | `da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1` |
| `b2bAuthorityManifest` | `service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2` | `0.2.0-candidate.2` | `data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json` | `95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa` |
| `leafExpansionAuthority` | `service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10` | `0.1.0-candidate.1` | `data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json` | `cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda` |
| `gigSchemaCandidate` | `service-gig-schema-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json` | `a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80` |
| `briefSchemaCandidate` | `service-brief-schema-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json` | `c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8` |
| `vnx1CAuthorityManifest` | `service-vnx1-c-gig-brief-authority-manifest-2026-08-10` | `0.1.0-candidate.1` | `data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json` | `272b522cf7f722d3f8b2da8d672413e5d3153b1498ecc97e846b81fc270c4b7b` |
| `legacyAvailabilityCandidate` | `service-launch-availability-review-candidate-2026-08-05-3` | `0.1.0-candidate.3` | `data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json` | `d4a7d73b791d09e47b50435a282bd27c896e7d3fb76b9e05b65e02c08890d6cd` |

| Bundle component | Artifact ID | Version | Path | SHA-256 |
| --- | --- | --- | --- | --- |
| `taxonomy` | `service-taxonomy-vnext-composition-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json` | `c064a8f3aa96621be33d06bec774375dc49dd2178c981d9f6c8c158e89c3d42e` |
| `gigSchema` | `service-gig-schema-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json` | `a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80` |
| `briefSchema` | `service-brief-schema-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json` | `c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8` |
| `availability` | `service-launch-availability-vnext-candidate-2026-08-10` | `0.2.0-candidate.1` | `data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json` | `51fd2b4e40c8c5526db94438093e0d9f927c6fe6a600fbaf7b82446a780b4aee` |

## Frozen pointer guards

| Guard | Path | SHA-256 | Current review ID | Current published ID |
| --- | --- | --- | --- | --- |
| `bundleManifest` | `data/taxonomy/services/service-release-bundle.release-manifest.json` | `de617c24960ebd5e69690bd5c8ad3a12cd1eda3af5d64f2ee180abbe6df5aa17` | `service-release-bundle-review-candidate-2026-08-06` | absent |
| `reviewBundle` | `data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json` | `12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba` | `service-release-bundle-review-candidate-2026-08-06` | absent |
| `taxonomyManifest` | `data/taxonomy/services/service-taxonomy.release-manifest.json` | `63013dd1285268e9c1cf2d20102488c6346d45ee166bccc65a3dae392933bfa9` | `service-taxonomy-legacy-core-candidate-2026-07-30` | absent |
| `gigManifest` | `data/taxonomy/services/service-gig-schema.release-manifest.json` | `149539cc27cdc5fa9e41ddc483f90aefb11c104b165d21e5a460ec709a305480` | `service-gig-schema-legacy-candidate-2026-08-01` | absent |
| `briefManifest` | `data/taxonomy/services/service-brief-schema.release-manifest.json` | `44278d57e604f4b2768e862c6d65fd66b23c18b0bfe4aa41041130ed6bd619b8` | `service-brief-schema-arabic-editorial-candidate-2026-08-05` | absent |
| `availabilityManifest` | `data/taxonomy/services/service-launch-availability.release-manifest.json` | `0b5dab581ea1f7e25a1c72374a311e09db7c7e1531d38495682d044d43350ab9` | `service-launch-availability-review-candidate-2026-08-05-3` | absent |

## Fourteen-root summary

| Root | EN | AR candidate | Leaves | ENABLED candidate | COMING_SOON | Safety | Credential/evidence |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `admin-customer-support` | Admin & Customer Support | الإدارة ودعم العملاء | 8 | 0 | 8 | 0 | 0 |
| `architecture-engineering` | Architecture & Engineering | العمارة والهندسة | 7 | 0 | 7 | 1 | 1 |
| `business` | Business & Consulting | الأعمال والاستشارات | 13 | 3 | 10 | 1 | 1 |
| `data` | Data & AI | البيانات والذكاء الاصطناعي | 11 | 2 | 9 | 6 | 0 |
| `digital-marketing` | Digital Marketing | التسويق الرقمي | 10 | 7 | 3 | 0 | 0 |
| `finance-accounting` | Finance & Accounting | المالية والمحاسبة | 7 | 0 | 7 | 7 | 7 |
| `graphics-design` | Graphics & Design | التصميم والجرافيك | 9 | 6 | 3 | 0 | 0 |
| `local-services` | Local, Events & Personal Services | الخدمات المحلية والفعاليات والخدمات الشخصية | 15 | 0 | 15 | 15 | 13 |
| `music-audio` | Music & Audio | الموسيقى والصوت | 6 | 5 | 1 | 0 | 0 |
| `photography` | Photography | التصوير الفوتوغرافي | 5 | 0 | 5 | 0 | 1 |
| `programming-tech` | Programming & Technology | البرمجة والتقنية | 19 | 2 | 17 | 2 | 2 |
| `tutoring-education` | Education & Coaching | التعليم والتدريب | 10 | 0 | 10 | 10 | 2 |
| `video-animation` | Video & Animation | الفيديو والرسوم المتحركة | 8 | 5 | 3 | 0 | 0 |
| `writing-translation` | Writing & Translation | الكتابة والترجمة | 8 | 5 | 3 | 0 | 0 |

## Availability owner table (136 exact leaves)

| Leaf | EN candidate | AR candidate | Mapping | Recommendation | Candidate selectable | Safety | Credential/evidence | Delivery support candidate | Owner decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `admin-customer-support.customer-support-services` | Customer Support Services | خدمات دعم العملاء | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.data-entry` | Data Entry | إدخال البيانات | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.excel-productivity` | Excel & Spreadsheet Productivity | إكسل وإنتاجية جداول البيانات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.project-coordination` | Project Coordination | تنسيق المشاريع | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.research-assistance` | Research Assistance | المساعدة البحثية | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.transcription` | Transcription | النسخ والتفريغ | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.virtual-assistance-services` | Virtual Assistance | المساعدة الافتراضية | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `admin-customer-support.word-powerpoint` | Word & PowerPoint Productivity | إنتاجية وورد وباوربوينت | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.architectural-design` | Architectural Design | التصميم المعماري | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.bim-modeling` | BIM Modeling | نمذجة معلومات البناء | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.cad-drafting` | CAD Drafting | الرسم باستخدام التصميم بمساعدة الحاسوب | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.engineering-consulting` | Engineering Consulting | الاستشارات الهندسية | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `architecture-engineering.interior-design` | Interior Design | التصميم الداخلي | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.landscape-design` | Landscape Design | تصميم المناظر الطبيعية | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `architecture-engineering.three-d-rendering` | 3D Rendering | التصيير ثلاثي الأبعاد | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.business-consulting` | Business Consulting | استشارات الأعمال | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.business-plans` | Business Plans | خطط عمل | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `business.customer-experience-consulting` | Customer Experience Consulting | استشارات تجربة العملاء | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.hr-consulting` | HR Consulting | استشارات الموارد البشرية | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `business.legal-consulting` | Legal Consulting | الاستشارات القانونية | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `business.market-research` | Market Research | أبحاث سوق | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `business.operations-consulting` | Operations Consulting | استشارات العمليات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.procurement-consulting` | Procurement Consulting | استشارات المشتريات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.product-management` | Product Management | إدارة المنتجات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.project-management` | Project Management | إدارة مشاريع | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `business.recruiting-talent-sourcing` | Recruiting & Talent Sourcing | التوظيف واستقطاب المواهب | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `business.startup-consulting` | Startup Consulting | استشارات الشركات الناشئة | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `business.supply-chain-consulting` | Supply Chain Consulting | استشارات سلاسل الإمداد | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `data.ai-agents-automation` | AI Agents & Automation | وكلاء الذكاء الاصطناعي والأتمتة | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `data.business-intelligence` | Business Intelligence | ذكاء الأعمال | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `data.data-analysis` | Data Analysis | تحليل بيانات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `data.data-engineering` | Data Engineering | هندسة بيانات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `data.data-governance` | Data Governance | حوكمة البيانات | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `data.data-labeling` | Data Labeling | وسم البيانات | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `data.data-science` | Data Science | علم البيانات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `data.data-visualization` | Data Visualization | تصور بيانات | MERGE | COMING_SOON | false | false | false | none | [ ] |
| `data.generative-ai-applications` | Generative AI Applications | تطبيقات الذكاء الاصطناعي التوليدي | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `data.machine-learning-ai` | Machine Learning & AI | تعلم الآلة والذكاء الاصطناعي | REKEY | COMING_SOON | false | true | false | none | [ ] |
| `data.model-integration` | AI Model Integration | تكامل نماذج الذكاء الاصطناعي | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `digital-marketing.analytics-tracking` | Analytics & Tracking | تحليلات وتتبع | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.content-marketing` | Content Marketing | تسويق بالمحتوى | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.conversion-optimization` | Conversion Optimization | تحسين التحويل | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `digital-marketing.email-marketing` | Email Marketing | تسويق عبر البريد الإلكتروني | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.marketing-strategy` | Marketing Strategy | استراتيجية تسويق | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.marketplace-store-management` | Marketplace & Store Management | إدارة المتاجر والمنصات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `digital-marketing.paid-ads` | Paid Ads (SEM) | إعلانات مدفوعة | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.sales-enablement` | Sales Enablement | تمكين المبيعات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `digital-marketing.seo` | SEO | تحسين محركات البحث | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `digital-marketing.social-media-marketing` | Social Media Marketing | تسويق عبر السوشيال ميديا | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `finance-accounting.accounting-services` | Accounting Services | الخدمات المحاسبية | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.bookkeeping` | Bookkeeping | مسك الدفاتر | REKEY | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.budgeting-forecasting` | Budgeting & Forecasting | إعداد الميزانيات والتوقعات | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.financial-analysis` | Financial Analysis | التحليل المالي | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.financial-modeling` | Financial Modeling | النمذجة المالية | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.investment-consulting` | Investment Consulting | الاستشارات الاستثمارية | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `finance-accounting.tax-vat-services` | Tax, Zakat & VAT Services | خدمات الضرائب والزكاة وضريبة القيمة المضافة | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `graphics-design.brand-identity-guidelines` | Brand Identity Guidelines | إرشادات الهوية البصرية | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `graphics-design.illustration` | Illustration | رسوم توضيحية | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `graphics-design.logo-design` | Logo Design | تصميم شعارات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `graphics-design.packaging-labels` | Packaging & Labels | تصميم تغليف وملصقات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `graphics-design.presentation-design` | Presentation Design | تصميم عروض تقديمية | MERGE | COMING_SOON | false | false | false | none | [ ] |
| `graphics-design.print-design` | Print Design | تصميم مطبوعات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `graphics-design.social-media-design` | Social Media Design | تصميم للسوشيال ميديا | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `graphics-design.three-d-design` | 3D Design | التصميم ثلاثي الأبعاد | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `graphics-design.ui-ux-design` | UI/UX Design | تصميم واجهات وتجربة المستخدم | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `local-services.beauty-personal-care` | Beauty & Personal Care | الجمال والعناية الشخصية | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.catering-food-preparation` | Catering & Food Preparation | التموين وإعداد الطعام | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.childcare-services` | Childcare Services | خدمات رعاية الأطفال | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.cleaning-services` | Cleaning Services | خدمات التنظيف | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.event-planning` | Event Planning | تخطيط الفعاليات | REKEY | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.home-maintenance-services` | Home Maintenance Services | خدمات صيانة المنزل | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.medical-health-advice` | Medical & Health Advice | الاستشارات الطبية والصحية | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.mental-health-services` | Mental Health Services | خدمات الصحة النفسية | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.nutrition` | Nutrition Services | خدمات التغذية | SPLIT_CHILD | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.personal-styling` | Personal Styling | تنسيق المظهر الشخصي | REKEY | COMING_SOON | false | true | false | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.personal-training` | Personal Training | التدريب الشخصي | SPLIT_CHILD | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.physical-therapy` | Physical Therapy | العلاج الطبيعي | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.real-estate-services` | Real Estate Services | الخدمات العقارية | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.transportation-services` | Transportation Services | خدمات النقل | NET_NEW | COMING_SOON | false | true | true | REMOTE, ON_SITE, HYBRID | [ ] |
| `local-services.travel-planning` | Travel Planning | تخطيط السفر | REKEY | COMING_SOON | false | true | false | REMOTE, ON_SITE, HYBRID | [ ] |
| `music-audio.jingles-sonic-branding` | Jingles & Sonic Branding | الشارات والهوية الصوتية | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `music-audio.mixing-mastering` | Mixing & Mastering | ميكس وماستر | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `music-audio.music-production` | Music Production | الإنتاج الموسيقي | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `music-audio.podcast-editing` | Podcast Editing | تحرير بودكاست | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `music-audio.sound-design` | Sound Design | تصميم صوت | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `music-audio.voice-over` | Voice Over | تعليق صوتي | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `photography.event-photography` | Event Photography | تصوير الفعاليات | NET_NEW | COMING_SOON | false | false | false | REMOTE, ON_SITE | [ ] |
| `photography.photo-editing-retouching` | Photo Editing & Retouching | تحرير الصور وتنقيحها | NET_NEW | COMING_SOON | false | false | false | REMOTE, ON_SITE | [ ] |
| `photography.portrait-photography` | Portrait Photography | تصوير البورتريه | NET_NEW | COMING_SOON | false | false | false | REMOTE, ON_SITE | [ ] |
| `photography.product-photography` | Product Photography | تصوير المنتجات | NET_NEW | COMING_SOON | false | false | false | REMOTE, ON_SITE | [ ] |
| `photography.real-estate-photography` | Real Estate Photography | التصوير العقاري | NET_NEW | COMING_SOON | false | false | true | REMOTE, ON_SITE | [ ] |
| `programming-tech.automation-integrations` | Automation & Integrations | الأتمتة والتكاملات | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.backend-api-development` | Backend & API Development | تطوير الواجهات الخلفية وواجهات البرمجة | MERGE | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.blockchain-development` | Blockchain Development | تطوير البلوك تشين | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `programming-tech.cloud-architecture` | Cloud Architecture | هندسة الحلول السحابية | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.cms-development` | CMS Development | تطوير أنظمة إدارة المحتوى | MERGE | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.code-review` | Code Review | مراجعة الشفرة | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.cybersecurity` | Cybersecurity | الأمن السيبراني | DIRECT_REUSE | COMING_SOON | false | true | true | none | [ ] |
| `programming-tech.database-development` | Database Development | تطوير قواعد البيانات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.desktop-applications` | Desktop Applications | تطبيقات سطح المكتب | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.devops-platform-engineering` | DevOps & Platform Engineering | ديف أوبس وهندسة المنصات | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.ecommerce-development` | E-commerce Development | تطوير متاجر إلكترونية | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `programming-tech.embedded-iot` | Embedded Systems & IoT | الأنظمة المضمنة وإنترنت الأشياء | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.frontend-development` | Frontend Development | تطوير الواجهات الأمامية | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.full-stack-development` | Full-stack Development | تطوير متكامل | SPLIT_CHILD | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.game-development` | Game Development | تطوير الألعاب | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.mobile-app-development` | Mobile App Development | تطوير تطبيقات الجوال | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.qa-testing` | QA & Testing | اختبار وضمان الجودة | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `programming-tech.software-architecture` | Software Architecture | هندسة البرمجيات | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `programming-tech.technical-support` | Technical Support | الدعم التقني | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `tutoring-education.academic-skills-research-methods` | Academic Skills & Research Methods | المهارات الأكاديمية ومناهج البحث | REKEY | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.career-coaching` | Career Coaching | الإرشاد المهني | REKEY | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.coding-instruction` | Coding Instruction | تعليم البرمجة | REKEY | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.exam-prep` | Exam Prep | تحضير اختبارات | DIRECT_REUSE | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.fitness-coaching` | Fitness Coaching | التدريب على اللياقة | SPLIT_CHILD | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.language-instruction` | Language Instruction | تعليم اللغات | REKEY | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.leadership-coaching` | Leadership Coaching | تدريب القيادة | NET_NEW | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.personal-development-coaching` | Personal Development Coaching | تدريب التطوير الشخصي | MERGE | COMING_SOON | false | true | false | none | [ ] |
| `tutoring-education.professional-training` | Professional Training | التدريب المهني | NET_NEW | COMING_SOON | false | true | true | none | [ ] |
| `tutoring-education.subject-tutoring` | Subject Tutoring | الدروس الأكاديمية | REKEY | COMING_SOON | false | true | true | none | [ ] |
| `video-animation.2d-animation` | 2D Animation | أنيميشن ثنائي الأبعاد | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `video-animation.3d-animation` | 3D Animation | أنيميشن ثلاثي الأبعاد | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `video-animation.color-grading` | Color Grading | تصحيح الألوان | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `video-animation.explainer-videos` | Explainer Videos | فيديوهات توضيحية | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `video-animation.motion-graphics` | Motion Graphics | موشن جرافيك | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `video-animation.subtitles-captions` | Subtitles & Captions | ترجمة وكتابة نصوص للفيديو | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `video-animation.video-editing` | Video Editing | مونتاج فيديو | MERGE | COMING_SOON | false | false | false | none | [ ] |
| `video-animation.visual-effects` | Visual Effects | المؤثرات البصرية | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `writing-translation.articles-blog-posts` | Articles & Blog Posts | مقالات ومدونات | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `writing-translation.career-documents` | Career Documents | الوثائق المهنية | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `writing-translation.copywriting` | Copywriting | كتابة إعلانية | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `writing-translation.localization` | Localization | التوطين | NET_NEW | COMING_SOON | false | false | false | none | [ ] |
| `writing-translation.proofreading-editing` | Proofreading & Editing | تدقيق ومراجعة | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `writing-translation.research-editing-summaries` | Research Editing & Summaries | تحرير البحوث والملخصات | REKEY | COMING_SOON | false | false | false | none | [ ] |
| `writing-translation.technical-writing` | Technical Writing | كتابة تقنية | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |
| `writing-translation.translation` | Translation | ترجمة | DIRECT_REUSE | ENABLED | true | false | false | none | [ ] |

Recommendation counts: `{"COMING_SOON":101,"ENABLED":35}`. Candidate-selectable count: **35**. Effective runtime-enabled/selectable counts: **0/0**.

## Safety queue (42)

| Leaf | EN candidate | AR candidate | Gate | Owner decision |
| --- | --- | --- | --- | --- |
| `architecture-engineering.engineering-consulting` | Engineering Consulting | الاستشارات الهندسية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `business.legal-consulting` | Legal Consulting | الاستشارات القانونية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `data.ai-agents-automation` | AI Agents & Automation | وكلاء الذكاء الاصطناعي والأتمتة | STANDARD_POLICY_REVIEW | [ ] |
| `data.data-governance` | Data Governance | حوكمة البيانات | STANDARD_POLICY_REVIEW | [ ] |
| `data.data-labeling` | Data Labeling | وسم البيانات | STANDARD_POLICY_REVIEW | [ ] |
| `data.generative-ai-applications` | Generative AI Applications | تطبيقات الذكاء الاصطناعي التوليدي | STANDARD_POLICY_REVIEW | [ ] |
| `data.machine-learning-ai` | Machine Learning & AI | تعلم الآلة والذكاء الاصطناعي | STANDARD_POLICY_REVIEW | [ ] |
| `data.model-integration` | AI Model Integration | تكامل نماذج الذكاء الاصطناعي | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.accounting-services` | Accounting Services | الخدمات المحاسبية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `finance-accounting.bookkeeping` | Bookkeeping | مسك الدفاتر | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.budgeting-forecasting` | Budgeting & Forecasting | إعداد الميزانيات والتوقعات | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.financial-analysis` | Financial Analysis | التحليل المالي | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.financial-modeling` | Financial Modeling | النمذجة المالية | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.investment-consulting` | Investment Consulting | الاستشارات الاستثمارية | DEFER | [ ] |
| `finance-accounting.tax-vat-services` | Tax, Zakat & VAT Services | خدمات الضرائب والزكاة وضريبة القيمة المضافة | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.beauty-personal-care` | Beauty & Personal Care | الجمال والعناية الشخصية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.catering-food-preparation` | Catering & Food Preparation | التموين وإعداد الطعام | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.childcare-services` | Childcare Services | خدمات رعاية الأطفال | DEFER | [ ] |
| `local-services.cleaning-services` | Cleaning Services | خدمات التنظيف | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.event-planning` | Event Planning | تخطيط الفعاليات | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `local-services.home-maintenance-services` | Home Maintenance Services | خدمات صيانة المنزل | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.medical-health-advice` | Medical & Health Advice | الاستشارات الطبية والصحية | DEFER | [ ] |
| `local-services.mental-health-services` | Mental Health Services | خدمات الصحة النفسية | DEFER | [ ] |
| `local-services.nutrition` | Nutrition Services | خدمات التغذية | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `local-services.personal-styling` | Personal Styling | تنسيق المظهر الشخصي | STANDARD_POLICY_REVIEW | [ ] |
| `local-services.personal-training` | Personal Training | التدريب الشخصي | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.physical-therapy` | Physical Therapy | العلاج الطبيعي | DEFER | [ ] |
| `local-services.real-estate-services` | Real Estate Services | الخدمات العقارية | DEFER | [ ] |
| `local-services.transportation-services` | Transportation Services | خدمات النقل | DEFER | [ ] |
| `local-services.travel-planning` | Travel Planning | تخطيط السفر | STANDARD_POLICY_REVIEW | [ ] |
| `programming-tech.blockchain-development` | Blockchain Development | تطوير البلوك تشين | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `programming-tech.cybersecurity` | Cybersecurity | الأمن السيبراني | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.academic-skills-research-methods` | Academic Skills & Research Methods | المهارات الأكاديمية ومناهج البحث | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.career-coaching` | Career Coaching | الإرشاد المهني | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.coding-instruction` | Coding Instruction | تعليم البرمجة | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.exam-prep` | Exam Prep | تحضير اختبارات | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.fitness-coaching` | Fitness Coaching | التدريب على اللياقة | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.language-instruction` | Language Instruction | تعليم اللغات | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.leadership-coaching` | Leadership Coaching | تدريب القيادة | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.personal-development-coaching` | Personal Development Coaching | تدريب التطوير الشخصي | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.professional-training` | Professional Training | التدريب المهني | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `tutoring-education.subject-tutoring` | Subject Tutoring | الدروس الأكاديمية | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |

## Credential/evidence queue (27)

| Leaf | EN candidate | AR candidate | Gate | Owner decision |
| --- | --- | --- | --- | --- |
| `architecture-engineering.engineering-consulting` | Engineering Consulting | الاستشارات الهندسية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `business.legal-consulting` | Legal Consulting | الاستشارات القانونية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `finance-accounting.accounting-services` | Accounting Services | الخدمات المحاسبية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `finance-accounting.bookkeeping` | Bookkeeping | مسك الدفاتر | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.budgeting-forecasting` | Budgeting & Forecasting | إعداد الميزانيات والتوقعات | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.financial-analysis` | Financial Analysis | التحليل المالي | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.financial-modeling` | Financial Modeling | النمذجة المالية | STANDARD_POLICY_REVIEW | [ ] |
| `finance-accounting.investment-consulting` | Investment Consulting | الاستشارات الاستثمارية | DEFER | [ ] |
| `finance-accounting.tax-vat-services` | Tax, Zakat & VAT Services | خدمات الضرائب والزكاة وضريبة القيمة المضافة | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.beauty-personal-care` | Beauty & Personal Care | الجمال والعناية الشخصية | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.catering-food-preparation` | Catering & Food Preparation | التموين وإعداد الطعام | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.childcare-services` | Childcare Services | خدمات رعاية الأطفال | DEFER | [ ] |
| `local-services.cleaning-services` | Cleaning Services | خدمات التنظيف | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.event-planning` | Event Planning | تخطيط الفعاليات | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `local-services.home-maintenance-services` | Home Maintenance Services | خدمات صيانة المنزل | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.medical-health-advice` | Medical & Health Advice | الاستشارات الطبية والصحية | DEFER | [ ] |
| `local-services.mental-health-services` | Mental Health Services | خدمات الصحة النفسية | DEFER | [ ] |
| `local-services.nutrition` | Nutrition Services | خدمات التغذية | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `local-services.personal-training` | Personal Training | التدريب الشخصي | LAUNCHABLE_WITH_PROVIDER_EVIDENCE | [ ] |
| `local-services.physical-therapy` | Physical Therapy | العلاج الطبيعي | DEFER | [ ] |
| `local-services.real-estate-services` | Real Estate Services | الخدمات العقارية | DEFER | [ ] |
| `local-services.transportation-services` | Transportation Services | خدمات النقل | DEFER | [ ] |
| `photography.real-estate-photography` | Real Estate Photography | التصوير العقاري | STANDARD_POLICY_REVIEW | [ ] |
| `programming-tech.blockchain-development` | Blockchain Development | تطوير البلوك تشين | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `programming-tech.cybersecurity` | Cybersecurity | الأمن السيبراني | STANDARD_POLICY_REVIEW | [ ] |
| `tutoring-education.professional-training` | Professional Training | التدريب المهني | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |
| `tutoring-education.subject-tutoring` | Subject Tutoring | الدروس الأكاديمية | REQUIRES_LEGAL/COMPLIANCE_DECISION | [ ] |

Ordinary provider evidence intake is self-declared until JNBK reviews the exact evidence and, if later permitted, must be disclosed as equivalent to “Provider-submitted credential — not verified by JNBK.” No VNX1-D leaf is recommended `ENABLED_SELF_DECLARED`; the self-declared availability-state recommendation count is **0**. Paid verification must never be presented as proof of competence, quality, regulatory eligibility, correctness, or guaranteed performance.

## Ordinary self-declared credential posture and category-gate queue

Optional ordinary profile certifications may be self-declared for all **136** leaves and remain provider-submitted/not verified by JNBK. Self-declaration satisfies **0** category publication gates. The table below is the **27**-leaf category evidence gate queue; `ENABLED_SELF_DECLARED` recommendations remain **0**.

| Leaf | Credential posture | JNBK review required | Publication blocked | Owner decision |
| --- | --- | --- | --- | --- |
| `architecture-engineering.engineering-consulting` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `business.legal-consulting` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.accounting-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.bookkeeping` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.budgeting-forecasting` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.financial-analysis` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.financial-modeling` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.investment-consulting` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `finance-accounting.tax-vat-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.beauty-personal-care` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.catering-food-preparation` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.childcare-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.cleaning-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.event-planning` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.home-maintenance-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.medical-health-advice` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.mental-health-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.nutrition` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.personal-training` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.physical-therapy` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.real-estate-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `local-services.transportation-services` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `photography.real-estate-photography` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `programming-tech.blockchain-development` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `programming-tech.cybersecurity` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `tutoring-education.professional-training` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |
| `tutoring-education.subject-tutoring` | POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK | true | true | [ ] |

## Coming-soon / disabled / prohibited queue (101)

No committed authority supports inventing a `DISABLED` or `PROHIBITED` recommendation in VNX1-D. The **101** unresolved rows remain fail-closed as `COMING_SOON`. VNX1-E must decide any stricter state explicitly.

| Leaf | Mapping | Reason code | Safety | Credential/evidence | Owner decision |
| --- | --- | --- | --- | --- | --- |
| `admin-customer-support.customer-support-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.data-entry` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.excel-productivity` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.project-coordination` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.research-assistance` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.transcription` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.virtual-assistance-services` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `admin-customer-support.word-powerpoint` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.architectural-design` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.bim-modeling` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.cad-drafting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.engineering-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `architecture-engineering.interior-design` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.landscape-design` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `architecture-engineering.three-d-rendering` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.business-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.customer-experience-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.hr-consulting` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.legal-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `business.operations-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.procurement-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.product-management` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.recruiting-talent-sourcing` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.startup-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `business.supply-chain-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `data.ai-agents-automation` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `data.business-intelligence` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `data.data-governance` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `data.data-labeling` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `data.data-science` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `data.data-visualization` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `data.generative-ai-applications` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `data.machine-learning-ai` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `data.model-integration` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `digital-marketing.conversion-optimization` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `digital-marketing.marketplace-store-management` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `digital-marketing.sales-enablement` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `finance-accounting.accounting-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.bookkeeping` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.budgeting-forecasting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.financial-analysis` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.financial-modeling` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.investment-consulting` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `finance-accounting.tax-vat-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `graphics-design.brand-identity-guidelines` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `graphics-design.presentation-design` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `graphics-design.three-d-design` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `local-services.beauty-personal-care` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.catering-food-preparation` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.childcare-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.cleaning-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.event-planning` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.home-maintenance-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.medical-health-advice` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.mental-health-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.nutrition` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.personal-styling` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `local-services.personal-training` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.physical-therapy` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.real-estate-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.transportation-services` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `local-services.travel-planning` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `music-audio.jingles-sonic-branding` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `photography.event-photography` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `photography.photo-editing-retouching` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `photography.portrait-photography` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `photography.product-photography` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `photography.real-estate-photography` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | true | [ ] |
| `programming-tech.automation-integrations` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.backend-api-development` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.blockchain-development` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `programming-tech.cloud-architecture` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.cms-development` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.code-review` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.cybersecurity` | DIRECT_REUSE | DIRECT_REUSE_NARROWED_FOR_VNEXT_POLICY_REVIEW | true | true | [ ] |
| `programming-tech.database-development` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.desktop-applications` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.devops-platform-engineering` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.embedded-iot` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.frontend-development` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.full-stack-development` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.game-development` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.mobile-app-development` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.software-architecture` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `programming-tech.technical-support` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `tutoring-education.academic-skills-research-methods` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.career-coaching` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.coding-instruction` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.exam-prep` | DIRECT_REUSE | DIRECT_REUSE_LEGACY_COMING_SOON_RETAINED | true | false | [ ] |
| `tutoring-education.fitness-coaching` | SPLIT_CHILD | SPLIT_CHILD_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.language-instruction` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.leadership-coaching` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.personal-development-coaching` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | true | false | [ ] |
| `tutoring-education.professional-training` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `tutoring-education.subject-tutoring` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | true | true | [ ] |
| `video-animation.color-grading` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `video-animation.video-editing` | MERGE | MERGE_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `video-animation.visual-effects` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `writing-translation.career-documents` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `writing-translation.localization` | NET_NEW | NET_NEW_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |
| `writing-translation.research-editing-summaries` | REKEY | REKEY_REQUIRES_FRESH_VNEXT_REVIEW | false | false | [ ] |

## Local/on-site queue (20)

| Leaf | Supported candidate modes | Public location granularity | Private details | Owner decision |
| --- | --- | --- | --- | --- |
| `local-services.beauty-personal-care` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.catering-food-preparation` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.childcare-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.cleaning-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.event-planning` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.home-maintenance-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.medical-health-advice` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.mental-health-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.nutrition` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.personal-styling` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.personal-training` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.physical-therapy` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.real-estate-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.transportation-services` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `local-services.travel-planning` | REMOTE, ON_SITE, HYBRID | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `photography.event-photography` | REMOTE, ON_SITE | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `photography.photo-editing-retouching` | REMOTE, ON_SITE | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `photography.portrait-photography` | REMOTE, ON_SITE | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `photography.product-photography` | REMOTE, ON_SITE | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |
| `photography.real-estate-photography` | REMOTE, ON_SITE | BROAD_AREA_ONLY_IF_APPROVED | PRECISE_ADDRESS, ENTRY_INSTRUCTIONS, PERSONAL_CONTACT | [ ] |

Exact addresses, entry instructions, and personal contact remain private. No city/radius facet is authorized because there is no approved geography authority.

## B2B deferred dependencies

The sealed migration retains **65** source rows with no targets, and promotes **0**. Affected availability rows:

| Leaf | Deferred source IDs | Owner decision |
| --- | --- | --- |
| `data.business-intelligence` | `skill_dax` | [ ] |
| `data.data-analysis` | `skill_dax` | [ ] |
| `data.data-visualization` | `skill_custom-visuals`, `skill_dax` | [ ] |
| `graphics-design.print-design` | `skill_cmyk-print` | [ ] |
| `local-services.event-planning` | `skill_budget-planning` | [ ] |
| `local-services.nutrition` | `skill_body-recomposition`, `skill_fitness-coaching`, `skill_home-workout`, `skill_macro-tracking`, `skill_meal-plan`, `skill_muscle-gain`, `skill_nutrition-plan`, `skill_strength-training`, `skill_weight-loss` | [ ] |
| `local-services.personal-training` | `skill_body-recomposition`, `skill_fitness-coaching`, `skill_home-workout`, `skill_macro-tracking`, `skill_meal-plan`, `skill_muscle-gain`, `skill_nutrition-plan`, `skill_strength-training`, `skill_weight-loss` | [ ] |
| `local-services.travel-planning` | `skill_budget-planning`, `skill_visa-guidance` | [ ] |
| `music-audio.sound-design` | `skill_ambience` | [ ] |
| `programming-tech.automation-integrations` | `skill_graphql`, `skill_grpc`, `skill_microservices`, `skill_oauth`, `skill_oauth-callback`, `skill_openapi`, `skill_rest-api`, `skill_sms-otp`, `skill_webhook` | [ ] |
| `programming-tech.backend-api-development` | `skill_css`, `skill_graphql`, `skill_grpc`, `skill_html`, `skill_jwt`, `skill_microservices`, `skill_node-js`, `skill_oauth`, `skill_oauth-callback`, `skill_oauth2`, `skill_openapi`, `skill_openid-connect`, `skill_rest-api`, `skill_sms-otp`, `skill_webhook`, `skill_websockets` | [ ] |
| `programming-tech.cloud-architecture` | `skill_linux`, `skill_ssl-tls` | [ ] |
| `programming-tech.cms-development` | `skill_css`, `skill_graphql`, `skill_html`, `skill_jwt`, `skill_node-js`, `skill_oauth2`, `skill_openid-connect`, `skill_rest-api`, `skill_websockets` | [ ] |
| `programming-tech.cybersecurity` | `skill_iso-27001`, `skill_nist`, `skill_owasp-top-10`, `skill_pci-dss`, `skill_siem`, `skill_soc` | [ ] |
| `programming-tech.devops-platform-engineering` | `skill_linux`, `skill_ssl-tls` | [ ] |
| `programming-tech.ecommerce-development` | `skill_payment-gateway` | [ ] |
| `programming-tech.frontend-development` | `skill_css`, `skill_graphql`, `skill_html`, `skill_jwt`, `skill_node-js`, `skill_oauth2`, `skill_openid-connect`, `skill_rest-api`, `skill_websockets` | [ ] |
| `programming-tech.full-stack-development` | `skill_css`, `skill_graphql`, `skill_html`, `skill_jwt`, `skill_node-js`, `skill_oauth2`, `skill_openid-connect`, `skill_rest-api`, `skill_websockets` | [ ] |
| `programming-tech.mobile-app-development` | `skill_apns`, `skill_fcm` | [ ] |
| `tutoring-education.academic-skills-research-methods` | `skill_assignment-help`, `skill_thesis-help` | [ ] |
| `tutoring-education.coding-instruction` | `skill_algorithms`, `skill_data-structures` | [ ] |
| `tutoring-education.exam-prep` | `skill_ielts`, `skill_quant-prep`, `skill_sat`, `skill_toefl` | [ ] |
| `tutoring-education.fitness-coaching` | `skill_body-recomposition`, `skill_fitness-coaching`, `skill_home-workout`, `skill_macro-tracking`, `skill_meal-plan`, `skill_muscle-gain`, `skill_nutrition-plan`, `skill_strength-training`, `skill_weight-loss` | [ ] |
| `tutoring-education.language-instruction` | `skill_arabic-language`, `skill_english-language`, `skill_grammar`, `skill_ielts-speaking` | [ ] |
| `tutoring-education.subject-tutoring` | `skill_calculus`, `skill_chemistry-tutoring`, `skill_data-communications`, `skill_linear-algebra`, `skill_math-tutoring`, `skill_networking`, `skill_physics-tutoring` | [ ] |
| `video-animation.2d-animation` | `skill_animation-principles` | [ ] |
| `video-animation.3d-animation` | `skill_lighting` | [ ] |
| `writing-translation.translation` | `skill_legal-translation`, `skill_medical-translation` | [ ] |

## Arabic/native editorial queues

- Taxonomy native-review queue: **144** labels (48 group labels and 96 leaf labels currently marked for review; roots are not marked).
- Client Brief native-review queue: **129** fields; owner-approved count **0**.
- B2B native-review queue: **733** targets.
- B2B Arabic collision queue: **2**.
- Public-facet definition-label queue: **83**; value-label queue: **1234**.
- Availability EN/AR candidate labels and disclosure wording: review all **136** rows in the table above.

### Taxonomy EN/AR label queue (144)

| Node key | Kind | EN candidate | AR candidate | Native decision |
| --- | --- | --- | --- | --- |
| `admin-customer-support.customer-support` | group | Customer Support | دعم العملاء | [ ] |
| `admin-customer-support.customer-support-services` | leaf | Customer Support Services | خدمات دعم العملاء | [ ] |
| `admin-customer-support.data-entry` | leaf | Data Entry | إدخال البيانات | [ ] |
| `admin-customer-support.data-office` | group | Data & Office Productivity | البيانات والإنتاجية المكتبية | [ ] |
| `admin-customer-support.excel-productivity` | leaf | Excel & Spreadsheet Productivity | إكسل وإنتاجية جداول البيانات | [ ] |
| `admin-customer-support.project-coordination` | leaf | Project Coordination | تنسيق المشاريع | [ ] |
| `admin-customer-support.research-assistance` | leaf | Research Assistance | المساعدة البحثية | [ ] |
| `admin-customer-support.transcription` | leaf | Transcription | النسخ والتفريغ | [ ] |
| `admin-customer-support.virtual-assistance` | group | Virtual Assistance & Operations | المساعدة الافتراضية والعمليات | [ ] |
| `admin-customer-support.virtual-assistance-services` | leaf | Virtual Assistance | المساعدة الافتراضية | [ ] |
| `admin-customer-support.word-powerpoint` | leaf | Word & PowerPoint Productivity | إنتاجية وورد وباوربوينت | [ ] |
| `architecture-engineering.architectural-design` | leaf | Architectural Design | التصميم المعماري | [ ] |
| `architecture-engineering.architecture-design` | group | Architecture & Interior Design | العمارة والتصميم الداخلي | [ ] |
| `architecture-engineering.bim-modeling` | leaf | BIM Modeling | نمذجة معلومات البناء | [ ] |
| `architecture-engineering.cad-drafting` | leaf | CAD Drafting | الرسم باستخدام التصميم بمساعدة الحاسوب | [ ] |
| `architecture-engineering.cad-modeling` | group | CAD, BIM & Modeling | الرسم الهندسي ونمذجة معلومات البناء | [ ] |
| `architecture-engineering.engineering-consulting` | leaf | Engineering Consulting | الاستشارات الهندسية | [ ] |
| `architecture-engineering.interior-design` | leaf | Interior Design | التصميم الداخلي | [ ] |
| `architecture-engineering.landscape-design` | leaf | Landscape Design | تصميم المناظر الطبيعية | [ ] |
| `architecture-engineering.professional-engineering` | group | Professional Engineering | الهندسة المهنية | [ ] |
| `architecture-engineering.three-d-rendering` | leaf | 3D Rendering | التصيير ثلاثي الأبعاد | [ ] |
| `business.business-consulting` | leaf | Business Consulting | استشارات الأعمال | [ ] |
| `business.customer-experience` | group | Customer Experience | تجربة العملاء | [ ] |
| `business.customer-experience-consulting` | leaf | Customer Experience Consulting | استشارات تجربة العملاء | [ ] |
| `business.hr-consulting` | leaf | HR Consulting | استشارات الموارد البشرية | [ ] |
| `business.legal-consulting` | leaf | Legal Consulting | الاستشارات القانونية | [ ] |
| `business.operations-consulting` | leaf | Operations Consulting | استشارات العمليات | [ ] |
| `business.people-talent` | group | People & Talent | الموارد البشرية والمواهب | [ ] |
| `business.procurement-consulting` | leaf | Procurement Consulting | استشارات المشتريات | [ ] |
| `business.product-management` | leaf | Product Management | إدارة المنتجات | [ ] |
| `business.projects-products` | group | Projects & Products | المشاريع والمنتجات | [ ] |
| `business.recruiting-talent-sourcing` | leaf | Recruiting & Talent Sourcing | التوظيف واستقطاب المواهب | [ ] |
| `business.startup-consulting` | leaf | Startup Consulting | استشارات الشركات الناشئة | [ ] |
| `business.strategy-operations` | group | Strategy & Operations | الاستراتيجية والعمليات | [ ] |
| `business.supply-chain-consulting` | leaf | Supply Chain Consulting | استشارات سلاسل الإمداد | [ ] |
| `data.ai-agents-automation` | leaf | AI Agents & Automation | وكلاء الذكاء الاصطناعي والأتمتة | [ ] |
| `data.ai-ml` | group | AI & Machine Learning | الذكاء الاصطناعي وتعلم الآلة | [ ] |
| `data.analytics-bi` | group | Analytics & Business Intelligence | التحليلات وذكاء الأعمال | [ ] |
| `data.business-intelligence` | leaf | Business Intelligence | ذكاء الأعمال | [ ] |
| `data.data-governance` | leaf | Data Governance | حوكمة البيانات | [ ] |
| `data.data-labeling` | leaf | Data Labeling | وسم البيانات | [ ] |
| `data.data-platforms` | group | Data Platforms | منصات البيانات | [ ] |
| `data.data-science` | leaf | Data Science | علم البيانات | [ ] |
| `data.generative-ai-applications` | leaf | Generative AI Applications | تطبيقات الذكاء الاصطناعي التوليدي | [ ] |
| `data.machine-learning-ai` | leaf | Machine Learning & AI | تعلم الآلة والذكاء الاصطناعي | [ ] |
| `data.model-integration` | leaf | AI Model Integration | تكامل نماذج الذكاء الاصطناعي | [ ] |
| `digital-marketing.channels-content` | group | Channels & Content | القنوات والمحتوى | [ ] |
| `digital-marketing.commerce-sales` | group | Commerce & Sales | التجارة والمبيعات | [ ] |
| `digital-marketing.conversion-optimization` | leaf | Conversion Optimization | تحسين التحويل | [ ] |
| `digital-marketing.marketplace-store-management` | leaf | Marketplace & Store Management | إدارة المتاجر والمنصات | [ ] |
| `digital-marketing.performance-analytics` | group | Performance & Analytics | الأداء والتحليلات | [ ] |
| `digital-marketing.sales-enablement` | leaf | Sales Enablement | تمكين المبيعات | [ ] |
| `finance-accounting.accounting-services` | leaf | Accounting Services | الخدمات المحاسبية | [ ] |
| `finance-accounting.accounting-tax` | group | Accounting & Tax | المحاسبة والضرائب | [ ] |
| `finance-accounting.analysis-planning` | group | Financial Analysis & Planning | التحليل والتخطيط المالي | [ ] |
| `finance-accounting.bookkeeping` | leaf | Bookkeeping | مسك الدفاتر | [ ] |
| `finance-accounting.budgeting-forecasting` | leaf | Budgeting & Forecasting | إعداد الميزانيات والتوقعات | [ ] |
| `finance-accounting.financial-analysis` | leaf | Financial Analysis | التحليل المالي | [ ] |
| `finance-accounting.financial-modeling` | leaf | Financial Modeling | النمذجة المالية | [ ] |
| `finance-accounting.investment-consulting` | leaf | Investment Consulting | الاستشارات الاستثمارية | [ ] |
| `finance-accounting.tax-vat-services` | leaf | Tax, Zakat & VAT Services | خدمات الضرائب والزكاة وضريبة القيمة المضافة | [ ] |
| `graphics-design.brand-identity-guidelines` | leaf | Brand Identity Guidelines | إرشادات الهوية البصرية | [ ] |
| `graphics-design.brand-visual` | group | Brand & Visual Design | العلامة التجارية والتصميم البصري | [ ] |
| `graphics-design.illustration-print` | group | Illustration & Print | الرسوم والطباعة | [ ] |
| `graphics-design.product-digital` | group | Product & Digital Design | تصميم المنتجات والواجهات | [ ] |
| `graphics-design.three-d-design` | leaf | 3D Design | التصميم ثلاثي الأبعاد | [ ] |
| `local-services.beauty-personal-care` | leaf | Beauty & Personal Care | الجمال والعناية الشخصية | [ ] |
| `local-services.beauty-wellness` | group | Beauty, Fitness & Wellness | الجمال واللياقة والعافية | [ ] |
| `local-services.catering-food-preparation` | leaf | Catering & Food Preparation | التموين وإعداد الطعام | [ ] |
| `local-services.childcare` | group | Childcare | رعاية الأطفال | [ ] |
| `local-services.childcare-services` | leaf | Childcare Services | خدمات رعاية الأطفال | [ ] |
| `local-services.cleaning-services` | leaf | Cleaning Services | خدمات التنظيف | [ ] |
| `local-services.event-planning` | leaf | Event Planning | تخطيط الفعاليات | [ ] |
| `local-services.events-travel` | group | Events, Travel & Personal | الفعاليات والسفر والخدمات الشخصية | [ ] |
| `local-services.food-catering` | group | Food & Catering | الطعام والتموين | [ ] |
| `local-services.health-care` | group | Health & Care | الصحة والرعاية | [ ] |
| `local-services.home-maintenance` | group | Home Maintenance | صيانة المنزل | [ ] |
| `local-services.home-maintenance-services` | leaf | Home Maintenance Services | خدمات صيانة المنزل | [ ] |
| `local-services.medical-health-advice` | leaf | Medical & Health Advice | الاستشارات الطبية والصحية | [ ] |
| `local-services.mental-health-services` | leaf | Mental Health Services | خدمات الصحة النفسية | [ ] |
| `local-services.nutrition` | leaf | Nutrition Services | خدمات التغذية | [ ] |
| `local-services.personal-styling` | leaf | Personal Styling | تنسيق المظهر الشخصي | [ ] |
| `local-services.personal-training` | leaf | Personal Training | التدريب الشخصي | [ ] |
| `local-services.physical-therapy` | leaf | Physical Therapy | العلاج الطبيعي | [ ] |
| `local-services.real-estate` | group | Real Estate Support | دعم الأعمال العقارية | [ ] |
| `local-services.real-estate-services` | leaf | Real Estate Services | الخدمات العقارية | [ ] |
| `local-services.transport` | group | Transport & Delivery | النقل والتوصيل | [ ] |
| `local-services.transportation-services` | leaf | Transportation Services | خدمات النقل | [ ] |
| `local-services.travel-planning` | leaf | Travel Planning | تخطيط السفر | [ ] |
| `music-audio.jingles-sonic-branding` | leaf | Jingles & Sonic Branding | الشارات والهوية الصوتية | [ ] |
| `music-audio.production-composition` | group | Music Production & Composition | الإنتاج والتأليف الموسيقي | [ ] |
| `music-audio.voice-podcast` | group | Voice, Podcast & Sound | الصوت والبودكاست والمؤثرات | [ ] |
| `photography.commercial` | group | Commercial Photography | التصوير التجاري | [ ] |
| `photography.event-photography` | leaf | Event Photography | تصوير الفعاليات | [ ] |
| `photography.people-events` | group | People & Event Photography | تصوير الأشخاص والفعاليات | [ ] |
| `photography.photo-editing-retouching` | leaf | Photo Editing & Retouching | تحرير الصور وتنقيحها | [ ] |
| `photography.portrait-photography` | leaf | Portrait Photography | تصوير البورتريه | [ ] |
| `photography.post-production` | group | Photo Post-production | معالجة الصور | [ ] |
| `photography.product-photography` | leaf | Product Photography | تصوير المنتجات | [ ] |
| `photography.real-estate-photography` | leaf | Real Estate Photography | التصوير العقاري | [ ] |
| `programming-tech.automation-emerging` | group | Automation & Emerging Technology | الأتمتة والتقنيات الناشئة | [ ] |
| `programming-tech.automation-integrations` | leaf | Automation & Integrations | الأتمتة والتكاملات | [ ] |
| `programming-tech.backend-api-development` | leaf | Backend & API Development | تطوير الواجهات الخلفية وواجهات البرمجة | [ ] |
| `programming-tech.blockchain-development` | leaf | Blockchain Development | تطوير البلوك تشين | [ ] |
| `programming-tech.cloud-architecture` | leaf | Cloud Architecture | هندسة الحلول السحابية | [ ] |
| `programming-tech.cloud-devops` | group | Cloud & DevOps | السحابة وعمليات التطوير | [ ] |
| `programming-tech.cms-development` | leaf | CMS Development | تطوير أنظمة إدارة المحتوى | [ ] |
| `programming-tech.code-review` | leaf | Code Review | مراجعة الشفرة | [ ] |
| `programming-tech.commerce-cms` | group | Commerce & CMS | التجارة وأنظمة إدارة المحتوى | [ ] |
| `programming-tech.database-development` | leaf | Database Development | تطوير قواعد البيانات | [ ] |
| `programming-tech.desktop-applications` | leaf | Desktop Applications | تطبيقات سطح المكتب | [ ] |
| `programming-tech.devops-platform-engineering` | leaf | DevOps & Platform Engineering | ديف أوبس وهندسة المنصات | [ ] |
| `programming-tech.embedded-iot` | leaf | Embedded Systems & IoT | الأنظمة المضمنة وإنترنت الأشياء | [ ] |
| `programming-tech.frontend-development` | leaf | Frontend Development | تطوير الواجهات الأمامية | [ ] |
| `programming-tech.full-stack-development` | leaf | Full-stack Development | تطوير متكامل | [ ] |
| `programming-tech.game-development` | leaf | Game Development | تطوير الألعاب | [ ] |
| `programming-tech.mobile-app-development` | leaf | Mobile App Development | تطوير تطبيقات الجوال | [ ] |
| `programming-tech.qa-security` | group | Quality & Security | الجودة والأمن السيبراني | [ ] |
| `programming-tech.software-architecture` | leaf | Software Architecture | هندسة البرمجيات | [ ] |
| `programming-tech.software-development` | group | Software Development | تطوير البرمجيات | [ ] |
| `programming-tech.technical-support` | leaf | Technical Support | الدعم التقني | [ ] |
| `programming-tech.web-apps` | group | Web & App Development | تطوير الويب والتطبيقات | [ ] |
| `tutoring-education.academic` | group | Academic Learning | التعلم الأكاديمي | [ ] |
| `tutoring-education.academic-skills-research-methods` | leaf | Academic Skills & Research Methods | المهارات الأكاديمية ومناهج البحث | [ ] |
| `tutoring-education.career-coaching` | leaf | Career Coaching | الإرشاد المهني | [ ] |
| `tutoring-education.coaching-training` | group | Coaching & Professional Training | التدريب والتطوير المهني | [ ] |
| `tutoring-education.coding-instruction` | leaf | Coding Instruction | تعليم البرمجة | [ ] |
| `tutoring-education.fitness-coaching` | leaf | Fitness Coaching | التدريب على اللياقة | [ ] |
| `tutoring-education.language` | group | Language Learning | تعلم اللغات | [ ] |
| `tutoring-education.language-instruction` | leaf | Language Instruction | تعليم اللغات | [ ] |
| `tutoring-education.leadership-coaching` | leaf | Leadership Coaching | تدريب القيادة | [ ] |
| `tutoring-education.personal-development-coaching` | leaf | Personal Development Coaching | تدريب التطوير الشخصي | [ ] |
| `tutoring-education.professional-training` | leaf | Professional Training | التدريب المهني | [ ] |
| `tutoring-education.subject-tutoring` | leaf | Subject Tutoring | الدروس الأكاديمية | [ ] |
| `video-animation.animation-vfx` | group | Animation & VFX | الرسوم المتحركة والمؤثرات البصرية | [ ] |
| `video-animation.color-grading` | leaf | Color Grading | تصحيح الألوان | [ ] |
| `video-animation.editing-post` | group | Editing & Post-production | المونتاج وما بعد الإنتاج | [ ] |
| `video-animation.visual-effects` | leaf | Visual Effects | المؤثرات البصرية | [ ] |
| `writing-translation.career-documents` | leaf | Career Documents | الوثائق المهنية | [ ] |
| `writing-translation.career-research` | group | Career & Research Writing | الكتابة المهنية والبحثية | [ ] |
| `writing-translation.content` | group | Content Writing | كتابة المحتوى | [ ] |
| `writing-translation.language-localization` | group | Language & Localization | اللغات والتوطين | [ ] |
| `writing-translation.localization` | leaf | Localization | التوطين | [ ] |
| `writing-translation.research-editing-summaries` | leaf | Research Editing & Summaries | تحرير البحوث والملخصات | [ ] |

### Client Brief EN/AR label and help-text queue (129)

| Field key | EN candidate | AR candidate | EN help candidate | AR help candidate | Native decision |
| --- | --- | --- | --- | --- | --- |
| `overview` | Overview | نظرة عامة | Provide only the minimum non-sensitive context needed for overview. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نظرة عامة. | [ ] |
| `goals` | Goals | الأهداف | Provide only the minimum non-sensitive context needed for goals. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الأهداف. | [ ] |
| `scope` | Scope of work | نطاق العمل | Provide only the minimum non-sensitive context needed for scope of work. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق العمل. | [ ] |
| `deliverables` | Required deliverables | المخرجات المطلوبة | Provide only the minimum non-sensitive context needed for required deliverables. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المخرجات المطلوبة. | [ ] |
| `reference-links` | Reference links | روابط مرجعية | Provide only the minimum non-sensitive context needed for reference links. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ روابط مرجعية. | [ ] |
| `timeline-context` | Timeline context | الإطار الزمني | Provide only the minimum non-sensitive context needed for timeline context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الإطار الزمني. | [ ] |
| `constraints` | Constraints and exclusions | القيود والاستثناءات | Provide only the minimum non-sensitive context needed for constraints and exclusions. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ القيود والاستثناءات. | [ ] |
| `task-scope` | Task scope | نطاق المهام | Provide only the minimum non-sensitive context needed for task scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق المهام. | [ ] |
| `support-channel-context` | Channel context | سياق قناة الدعم | Provide only the minimum non-sensitive context needed for channel context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق قناة الدعم. | [ ] |
| `expected-volume-context` | Expected volume | الحجم المتوقع | Provide only the minimum non-sensitive context needed for expected volume. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الحجم المتوقع. | [ ] |
| `existing-systems-context` | Existing systems context | سياق الأنظمة الحالية | Provide only the minimum non-sensitive context needed for existing systems context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق الأنظمة الحالية. | [ ] |
| `language-context` | Language context | السياق اللغوي | Provide only the minimum non-sensitive context needed for language context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ السياق اللغوي. | [ ] |
| `redacted-sample-input` | Redacted sample input | عينة إدخال منقحة | Provide only the minimum non-sensitive context needed for redacted sample input. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ عينة إدخال منقحة. | [ ] |
| `space-or-project-type` | Space or project type | نوع المساحة أو المشروع | Provide only the minimum non-sensitive context needed for space or project type. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نوع المساحة أو المشروع. | [ ] |
| `dimensions-or-area` | Dimensions or area | الأبعاد أو المساحة | Provide only the minimum non-sensitive context needed for dimensions or area. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الأبعاد أو المساحة. | [ ] |
| `existing-plans` | Existing plans | المخططات الحالية | Provide only the minimum non-sensitive context needed for existing plans. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المخططات الحالية. | [ ] |
| `style-direction` | Style direction | التوجه التصميمي | Provide only the minimum non-sensitive context needed for style direction. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ التوجه التصميمي. | [ ] |
| `built-deliverable-needs` | Built-environment deliverable needs | احتياجات مخرجات البيئة المبنية | Provide only the minimum non-sensitive context needed for built-environment deliverable needs. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ احتياجات مخرجات البيئة المبنية. | [ ] |
| `decision-context` | Decision context | سياق القرار | Provide only the minimum non-sensitive context needed for decision context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق القرار. | [ ] |
| `stakeholder-context` | Stakeholder context | سياق أصحاب المصلحة | Provide only the minimum non-sensitive context needed for stakeholder context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق أصحاب المصلحة. | [ ] |
| `industry-context` | Industry context | سياق القطاع | Provide only the minimum non-sensitive context needed for industry context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق القطاع. | [ ] |
| `problem-statement` | Problem statement | وصف المشكلة | Provide only the minimum non-sensitive context needed for problem statement. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ وصف المشكلة. | [ ] |
| `data-readiness` | Data readiness | جاهزية البيانات | Provide only the minimum non-sensitive context needed for data readiness. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ جاهزية البيانات. | [ ] |
| `data-sensitivity` | Data sensitivity classification | تصنيف حساسية البيانات | Provide only the minimum non-sensitive context needed for data sensitivity classification. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تصنيف حساسية البيانات. | [ ] |
| `integration-deployment-needs` | Integration and deployment needs | احتياجات التكامل والنشر | Provide only the minimum non-sensitive context needed for integration and deployment needs. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ احتياجات التكامل والنشر. | [ ] |
| `evaluation-goals` | Evaluation goals | أهداف التقييم | Provide only the minimum non-sensitive context needed for evaluation goals. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أهداف التقييم. | [ ] |
| `redacted-sample-data` | Redacted sample data | عينة بيانات منقحة | Provide only the minimum non-sensitive context needed for redacted sample data. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ عينة بيانات منقحة. | [ ] |
| `marketing-objective-brief` | Marketing objective | الهدف التسويقي | Provide only the minimum non-sensitive context needed for marketing objective. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الهدف التسويقي. | [ ] |
| `audience-context` | Audience context | سياق الجمهور | Provide only the minimum non-sensitive context needed for audience context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق الجمهور. | [ ] |
| `channel-context` | Channel context | سياق القنوات | Provide only the minimum non-sensitive context needed for channel context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق القنوات. | [ ] |
| `measurement-goals` | Measurement goals | أهداف القياس | Provide only the minimum non-sensitive context needed for measurement goals. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أهداف القياس. | [ ] |
| `brand-assets-file` | Brand assets | أصول العلامة التجارية | Provide only the minimum non-sensitive context needed for brand assets. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أصول العلامة التجارية. | [ ] |
| `finance-service-scope` | Finance service scope | نطاق الخدمة المالية | Provide only the minimum non-sensitive context needed for finance service scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق الخدمة المالية. | [ ] |
| `reporting-period` | Reporting period | فترة التقارير | Provide only the minimum non-sensitive context needed for reporting period. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ فترة التقارير. | [ ] |
| `record-availability` | Record availability | توفر السجلات | Provide only the minimum non-sensitive context needed for record availability. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ توفر السجلات. | [ ] |
| `finance-software-context` | Software context without credentials | سياق البرنامج دون بيانات دخول | Provide only the minimum non-sensitive context needed for software context without credentials. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق البرنامج دون بيانات دخول. | [ ] |
| `finance-deliverable` | Required finance deliverable | المخرج المالي المطلوب | Provide only the minimum non-sensitive context needed for required finance deliverable. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المخرج المالي المطلوب. | [ ] |
| `design-use-context` | Design use context | سياق استخدام التصميم | Provide only the minimum non-sensitive context needed for design use context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق استخدام التصميم. | [ ] |
| `brand-context` | Brand context | سياق العلامة التجارية | Provide only the minimum non-sensitive context needed for brand context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق العلامة التجارية. | [ ] |
| `dimensions-format` | Dimensions and format | الأبعاد والتنسيق | Provide only the minimum non-sensitive context needed for dimensions and format. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الأبعاد والتنسيق. | [ ] |
| `style-references` | Style references | مراجع الأسلوب | Provide only the minimum non-sensitive context needed for style references. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مراجع الأسلوب. | [ ] |
| `design-assets-file` | Existing design assets | أصول التصميم الحالية | Provide only the minimum non-sensitive context needed for existing design assets. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أصول التصميم الحالية. | [ ] |
| `broad-service-area` | Broad city or region only | المدينة أو المنطقة العامة فقط | Provide only the minimum non-sensitive context needed for broad city or region only. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المدينة أو المنطقة العامة فقط. | [ ] |
| `delivery-mode-context` | Delivery mode context | سياق طريقة تقديم الخدمة | Provide only the minimum non-sensitive context needed for delivery mode context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق طريقة تقديم الخدمة. | [ ] |
| `availability-window` | General availability window | نافذة التوفر العامة | Provide only the minimum non-sensitive context needed for general availability window. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نافذة التوفر العامة. | [ ] |
| `safety-boundaries` | Safety and scope boundaries | حدود السلامة والنطاق | Provide only the minimum non-sensitive context needed for safety and scope boundaries. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود السلامة والنطاق. | [ ] |
| `audio-purpose` | Audio purpose | غرض العمل الصوتي | Provide only the minimum non-sensitive context needed for audio purpose. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ غرض العمل الصوتي. | [ ] |
| `source-material-context` | Source material context | سياق المواد المصدرية | Provide only the minimum non-sensitive context needed for source material context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق المواد المصدرية. | [ ] |
| `duration-volume` | Duration or volume | المدة أو الحجم | Provide only the minimum non-sensitive context needed for duration or volume. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المدة أو الحجم. | [ ] |
| `audio-usage-context` | Usage context | سياق الاستخدام | Provide only the minimum non-sensitive context needed for usage context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق الاستخدام. | [ ] |
| `source-audio-file` | Source audio | الملف الصوتي المصدر | Provide only the minimum non-sensitive context needed for source audio. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الملف الصوتي المصدر. | [ ] |
| `shoot-type` | Shoot type | نوع التصوير | Provide only the minimum non-sensitive context needed for shoot type. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نوع التصوير. | [ ] |
| `broad-location-context` | Broad location context | سياق الموقع العام | Provide only the minimum non-sensitive context needed for broad location context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق الموقع العام. | [ ] |
| `date-window` | Date window | الفترة الزمنية | Provide only the minimum non-sensitive context needed for date window. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الفترة الزمنية. | [ ] |
| `subject-count-brief` | Subject count | عدد العناصر أو الأشخاص | Provide only the minimum non-sensitive context needed for subject count. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ عدد العناصر أو الأشخاص. | [ ] |
| `photo-usage-context` | Image usage context | سياق استخدام الصور | Provide only the minimum non-sensitive context needed for image usage context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق استخدام الصور. | [ ] |
| `photography-references` | Photography references | مراجع التصوير | Provide only the minimum non-sensitive context needed for photography references. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مراجع التصوير. | [ ] |
| `source-images-file` | Source images with consent | الصور المصدرية بموافقة | Provide only the minimum non-sensitive context needed for source images with consent. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الصور المصدرية بموافقة. | [ ] |
| `technical-objective` | Technical objective | الهدف التقني | Provide only the minimum non-sensitive context needed for technical objective. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الهدف التقني. | [ ] |
| `current-stack-context` | Current stack context | سياق البنية التقنية الحالية | Provide only the minimum non-sensitive context needed for current stack context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق البنية التقنية الحالية. | [ ] |
| `technical-integration-needs` | Integration needs | احتياجات التكامل | Provide only the minimum non-sensitive context needed for integration needs. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ احتياجات التكامل. | [ ] |
| `deployment-support-optionality` | Optional deployment or support scope | نطاق النشر أو الدعم الاختياري | Provide only the minimum non-sensitive context needed for optional deployment or support scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق النشر أو الدعم الاختياري. | [ ] |
| `acceptance-criteria` | Acceptance criteria | معايير القبول | Provide only the minimum non-sensitive context needed for acceptance criteria. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ معايير القبول. | [ ] |
| `sanitized-technical-reference` | Sanitized technical reference | مرجع تقني منقح | Provide only the minimum non-sensitive context needed for sanitized technical reference. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مرجع تقني منقح. | [ ] |
| `subject-level-context` | Subject and level context | سياق المادة والمستوى | Provide only the minimum non-sensitive context needed for subject and level context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق المادة والمستوى. | [ ] |
| `learning-goals` | Learning goals | أهداف التعلم | Provide only the minimum non-sensitive context needed for learning goals. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أهداف التعلم. | [ ] |
| `current-knowledge` | Current knowledge | المعرفة الحالية | Provide only the minimum non-sensitive context needed for current knowledge. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المعرفة الحالية. | [ ] |
| `schedule-context` | Schedule context | سياق الجدول | Provide only the minimum non-sensitive context needed for schedule context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق الجدول. | [ ] |
| `voluntary-accessibility-context` | Voluntary accessibility context | سياق تسهيلات الوصول الاختياري | Provide only the minimum non-sensitive context needed for voluntary accessibility context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق تسهيلات الوصول الاختياري. | [ ] |
| `learning-material-file` | Optional learning material | مادة تعليمية اختيارية | Provide only the minimum non-sensitive context needed for optional learning material. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مادة تعليمية اختيارية. | [ ] |
| `video-purpose-brief` | Video purpose | غرض الفيديو | Provide only the minimum non-sensitive context needed for video purpose. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ غرض الفيديو. | [ ] |
| `source-footage-context` | Source footage context | سياق اللقطات المصدرية | Provide only the minimum non-sensitive context needed for source footage context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق اللقطات المصدرية. | [ ] |
| `target-duration` | Target duration | المدة المستهدفة | Provide only the minimum non-sensitive context needed for target duration. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المدة المستهدفة. | [ ] |
| `video-output-context` | Output context | سياق المخرجات | Provide only the minimum non-sensitive context needed for output context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق المخرجات. | [ ] |
| `source-media-file` | Source media | الوسائط المصدرية | Provide only the minimum non-sensitive context needed for source media. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الوسائط المصدرية. | [ ] |
| `content-purpose` | Content purpose | غرض المحتوى | Provide only the minimum non-sensitive context needed for content purpose. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ غرض المحتوى. | [ ] |
| `source-language-context` | Source language context | سياق اللغة المصدرية | Provide only the minimum non-sensitive context needed for source language context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق اللغة المصدرية. | [ ] |
| `target-language-context` | Target language context | سياق اللغة المستهدفة | Provide only the minimum non-sensitive context needed for target language context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق اللغة المستهدفة. | [ ] |
| `word-volume` | Word volume | حجم الكلمات | Provide only the minimum non-sensitive context needed for word volume. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حجم الكلمات. | [ ] |
| `audience-tone` | Audience and tone | الجمهور والنبرة | Provide only the minimum non-sensitive context needed for audience and tone. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الجمهور والنبرة. | [ ] |
| `source-document-file` | Source document | المستند المصدري | Provide only the minimum non-sensitive context needed for source document. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ المستند المصدري. | [ ] |
| `issue-taxonomy-and-escalation` | Issue taxonomy and escalation rules | تصنيف المشكلات وقواعد التصعيد | Provide only the minimum non-sensitive context needed for issue taxonomy and escalation rules. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تصنيف المشكلات وقواعد التصعيد. | [ ] |
| `source-and-output-format` | Source and output format | تنسيق المصدر والمخرجات | Provide only the minimum non-sensitive context needed for source and output format. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تنسيق المصدر والمخرجات. | [ ] |
| `task-priority-and-cadence` | Task priorities and cadence | أولويات المهام وتواترها | Provide only the minimum non-sensitive context needed for task priorities and cadence. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أولويات المهام وتواترها. | [ ] |
| `design-stage-and-output-set` | Design stage and output set | مرحلة التصميم ومجموعة المخرجات | Provide only the minimum non-sensitive context needed for design stage and output set. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مرحلة التصميم ومجموعة المخرجات. | [ ] |
| `model-detail-and-exchange-format` | Model detail and exchange format | تفاصيل النموذج وتنسيق التبادل | Provide only the minimum non-sensitive context needed for model detail and exchange format. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تفاصيل النموذج وتنسيق التبادل. | [ ] |
| `discipline-and-jurisdiction-boundary` | Discipline and jurisdiction boundary | حدود التخصص والنطاق القضائي | Provide only the minimum non-sensitive context needed for discipline and jurisdiction boundary. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود التخصص والنطاق القضائي. | [ ] |
| `customer-journey-scope` | Customer journey scope | نطاق رحلة العميل | Provide only the minimum non-sensitive context needed for customer journey scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق رحلة العميل. | [ ] |
| `people-policy-or-role-scope` | People policy or role scope | نطاق سياسة الأفراد أو الدور | Provide only the minimum non-sensitive context needed for people policy or role scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق سياسة الأفراد أو الدور. | [ ] |
| `project-or-product-artifacts` | Project or product artifacts | مخرجات المشروع أو المنتج | Provide only the minimum non-sensitive context needed for project or product artifacts. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مخرجات المشروع أو المنتج. | [ ] |
| `decision-and-recommendation-scope` | Decision and recommendation scope | نطاق القرار والتوصيات | Provide only the minimum non-sensitive context needed for decision and recommendation scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق القرار والتوصيات. | [ ] |
| `model-use-and-evaluation-boundary` | Model use and evaluation boundary | حدود استخدام النموذج وتقييمه | Provide only the minimum non-sensitive context needed for model use and evaluation boundary. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود استخدام النموذج وتقييمه. | [ ] |
| `analysis-and-reporting-scope` | Analysis and reporting scope | نطاق التحليل والتقارير | Provide only the minimum non-sensitive context needed for analysis and reporting scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق التحليل والتقارير. | [ ] |
| `data-platform-and-governance-scope` | Data platform and governance scope | نطاق منصة البيانات والحوكمة | Provide only the minimum non-sensitive context needed for data platform and governance scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق منصة البيانات والحوكمة. | [ ] |
| `channel-and-content-scope` | Channel and content scope | نطاق القنوات والمحتوى | Provide only the minimum non-sensitive context needed for channel and content scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق القنوات والمحتوى. | [ ] |
| `commerce-and-sales-artifacts` | Commerce and sales artifacts | مخرجات التجارة والمبيعات | Provide only the minimum non-sensitive context needed for commerce and sales artifacts. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مخرجات التجارة والمبيعات. | [ ] |
| `measurement-and-optimization-scope` | Measurement and optimization scope | نطاق القياس والتحسين | Provide only the minimum non-sensitive context needed for measurement and optimization scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق القياس والتحسين. | [ ] |
| `accounting-period-and-non-advisory-scope` | Accounting period and non-advisory scope | الفترة المحاسبية والنطاق غير الاستشاري | Provide only the minimum non-sensitive context needed for accounting period and non-advisory scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ الفترة المحاسبية والنطاق غير الاستشاري. | [ ] |
| `analysis-horizon-and-assumptions` | Analysis horizon and assumptions | أفق التحليل والافتراضات | Provide only the minimum non-sensitive context needed for analysis horizon and assumptions. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ أفق التحليل والافتراضات. | [ ] |
| `brand-system-and-applications` | Brand system and applications | نظام العلامة وتطبيقاته | Provide only the minimum non-sensitive context needed for brand system and applications. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نظام العلامة وتطبيقاته. | [ ] |
| `artwork-and-production-specs` | Artwork and production specifications | مواصفات العمل الفني والإنتاج | Provide only the minimum non-sensitive context needed for artwork and production specifications. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مواصفات العمل الفني والإنتاج. | [ ] |
| `product-and-interface-output` | Product and interface output | مخرجات المنتج والواجهة | Provide only the minimum non-sensitive context needed for product and interface output. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مخرجات المنتج والواجهة. | [ ] |
| `non-medical-personal-care-scope` | Non-medical personal-care scope | نطاق العناية الشخصية غير الطبية | Provide only the minimum non-sensitive context needed for non-medical personal-care scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق العناية الشخصية غير الطبية. | [ ] |
| `safeguarding-policy-boundary` | Safeguarding policy boundary without child data | حدود سياسة الحماية دون بيانات الطفل | Provide only the minimum non-sensitive context needed for safeguarding policy boundary without child data. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود سياسة الحماية دون بيانات الطفل. | [ ] |
| `event-or-trip-planning-scope` | Event or trip planning scope | نطاق تخطيط الفعالية أو الرحلة | Provide only the minimum non-sensitive context needed for event or trip planning scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق تخطيط الفعالية أو الرحلة. | [ ] |
| `food-service-format-and-guest-band` | Food service format and guest-count band | صيغة خدمة الطعام ونطاق عدد الضيوف | Provide only the minimum non-sensitive context needed for food service format and guest-count band. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ صيغة خدمة الطعام ونطاق عدد الضيوف. | [ ] |
| `non-clinical-health-boundary` | Non-clinical scope boundary without health details | حدود النطاق غير السريري دون تفاصيل صحية | Provide only the minimum non-sensitive context needed for non-clinical scope boundary without health details. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود النطاق غير السريري دون تفاصيل صحية. | [ ] |
| `property-task-without-address` | Property task without an exact address | مهمة العقار دون عنوان دقيق | Provide only the minimum non-sensitive context needed for property task without an exact address. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مهمة العقار دون عنوان دقيق. | [ ] |
| `non-transactional-property-scope` | Non-transactional property scope | نطاق عقاري غير معاملاتي | Provide only the minimum non-sensitive context needed for non-transactional property scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق عقاري غير معاملاتي. | [ ] |
| `transport-planning-without-route-data` | Transport planning without route or identity data | تخطيط النقل دون بيانات المسار أو الهوية | Provide only the minimum non-sensitive context needed for transport planning without route or identity data. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تخطيط النقل دون بيانات المسار أو الهوية. | [ ] |
| `composition-and-audio-output` | Composition and audio output | التأليف والمخرجات الصوتية | Provide only the minimum non-sensitive context needed for composition and audio output. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ التأليف والمخرجات الصوتية. | [ ] |
| `voice-or-episode-production-scope` | Voice or episode production scope | نطاق إنتاج الصوت أو الحلقة | Provide only the minimum non-sensitive context needed for voice or episode production scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق إنتاج الصوت أو الحلقة. | [ ] |
| `product-or-property-shot-list` | Product or property shot list | قائمة لقطات المنتج أو العقار | Provide only the minimum non-sensitive context needed for product or property shot list. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ قائمة لقطات المنتج أو العقار. | [ ] |
| `subject-and-consent-context` | Subject and consent context | سياق العناصر والموافقة | Provide only the minimum non-sensitive context needed for subject and consent context. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ سياق العناصر والموافقة. | [ ] |
| `retouching-and-output-scope` | Retouching and output scope | نطاق التنقيح والمخرجات | Provide only the minimum non-sensitive context needed for retouching and output scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق التنقيح والمخرجات. | [ ] |
| `automation-boundary-and-handover` | Automation boundary and handover | حدود الأتمتة والتسليم | Provide only the minimum non-sensitive context needed for automation boundary and handover. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود الأتمتة والتسليم. | [ ] |
| `architecture-or-platform-artifacts` | Architecture or platform artifacts | مخرجات البنية أو المنصة | Provide only the minimum non-sensitive context needed for architecture or platform artifacts. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مخرجات البنية أو المنصة. | [ ] |
| `store-or-content-platform-scope` | Store or content-platform scope | نطاق المتجر أو منصة المحتوى | Provide only the minimum non-sensitive context needed for store or content-platform scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق المتجر أو منصة المحتوى. | [ ] |
| `authorized-test-scope` | Authorized test scope | نطاق الاختبار المصرح به | Provide only the minimum non-sensitive context needed for authorized test scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق الاختبار المصرح به. | [ ] |
| `application-and-platform-target` | Application and platform target | هدف التطبيق والمنصة | Provide only the minimum non-sensitive context needed for application and platform target. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ هدف التطبيق والمنصة. | [ ] |
| `interface-api-and-integration-scope` | Interface, API, and integration scope | نطاق الواجهة وواجهة البرمجة والتكامل | Provide only the minimum non-sensitive context needed for interface, api, and integration scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق الواجهة وواجهة البرمجة والتكامل. | [ ] |
| `learning-support-and-integrity-boundary` | Learning support and academic-integrity boundary | حدود دعم التعلم والنزاهة الأكاديمية | Provide only the minimum non-sensitive context needed for learning support and academic-integrity boundary. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود دعم التعلم والنزاهة الأكاديمية. | [ ] |
| `coaching-or-training-boundary` | Coaching or training boundary | حدود الإرشاد أو التدريب | Provide only the minimum non-sensitive context needed for coaching or training boundary. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ حدود الإرشاد أو التدريب. | [ ] |
| `language-pair-and-current-level` | Language pair and current level | زوج اللغات والمستوى الحالي | Provide only the minimum non-sensitive context needed for language pair and current level. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ زوج اللغات والمستوى الحالي. | [ ] |
| `animation-or-effects-shot-scope` | Animation or effects shot scope | نطاق لقطات الرسوم أو المؤثرات | Provide only the minimum non-sensitive context needed for animation or effects shot scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق لقطات الرسوم أو المؤثرات. | [ ] |
| `editing-and-delivery-specs` | Editing and delivery specifications | مواصفات التحرير والتسليم | Provide only the minimum non-sensitive context needed for editing and delivery specifications. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ مواصفات التحرير والتسليم. | [ ] |
| `career-or-research-document-scope` | Career or research document scope | نطاق مستندات المهنة أو البحث | Provide only the minimum non-sensitive context needed for career or research document scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ نطاق مستندات المهنة أو البحث. | [ ] |
| `content-format-and-purpose` | Content format and purpose | تنسيق المحتوى وغرضه | Provide only the minimum non-sensitive context needed for content format and purpose. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ تنسيق المحتوى وغرضه. | [ ] |
| `language-direction-and-localization-scope` | Language direction and localization scope | اتجاه اللغة ونطاق التوطين | Provide only the minimum non-sensitive context needed for language direction and localization scope. | قدّم الحد الأدنى من السياق غير الحساس المطلوب لـ اتجاه اللغة ونطاق التوطين. | [ ] |

### B2B target decision index (733 exact targets)

Every target has `nativeReviewRequired=true`. The exact candidates are byte-pinned at `data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`; every row below has a resolvable JSON pointer and a separate native decision.

| Registry | Target ID | EN candidate | AR candidate | Exact JSON pointer | Native decision |
| --- | --- | --- | --- | --- | --- |
| `skills` | `skill.2d-animation` | 2D Animation | أنيميشن ثنائي الأبعاد | `/registries/skills/0` | [ ] |
| `skills` | `skill.3d-animation` | 3D Animation | أنيميشن ثلاثي الأبعاد | `/registries/skills/1` | [ ] |
| `skills` | `skill.3d-modeling` | 3D Modeling | نمذجة ثلاثية الأبعاد | `/registries/skills/2` | [ ] |
| `skills` | `skill.3d-rendering` | 3D Rendering | رندر 3D | `/registries/skills/3` | [ ] |
| `skills` | `skill.3d-rigging` | 3D Rigging | ريغينغ 3D | `/registries/skills/4` | [ ] |
| `skills` | `skill.3d-texturing` | 3D Texturing | خامات ثلاثية الأبعاد | `/registries/skills/5` | [ ] |
| `skills` | `skill.a-b-testing` | A/B Testing | اختبار A/B | `/registries/skills/6` | [ ] |
| `skills` | `skill.academic-writing` | Academic Writing | كتابة أكاديمية | `/registries/skills/7` | [ ] |
| `skills` | `skill.accessibility-engineering` | Accessibility Engineering | هندسة إمكانية الوصول | `/registries/skills/8` | [ ] |
| `skills` | `skill.accounting` | Accounting | المحاسبة | `/registries/skills/9` | [ ] |
| `skills` | `skill.accounts-payable` | Accounts Payable | حسابات دائنة | `/registries/skills/10` | [ ] |
| `skills` | `skill.accounts-receivable` | Accounts Receivable | حسابات مدينة | `/registries/skills/11` | [ ] |
| `skills` | `skill.agile-project-practice` | Agile | أجايل | `/registries/skills/12` | [ ] |
| `skills` | `skill.ai-evaluation` | AI Evaluation | تقييم الذكاء الاصطناعي | `/registries/skills/13` | [ ] |
| `skills` | `skill.ai-model-integration` | AI Model Integration | تكامل نماذج الذكاء الاصطناعي | `/registries/skills/14` | [ ] |
| `skills` | `skill.android-development` | Android Development | تطوير أندرويد | `/registries/skills/15` | [ ] |
| `skills` | `skill.api-design` | API Design | تصميم واجهات البرمجة | `/registries/skills/16` | [ ] |
| `skills` | `skill.api-integration` | API Integration | تكامل API | `/registries/skills/17` | [ ] |
| `skills` | `skill.api-testing` | API Testing | اختبارات Postman | `/registries/skills/18` | [ ] |
| `skills` | `skill.app-campaign-management` | App Campaigns | حملات التطبيقات | `/registries/skills/19` | [ ] |
| `skills` | `skill.arabic-copywriting` | Arabic Copywriting | كتابة المحتوى العربي | `/registries/skills/20` | [ ] |
| `skills` | `skill.audio-cleanup` | Audio Cleanup | تنظيف صوت | `/registries/skills/21` | [ ] |
| `skills` | `skill.audio-editing` | Audio Editing | تحرير صوت | `/registries/skills/22` | [ ] |
| `skills` | `skill.audio-mastering` | Audio Mastering | ماستر الصوت | `/registries/skills/23` | [ ] |
| `skills` | `skill.audio-mixing` | Audio Mixing | ميكس | `/registries/skills/24` | [ ] |
| `skills` | `skill.audio-sync` | Audio Sync | مزامنة صوت | `/registries/skills/25` | [ ] |
| `skills` | `skill.automation-design` | Automation Design | تصميم الأتمتة | `/registries/skills/26` | [ ] |
| `skills` | `skill.backend-development` | Backend Development | تطوير الواجهات الخلفية | `/registries/skills/27` | [ ] |
| `skills` | `skill.backup-management` | Backup Management | نسخ احتياطي | `/registries/skills/28` | [ ] |
| `skills` | `skill.beat-making` | Beat Making | صناعة إيقاع | `/registries/skills/29` | [ ] |
| `skills` | `skill.birthday-party-planning` | Birthday Party Planning | تنظيم حفلات | `/registries/skills/30` | [ ] |
| `skills` | `skill.bookkeeping` | Bookkeeping | مسك الدفاتر | `/registries/skills/31` | [ ] |
| `skills` | `skill.brand-identity` | Brand Identity | هوية بصرية | `/registries/skills/32` | [ ] |
| `skills` | `skill.brand-positioning` | Brand Positioning | تموضع علامة | `/registries/skills/33` | [ ] |
| `skills` | `skill.brand-strategy` | Brand Strategy | استراتيجية العلامة التجارية | `/registries/skills/34` | [ ] |
| `skills` | `skill.brand-voice-writing` | Brand Voice | نبرة العلامة | `/registries/skills/35` | [ ] |
| `skills` | `skill.business-coaching` | Business Coaching | تدريب أعمال | `/registries/skills/36` | [ ] |
| `skills` | `skill.business-storytelling` | Storytelling | سرد قصصي | `/registries/skills/37` | [ ] |
| `skills` | `skill.calendar-management` | Calendar Management | إدارة مواعيد | `/registries/skills/38` | [ ] |
| `skills` | `skill.candidate-screening` | Candidate Screening | فرز مرشحين | `/registries/skills/39` | [ ] |
| `skills` | `skill.captioning` | Captioning | إعداد النصوص المصاحبة | `/registries/skills/40` | [ ] |
| `skills` | `skill.career-coaching` | Career Coaching | تدريب مهني | `/registries/skills/41` | [ ] |
| `skills` | `skill.career-guidance` | Career Guidance | إرشاد مهني | `/registries/skills/42` | [ ] |
| `skills` | `skill.character-design` | Character Design | تصميم شخصيات | `/registries/skills/43` | [ ] |
| `skills` | `skill.character-rigging` | Character Rigging | ريغينغ شخصيات | `/registries/skills/44` | [ ] |
| `skills` | `skill.checkout-development` | Checkout Development | سلة وشراء | `/registries/skills/45` | [ ] |
| `skills` | `skill.checkout-optimization` | Checkout Optimization | تحسين الشراء | `/registries/skills/46` | [ ] |
| `skills` | `skill.checkout-ui-design` | Checkout UI | واجهة الشراء | `/registries/skills/47` | [ ] |
| `skills` | `skill.citation-formatting` | Citation Formatting | تنسيق مراجع | `/registries/skills/48` | [ ] |
| `skills` | `skill.cloud-architecture` | Cloud Architecture | هندسة السحابة | `/registries/skills/49` | [ ] |
| `skills` | `skill.code-review` | Code Review | مراجعة الشفرة | `/registries/skills/50` | [ ] |
| `skills` | `skill.color-grading` | Color Grading | تصحيح الألوان | `/registries/skills/51` | [ ] |
| `skills` | `skill.community-management` | Community Management | إدارة مجتمع | `/registries/skills/52` | [ ] |
| `skills` | `skill.competitor-analysis` | Competitor Analysis | تحليل منافسين | `/registries/skills/53` | [ ] |
| `skills` | `skill.content-repurposing` | Content Repurposing | إعادة استخدام محتوى | `/registries/skills/54` | [ ] |
| `skills` | `skill.content-strategy` | Content Strategy | استراتيجية المحتوى | `/registries/skills/55` | [ ] |
| `skills` | `skill.conversation-practice` | Conversation Practice | محادثة | `/registries/skills/56` | [ ] |
| `skills` | `skill.conversion-measurement` | Conversion Measurement | قياس التحويلات | `/registries/skills/57` | [ ] |
| `skills` | `skill.conversion-optimization` | Conversion Optimization | تحسين التحويل | `/registries/skills/58` | [ ] |
| `skills` | `skill.copy-editing` | Copy Editing | تحرير النصوص | `/registries/skills/59` | [ ] |
| `skills` | `skill.copywriting` | Copywriting | كتابة إعلانية | `/registries/skills/60` | [ ] |
| `skills` | `skill.core-web-vitals-optimization` | Core Web Vitals Optimization | تحسين مؤشرات أداء الويب الأساسية | `/registries/skills/61` | [ ] |
| `skills` | `skill.crm-management` | CRM | CRM | `/registries/skills/62` | [ ] |
| `skills` | `skill.customer-experience` | Customer Experience | تجربة العملاء | `/registries/skills/63` | [ ] |
| `skills` | `skill.customer-interviewing` | Customer Interviews | مقابلات عملاء | `/registries/skills/64` | [ ] |
| `skills` | `skill.customer-segmentation` | Segmentation | تقسيم جمهور | `/registries/skills/65` | [ ] |
| `skills` | `skill.customer-support` | Customer Support | خدمة عملاء | `/registries/skills/66` | [ ] |
| `skills` | `skill.cutout-animation` | Cutout Animation | أنيميشن قصاصات | `/registries/skills/67` | [ ] |
| `skills` | `skill.dashboard-design` | Dashboard Design | تصميم داشبورد | `/registries/skills/68` | [ ] |
| `skills` | `skill.data-analysis` | Data Analysis | تحليل البيانات | `/registries/skills/69` | [ ] |
| `skills` | `skill.data-cleaning` | Data Cleaning | تنظيف بيانات | `/registries/skills/70` | [ ] |
| `skills` | `skill.data-engineering` | Data Engineering | هندسة البيانات | `/registries/skills/71` | [ ] |
| `skills` | `skill.data-entry` | Data Entry | إدخال بيانات | `/registries/skills/72` | [ ] |
| `skills` | `skill.data-modeling` | Data Modeling | نمذجة بيانات | `/registries/skills/73` | [ ] |
| `skills` | `skill.data-pipeline-engineering` | Data Pipeline Engineering | مسار بيانات | `/registries/skills/74` | [ ] |
| `skills` | `skill.data-storytelling` | Data Storytelling | سرد عبر داشبورد | `/registries/skills/75` | [ ] |
| `skills` | `skill.data-visualization` | Data Visualization | تصور البيانات | `/registries/skills/76` | [ ] |
| `skills` | `skill.data-warehousing` | Data Warehousing | مستودع بيانات | `/registries/skills/77` | [ ] |
| `skills` | `skill.database-design` | Database Design | تصميم قواعد البيانات | `/registries/skills/78` | [ ] |
| `skills` | `skill.ddos-protection` | DDoS Protection | حماية DDoS | `/registries/skills/79` | [ ] |
| `skills` | `skill.deep-linking` | Deep Linking | روابط عميقة | `/registries/skills/80` | [ ] |
| `skills` | `skill.devops` | DevOps | عمليات التطوير | `/registries/skills/81` | [ ] |
| `skills` | `skill.digital-illustration` | Digital Illustration | الرسم الرقمي | `/registries/skills/82` | [ ] |
| `skills` | `skill.disaster-recovery` | Disaster Recovery | تعافي من الكوارث | `/registries/skills/83` | [ ] |
| `skills` | `skill.display-advertising` | Google Display Ads | إعلانات شبكة جوجل | `/registries/skills/84` | [ ] |
| `skills` | `skill.document-formatting` | Formatting | تنسيق | `/registries/skills/85` | [ ] |
| `skills` | `skill.ecommerce-platform-setup` | E-commerce Platform Setup | إعداد ووكومرس | `/registries/skills/86` | [ ] |
| `skills` | `skill.elt-development` | ELT Pipeline Development | ELT | `/registries/skills/87` | [ ] |
| `skills` | `skill.email-automation` | Email Automation | أتمتة البريد | `/registries/skills/88` | [ ] |
| `skills` | `skill.email-deliverability` | Deliverability | قابلية تسليم | `/registries/skills/89` | [ ] |
| `skills` | `skill.email-management` | Email Management | إدارة بريد | `/registries/skills/90` | [ ] |
| `skills` | `skill.email-marketing` | Email Marketing | تسويق عبر البريد الإلكتروني | `/registries/skills/91` | [ ] |
| `skills` | `skill.employee-onboarding` | Employee Onboarding | تهيئة الموظفين | `/registries/skills/92` | [ ] |
| `skills` | `skill.end-to-end-testing` | End-to-End Testing | اختبار طرف لطرف | `/registries/skills/93` | [ ] |
| `skills` | `skill.etl-development` | ETL Pipeline Development | استخراج وتحويل وتحميل | `/registries/skills/94` | [ ] |
| `skills` | `skill.event-planning` | Event Planning | تنظيم فعاليات | `/registries/skills/95` | [ ] |
| `skills` | `skill.event-vendor-coordination` | Vendor Coordination | تنسيق مزودين | `/registries/skills/96` | [ ] |
| `skills` | `skill.fact-checking` | Fact Checking | تدقيق معلومات | `/registries/skills/97` | [ ] |
| `skills` | `skill.feature-engineering` | Feature Engineering | هندسة خصائص | `/registries/skills/98` | [ ] |
| `skills` | `skill.financial-forecasting` | Financial Forecast | توقعات مالية | `/registries/skills/99` | [ ] |
| `skills` | `skill.financial-modeling` | Financial Modeling | النمذجة المالية | `/registries/skills/100` | [ ] |
| `skills` | `skill.flight-booking-assistance` | Flight Booking | حجز طيران | `/registries/skills/101` | [ ] |
| `skills` | `skill.foley` | Foley | فولي | `/registries/skills/102` | [ ] |
| `skills` | `skill.frame-by-frame-animation` | Frame-by-Frame Animation | أنيميشن فريم بفريم | `/registries/skills/103` | [ ] |
| `skills` | `skill.frontend-development` | Frontend Development | تطوير الواجهات الأمامية | `/registries/skills/104` | [ ] |
| `skills` | `skill.full-stack-development` | Full-stack Development | التطوير المتكامل | `/registries/skills/105` | [ ] |
| `skills` | `skill.funnel-strategy` | Funnel Strategy | استراتيجية قمع | `/registries/skills/106` | [ ] |
| `skills` | `skill.ghostwriting` | Ghostwriting | كتابة باسم الغير | `/registries/skills/107` | [ ] |
| `skills` | `skill.go-to-market-strategy` | Go-to-Market | خطة إطلاق سوق | `/registries/skills/108` | [ ] |
| `skills` | `skill.goal-setting-coaching` | Goal Setting | تحديد أهداف | `/registries/skills/109` | [ ] |
| `skills` | `skill.hashtag-research` | Hashtag Research | بحث هاشتاقات | `/registries/skills/110` | [ ] |
| `skills` | `skill.heuristic-evaluation` | Heuristic Evaluation | تقييم إرشادي | `/registries/skills/111` | [ ] |
| `skills` | `skill.honeymoon-planning` | Honeymoon Planning | تخطيط شهر عسل | `/registries/skills/112` | [ ] |
| `skills` | `skill.hotel-booking-assistance` | Hotel Booking | حجز فنادق | `/registries/skills/113` | [ ] |
| `skills` | `skill.icon-design` | Icon Design | تصميم أيقونات | `/registries/skills/114` | [ ] |
| `skills` | `skill.identity-access-management` | Identity and Access Management | إدارة صلاحيات | `/registries/skills/115` | [ ] |
| `skills` | `skill.illustration` | Illustration | رسوم توضيحية | `/registries/skills/116` | [ ] |
| `skills` | `skill.in-app-purchase-integration` | In-App Purchase Integration | مشتريات داخل التطبيق | `/registries/skills/117` | [ ] |
| `skills` | `skill.incident-response` | Incident Response | استجابة للحوادث | `/registries/skills/118` | [ ] |
| `skills` | `skill.influencer-marketing` | Influencer Marketing | تسويق مؤثرين | `/registries/skills/119` | [ ] |
| `skills` | `skill.information-architecture` | Information Architecture | هندسة المعلومات | `/registries/skills/120` | [ ] |
| `skills` | `skill.integration-testing` | Integration Testing | اختبار تكامل | `/registries/skills/121` | [ ] |
| `skills` | `skill.interaction-design` | Interaction Design | تصميم تفاعلات | `/registries/skills/122` | [ ] |
| `skills` | `skill.interview-preparation` | Interview Prep | تحضير مقابلات | `/registries/skills/123` | [ ] |
| `skills` | `skill.interview-scheduling` | Interview Scheduling | تنسيق مقابلات | `/registries/skills/124` | [ ] |
| `skills` | `skill.invoicing` | Invoicing | فواتير | `/registries/skills/125` | [ ] |
| `skills` | `skill.ios-development` | iOS Development | تطوير آي أو إس | `/registries/skills/126` | [ ] |
| `skills` | `skill.itinerary-planning` | Itinerary Planning | تخطيط برنامج | `/registries/skills/127` | [ ] |
| `skills` | `skill.job-posting` | Job Posting | نشر وظائف | `/registries/skills/128` | [ ] |
| `skills` | `skill.kanban-project-practice` | Kanban | كانبان | `/registries/skills/129` | [ ] |
| `skills` | `skill.keyword-research` | Keyword Research | بحث كلمات مفتاحية | `/registries/skills/130` | [ ] |
| `skills` | `skill.kpi-design` | KPI Design | تصميم مؤشرات | `/registries/skills/131` | [ ] |
| `skills` | `skill.kpi-monitoring` | KPI Monitoring | متابعة مؤشرات | `/registries/skills/132` | [ ] |
| `skills` | `skill.landing-page-optimization` | Landing Page Optimization | تحسين صفحة هبوط | `/registries/skills/133` | [ ] |
| `skills` | `skill.life-coaching` | Life Coaching | تدريب حياة | `/registries/skills/134` | [ ] |
| `skills` | `skill.line-editing` | Line Editing | تحرير سطري | `/registries/skills/135` | [ ] |
| `skills` | `skill.link-building` | Link Building | بناء روابط | `/registries/skills/136` | [ ] |
| `skills` | `skill.linkedin-profile-optimization` | LinkedIn Optimization | تحسين لينكدإن | `/registries/skills/137` | [ ] |
| `skills` | `skill.lip-sync` | Lip Sync | مزامنة شفاه | `/registries/skills/138` | [ ] |
| `skills` | `skill.live-chat-support` | Live Chat Support | دعم شات | `/registries/skills/139` | [ ] |
| `skills` | `skill.local-seo` | Local SEO | سيو محلي | `/registries/skills/140` | [ ] |
| `skills` | `skill.localization` | Localization | التوطين | `/registries/skills/141` | [ ] |
| `skills` | `skill.log-management` | Log Management | إدارة سجلات | `/registries/skills/142` | [ ] |
| `skills` | `skill.logo-design` | Logo Design | تصميم شعارات | `/registries/skills/143` | [ ] |
| `skills` | `skill.lottie-animation` | Lottie Animation | أنيميشن Lottie | `/registries/skills/144` | [ ] |
| `skills` | `skill.machine-learning` | Machine Learning | تعلم الآلة | `/registries/skills/145` | [ ] |
| `skills` | `skill.manual-testing` | Manual Testing | اختبار يدوي | `/registries/skills/146` | [ ] |
| `skills` | `skill.market-research` | Market Research | أبحاث السوق | `/registries/skills/147` | [ ] |
| `skills` | `skill.marketing-analytics` | Marketing Analytics | تحليلات التسويق | `/registries/skills/148` | [ ] |
| `skills` | `skill.marketing-strategy` | Marketing Strategy | استراتيجية تسويق | `/registries/skills/149` | [ ] |
| `skills` | `skill.mobile-architecture` | Mobile Architecture | هندسة تطبيقات الجوال | `/registries/skills/150` | [ ] |
| `skills` | `skill.model-deployment` | Model Deployment | نشر نماذج | `/registries/skills/151` | [ ] |
| `skills` | `skill.model-training` | Model Training | تدريب نماذج | `/registries/skills/152` | [ ] |
| `skills` | `skill.motion-design` | Motion Design | تصميم الحركة | `/registries/skills/153` | [ ] |
| `skills` | `skill.music-composition` | Music Composition | تأليف موسيقى | `/registries/skills/154` | [ ] |
| `skills` | `skill.music-production` | Music Production | إنتاج موسيقي | `/registries/skills/155` | [ ] |
| `skills` | `skill.network-security` | Network Security | أمن الشبكات | `/registries/skills/156` | [ ] |
| `skills` | `skill.noise-reduction` | Noise Reduction | إزالة ضوضاء | `/registries/skills/157` | [ ] |
| `skills` | `skill.observability-engineering` | Observability Engineering | مراقبة شاملة | `/registries/skills/158` | [ ] |
| `skills` | `skill.on-page-seo` | On-Page SEO | سيو داخلي | `/registries/skills/159` | [ ] |
| `skills` | `skill.operations-strategy` | Operations Strategy | استراتيجية العمليات | `/registries/skills/160` | [ ] |
| `skills` | `skill.order-processing` | Order Processing | معالجة طلبات | `/registries/skills/161` | [ ] |
| `skills` | `skill.outfit-planning` | Outfit Planning | تنسيق إطلالات | `/registries/skills/162` | [ ] |
| `skills` | `skill.payment-integration` | Payment Integration | تكامل بوابات دفع | `/registries/skills/163` | [ ] |
| `skills` | `skill.payroll-administration` | Payroll | رواتب | `/registries/skills/164` | [ ] |
| `skills` | `skill.penetration-testing` | Penetration Testing | اختبار اختراق | `/registries/skills/165` | [ ] |
| `skills` | `skill.performance-marketing` | Performance Max | حملات Performance Max | `/registries/skills/166` | [ ] |
| `skills` | `skill.performance-optimization` | Performance Optimization | أداء التطبيق | `/registries/skills/167` | [ ] |
| `skills` | `skill.performance-testing` | Performance Testing | اختبار الأداء | `/registries/skills/168` | [ ] |
| `skills` | `skill.personal-color-analysis` | Color Analysis | تحليل ألوان | `/registries/skills/169` | [ ] |
| `skills` | `skill.personal-styling` | Personal Styling | تنسيق أزياء | `/registries/skills/170` | [ ] |
| `skills` | `skill.pixel-implementation` | Conversion Pixel Implementation | تنفيذ بكسل التحويل | `/registries/skills/171` | [ ] |
| `skills` | `skill.platform-migration` | Platform Migration | ترحيل ووردبريس | `/registries/skills/172` | [ ] |
| `skills` | `skill.plugin-configuration` | Plugin Configuration | إعداد إضافات | `/registries/skills/173` | [ ] |
| `skills` | `skill.plugin-development` | Plugin Development | تطوير إضافات | `/registries/skills/174` | [ ] |
| `skills` | `skill.prepress` | Prepress | إعداد للطباعة | `/registries/skills/175` | [ ] |
| `skills` | `skill.presentation-design` | Presentation Design | تصميم عروض تقديمية | `/registries/skills/176` | [ ] |
| `skills` | `skill.presentation-storytelling` | Presentation Storytelling | بناء قصة العرض التقديمي | `/registries/skills/177` | [ ] |
| `skills` | `skill.pricing-research` | Pricing Research | بحث تسعير | `/registries/skills/178` | [ ] |
| `skills` | `skill.pricing-strategy` | Pricing Strategy | استراتيجية تسعير | `/registries/skills/179` | [ ] |
| `skills` | `skill.product-management` | Product Management | إدارة المنتجات | `/registries/skills/180` | [ ] |
| `skills` | `skill.product-page-optimization` | Product Page Optimization | تحسين صفحة المنتج | `/registries/skills/181` | [ ] |
| `skills` | `skill.productivity-coaching` | Productivity | إنتاجية | `/registries/skills/182` | [ ] |
| `skills` | `skill.project-management` | Project Management | إدارة المشاريع | `/registries/skills/183` | [ ] |
| `skills` | `skill.pronunciation-coaching` | Pronunciation | نطق | `/registries/skills/184` | [ ] |
| `skills` | `skill.proofreading` | Proofreading | تدقيق لغوي | `/registries/skills/185` | [ ] |
| `skills` | `skill.prototyping` | Prototyping | نمذجة تفاعلية | `/registries/skills/186` | [ ] |
| `skills` | `skill.public-speaking-coaching` | Public Speaking | تحدث أمام الجمهور | `/registries/skills/187` | [ ] |
| `skills` | `skill.push-notification-integration` | Push Notification Integration | إشعارات | `/registries/skills/188` | [ ] |
| `skills` | `skill.qa-engineering` | QA Engineering | هندسة ضمان الجودة | `/registries/skills/189` | [ ] |
| `skills` | `skill.rate-limit-implementation` | Rate Limiting | تحديد المعدل | `/registries/skills/190` | [ ] |
| `skills` | `skill.recruiting` | Recruiting | توظيف | `/registries/skills/191` | [ ] |
| `skills` | `skill.regression-testing` | Regression Testing | انحدار | `/registries/skills/192` | [ ] |
| `skills` | `skill.research-methods` | Research Methods | مناهج البحث | `/registries/skills/193` | [ ] |
| `skills` | `skill.research-writing` | Research Writing | كتابة بحثية | `/registries/skills/194` | [ ] |
| `skills` | `skill.responsive-design` | Responsive Design | تصميم متجاوب | `/registries/skills/195` | [ ] |
| `skills` | `skill.resume-writing` | Resume and CV Writing | كتابة سيرة ذاتية | `/registries/skills/196` | [ ] |
| `skills` | `skill.retargeting` | Retargeting | إعادة الاستهداف | `/registries/skills/197` | [ ] |
| `skills` | `skill.reverse-proxy-configuration` | Reverse Proxy Configuration | عكس بروكسي Nginx | `/registries/skills/198` | [ ] |
| `skills` | `skill.risk-management` | Risk Management | إدارة مخاطر | `/registries/skills/199` | [ ] |
| `skills` | `skill.roas-optimization` | ROAS Optimization | تحسين ROAS | `/registries/skills/200` | [ ] |
| `skills` | `skill.schema-markup-implementation` | Schema Markup Implementation | تنفيذ ترميز Schema | `/registries/skills/201` | [ ] |
| `skills` | `skill.scriptwriting` | Scriptwriting | كتابة سكربت | `/registries/skills/202` | [ ] |
| `skills` | `skill.scrum-project-practice` | Scrum | سكرم | `/registries/skills/203` | [ ] |
| `skills` | `skill.search-advertising` | Google Search Ads | إعلانات بحث جوجل | `/registries/skills/204` | [ ] |
| `skills` | `skill.search-engine-marketing` | SEM | إعلانات محركات البحث | `/registries/skills/205` | [ ] |
| `skills` | `skill.secure-code-review` | Secure Code Review | مراجعة كود آمنة | `/registries/skills/206` | [ ] |
| `skills` | `skill.security-auditing` | Security Audit | تدقيق أمني | `/registries/skills/207` | [ ] |
| `skills` | `skill.security-hardening` | Security Hardening | CSP | `/registries/skills/208` | [ ] |
| `skills` | `skill.security-testing` | Security Testing | اختبار الأمن | `/registries/skills/209` | [ ] |
| `skills` | `skill.seo` | Search Engine Optimization | تحسين محركات البحث | `/registries/skills/210` | [ ] |
| `skills` | `skill.seo-content-optimization` | SEO Content | محتوى سيو | `/registries/skills/211` | [ ] |
| `skills` | `skill.seo-writing` | SEO Writing | كتابة سيو | `/registries/skills/212` | [ ] |
| `skills` | `skill.server-hardening` | Server Hardening | تقوية السيرفر | `/registries/skills/213` | [ ] |
| `skills` | `skill.server-side-rendering` | Server-Side Rendering | SSR | `/registries/skills/214` | [ ] |
| `skills` | `skill.shipping-integration` | Shipping Integration | تكامل شحن | `/registries/skills/215` | [ ] |
| `skills` | `skill.shopping-advertising` | Google Shopping Ads | إعلانات تسوق | `/registries/skills/216` | [ ] |
| `skills` | `skill.social-media-design` | Social Media Design | تصميم للسوشيال ميديا | `/registries/skills/217` | [ ] |
| `skills` | `skill.social-media-marketing` | Social Media Marketing | تسويق عبر السوشيال ميديا | `/registries/skills/218` | [ ] |
| `skills` | `skill.social-media-strategy` | Social Media Strategy | استراتيجية سوشيال | `/registries/skills/219` | [ ] |
| `skills` | `skill.sound-design` | Sound Design | تصميم الصوت | `/registries/skills/220` | [ ] |
| `skills` | `skill.sound-effects` | Sound Effects | مؤثرات صوتية | `/registries/skills/221` | [ ] |
| `skills` | `skill.speaking-practice` | Speaking Practice | تدريب محادثة | `/registries/skills/222` | [ ] |
| `skills` | `skill.spreadsheet-analysis` | Pivot Tables | جداول محورية | `/registries/skills/223` | [ ] |
| `skills` | `skill.spreadsheet-management` | Spreadsheet Management | إدارة جداول | `/registries/skills/224` | [ ] |
| `skills` | `skill.stakeholder-management` | Stakeholder Management | إدارة أصحاب المصلحة | `/registries/skills/225` | [ ] |
| `skills` | `skill.static-site-generation` | Static Site Generation | SSG | `/registries/skills/226` | [ ] |
| `skills` | `skill.statistical-analysis` | Statistical Analysis | تحليل إحصائي | `/registries/skills/227` | [ ] |
| `skills` | `skill.storyboard-animation` | Storyboard Animation | أنيميشن ستوري بورد | `/registries/skills/228` | [ ] |
| `skills` | `skill.subtitling` | Subtitling | إعداد ترجمات الفيديو | `/registries/skills/229` | [ ] |
| `skills` | `skill.summarization` | Summarization | تلخيص | `/registries/skills/230` | [ ] |
| `skills` | `skill.survey-design` | Survey Design | تصميم استبيان | `/registries/skills/231` | [ ] |
| `skills` | `skill.swot-analysis` | SWOT Analysis | تحليل SWOT | `/registries/skills/232` | [ ] |
| `skills` | `skill.system-monitoring` | System Monitoring | مراقبة | `/registries/skills/233` | [ ] |
| `skills` | `skill.technical-seo` | Technical SEO | تحسين محركات البحث التقني | `/registries/skills/234` | [ ] |
| `skills` | `skill.technical-translation` | Technical Translation | ترجمة تقنية | `/registries/skills/235` | [ ] |
| `skills` | `skill.technical-writing` | Technical Writing | الكتابة التقنية | `/registries/skills/236` | [ ] |
| `skills` | `skill.test-automation` | Test Automation | اختبار آلي | `/registries/skills/237` | [ ] |
| `skills` | `skill.text-editing` | Editing | تحرير ومراجعة | `/registries/skills/238` | [ ] |
| `skills` | `skill.theme-customization` | Theme Customization | تخصيص ثيم | `/registries/skills/239` | [ ] |
| `skills` | `skill.theme-development` | Theme Development | ثيم شوبيفاي | `/registries/skills/240` | [ ] |
| `skills` | `skill.threat-modeling` | Threat Modeling | نمذجة تهديدات | `/registries/skills/241` | [ ] |
| `skills` | `skill.time-management-coaching` | Time Management | إدارة وقت | `/registries/skills/242` | [ ] |
| `skills` | `skill.transcription` | Transcription | تفريغ صوتي | `/registries/skills/243` | [ ] |
| `skills` | `skill.translation` | Translation | الترجمة | `/registries/skills/244` | [ ] |
| `skills` | `skill.travel-planning` | Travel Planning | تخطيط سفر | `/registries/skills/245` | [ ] |
| `skills` | `skill.tutoring` | Tutoring | دروس خصوصية | `/registries/skills/246` | [ ] |
| `skills` | `skill.typography` | Typography | تايبوجرافي | `/registries/skills/247` | [ ] |
| `skills` | `skill.ugc-strategy` | UGC Strategy | استراتيجية UGC | `/registries/skills/248` | [ ] |
| `skills` | `skill.ui-design` | UI Design | تصميم واجهات المستخدم | `/registries/skills/249` | [ ] |
| `skills` | `skill.unit-economics-analysis` | Unit Economics | اقتصاديات الوحدة | `/registries/skills/250` | [ ] |
| `skills` | `skill.unit-testing` | Unit Testing | اختبار وحدات | `/registries/skills/251` | [ ] |
| `skills` | `skill.usability-testing` | Usability Testing | اختبار قابلية الاستخدام | `/registries/skills/252` | [ ] |
| `skills` | `skill.user-research` | User Research | أبحاث المستخدم | `/registries/skills/253` | [ ] |
| `skills` | `skill.user-surveying` | User Survey | استبيان | `/registries/skills/254` | [ ] |
| `skills` | `skill.utm-tracking` | UTM Tracking | تتبع UTM | `/registries/skills/255` | [ ] |
| `skills` | `skill.ux-design` | UX Design | تصميم تجربة المستخدم | `/registries/skills/256` | [ ] |
| `skills` | `skill.ux-writing` | UX Writing | كتابة تجربة المستخدم | `/registries/skills/257` | [ ] |
| `skills` | `skill.vat-compliance` | VAT | ضريبة القيمة المضافة | `/registries/skills/258` | [ ] |
| `skills` | `skill.vat-filing` | VAT Filing | إقرار ضريبة | `/registries/skills/259` | [ ] |
| `skills` | `skill.vector-art` | Vector Art | رسم فيكتوري | `/registries/skills/260` | [ ] |
| `skills` | `skill.vector-tracing` | Vector Tracing | تحويل إلى فيكتور | `/registries/skills/261` | [ ] |
| `skills` | `skill.video-editing` | Video Editing | تحرير الفيديو | `/registries/skills/262` | [ ] |
| `skills` | `skill.virtual-assistance` | Virtual Assistant | مساعد افتراضي | `/registries/skills/263` | [ ] |
| `skills` | `skill.voice-performance` | Voice Performance | الأداء الصوتي | `/registries/skills/264` | [ ] |
| `skills` | `skill.vulnerability-assessment` | Vulnerability Assessment | تقييم ثغرات | `/registries/skills/265` | [ ] |
| `skills` | `skill.vulnerability-scanning` | Vulnerability Scanning | فحص ثغرات | `/registries/skills/266` | [ ] |
| `skills` | `skill.wardrobe-audit` | Wardrobe Audit | مراجعة خزانة | `/registries/skills/267` | [ ] |
| `skills` | `skill.wardrobe-consultation` | Wardrobe Consultation | استشارة خزانة | `/registries/skills/268` | [ ] |
| `skills` | `skill.web-application-firewall-configuration` | Web Application Firewall Configuration | جدار حماية تطبيقات | `/registries/skills/269` | [ ] |
| `skills` | `skill.web-security` | Web Security | أمن الويب | `/registries/skills/270` | [ ] |
| `skills` | `skill.webhook-integration` | Webhook Integration | Webhooks الدفع | `/registries/skills/271` | [ ] |
| `skills` | `skill.webhook-security` | Webhook Security | أمان الويبهوك | `/registries/skills/272` | [ ] |
| `skills` | `skill.wedding-planning` | Wedding Planning | تنظيم زواج | `/registries/skills/273` | [ ] |
| `skills` | `skill.wireframing` | Wireframing | وايرفريم | `/registries/skills/274` | [ ] |
| `skills` | `skill.writing` | Writing | كتابة | `/registries/skills/275` | [ ] |
| `skills` | `skill.writing-practice` | Writing Practice | تدريب كتابة | `/registries/skills/276` | [ ] |
| `skills` | `skill.zero-trust-architecture` | Zero Trust | Zero Trust | `/registries/skills/277` | [ ] |
| `toolsSoftware` | `tool.3ds-max` | 3ds Max | 3ds Max | `/registries/toolsSoftware/0` | [ ] |
| `toolsSoftware` | `tool.ableton-live` | Ableton Live | Ableton Live | `/registries/toolsSoftware/1` | [ ] |
| `toolsSoftware` | `tool.acf` | ACF | ACF | `/registries/toolsSoftware/2` | [ ] |
| `toolsSoftware` | `tool.adobe-after-effects` | Adobe After Effects | Adobe After Effects | `/registries/toolsSoftware/3` | [ ] |
| `toolsSoftware` | `tool.adobe-animate` | Adobe Animate | Adobe Animate | `/registries/toolsSoftware/4` | [ ] |
| `toolsSoftware` | `tool.adobe-audition` | Adobe Audition | Adobe Audition | `/registries/toolsSoftware/5` | [ ] |
| `toolsSoftware` | `tool.adobe-illustrator` | Adobe Illustrator | Adobe Illustrator | `/registries/toolsSoftware/6` | [ ] |
| `toolsSoftware` | `tool.adobe-indesign` | Adobe InDesign | Adobe InDesign | `/registries/toolsSoftware/7` | [ ] |
| `toolsSoftware` | `tool.adobe-lightroom` | Adobe Lightroom | Adobe Lightroom | `/registries/toolsSoftware/8` | [ ] |
| `toolsSoftware` | `tool.adobe-photoshop` | Adobe Photoshop | Adobe Photoshop | `/registries/toolsSoftware/9` | [ ] |
| `toolsSoftware` | `tool.adobe-premiere-pro` | Adobe Premiere Pro | Adobe Premiere Pro | `/registries/toolsSoftware/10` | [ ] |
| `toolsSoftware` | `tool.adobe-xd` | Adobe XD | Adobe XD | `/registries/toolsSoftware/11` | [ ] |
| `toolsSoftware` | `tool.affinity-designer` | Affinity Designer | Affinity Designer | `/registries/toolsSoftware/12` | [ ] |
| `toolsSoftware` | `tool.ahrefs` | Ahrefs | Ahrefs | `/registries/toolsSoftware/13` | [ ] |
| `toolsSoftware` | `tool.airflow` | Airflow | Airflow | `/registries/toolsSoftware/14` | [ ] |
| `toolsSoftware` | `tool.amplitude` | Amplitude | Amplitude | `/registries/toolsSoftware/15` | [ ] |
| `toolsSoftware` | `tool.android-studio` | Android Studio | Android Studio | `/registries/toolsSoftware/16` | [ ] |
| `toolsSoftware` | `tool.ansible` | Ansible | Ansible | `/registries/toolsSoftware/17` | [ ] |
| `toolsSoftware` | `tool.asana` | Asana | Asana | `/registries/toolsSoftware/18` | [ ] |
| `toolsSoftware` | `tool.audacity` | Audacity | Audacity | `/registries/toolsSoftware/19` | [ ] |
| `toolsSoftware` | `tool.autocad` | AutoCAD | AutoCAD | `/registries/toolsSoftware/20` | [ ] |
| `toolsSoftware` | `tool.autodesk-maya` | Autodesk Maya | Autodesk Maya | `/registries/toolsSoftware/21` | [ ] |
| `toolsSoftware` | `tool.bcrypt` | Bcrypt | Bcrypt | `/registries/toolsSoftware/22` | [ ] |
| `toolsSoftware` | `tool.blender` | Blender | Blender | `/registries/toolsSoftware/23` | [ ] |
| `toolsSoftware` | `tool.canva` | Canva | Canva | `/registries/toolsSoftware/24` | [ ] |
| `toolsSoftware` | `tool.capcut` | CapCut | CapCut | `/registries/toolsSoftware/25` | [ ] |
| `toolsSoftware` | `tool.cinema-4d` | Cinema 4D | Cinema 4D | `/registries/toolsSoftware/26` | [ ] |
| `toolsSoftware` | `tool.clip-studio-paint` | Clip Studio Paint | Clip Studio Paint | `/registries/toolsSoftware/27` | [ ] |
| `toolsSoftware` | `tool.cypress` | Cypress | Cypress | `/registries/toolsSoftware/28` | [ ] |
| `toolsSoftware` | `tool.davinci-resolve` | DaVinci Resolve | DaVinci Resolve | `/registries/toolsSoftware/29` | [ ] |
| `toolsSoftware` | `tool.dbt` | dbt | dbt | `/registries/toolsSoftware/30` | [ ] |
| `toolsSoftware` | `tool.descript` | Descript | Descript | `/registries/toolsSoftware/31` | [ ] |
| `toolsSoftware` | `tool.docker` | Docker | Docker | `/registries/toolsSoftware/32` | [ ] |
| `toolsSoftware` | `tool.docker-compose` | Docker Compose | Docker Compose | `/registries/toolsSoftware/33` | [ ] |
| `toolsSoftware` | `tool.elementor` | Elementor | Elementor | `/registries/toolsSoftware/34` | [ ] |
| `toolsSoftware` | `tool.elk-stack` | ELK Stack | ELK Stack | `/registries/toolsSoftware/35` | [ ] |
| `toolsSoftware` | `tool.eslint` | ESLint | ESLint | `/registries/toolsSoftware/36` | [ ] |
| `toolsSoftware` | `tool.excel` | Microsoft Excel | Microsoft Excel | `/registries/toolsSoftware/37` | [ ] |
| `toolsSoftware` | `tool.figma` | Figma | Figma | `/registries/toolsSoftware/38` | [ ] |
| `toolsSoftware` | `tool.final-cut-pro` | Final Cut Pro | Final Cut Pro | `/registries/toolsSoftware/39` | [ ] |
| `toolsSoftware` | `tool.firebase-console` | Firebase Console | Firebase Console | `/registries/toolsSoftware/40` | [ ] |
| `toolsSoftware` | `tool.fl-studio` | FL Studio | FL Studio | `/registries/toolsSoftware/41` | [ ] |
| `toolsSoftware` | `tool.framer` | Framer | Framer | `/registries/toolsSoftware/42` | [ ] |
| `toolsSoftware` | `tool.freshdesk` | Freshdesk | Freshdesk | `/registries/toolsSoftware/43` | [ ] |
| `toolsSoftware` | `tool.git` | Git | Git | `/registries/toolsSoftware/44` | [ ] |
| `toolsSoftware` | `tool.github` | GitHub | GitHub | `/registries/toolsSoftware/45` | [ ] |
| `toolsSoftware` | `tool.github-actions` | GitHub Actions | GitHub Actions | `/registries/toolsSoftware/46` | [ ] |
| `toolsSoftware` | `tool.gitlab` | GitLab | GitLab | `/registries/toolsSoftware/47` | [ ] |
| `toolsSoftware` | `tool.gitlab-ci` | GitLab CI | GitLab CI | `/registries/toolsSoftware/48` | [ ] |
| `toolsSoftware` | `tool.google-analytics` | Google Analytics | Google Analytics | `/registries/toolsSoftware/49` | [ ] |
| `toolsSoftware` | `tool.google-analytics-4` | Google Analytics 4 | Google Analytics 4 | `/registries/toolsSoftware/50` | [ ] |
| `toolsSoftware` | `tool.google-merchant-center` | Google Merchant Center | Google Merchant Center | `/registries/toolsSoftware/51` | [ ] |
| `toolsSoftware` | `tool.google-search-console` | Google Search Console | Google Search Console | `/registries/toolsSoftware/52` | [ ] |
| `toolsSoftware` | `tool.google-sheets` | Google Sheets | Google Sheets | `/registries/toolsSoftware/53` | [ ] |
| `toolsSoftware` | `tool.google-slides` | Google Slides | Google Slides | `/registries/toolsSoftware/54` | [ ] |
| `toolsSoftware` | `tool.google-tag-manager` | Google Tag Manager | Google Tag Manager | `/registries/toolsSoftware/55` | [ ] |
| `toolsSoftware` | `tool.grafana` | Grafana | Grafana | `/registries/toolsSoftware/56` | [ ] |
| `toolsSoftware` | `tool.grammarly` | Grammarly | Grammarly | `/registries/toolsSoftware/57` | [ ] |
| `toolsSoftware` | `tool.hubspot` | HubSpot | HubSpot | `/registries/toolsSoftware/58` | [ ] |
| `toolsSoftware` | `tool.inkscape` | Inkscape | Inkscape | `/registries/toolsSoftware/59` | [ ] |
| `toolsSoftware` | `tool.jenkins` | Jenkins | Jenkins | `/registries/toolsSoftware/60` | [ ] |
| `toolsSoftware` | `tool.jest` | Jest | Jest | `/registries/toolsSoftware/61` | [ ] |
| `toolsSoftware` | `tool.jira` | Jira | Jira | `/registries/toolsSoftware/62` | [ ] |
| `toolsSoftware` | `tool.jmeter` | JMeter | JMeter | `/registries/toolsSoftware/63` | [ ] |
| `toolsSoftware` | `tool.jupyter` | Jupyter | Jupyter | `/registries/toolsSoftware/64` | [ ] |
| `toolsSoftware` | `tool.k6` | k6 | k6 | `/registries/toolsSoftware/65` | [ ] |
| `toolsSoftware` | `tool.kafka` | Kafka | Kafka | `/registries/toolsSoftware/66` | [ ] |
| `toolsSoftware` | `tool.keynote` | Keynote | Keynote | `/registries/toolsSoftware/67` | [ ] |
| `toolsSoftware` | `tool.klaviyo` | Klaviyo | Klaviyo | `/registries/toolsSoftware/68` | [ ] |
| `toolsSoftware` | `tool.kubernetes` | Kubernetes | Kubernetes | `/registries/toolsSoftware/69` | [ ] |
| `toolsSoftware` | `tool.lets-encrypt` | Let's Encrypt | Let's Encrypt | `/registries/toolsSoftware/70` | [ ] |
| `toolsSoftware` | `tool.logic-pro` | Logic Pro | Logic Pro | `/registries/toolsSoftware/71` | [ ] |
| `toolsSoftware` | `tool.looker-studio` | Looker Studio | Looker Studio | `/registries/toolsSoftware/72` | [ ] |
| `toolsSoftware` | `tool.mailchimp` | Mailchimp | Mailchimp | `/registries/toolsSoftware/73` | [ ] |
| `toolsSoftware` | `tool.matlab` | MATLAB | MATLAB | `/registries/toolsSoftware/74` | [ ] |
| `toolsSoftware` | `tool.microsoft-word` | Microsoft Word | Microsoft Word | `/registries/toolsSoftware/75` | [ ] |
| `toolsSoftware` | `tool.mixpanel` | Mixpanel | Mixpanel | `/registries/toolsSoftware/76` | [ ] |
| `toolsSoftware` | `tool.mongodb` | MongoDB | MongoDB | `/registries/toolsSoftware/77` | [ ] |
| `toolsSoftware` | `tool.mysql` | MySQL | MySQL | `/registries/toolsSoftware/78` | [ ] |
| `toolsSoftware` | `tool.nextauth` | NextAuth | NextAuth | `/registries/toolsSoftware/79` | [ ] |
| `toolsSoftware` | `tool.nginx` | Nginx | Nginx | `/registries/toolsSoftware/80` | [ ] |
| `toolsSoftware` | `tool.notion` | Notion | Notion | `/registries/toolsSoftware/81` | [ ] |
| `toolsSoftware` | `tool.playwright` | Playwright | Playwright | `/registries/toolsSoftware/82` | [ ] |
| `toolsSoftware` | `tool.postgresql` | PostgreSQL | PostgreSQL | `/registries/toolsSoftware/83` | [ ] |
| `toolsSoftware` | `tool.postman` | Postman | Postman | `/registries/toolsSoftware/84` | [ ] |
| `toolsSoftware` | `tool.power-bi` | Power BI | Power BI | `/registries/toolsSoftware/85` | [ ] |
| `toolsSoftware` | `tool.power-pivot` | Power Pivot | Power Pivot | `/registries/toolsSoftware/86` | [ ] |
| `toolsSoftware` | `tool.power-query` | Power Query | Power Query | `/registries/toolsSoftware/87` | [ ] |
| `toolsSoftware` | `tool.powerpoint` | Microsoft PowerPoint | Microsoft PowerPoint | `/registries/toolsSoftware/88` | [ ] |
| `toolsSoftware` | `tool.prettier` | Prettier | Prettier | `/registries/toolsSoftware/89` | [ ] |
| `toolsSoftware` | `tool.pro-tools` | Pro Tools | Pro Tools | `/registries/toolsSoftware/90` | [ ] |
| `toolsSoftware` | `tool.procreate` | Procreate | Procreate | `/registries/toolsSoftware/91` | [ ] |
| `toolsSoftware` | `tool.prometheus` | Prometheus | Prometheus | `/registries/toolsSoftware/92` | [ ] |
| `toolsSoftware` | `tool.quickbooks` | QuickBooks | QuickBooks | `/registries/toolsSoftware/93` | [ ] |
| `toolsSoftware` | `tool.rabbitmq` | RabbitMQ | RabbitMQ | `/registries/toolsSoftware/94` | [ ] |
| `toolsSoftware` | `tool.reaper` | REAPER | REAPER | `/registries/toolsSoftware/95` | [ ] |
| `toolsSoftware` | `tool.redis` | Redis | Redis | `/registries/toolsSoftware/96` | [ ] |
| `toolsSoftware` | `tool.resend` | Resend | Resend | `/registries/toolsSoftware/97` | [ ] |
| `toolsSoftware` | `tool.salesforce` | Salesforce | Salesforce | `/registries/toolsSoftware/98` | [ ] |
| `toolsSoftware` | `tool.selenium` | Selenium | Selenium | `/registries/toolsSoftware/99` | [ ] |
| `toolsSoftware` | `tool.semrush` | Semrush | Semrush | `/registries/toolsSoftware/100` | [ ] |
| `toolsSoftware` | `tool.sentry` | Sentry | Sentry | `/registries/toolsSoftware/101` | [ ] |
| `toolsSoftware` | `tool.shopify-polaris` | Shopify Polaris | Shopify Polaris | `/registries/toolsSoftware/102` | [ ] |
| `toolsSoftware` | `tool.sketch` | Sketch | Sketch | `/registries/toolsSoftware/103` | [ ] |
| `toolsSoftware` | `tool.slack` | Slack | Slack | `/registries/toolsSoftware/104` | [ ] |
| `toolsSoftware` | `tool.spark` | Spark | Spark | `/registries/toolsSoftware/105` | [ ] |
| `toolsSoftware` | `tool.spss` | SPSS | SPSS | `/registries/toolsSoftware/106` | [ ] |
| `toolsSoftware` | `tool.substance-painter` | Substance Painter | Substance Painter | `/registries/toolsSoftware/107` | [ ] |
| `toolsSoftware` | `tool.swagger` | Swagger | Swagger | `/registries/toolsSoftware/108` | [ ] |
| `toolsSoftware` | `tool.swagger-ui` | Swagger UI | Swagger UI | `/registries/toolsSoftware/109` | [ ] |
| `toolsSoftware` | `tool.tableau` | Tableau | Tableau | `/registries/toolsSoftware/110` | [ ] |
| `toolsSoftware` | `tool.terraform` | Terraform | Terraform | `/registries/toolsSoftware/111` | [ ] |
| `toolsSoftware` | `tool.toon-boom-harmony` | Toon Boom Harmony | Toon Boom Harmony | `/registries/toolsSoftware/112` | [ ] |
| `toolsSoftware` | `tool.trello` | Trello | Trello | `/registries/toolsSoftware/113` | [ ] |
| `toolsSoftware` | `tool.visual-studio` | Visual Studio | Visual Studio | `/registries/toolsSoftware/114` | [ ] |
| `toolsSoftware` | `tool.visual-studio-code` | Visual Studio Code | Visual Studio Code | `/registries/toolsSoftware/115` | [ ] |
| `toolsSoftware` | `tool.vite` | Vite | Vite | `/registries/toolsSoftware/116` | [ ] |
| `toolsSoftware` | `tool.vitest` | Vitest | Vitest | `/registries/toolsSoftware/117` | [ ] |
| `toolsSoftware` | `tool.webpack` | Webpack | Webpack | `/registries/toolsSoftware/118` | [ ] |
| `toolsSoftware` | `tool.wp-rocket` | WP Rocket | WP Rocket | `/registries/toolsSoftware/119` | [ ] |
| `toolsSoftware` | `tool.xcode` | Xcode | Xcode | `/registries/toolsSoftware/120` | [ ] |
| `toolsSoftware` | `tool.xero` | Xero | Xero | `/registries/toolsSoftware/121` | [ ] |
| `toolsSoftware` | `tool.yoast-seo` | Yoast SEO | Yoast SEO | `/registries/toolsSoftware/122` | [ ] |
| `toolsSoftware` | `tool.zendesk` | Zendesk | Zendesk | `/registries/toolsSoftware/123` | [ ] |
| `toolsSoftware` | `tool.zoom` | Zoom | Zoom | `/registries/toolsSoftware/124` | [ ] |
| `toolsSoftware` | `tool.zustand` | Zustand | Zustand | `/registries/toolsSoftware/125` | [ ] |
| `platforms` | `platform.android` | Android | أندرويد | `/registries/platforms/0` | [ ] |
| `platforms` | `platform.auth0` | Auth0 | Auth0 | `/registries/platforms/1` | [ ] |
| `platforms` | `platform.aws` | Amazon Web Services | Amazon Web Services | `/registries/platforms/2` | [ ] |
| `platforms` | `platform.azure` | Microsoft Azure | Microsoft Azure | `/registries/platforms/3` | [ ] |
| `platforms` | `platform.azure-data-factory` | Azure Data Factory | Azure Data Factory | `/registries/platforms/4` | [ ] |
| `platforms` | `platform.bigcommerce` | BigCommerce | BigCommerce | `/registries/platforms/5` | [ ] |
| `platforms` | `platform.bigquery` | BigQuery | BigQuery | `/registries/platforms/6` | [ ] |
| `platforms` | `platform.cloudflare` | Cloudflare | Cloudflare | `/registries/platforms/7` | [ ] |
| `platforms` | `platform.cloudflare-r2` | Cloudflare R2 | Cloudflare R2 | `/registries/platforms/8` | [ ] |
| `platforms` | `platform.cloudflare-waf` | Cloudflare WAF | Cloudflare WAF | `/registries/platforms/9` | [ ] |
| `platforms` | `platform.cloudflare-workers` | Cloudflare Workers | Cloudflare Workers | `/registries/platforms/10` | [ ] |
| `platforms` | `platform.discord` | Discord | Discord | `/registries/platforms/11` | [ ] |
| `platforms` | `platform.facebook` | Facebook | Facebook | `/registries/platforms/12` | [ ] |
| `platforms` | `platform.firebase` | Firebase | Firebase | `/registries/platforms/13` | [ ] |
| `platforms` | `platform.firebase-auth` | Firebase Auth | Firebase Auth | `/registries/platforms/14` | [ ] |
| `platforms` | `platform.google-ads` | Google Ads | إعلانات جوجل | `/registries/platforms/15` | [ ] |
| `platforms` | `platform.google-cloud` | Google Cloud | Google Cloud | `/registries/platforms/16` | [ ] |
| `platforms` | `platform.google-shopping` | Google Shopping | Google Shopping | `/registries/platforms/17` | [ ] |
| `platforms` | `platform.instagram` | Instagram | Instagram | `/registries/platforms/18` | [ ] |
| `platforms` | `platform.ios` | iOS | آي أو إس | `/registries/platforms/19` | [ ] |
| `platforms` | `platform.linkedin` | LinkedIn | LinkedIn | `/registries/platforms/20` | [ ] |
| `platforms` | `platform.macos` | macOS | ماك أو إس | `/registries/platforms/21` | [ ] |
| `platforms` | `platform.magento` | Magento | Magento | `/registries/platforms/22` | [ ] |
| `platforms` | `platform.meta-ads` | Meta Ads | إعلانات ميتا | `/registries/platforms/23` | [ ] |
| `platforms` | `platform.salla` | Salla | سلة | `/registries/platforms/24` | [ ] |
| `platforms` | `platform.shopify` | Shopify | Shopify | `/registries/platforms/25` | [ ] |
| `platforms` | `platform.shopify-admin-api` | Shopify Admin API | Shopify Admin API | `/registries/platforms/26` | [ ] |
| `platforms` | `platform.snapchat` | Snapchat | Snapchat | `/registries/platforms/27` | [ ] |
| `platforms` | `platform.snapchat-ads` | Snapchat Ads | إعلانات سناب شات | `/registries/platforms/28` | [ ] |
| `platforms` | `platform.snowflake` | Snowflake | Snowflake | `/registries/platforms/29` | [ ] |
| `platforms` | `platform.stripe` | Stripe | Stripe | `/registries/platforms/30` | [ ] |
| `platforms` | `platform.stripe-api` | Stripe API | Stripe API | `/registries/platforms/31` | [ ] |
| `platforms` | `platform.stripe-checkout` | Stripe Checkout | Stripe Checkout | `/registries/platforms/32` | [ ] |
| `platforms` | `platform.stripe-elements` | Stripe Elements | Stripe Elements | `/registries/platforms/33` | [ ] |
| `platforms` | `platform.supabase` | Supabase | Supabase | `/registries/platforms/34` | [ ] |
| `platforms` | `platform.telegram` | Telegram | Telegram | `/registries/platforms/35` | [ ] |
| `platforms` | `platform.tiktok` | TikTok | TikTok | `/registries/platforms/36` | [ ] |
| `platforms` | `platform.tiktok-ads` | TikTok Ads | إعلانات تيك توك | `/registries/platforms/37` | [ ] |
| `platforms` | `platform.twilio` | Twilio | Twilio | `/registries/platforms/38` | [ ] |
| `platforms` | `platform.vercel` | Vercel | Vercel | `/registries/platforms/39` | [ ] |
| `platforms` | `platform.web` | Web | الويب | `/registries/platforms/40` | [ ] |
| `platforms` | `platform.whatsapp` | WhatsApp | WhatsApp | `/registries/platforms/41` | [ ] |
| `platforms` | `platform.whatsapp-api` | WhatsApp API | WhatsApp API | `/registries/platforms/42` | [ ] |
| `platforms` | `platform.windows` | Windows | ويندوز | `/registries/platforms/43` | [ ] |
| `platforms` | `platform.woocommerce` | WooCommerce | WooCommerce | `/registries/platforms/44` | [ ] |
| `platforms` | `platform.wordpress` | WordPress | WordPress | `/registries/platforms/45` | [ ] |
| `platforms` | `platform.x-twitter-marketing` | X (Twitter) Marketing | تسويق X | `/registries/platforms/46` | [ ] |
| `platforms` | `platform.youtube` | YouTube | YouTube | `/registries/platforms/47` | [ ] |
| `platforms` | `platform.youtube-ads` | YouTube Ads | إعلانات يوتيوب | `/registries/platforms/48` | [ ] |
| `platforms` | `platform.youtube-marketing` | YouTube Marketing | تسويق يوتيوب | `/registries/platforms/49` | [ ] |
| `platforms` | `platform.zapier` | Zapier | Zapier | `/registries/platforms/50` | [ ] |
| `platforms` | `platform.zid` | Zid | زد | `/registries/platforms/51` | [ ] |
| `platforms` | `platform.zoom-api` | Zoom API | Zoom API | `/registries/platforms/52` | [ ] |
| `frameworksSdks` | `framework.android-sdk` | Android SDK | Android SDK | `/registries/frameworksSdks/0` | [ ] |
| `frameworksSdks` | `framework.angular` | Angular | Angular | `/registries/frameworksSdks/1` | [ ] |
| `frameworksSdks` | `framework.asp-net` | ASP.NET | ASP.NET | `/registries/frameworksSdks/2` | [ ] |
| `frameworksSdks` | `framework.aspnet-core` | ASP.NET Core | ASP.NET Core | `/registries/frameworksSdks/3` | [ ] |
| `frameworksSdks` | `framework.astro` | Astro | Astro | `/registries/frameworksSdks/4` | [ ] |
| `frameworksSdks` | `framework.bootstrap` | Bootstrap | Bootstrap | `/registries/frameworksSdks/5` | [ ] |
| `frameworksSdks` | `framework.chakra-ui` | Chakra UI | Chakra UI | `/registries/frameworksSdks/6` | [ ] |
| `frameworksSdks` | `framework.d3-js` | D3.js | D3.js | `/registries/frameworksSdks/7` | [ ] |
| `frameworksSdks` | `framework.django` | Django | Django | `/registries/frameworksSdks/8` | [ ] |
| `frameworksSdks` | `framework.dotnet-maui` | .NET MAUI | .NET MAUI | `/registries/frameworksSdks/9` | [ ] |
| `frameworksSdks` | `framework.expo` | Expo | Expo | `/registries/frameworksSdks/10` | [ ] |
| `frameworksSdks` | `framework.express-js` | Express.js | Express.js | `/registries/frameworksSdks/11` | [ ] |
| `frameworksSdks` | `framework.fastapi` | FastAPI | FastAPI | `/registries/frameworksSdks/12` | [ ] |
| `frameworksSdks` | `framework.flask` | Flask | Flask | `/registries/frameworksSdks/13` | [ ] |
| `frameworksSdks` | `framework.flutter` | Flutter | Flutter | `/registries/frameworksSdks/14` | [ ] |
| `frameworksSdks` | `framework.formik` | Formik | Formik | `/registries/frameworksSdks/15` | [ ] |
| `frameworksSdks` | `framework.gatsby` | Gatsby | Gatsby | `/registries/frameworksSdks/16` | [ ] |
| `frameworksSdks` | `framework.ionic` | Ionic | Ionic | `/registries/frameworksSdks/17` | [ ] |
| `frameworksSdks` | `framework.jetpack-compose` | Jetpack Compose | Jetpack Compose | `/registries/frameworksSdks/18` | [ ] |
| `frameworksSdks` | `framework.kotlin-multiplatform` | Kotlin Multiplatform | Kotlin Multiplatform | `/registries/frameworksSdks/19` | [ ] |
| `frameworksSdks` | `framework.laravel` | Laravel | Laravel | `/registries/frameworksSdks/20` | [ ] |
| `frameworksSdks` | `framework.material-ui` | Material UI | Material UI | `/registries/frameworksSdks/21` | [ ] |
| `frameworksSdks` | `framework.matplotlib` | Matplotlib | Matplotlib | `/registries/frameworksSdks/22` | [ ] |
| `frameworksSdks` | `framework.mongoose` | Mongoose | Mongoose | `/registries/frameworksSdks/23` | [ ] |
| `frameworksSdks` | `framework.nestjs` | NestJS | NestJS | `/registries/frameworksSdks/24` | [ ] |
| `frameworksSdks` | `framework.nextjs` | Next.js | Next.js | `/registries/frameworksSdks/25` | [ ] |
| `frameworksSdks` | `framework.nodejs` | Node.js | Node.js | `/registries/frameworksSdks/26` | [ ] |
| `frameworksSdks` | `framework.numpy` | NumPy | NumPy | `/registries/frameworksSdks/27` | [ ] |
| `frameworksSdks` | `framework.nuxt` | Nuxt | Nuxt | `/registries/frameworksSdks/28` | [ ] |
| `frameworksSdks` | `framework.pandas` | pandas | pandas | `/registries/frameworksSdks/29` | [ ] |
| `frameworksSdks` | `framework.prisma` | Prisma | Prisma | `/registries/frameworksSdks/30` | [ ] |
| `frameworksSdks` | `framework.pytorch` | PyTorch | PyTorch | `/registries/frameworksSdks/31` | [ ] |
| `frameworksSdks` | `framework.react` | React | React | `/registries/frameworksSdks/32` | [ ] |
| `frameworksSdks` | `framework.react-hook-form` | React Hook Form | React Hook Form | `/registries/frameworksSdks/33` | [ ] |
| `frameworksSdks` | `framework.react-native` | React Native | React Native | `/registries/frameworksSdks/34` | [ ] |
| `frameworksSdks` | `framework.react-query` | React Query | React Query | `/registries/frameworksSdks/35` | [ ] |
| `frameworksSdks` | `framework.redux` | Redux | Redux | `/registries/frameworksSdks/36` | [ ] |
| `frameworksSdks` | `framework.remix` | Remix | Remix | `/registries/frameworksSdks/37` | [ ] |
| `frameworksSdks` | `framework.ruby-on-rails` | Ruby on Rails | Ruby on Rails | `/registries/frameworksSdks/38` | [ ] |
| `frameworksSdks` | `framework.scikit-learn` | scikit-learn | scikit-learn | `/registries/frameworksSdks/39` | [ ] |
| `frameworksSdks` | `framework.shadcn-ui` | shadcn/ui | shadcn/ui | `/registries/frameworksSdks/40` | [ ] |
| `frameworksSdks` | `framework.shopify-hydrogen` | Shopify Hydrogen | Shopify Hydrogen | `/registries/frameworksSdks/41` | [ ] |
| `frameworksSdks` | `framework.socket-io` | Socket.IO | Socket.IO | `/registries/frameworksSdks/42` | [ ] |
| `frameworksSdks` | `framework.spring-boot` | Spring Boot | Spring Boot | `/registries/frameworksSdks/43` | [ ] |
| `frameworksSdks` | `framework.svelte` | Svelte | Svelte | `/registries/frameworksSdks/44` | [ ] |
| `frameworksSdks` | `framework.sveltekit` | SvelteKit | SvelteKit | `/registries/frameworksSdks/45` | [ ] |
| `frameworksSdks` | `framework.swiftui` | SwiftUI | SwiftUI | `/registries/frameworksSdks/46` | [ ] |
| `frameworksSdks` | `framework.tailwind-css` | Tailwind CSS | Tailwind CSS | `/registries/frameworksSdks/47` | [ ] |
| `frameworksSdks` | `framework.tensorflow` | TensorFlow | TensorFlow | `/registries/frameworksSdks/48` | [ ] |
| `frameworksSdks` | `framework.trpc` | tRPC | tRPC | `/registries/frameworksSdks/49` | [ ] |
| `frameworksSdks` | `framework.uikit` | UIKit | UIKit | `/registries/frameworksSdks/50` | [ ] |
| `frameworksSdks` | `framework.vue` | Vue | Vue | `/registries/frameworksSdks/51` | [ ] |
| `frameworksSdks` | `framework.vue-js` | Vue.js | Vue.js | `/registries/frameworksSdks/52` | [ ] |
| `frameworksSdks` | `framework.xamarin` | Xamarin | Xamarin | `/registries/frameworksSdks/53` | [ ] |
| `frameworksSdks` | `framework.zod` | Zod | Zod | `/registries/frameworksSdks/54` | [ ] |
| `programmingLanguages` | `programming-language.c` | C | C | `/registries/programmingLanguages/0` | [ ] |
| `programmingLanguages` | `programming-language.cpp` | C++ | C++ | `/registries/programmingLanguages/1` | [ ] |
| `programmingLanguages` | `programming-language.csharp` | C# | C# | `/registries/programmingLanguages/2` | [ ] |
| `programmingLanguages` | `programming-language.dart` | Dart | Dart | `/registries/programmingLanguages/3` | [ ] |
| `programmingLanguages` | `programming-language.excel-vba` | Excel VBA | Excel VBA | `/registries/programmingLanguages/4` | [ ] |
| `programmingLanguages` | `programming-language.go` | Go | Go | `/registries/programmingLanguages/5` | [ ] |
| `programmingLanguages` | `programming-language.html-css` | HTML & CSS | HTML & CSS | `/registries/programmingLanguages/6` | [ ] |
| `programmingLanguages` | `programming-language.java` | Java | Java | `/registries/programmingLanguages/7` | [ ] |
| `programmingLanguages` | `programming-language.javascript` | JavaScript | JavaScript | `/registries/programmingLanguages/8` | [ ] |
| `programmingLanguages` | `programming-language.kotlin` | Kotlin | Kotlin | `/registries/programmingLanguages/9` | [ ] |
| `programmingLanguages` | `programming-language.markdown` | Markdown | Markdown | `/registries/programmingLanguages/10` | [ ] |
| `programmingLanguages` | `programming-language.matlab` | MATLAB | MATLAB | `/registries/programmingLanguages/11` | [ ] |
| `programmingLanguages` | `programming-language.objective-c` | Objective-C | Objective-C | `/registries/programmingLanguages/12` | [ ] |
| `programmingLanguages` | `programming-language.php` | PHP | PHP | `/registries/programmingLanguages/13` | [ ] |
| `programmingLanguages` | `programming-language.python` | Python | Python | `/registries/programmingLanguages/14` | [ ] |
| `programmingLanguages` | `programming-language.r` | R | R | `/registries/programmingLanguages/15` | [ ] |
| `programmingLanguages` | `programming-language.ruby` | Ruby | Ruby | `/registries/programmingLanguages/16` | [ ] |
| `programmingLanguages` | `programming-language.rust` | Rust | Rust | `/registries/programmingLanguages/17` | [ ] |
| `programmingLanguages` | `programming-language.sass` | Sass | Sass | `/registries/programmingLanguages/18` | [ ] |
| `programmingLanguages` | `programming-language.shopify-liquid` | Shopify Liquid | Shopify Liquid | `/registries/programmingLanguages/19` | [ ] |
| `programmingLanguages` | `programming-language.sql` | SQL | SQL | `/registries/programmingLanguages/20` | [ ] |
| `programmingLanguages` | `programming-language.swift` | Swift | Swift | `/registries/programmingLanguages/21` | [ ] |
| `programmingLanguages` | `programming-language.typescript` | TypeScript | TypeScript | `/registries/programmingLanguages/22` | [ ] |
| `naturalLanguages` | `natural-language.arabic` | Arabic | العربية | `/registries/naturalLanguages/0` | [ ] |
| `naturalLanguages` | `natural-language.bengali` | Bengali | البنغالية | `/registries/naturalLanguages/1` | [ ] |
| `naturalLanguages` | `natural-language.chinese` | Chinese | الصينية | `/registries/naturalLanguages/2` | [ ] |
| `naturalLanguages` | `natural-language.english` | English | الإنجليزية | `/registries/naturalLanguages/3` | [ ] |
| `naturalLanguages` | `natural-language.french` | French | الفرنسية | `/registries/naturalLanguages/4` | [ ] |
| `naturalLanguages` | `natural-language.german` | German | الألمانية | `/registries/naturalLanguages/5` | [ ] |
| `naturalLanguages` | `natural-language.hindi` | Hindi | الهندية | `/registries/naturalLanguages/6` | [ ] |
| `naturalLanguages` | `natural-language.indonesian` | Indonesian | الإندونيسية | `/registries/naturalLanguages/7` | [ ] |
| `naturalLanguages` | `natural-language.italian` | Italian | الإيطالية | `/registries/naturalLanguages/8` | [ ] |
| `naturalLanguages` | `natural-language.japanese` | Japanese | اليابانية | `/registries/naturalLanguages/9` | [ ] |
| `naturalLanguages` | `natural-language.korean` | Korean | الكورية | `/registries/naturalLanguages/10` | [ ] |
| `naturalLanguages` | `natural-language.persian` | Persian | الفارسية | `/registries/naturalLanguages/11` | [ ] |
| `naturalLanguages` | `natural-language.spanish` | Spanish | الإسبانية | `/registries/naturalLanguages/12` | [ ] |
| `naturalLanguages` | `natural-language.turkish` | Turkish | التركية | `/registries/naturalLanguages/13` | [ ] |
| `naturalLanguages` | `natural-language.urdu` | Urdu | الأردية | `/registries/naturalLanguages/14` | [ ] |
| `specializations` | `specialization.ai-ml` | AI & Machine Learning | الذكاء الاصطناعي وتعلم الآلة | `/registries/specializations/0` | [ ] |
| `specializations` | `specialization.audio-branding` | Audio Branding | هوية صوتية | `/registries/specializations/1` | [ ] |
| `specializations` | `specialization.backend` | Backend | الواجهات الخلفية | `/registries/specializations/2` | [ ] |
| `specializations` | `specialization.bookkeeping` | Bookkeeping | مسك الدفاتر | `/registries/specializations/3` | [ ] |
| `specializations` | `specialization.branding` | Branding | العلامة التجارية | `/registries/specializations/4` | [ ] |
| `specializations` | `specialization.budget-travel` | Budget Travel | سفر اقتصادي | `/registries/specializations/5` | [ ] |
| `specializations` | `specialization.childrens-book-illustration` | Children's Book Illustration | رسوم كتب أطفال | `/registries/specializations/6` | [ ] |
| `specializations` | `specialization.cloud` | Cloud | السحابة | `/registries/specializations/7` | [ ] |
| `specializations` | `specialization.coaching` | Coaching | التدريب | `/registries/specializations/8` | [ ] |
| `specializations` | `specialization.color-grading` | Color Grading | تصحيح الألوان | `/registries/specializations/9` | [ ] |
| `specializations` | `specialization.computer-vision` | Computer Vision | رؤية حاسوبية | `/registries/specializations/10` | [ ] |
| `specializations` | `specialization.corporate-event-planning` | Corporate Event Planning | تخطيط فعاليات الشركات | `/registries/specializations/11` | [ ] |
| `specializations` | `specialization.cybersecurity` | Cybersecurity | الأمن السيبراني | `/registries/specializations/12` | [ ] |
| `specializations` | `specialization.data-engineering` | Data Engineering | هندسة البيانات | `/registries/specializations/13` | [ ] |
| `specializations` | `specialization.deep-learning` | Deep Learning | تعلم عميق | `/registries/specializations/14` | [ ] |
| `specializations` | `specialization.devops` | DevOps | عمليات التطوير | `/registries/specializations/15` | [ ] |
| `specializations` | `specialization.ecommerce` | E-commerce | التجارة الإلكترونية | `/registries/specializations/16` | [ ] |
| `specializations` | `specialization.family-travel` | Family Travel | سفر عائلي | `/registries/specializations/17` | [ ] |
| `specializations` | `specialization.frontend` | Frontend | الواجهات الأمامية | `/registries/specializations/18` | [ ] |
| `specializations` | `specialization.full-stack` | Full-stack | تطوير متكامل | `/registries/specializations/19` | [ ] |
| `specializations` | `specialization.game-audio` | Game Audio | صوت ألعاب | `/registries/specializations/20` | [ ] |
| `specializations` | `specialization.mobile` | Mobile | تطبيقات الجوال | `/registries/specializations/21` | [ ] |
| `specializations` | `specialization.modest-fashion` | Modest Fashion | موضة محتشمة | `/registries/specializations/22` | [ ] |
| `specializations` | `specialization.motion-graphics` | Motion Graphics | الرسوم المتحركة | `/registries/specializations/23` | [ ] |
| `specializations` | `specialization.natural-language-processing` | Natural Language Processing | معالجة لغة طبيعية | `/registries/specializations/24` | [ ] |
| `specializations` | `specialization.operations` | Operations | العمليات | `/registries/specializations/25` | [ ] |
| `specializations` | `specialization.personal-development-coaching` | Personal Development | تطوير ذاتي | `/registries/specializations/26` | [ ] |
| `specializations` | `specialization.podcast-production` | Podcast Production | إنتاج البودكاست | `/registries/specializations/27` | [ ] |
| `specializations` | `specialization.product` | Product | المنتجات | `/registries/specializations/28` | [ ] |
| `specializations` | `specialization.qa` | Quality Assurance | ضمان الجودة | `/registries/specializations/29` | [ ] |
| `specializations` | `specialization.seo` | SEO | تحسين محركات البحث | `/registries/specializations/30` | [ ] |
| `specializations` | `specialization.strategy` | Strategy | الاستراتيجية | `/registries/specializations/31` | [ ] |
| `specializations` | `specialization.ui-ux` | UI/UX | واجهات وتجربة المستخدم | `/registries/specializations/32` | [ ] |
| `specializations` | `specialization.video-post-production` | Video Post-production | ما بعد إنتاج الفيديو | `/registries/specializations/33` | [ ] |
| `specializations` | `specialization.web` | Web | الويب | `/registries/specializations/34` | [ ] |
| `industries` | `industry.construction` | Construction | الإنشاءات | `/registries/industries/0` | [ ] |
| `industries` | `industry.education` | Education | التعليم | `/registries/industries/1` | [ ] |
| `industries` | `industry.energy` | Energy | الطاقة | `/registries/industries/2` | [ ] |
| `industries` | `industry.financial-services` | Financial Services | الخدمات المالية | `/registries/industries/3` | [ ] |
| `industries` | `industry.food-hospitality` | Food & Hospitality | الأغذية والضيافة | `/registries/industries/4` | [ ] |
| `industries` | `industry.government` | Government | الحكومة | `/registries/industries/5` | [ ] |
| `industries` | `industry.healthcare` | Healthcare | الرعاية الصحية | `/registries/industries/6` | [ ] |
| `industries` | `industry.logistics` | Logistics | الخدمات اللوجستية | `/registries/industries/7` | [ ] |
| `industries` | `industry.manufacturing` | Manufacturing | التصنيع | `/registries/industries/8` | [ ] |
| `industries` | `industry.media-entertainment` | Media & Entertainment | الإعلام والترفيه | `/registries/industries/9` | [ ] |
| `industries` | `industry.nonprofit` | Nonprofit | القطاع غير الربحي | `/registries/industries/10` | [ ] |
| `industries` | `industry.professional-services` | Professional Services | الخدمات المهنية | `/registries/industries/11` | [ ] |
| `industries` | `industry.real-estate` | Real Estate | العقارات | `/registries/industries/12` | [ ] |
| `industries` | `industry.retail-ecommerce` | Retail & E-commerce | التجزئة والتجارة الإلكترونية | `/registries/industries/13` | [ ] |
| `industries` | `industry.technology` | Technology | التقنية | `/registries/industries/14` | [ ] |
| `industries` | `industry.travel-tourism` | Travel & Tourism | السفر والسياحة | `/registries/industries/15` | [ ] |
| `deliverables` | `deliverable.3d-logo` | 3D Logo | شعار ثلاثي الأبعاد | `/registries/deliverables/0` | [ ] |
| `deliverables` | `deliverable.accessibility-audit` | Accessibility Audit | تدقيق إمكانية الوصول | `/registries/deliverables/1` | [ ] |
| `deliverables` | `deliverable.ad-copy` | Ad Copy | نص إعلانات | `/registries/deliverables/2` | [ ] |
| `deliverables` | `deliverable.api` | API | واجهة برمجة | `/registries/deliverables/3` | [ ] |
| `deliverables` | `deliverable.api-documentation` | API Documentation | توثيق API | `/registries/deliverables/4` | [ ] |
| `deliverables` | `deliverable.app-store-submission` | App Store Submission | رفع التطبيق إلى المتجر | `/registries/deliverables/5` | [ ] |
| `deliverables` | `deliverable.article` | Article Writing | كتابة مقالات | `/registries/deliverables/6` | [ ] |
| `deliverables` | `deliverable.ats-resume` | ATS Resume | سيرة متوافقة مع ATS | `/registries/deliverables/7` | [ ] |
| `deliverables` | `deliverable.automation-workflow` | Automation Workflow | سير عمل مؤتمت | `/registries/deliverables/8` | [ ] |
| `deliverables` | `deliverable.banner-design` | Banner Design | تصميم بانر | `/registries/deliverables/9` | [ ] |
| `deliverables` | `deliverable.blog-content` | Blog Content | محتوى مدونة | `/registries/deliverables/10` | [ ] |
| `deliverables` | `deliverable.blog-post` | Blog Writing | كتابة مدونات | `/registries/deliverables/11` | [ ] |
| `deliverables` | `deliverable.brand-guide` | Brand Guide | دليل العلامة التجارية | `/registries/deliverables/12` | [ ] |
| `deliverables` | `deliverable.brand-templates` | Brand Templates | قوالب هوية | `/registries/deliverables/13` | [ ] |
| `deliverables` | `deliverable.brochure-design` | Brochure Design | تصميم بروشور | `/registries/deliverables/14` | [ ] |
| `deliverables` | `deliverable.bug-report` | Bug Report | تقارير أخطاء | `/registries/deliverables/15` | [ ] |
| `deliverables` | `deliverable.business-card` | Business Card | بطاقة عمل | `/registries/deliverables/16` | [ ] |
| `deliverables` | `deliverable.business-model-canvas` | Business Model Canvas | نموذج العمل | `/registries/deliverables/17` | [ ] |
| `deliverables` | `deliverable.business-plan` | Business Plan | خطة عمل | `/registries/deliverables/18` | [ ] |
| `deliverables` | `deliverable.capsule-wardrobe-plan` | Capsule Wardrobe | خزانة كبسولة | `/registries/deliverables/19` | [ ] |
| `deliverables` | `deliverable.caption-file` | Caption File | ملف ترجمة نصية | `/registries/deliverables/20` | [ ] |
| `deliverables` | `deliverable.codebase` | Codebase | قاعدة شفرة | `/registries/deliverables/21` | [ ] |
| `deliverables` | `deliverable.color-palette` | Color Palette | لوحة ألوان | `/registries/deliverables/22` | [ ] |
| `deliverables` | `deliverable.component-library` | Component Library | مكتبة مكونات | `/registries/deliverables/23` | [ ] |
| `deliverables` | `deliverable.content-calendar` | Content Calendar | جدول محتوى | `/registries/deliverables/24` | [ ] |
| `deliverables` | `deliverable.cover-letter` | Cover Letter | خطاب تعريفي | `/registries/deliverables/25` | [ ] |
| `deliverables` | `deliverable.customer-persona` | Customer Persona | شخصية العميل | `/registries/deliverables/26` | [ ] |
| `deliverables` | `deliverable.dashboard` | Dashboard | لوحة معلومات | `/registries/deliverables/27` | [ ] |
| `deliverables` | `deliverable.data-model` | Data Model | نموذج بيانات | `/registries/deliverables/28` | [ ] |
| `deliverables` | `deliverable.design-system` | Design System | نظام تصميم | `/registries/deliverables/29` | [ ] |
| `deliverables` | `deliverable.design-tokens` | Design Tokens | رموز تصميم | `/registries/deliverables/30` | [ ] |
| `deliverables` | `deliverable.dielines` | Dielines | قوالب قص | `/registries/deliverables/31` | [ ] |
| `deliverables` | `deliverable.edited-video` | Edited Video | فيديو محرر | `/registries/deliverables/32` | [ ] |
| `deliverables` | `deliverable.email-copy` | Email Copy | نصوص بريد | `/registries/deliverables/33` | [ ] |
| `deliverables` | `deliverable.explainer-animation` | Explainer Animation | أنيميشن توضيحي | `/registries/deliverables/34` | [ ] |
| `deliverables` | `deliverable.explainer-video` | Explainer Video | فيديو توضيحي | `/registries/deliverables/35` | [ ] |
| `deliverables` | `deliverable.financial-model` | Financial Model | نموذج مالي | `/registries/deliverables/36` | [ ] |
| `deliverables` | `deliverable.flyer-design` | Flyer Design | تصميم فلاير | `/registries/deliverables/37` | [ ] |
| `deliverables` | `deliverable.full-application` | Full Application | تطبيق كامل | `/registries/deliverables/38` | [ ] |
| `deliverables` | `deliverable.gantt-chart` | Gantt Chart | مخطط جانت | `/registries/deliverables/39` | [ ] |
| `deliverables` | `deliverable.illustration-set` | Illustration Set | مجموعة رسوم | `/registries/deliverables/40` | [ ] |
| `deliverables` | `deliverable.infographic` | Infographic | إنفوجرافيك | `/registries/deliverables/41` | [ ] |
| `deliverables` | `deliverable.investor-pitch` | Investor Pitch | عرض للمستثمر | `/registries/deliverables/42` | [ ] |
| `deliverables` | `deliverable.invoice-template` | Invoice Template | قالب فاتورة | `/registries/deliverables/43` | [ ] |
| `deliverables` | `deliverable.ivr-recording` | IVR Recording | تسجيل IVR | `/registries/deliverables/44` | [ ] |
| `deliverables` | `deliverable.jingle` | Jingle | جينجل | `/registries/deliverables/45` | [ ] |
| `deliverables` | `deliverable.job-description` | Job Descriptions | وصف وظيفي | `/registries/deliverables/46` | [ ] |
| `deliverables` | `deliverable.label-design` | Label Design | تصميم ملصقات | `/registries/deliverables/47` | [ ] |
| `deliverables` | `deliverable.labeled-dataset` | Labeled Dataset | تسميات بيانات | `/registries/deliverables/48` | [ ] |
| `deliverables` | `deliverable.landing-page-copy` | Landing Page Copy | كتابة صفحة هبوط | `/registries/deliverables/49` | [ ] |
| `deliverables` | `deliverable.letterhead` | Letterhead | ورق رسمي | `/registries/deliverables/50` | [ ] |
| `deliverables` | `deliverable.linkedin-profile` | LinkedIn Profile | تحسين لينكدإن | `/registries/deliverables/51` | [ ] |
| `deliverables` | `deliverable.literature-review` | Literature Review | مراجعة أدبيات | `/registries/deliverables/52` | [ ] |
| `deliverables` | `deliverable.localization-package` | Localization Package | حزمة توطين | `/registries/deliverables/53` | [ ] |
| `deliverables` | `deliverable.logo-package` | Logo Package | حزمة شعار | `/registries/deliverables/54` | [ ] |
| `deliverables` | `deliverable.maintenance-plan` | Maintenance Plan | خطة صيانة | `/registries/deliverables/55` | [ ] |
| `deliverables` | `deliverable.market-research-report` | Market Research Report | تقرير أبحاث سوق | `/registries/deliverables/56` | [ ] |
| `deliverables` | `deliverable.market-sizing-analysis` | Market Sizing | حجم سوق | `/registries/deliverables/57` | [ ] |
| `deliverables` | `deliverable.marketing-content` | Content Creation | صناعة محتوى | `/registries/deliverables/58` | [ ] |
| `deliverables` | `deliverable.menu-design` | Menu Design | تصميم منيو | `/registries/deliverables/59` | [ ] |
| `deliverables` | `deliverable.migration` | Migration | ترحيل | `/registries/deliverables/60` | [ ] |
| `deliverables` | `deliverable.mix-master` | Mix & Master | مزج وماستر | `/registries/deliverables/61` | [ ] |
| `deliverables` | `deliverable.mobile-mvp` | Mobile MVP | منتج جوال أولي | `/registries/deliverables/62` | [ ] |
| `deliverables` | `deliverable.motion-graphics-video` | Motion Graphics Video | فيديو رسوم متحركة | `/registries/deliverables/63` | [ ] |
| `deliverables` | `deliverable.newsletter` | Newsletter | نشرة بريدية | `/registries/deliverables/64` | [ ] |
| `deliverables` | `deliverable.packaging-design` | Packaging Design | تصميم تغليف | `/registries/deliverables/65` | [ ] |
| `deliverables` | `deliverable.performance-report` | Performance Report | تقرير أداء | `/registries/deliverables/66` | [ ] |
| `deliverables` | `deliverable.pitch-deck` | Pitch Deck | عرض استثماري | `/registries/deliverables/67` | [ ] |
| `deliverables` | `deliverable.podcast-intro` | Podcast Intro | مقدمة بودكاست | `/registries/deliverables/68` | [ ] |
| `deliverables` | `deliverable.podcast-outro` | Podcast Outro | خاتمة بودكاست | `/registries/deliverables/69` | [ ] |
| `deliverables` | `deliverable.poster-design` | Poster Design | تصميم بوستر | `/registries/deliverables/70` | [ ] |
| `deliverables` | `deliverable.presentation-deck` | Presentation Deck | عرض تقديمي | `/registries/deliverables/71` | [ ] |
| `deliverables` | `deliverable.press-release` | Press Release | بيان صحفي | `/registries/deliverables/72` | [ ] |
| `deliverables` | `deliverable.print-ready-files` | Print-Ready Files | ملفات جاهزة للطباعة | `/registries/deliverables/73` | [ ] |
| `deliverables` | `deliverable.product-descriptions` | Product Descriptions | وصف منتجات | `/registries/deliverables/74` | [ ] |
| `deliverables` | `deliverable.product-feed` | Product Feed | تغذية منتجات | `/registries/deliverables/75` | [ ] |
| `deliverables` | `deliverable.project-plan` | Project Plan | خطة مشروع | `/registries/deliverables/76` | [ ] |
| `deliverables` | `deliverable.prototype` | Prototype | نموذج أولي | `/registries/deliverables/77` | [ ] |
| `deliverables` | `deliverable.qa-report` | QA Report | تقرير ضمان جودة | `/registries/deliverables/78` | [ ] |
| `deliverables` | `deliverable.research-summary` | Research Summary | ملخص بحث | `/registries/deliverables/79` | [ ] |
| `deliverables` | `deliverable.roll-up-banner` | Roll-up Banner | ستاند رول أب | `/registries/deliverables/80` | [ ] |
| `deliverables` | `deliverable.sales-copy` | Sales Copy | نصوص مبيعات | `/registries/deliverables/81` | [ ] |
| `deliverables` | `deliverable.security-assessment` | Security Assessment | تقييم أمني | `/registries/deliverables/82` | [ ] |
| `deliverables` | `deliverable.seo-audit` | SEO Audit | تدقيق تحسين محركات البحث | `/registries/deliverables/83` | [ ] |
| `deliverables` | `deliverable.short-form-video` | Short Form Video | فيديوهات قصيرة | `/registries/deliverables/84` | [ ] |
| `deliverables` | `deliverable.show-notes` | Show Notes | ملاحظات الحلقة | `/registries/deliverables/85` | [ ] |
| `deliverables` | `deliverable.slide-master` | Slide Master | قالب الشرائح | `/registries/deliverables/86` | [ ] |
| `deliverables` | `deliverable.social-media-asset` | Social Media Asset | تصميم لمنصات التواصل | `/registries/deliverables/87` | [ ] |
| `deliverables` | `deliverable.social-media-audit` | Social Media Audit | تدقيق سوشيال | `/registries/deliverables/88` | [ ] |
| `deliverables` | `deliverable.sound-logo` | Sound Logo | شعار صوتي | `/registries/deliverables/89` | [ ] |
| `deliverables` | `deliverable.source-files` | Source Files | ملفات المصدر | `/registries/deliverables/90` | [ ] |
| `deliverables` | `deliverable.standard-operating-procedure` | SOP Documentation | توثيق إجراءات | `/registries/deliverables/91` | [ ] |
| `deliverables` | `deliverable.stationery-design` | Stationery Design | قرطاسية | `/registries/deliverables/92` | [ ] |
| `deliverables` | `deliverable.storyboard` | Storyboard | ستوري بورد | `/registries/deliverables/93` | [ ] |
| `deliverables` | `deliverable.strategy-roadmap` | Strategy Roadmap | خارطة طريق استراتيجية | `/registries/deliverables/94` | [ ] |
| `deliverables` | `deliverable.technical-documentation` | Technical Documentation | توثيق تقني | `/registries/deliverables/95` | [ ] |
| `deliverables` | `deliverable.test-plan` | Test Plan | خطة اختبار | `/registries/deliverables/96` | [ ] |
| `deliverables` | `deliverable.thumbnail-design` | Thumbnail Design | تصميم صور مصغرة | `/registries/deliverables/97` | [ ] |
| `deliverables` | `deliverable.translation-file` | Translation File | ملف ترجمة | `/registries/deliverables/98` | [ ] |
| `deliverables` | `deliverable.travel-itinerary` | Itinerary | برنامج رحلة | `/registries/deliverables/99` | [ ] |
| `deliverables` | `deliverable.typography-system` | Typography System | نظام خطوط | `/registries/deliverables/100` | [ ] |
| `deliverables` | `deliverable.user-flow` | User Flows | تدفقات مستخدم | `/registries/deliverables/101` | [ ] |
| `deliverables` | `deliverable.user-manual` | User Manuals | أدلة استخدام | `/registries/deliverables/102` | [ ] |
| `deliverables` | `deliverable.ux-audit` | UX Audit | تدقيق تجربة المستخدم | `/registries/deliverables/103` | [ ] |
| `deliverables` | `deliverable.ux-microcopy` | UX Microcopy | نصوص واجهات | `/registries/deliverables/104` | [ ] |
| `deliverables` | `deliverable.ux-research-report` | UX Research Report | تقرير أبحاث تجربة المستخدم | `/registries/deliverables/105` | [ ] |
| `deliverables` | `deliverable.voice-over-audio` | Voice-over Audio | تسجيل تعليق صوتي | `/registries/deliverables/106` | [ ] |
| `deliverables` | `deliverable.website` | Website | موقع ويب | `/registries/deliverables/107` | [ ] |
| `deliverables` | `deliverable.website-copy` | Website Copy | نصوص موقع | `/registries/deliverables/108` | [ ] |
| `deliveryModes` | `delivery-mode.digital-delivery` | Digital Delivery | تسليم رقمي | `/registries/deliveryModes/0` | [ ] |
| `deliveryModes` | `delivery-mode.hybrid` | Hybrid | هجين | `/registries/deliveryModes/1` | [ ] |
| `deliveryModes` | `delivery-mode.live-session` | Live Session | جلسة مباشرة | `/registries/deliveryModes/2` | [ ] |
| `deliveryModes` | `delivery-mode.on-site` | On-site | في الموقع | `/registries/deliveryModes/3` | [ ] |
| `deliveryModes` | `delivery-mode.recurring-service` | Recurring Service | خدمة متكررة | `/registries/deliveryModes/4` | [ ] |
| `deliveryModes` | `delivery-mode.remote` | Remote | عن بعد | `/registries/deliveryModes/5` | [ ] |
| `engagementModels` | `engagement-model.consultation` | Consultation | استشارة | `/registries/engagementModels/0` | [ ] |
| `engagementModels` | `engagement-model.fixed` | Fixed | ثابت | `/registries/engagementModels/1` | [ ] |
| `engagementModels` | `engagement-model.fixed-unit` | Fixed Unit | وحدة ثابتة | `/registries/engagementModels/2` | [ ] |
| `engagementModels` | `engagement-model.hourly` | Hourly | بالساعة | `/registries/engagementModels/3` | [ ] |
| `engagementModels` | `engagement-model.milestone` | Milestone | مرحلة عمل | `/registries/engagementModels/4` | [ ] |
| `engagementModels` | `engagement-model.package` | Package | باقة | `/registries/engagementModels/5` | [ ] |
| `engagementModels` | `engagement-model.retainer` | Retainer | تعاقد مستمر | `/registries/engagementModels/6` | [ ] |
| `engagementModels` | `engagement-model.subscription` | Subscription | اشتراك | `/registries/engagementModels/7` | [ ] |
| `providerEvidenceTypes` | `evidence.business-registration` | Business Registration | السجل التجاري | `/registries/providerEvidenceTypes/0` | [ ] |
| `providerEvidenceTypes` | `evidence.certification` | Certification | شهادة مهنية | `/registries/providerEvidenceTypes/1` | [ ] |
| `providerEvidenceTypes` | `evidence.education` | Education | المؤهل التعليمي | `/registries/providerEvidenceTypes/2` | [ ] |
| `providerEvidenceTypes` | `evidence.experience` | Experience | الخبرة | `/registries/providerEvidenceTypes/3` | [ ] |
| `providerEvidenceTypes` | `evidence.facility-license` | Facility License | ترخيص المنشأة | `/registries/providerEvidenceTypes/4` | [ ] |
| `providerEvidenceTypes` | `evidence.identity` | Identity | الهوية | `/registries/providerEvidenceTypes/5` | [ ] |
| `providerEvidenceTypes` | `evidence.insurance` | Insurance | التأمين | `/registries/providerEvidenceTypes/6` | [ ] |
| `providerEvidenceTypes` | `evidence.portfolio` | Portfolio | معرض الأعمال | `/registries/providerEvidenceTypes/7` | [ ] |
| `providerEvidenceTypes` | `evidence.professional-license` | Professional License | الترخيص المهني | `/registries/providerEvidenceTypes/8` | [ ] |

### B2B Arabic collision decisions (2)

| Arabic label | Source IDs | Current disposition | Native decision |
| --- | --- | --- | --- |
| تحسين لينكدإن | `skill_linkedin-profile`, `skill_linkedin-optimization` | isolated-with-distinct-proposed-wording | [ ] |
| مؤثرات صوتية | `skill_sfx`, `skill_sound-effects` | isolated-with-distinct-proposed-wording | [ ] |

### Public-facet native-review decision index

The exact value-label candidates are byte-pinned at `data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json`. Review each definition row and every value under its JSON pointer; labels remain presentation only.

| Index | Facet ID | EN candidate | AR candidate | Review-marked values | Exact value index | Native decision |
| ---: | --- | --- | --- | ---: | --- | --- |
| 0 | `facet.category` | Category | الفئة | 96 | `/definitions/0/allowedValues` | [ ] |
| 1 | `facet.pricing-mode` | Pricing mode | نمط التسعير | 3 | `/definitions/1/allowedValues` | [ ] |
| 2 | `facet.service-type` | Service type | نوع الخدمة | 0 | `/definitions/2/allowedValues` | [ ] |
| 3 | `facet.delivery-mode` | Delivery mode | نمط تقديم الخدمة | 3 | `/definitions/3/allowedValues` | [ ] |
| 47 | `facet.gig-project-scale` | Project scale | حجم المشروع | 3 | `/definitions/47/allowedValues` | [ ] |
| 48 | `facet.gig-data-sensitivity-level` | Data sensitivity classification | تصنيف حساسية البيانات | 4 | `/definitions/48/allowedValues` | [ ] |
| 49 | `facet.gig-primary-language` | Primary Language | Primary Language | 19 | `/definitions/49/allowedValues` | [ ] |
| 50 | `facet.gig-region-focus` | Region Focus | Region Focus | 5 | `/definitions/50/allowedValues` | [ ] |
| 51 | `facet.gig-deliverable-formats` | Deliverable Formats | Deliverable Formats | 16 | `/definitions/51/allowedValues` | [ ] |
| 52 | `facet.gig-design-tools` | Design Tools | Design Tools | 8 | `/definitions/52/allowedValues` | [ ] |
| 53 | `facet.gig-design-style` | Design Style | Design Style | 12 | `/definitions/53/allowedValues` | [ ] |
| 54 | `facet.gig-brand-assets` | Brand Assets | Brand Assets | 7 | `/definitions/54/allowedValues` | [ ] |
| 55 | `facet.gig-ui-platforms` | Ui Platforms | Ui Platforms | 7 | `/definitions/55/allowedValues` | [ ] |
| 56 | `facet.gig-marketing-platforms` | Marketing Platforms | Marketing Platforms | 13 | `/definitions/56/allowedValues` | [ ] |
| 57 | `facet.gig-marketing-objective` | Marketing Objective | Marketing Objective | 8 | `/definitions/57/allowedValues` | [ ] |
| 58 | `facet.gig-seo-scope` | Seo Scope | Seo Scope | 8 | `/definitions/58/allowedValues` | [ ] |
| 59 | `facet.gig-analytics-tools` | Analytics Tools | Analytics Tools | 9 | `/definitions/59/allowedValues` | [ ] |
| 60 | `facet.gig-email-platforms` | Email Platforms | Email Platforms | 7 | `/definitions/60/allowedValues` | [ ] |
| 61 | `facet.gig-writing-tone` | Writing Tone | Writing Tone | 9 | `/definitions/61/allowedValues` | [ ] |
| 62 | `facet.gig-content-type` | Content Type | Content Type | 14 | `/definitions/62/allowedValues` | [ ] |
| 63 | `facet.gig-citation-style` | Citation Style | Citation Style | 6 | `/definitions/63/allowedValues` | [ ] |
| 64 | `facet.gig-word-language` | Word Language | Word Language | 19 | `/definitions/64/allowedValues` | [ ] |
| 65 | `facet.gig-translation-target-language` | Translation Target Language | Translation Target Language | 19 | `/definitions/65/allowedValues` | [ ] |
| 66 | `facet.gig-target-language` | Target Language | Target Language | 19 | `/definitions/66/allowedValues` | [ ] |
| 67 | `facet.gig-video-tools` | Video Tools | Video Tools | 7 | `/definitions/67/allowedValues` | [ ] |
| 68 | `facet.gig-video-style` | Video Style | Video Style | 10 | `/definitions/68/allowedValues` | [ ] |
| 69 | `facet.gig-subtitles-language` | Subtitles Language | Subtitles Language | 19 | `/definitions/69/allowedValues` | [ ] |
| 70 | `facet.gig-audio-role` | Audio Role | Audio Role | 10 | `/definitions/70/allowedValues` | [ ] |
| 71 | `facet.gig-instruments` | Instruments | Instruments | 11 | `/definitions/71/allowedValues` | [ ] |
| 72 | `facet.gig-daw-tools` | Daw Tools | Daw Tools | 8 | `/definitions/72/allowedValues` | [ ] |
| 73 | `facet.gig-genre` | Genre | Genre | 11 | `/definitions/73/allowedValues` | [ ] |
| 74 | `facet.gig-voice-gender` | Voice Gender | Voice Gender | 4 | `/definitions/74/allowedValues` | [ ] |
| 75 | `facet.gig-voice-age` | Voice Age | Voice Age | 5 | `/definitions/75/allowedValues` | [ ] |
| 76 | `facet.gig-accent-en` | Accent En | Accent En | 5 | `/definitions/76/allowedValues` | [ ] |
| 77 | `facet.gig-voice-style` | Voice Style | Voice Style | 7 | `/definitions/77/allowedValues` | [ ] |
| 78 | `facet.gig-web-languages` | Web Languages | Web Languages | 11 | `/definitions/78/allowedValues` | [ ] |
| 79 | `facet.gig-web-frontend-frameworks` | Web Frontend Frameworks | Web Frontend Frameworks | 8 | `/definitions/79/allowedValues` | [ ] |
| 80 | `facet.gig-web-backend-frameworks` | Web Backend Frameworks | Web Backend Frameworks | 9 | `/definitions/80/allowedValues` | [ ] |
| 81 | `facet.gig-mobile-stack` | Mobile Stack | Mobile Stack | 8 | `/definitions/81/allowedValues` | [ ] |
| 82 | `facet.gig-ecommerce-platforms` | Ecommerce Platforms | Ecommerce Platforms | 6 | `/definitions/82/allowedValues` | [ ] |
| 83 | `facet.gig-cms-platforms` | Cms Platforms | Cms Platforms | 5 | `/definitions/83/allowedValues` | [ ] |
| 84 | `facet.gig-databases` | Databases | Databases | 9 | `/definitions/84/allowedValues` | [ ] |
| 85 | `facet.gig-api-types` | Api Types | Api Types | 6 | `/definitions/85/allowedValues` | [ ] |
| 86 | `facet.gig-auth-methods` | Auth Methods | Auth Methods | 7 | `/definitions/86/allowedValues` | [ ] |
| 87 | `facet.gig-cloud-providers` | Cloud Providers | Cloud Providers | 8 | `/definitions/87/allowedValues` | [ ] |
| 88 | `facet.gig-devops-tools` | Devops Tools | Devops Tools | 10 | `/definitions/88/allowedValues` | [ ] |
| 89 | `facet.gig-qa-tools` | Qa Tools | Qa Tools | 9 | `/definitions/89/allowedValues` | [ ] |
| 90 | `facet.gig-security-domain` | Security Domain | Security Domain | 9 | `/definitions/90/allowedValues` | [ ] |
| 91 | `facet.gig-integration-targets` | Integration Targets | Integration Targets | 9 | `/definitions/91/allowedValues` | [ ] |
| 92 | `facet.gig-platform-target` | Platform Target | Platform Target | 5 | `/definitions/92/allowedValues` | [ ] |
| 93 | `facet.gig-data-tools` | Data Tools | Data Tools | 10 | `/definitions/93/allowedValues` | [ ] |
| 94 | `facet.gig-data-sources` | Data Sources | Data Sources | 7 | `/definitions/94/allowedValues` | [ ] |
| 95 | `facet.gig-dashboard-type` | Dashboard Type | Dashboard Type | 7 | `/definitions/95/allowedValues` | [ ] |
| 96 | `facet.gig-ml-frameworks` | Ml Frameworks | Ml Frameworks | 7 | `/definitions/96/allowedValues` | [ ] |
| 97 | `facet.gig-business-stage` | Business Stage | Business Stage | 5 | `/definitions/97/allowedValues` | [ ] |
| 98 | `facet.gig-business-doc` | Business Doc | Business Doc | 7 | `/definitions/98/allowedValues` | [ ] |
| 99 | `facet.gig-pm-tools` | Pm Tools | Pm Tools | 6 | `/definitions/99/allowedValues` | [ ] |
| 100 | `facet.gig-va-tasks` | Va Tasks | Va Tasks | 7 | `/definitions/100/allowedValues` | [ ] |
| 101 | `facet.gig-accounting-scope` | Accounting Scope | Accounting Scope | 6 | `/definitions/101/allowedValues` | [ ] |
| 102 | `facet.gig-hr-scope` | Hr Scope | Hr Scope | 6 | `/definitions/102/allowedValues` | [ ] |
| 103 | `facet.gig-coaching-focus` | Coaching Focus | Coaching Focus | 6 | `/definitions/103/allowedValues` | [ ] |
| 104 | `facet.gig-fitness-goal` | Fitness Goal | Fitness Goal | 6 | `/definitions/104/allowedValues` | [ ] |
| 105 | `facet.gig-travel-type` | Travel Type | Travel Type | 6 | `/definitions/105/allowedValues` | [ ] |
| 106 | `facet.gig-event-type` | Event Type | Event Type | 5 | `/definitions/106/allowedValues` | [ ] |
| 107 | `facet.gig-fashion-service` | Fashion Service | Fashion Service | 5 | `/definitions/107/allowedValues` | [ ] |
| 108 | `facet.gig-edu-level` | Edu Level | Edu Level | 6 | `/definitions/108/allowedValues` | [ ] |
| 109 | `facet.gig-exam-type` | Exam Type | Exam Type | 7 | `/definitions/109/allowedValues` | [ ] |
| 110 | `facet.gig-tutoring-subject` | Tutoring Subject | Tutoring Subject | 7 | `/definitions/110/allowedValues` | [ ] |
| 111 | `facet.gig-prog-tutoring-lang` | Prog Tutoring Lang | Prog Tutoring Lang | 12 | `/definitions/111/allowedValues` | [ ] |
| 112 | `facet.gig-career-focus` | Career Focus | Career Focus | 6 | `/definitions/112/allowedValues` | [ ] |
| 113 | `facet.gig-expected-volume` | Expected volume | الحجم المتوقع | 0 | `/definitions/113/allowedValues` | [ ] |
| 114 | `facet.gig-area-size` | Area or model size | مساحة الموقع أو حجم النموذج | 0 | `/definitions/114/allowedValues` | [ ] |
| 115 | `facet.gig-source-record-count` | Source record count | عدد السجلات المصدرية | 0 | `/definitions/115/allowedValues` | [ ] |
| 116 | `facet.gig-image-count` | Image count | عدد الصور | 0 | `/definitions/116/allowedValues` | [ ] |
| 117 | `facet.gig-shoot-duration-minutes` | Shoot duration in minutes | مدة التصوير بالدقائق | 0 | `/definitions/117/allowedValues` | [ ] |
| 118 | `facet.gig-subject-count` | Subject count | عدد العناصر أو الأشخاص | 0 | `/definitions/118/allowedValues` | [ ] |
| 119 | `facet.skill` | Skills | المهارات | 257 | `/definitions/119/allowedValues` | [ ] |
| 120 | `facet.tool-software` | Tools and software | الأدوات والبرامج | 111 | `/definitions/120/allowedValues` | [ ] |
| 121 | `facet.platform` | Platforms | المنصات | 37 | `/definitions/121/allowedValues` | [ ] |
| 122 | `facet.framework-sdk` | Frameworks and SDKs | أطر العمل وحزم التطوير | 51 | `/definitions/122/allowedValues` | [ ] |
| 123 | `facet.programming-language` | Programming languages | لغات البرمجة | 18 | `/definitions/123/allowedValues` | [ ] |
| 124 | `facet.specialization` | Specializations | التخصصات | 14 | `/definitions/124/allowedValues` | [ ] |
| 125 | `facet.deliverable` | Deliverables | المخرجات | 82 | `/definitions/125/allowedValues` | [ ] |

### Native-Arabic checklist

- [ ] Approve or replace every queued taxonomy label.
- [ ] Approve or replace all 129 Client Brief field labels/help text.
- [ ] Approve or replace all 733 B2B target labels and resolve both collisions.
- [ ] Approve availability disclosure wording, especially unverified evidence language.
- [ ] Confirm RTL presentation without using labels as stable identity.

## Public facet summary

Candidate definition count: **126**; exact leaf coverage: **136/136**. Candidate definitions are deterministic and finite, but `filterable=false`, `sortable=false`, runtime filtering/sorting false, route implementation false, and index counts zero. Public price and city/radius remain deferred.

### Private facet candidates (12)

| Candidate | Reason |
| --- | --- |
| `client-brief-answers` | PRIVATE_BUYER_INPUT |
| `credential-documents` | PRIVATE_PROVIDER_EVIDENCE |
| `credential-status-details` | PRIVATE_ADMIN_EVIDENCE_STATE |
| `provider-evidence-types` | PRIVATE_EVIDENCE_REGISTRY_NO_PUBLIC_APPLICABILITY |
| `exact-address` | PRIVATE_PRECISE_LOCATION |
| `contact-fields` | PRIVATE_CONTACT_DATA |
| `payment-refund-settlement` | PRIVATE_FINANCIAL_DATA |
| `moderation-flags` | PRIVATE_MODERATION_DATA |
| `admin-owner-notes` | PRIVATE_GOVERNANCE_DATA |
| `raw-upload-ids` | PRIVATE_STORAGE_REFERENCE |
| `raw-r2-keys` | PRIVATE_STORAGE_REFERENCE |
| `signed-urls` | PRIVATE_STORAGE_CAPABILITY |

### Rejected facet candidates (30)

| Candidate | Reason |
| --- | --- |
| `dimensions` | UNBOUNDED_FREE_TEXT |
| `service-scope` | UNBOUNDED_FREE_TEXT |
| `deliverable-scope` | UNBOUNDED_FREE_TEXT |
| `work-unit` | UNBOUNDED_FREE_TEXT |
| `period-context` | UNBOUNDED_FREE_TEXT |
| `slides-count` | UNBOUNDED_NUMBER |
| `post-quantity` | UNBOUNDED_NUMBER |
| `revisions-included` | UNBOUNDED_NUMBER |
| `word-count` | UNBOUNDED_NUMBER |
| `video-length` | UNBOUNDED_NUMBER |
| `scenes-count` | UNBOUNDED_NUMBER |
| `audio-length` | UNBOUNDED_NUMBER |
| `tracks-count` | UNBOUNDED_NUMBER |
| `episodes-count` | UNBOUNDED_NUMBER |
| `pages-count` | UNBOUNDED_NUMBER |
| `screens-count` | UNBOUNDED_NUMBER |
| `features-modules` | UNBOUNDED_NUMBER |
| `data-sources-count` | UNBOUNDED_NUMBER |
| `dashboard-pages` | UNBOUNDED_NUMBER |
| `sessions-count` | UNBOUNDED_NUMBER |
| `payments` | UNUSED_PRESET_AND_PAYMENT_CLAIM_RISK |
| `service-area-mode` | NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE |
| `location-mode` | NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE |
| `public-price` | CURRENCY_AND_BOUNDS_POLICY_DEFERRED |
| `city-radius` | NO_APPROVED_GEOGRAPHY_AUTHORITY |
| `q` | TEXT_RELEVANCE_NOT_AUTHORIZED |
| `sort` | ARBITRARY_SORT_NOT_AUTHORIZED |
| `projection` | ARBITRARY_PROJECTION_NOT_AUTHORIZED |
| `aggregation` | RAW_AGGREGATION_NOT_AUTHORIZED |
| `regex` | ARBITRARY_REGEX_NOT_AUTHORIZED |

## Mobile development-candidate export

The immutable export binds the same taxonomy/Gig/Brief/availability/facet candidate set and contains 198/14/48/136 nodes/roots/groups/selectable leaves. It is a public-safe fixture authority only: `contractStatus=development-candidate`, `runtimeActive=false`, `effectiveSelectable=false`, `ownerApproved=false`, and `publishReady=false`. It is not a live API and grants no permission for payment, shipping, refund, settlement, upload, or provider integration work.

## Public claims and legal/policy uncertainty register

- No wallet, stored-value balance, escrow, guaranteed outcome, provider-quality, or regulatory-eligibility claim is authorized.
- Services use the managed-commerce product contract; OTO applies to physical Shop only for the initial release.
- Regulated/high-risk and safety rows require explicit owner/legal policy decisions; VNX1-D makes no Saudi legal conclusion.
- Evidence documents/status/details remain private. Only a reviewed derived disclosure may later become public.
- Exact location, contact, payment, refund, settlement, moderation, storage, and signed-URL data remain private.
- Public price/currency bounds, city/radius identity, combined facet querying, relevance/best-match, and indexes remain deferred.

## Explicit VNX1-E owner decision checklist

- [ ] Approve, narrow, disable, prohibit, or keep coming-soon each of the 136 availability rows.
- [ ] Decide regulated/high-risk launch posture for every safety and credential/evidence row.
- [ ] Approve, narrow, or reject ordinary optional profile credential self-declaration for all 136 leaves, independently of category evidence gates and the `ENABLED_SELF_DECLARED` state.
- [ ] Decide whether any `ENABLED_SELF_DECLARED` state and disclosure is acceptable.
- [ ] Approve delivery-mode and broad-area policy for every local/on-site row.
- [ ] Approve public evidence summaries and reject all private evidence leakage.
- [ ] Approve the finite public facet candidate set and all explicit deferrals.
- [ ] Approve or reject the inert exact-four VNX1-D review bundle.
- [ ] Confirm no publication, pointer movement, or runtime activation occurs in VNX1-E.

## Exact R2 prerequisites

R2 alone may create immutable published successors, append published manifest entries, move published pointers, choose the reviewed runtime taxonomy representation, activate runtime selection, and deliver publication bytes to R2/R2-compatible storage. Before that work, VNX1-E must record explicit owner/native-Arabic/editorial/policy approval, all exact successor IDs/versions/SHAs must be known, the exact four-component bundle must pass publication validation, pointer rollback/fail-closed tests must pass, and runtime storage/delivery must be separately authorized.

No checklist item in this pack is pre-approved. No VNX1-D candidate is published or runtime reachable.
