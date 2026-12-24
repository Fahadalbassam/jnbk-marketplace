#!/usr/bin/env node
/**
 * VNX1-E3 — Replace the generic templated helpTextLocalized copy
 * ("Provide only the minimum non-sensitive context needed for {field}.")
 * on all 129 vNext Client Brief field definitions with genuinely
 * field-specific EN/AR guidance, and publish a new immutable successor
 * candidate. Never mutates the predecessor bytes.
 *
 * Predecessor: service-brief-schema-vnext-candidate-2026-08-10
 *   sha256: c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")

const PREDECESSOR_ID = "service-brief-schema-vnext-candidate-2026-08-10"
const PREDECESSOR_SHA =
  "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8"
const SUCCESSOR_ID = "service-brief-schema-vnext-candidate-2026-08-17"
const SUCCESSOR_VERSION = "0.2.1-candidate.2"
const GENERATED_AT = "2026-08-17"

// Generic templates the predecessor used for every field's helpTextLocalized.
// Presence of these strings after generation is a hard failure.
const GENERIC_EN_FRAGMENT = "Provide only the minimum non-sensitive context needed for"
const GENERIC_AR_FRAGMENT = "قدّم الحد الأدنى من السياق غير الحساس المطلوب"

// Owner-approved VNX1-E3 field-specific help text for all 129 vNext Client
// Brief field definitions. Each entry is authored against the field's key,
// label, inputType, and constraints -- not a template substitution.
const HELP_TEXT = {
  "overview": {
    en: `Summarize the project in a few sentences: what you need done and why it matters, so providers can quickly judge fit.`,
    ar: `لخّص المشروع في بضع جمل: ما الذي تحتاج إنجازه ولماذا هو مهم، حتى يتمكن مقدمو الخدمة من تقييم مدى ملاءمتهم بسرعة.`,
  },
  "goals": {
    en: `List the specific outcomes you want this engagement to achieve, as short bullet points.`,
    ar: `اذكر النتائج المحددة التي تريد تحقيقها من هذا التعاون، على شكل نقاط مختصرة.`,
  },
  "scope": {
    en: `Break down the work into the discrete tasks or activities that are included, one per bullet.`,
    ar: `قسّم العمل إلى المهام أو الأنشطة المحددة المشمولة، مهمة واحدة في كل نقطة.`,
  },
  "deliverables": {
    en: `List each concrete item the provider must hand over at the end (for example files, reports, or accounts).`,
    ar: `اذكر كل عنصر ملموس يجب على مقدم الخدمة تسليمه في النهاية (مثل الملفات أو التقارير أو الحسابات).`,
  },
  "reference-links": {
    en: `Paste links to examples, competitors, or references that illustrate what you want. Links are stored as text only and are never automatically opened.`,
    ar: `الصق روابط لأمثلة أو منافسين أو مراجع توضح ما تريده. تُحفظ الروابط كنص فقط ولا يتم فتحها تلقائيًا أبدًا.`,
  },
  "timeline-context": {
    en: `Give a general sense of urgency or deadline, such as 'within 2 weeks' -- not an exact date tied to a real event.`,
    ar: `أعطِ فكرة عامة عن مدى الاستعجال أو الموعد النهائي، مثل «خلال أسبوعين»، دون تاريخ دقيق مرتبط بحدث فعلي.`,
  },
  "constraints": {
    en: `Note anything the provider must avoid or work around: budget ceilings, tools that can't be used, or approaches that are off-limits.`,
    ar: `اذكر أي شيء يجب على مقدم الخدمة تجنبه أو التعامل معه: سقف الميزانية، أو أدوات لا يمكن استخدامها، أو أساليب غير مسموح بها.`,
  },
  "task-scope": {
    en: `Describe the specific administrative or support tasks you need handled, in enough detail for the provider to estimate effort.`,
    ar: `صف المهام الإدارية أو مهام الدعم المحددة التي تحتاج إنجازها، بتفصيل كافٍ يمكّن مقدم الخدمة من تقدير الجهد المطلوب.`,
  },
  "support-channel-context": {
    en: `Name the channel or channels support will run through (for example email, live chat, or phone), without sharing account credentials.`,
    ar: `اذكر قناة (أو قنوات) الدعم التي سيتم العمل من خلالها (مثل البريد الإلكتروني أو الدردشة المباشرة أو الهاتف)، دون مشاركة بيانات الدخول.`,
  },
  "expected-volume-context": {
    en: `Give an approximate volume, such as tickets per day or rows per week, so the provider can gauge workload.`,
    ar: `أعطِ حجمًا تقريبيًا (مثل عدد التذاكر يوميًا أو عدد الصفوف أسبوعيًا) ليتمكن مقدم الخدمة من تقدير حجم العمل.`,
  },
  "existing-systems-context": {
    en: `Describe the tools or systems already in use and how the provider's work should fit alongside them, without including login details.`,
    ar: `صف الأدوات أو الأنظمة المستخدمة حاليًا وكيف ينبغي أن يتكامل عمل مقدم الخدمة معها، دون تضمين بيانات الدخول.`,
  },
  "language-context": {
    en: `State the language or languages the work should be produced or conducted in.`,
    ar: `حدد اللغة (أو اللغات) التي يجب أن يُنجز بها العمل.`,
  },
  "redacted-sample-input": {
    en: `Upload a short sample of the kind of input you'll be sending, with any personal or sensitive details blacked out first.`,
    ar: `ارفع عينة قصيرة من نوع المدخلات التي سترسلها، بعد إخفاء أي تفاصيل شخصية أو حساسة أولًا.`,
  },
  "space-or-project-type": {
    en: `Describe the type of space or project, such as an apartment renovation, office fit-out, or new villa.`,
    ar: `صف نوع المساحة أو المشروع (مثل تجديد شقة، أو تجهيز مكتب، أو فيلا جديدة).`,
  },
  "dimensions-or-area": {
    en: `Give the approximate size or dimensions involved, such as square meters or room count.`,
    ar: `أعطِ الحجم أو الأبعاد التقريبية المعنية (مثل المساحة بالمتر المربع، أو عدد الغرف).`,
  },
  "existing-plans": {
    en: `Upload any existing drawings, floor plans, or reference documents for the space.`,
    ar: `ارفع أي مخططات أو رسومات أرضية أو مستندات مرجعية موجودة للمساحة.`,
  },
  "style-direction": {
    en: `Describe the look and feel you're after: materials, colors, mood, or examples you like.`,
    ar: `صف المظهر والإحساس العام الذي تريده: الخامات، والألوان، والمزاج العام، أو أمثلة تعجبك.`,
  },
  "built-deliverable-needs": {
    en: `List the specific drawings, models, or documents the provider must produce, such as a floor plan, elevation, or BIM model.`,
    ar: `اذكر المخططات أو النماذج أو المستندات المحددة التي يجب على مقدم الخدمة إنتاجها (مثل المخطط الأرضي، أو الواجهة، أو نموذج BIM).`,
  },
  "decision-context": {
    en: `Explain the decision you're trying to make and what information would help you make it.`,
    ar: `اشرح القرار الذي تحاول اتخاذه والمعلومات التي قد تساعدك على اتخاذه.`,
  },
  "stakeholder-context": {
    en: `Describe who else is involved or affected, by role rather than name, and how they should be consulted or kept informed.`,
    ar: `صف من هي الأطراف الأخرى المعنية أو المتأثرة (الأدوار وليس الأسماء)، وكيف ينبغي استشارتهم أو إبقاؤهم على اطلاع.`,
  },
  "industry-context": {
    en: `Name the industry or sector this work relates to, so the provider can apply relevant expertise.`,
    ar: `اذكر القطاع أو الصناعة التي يتعلق بها هذا العمل، ليتمكن مقدم الخدمة من تطبيق الخبرة المناسبة.`,
  },
  "problem-statement": {
    en: `Describe the problem you're trying to solve and why it matters, without including confidential business data.`,
    ar: `صف المشكلة التي تحاول حلها ولماذا هي مهمة، دون تضمين بيانات تجارية سرية.`,
  },
  "data-readiness": {
    en: `Describe the state of your data -- format, volume, and cleanliness -- without sharing the data itself.`,
    ar: `صف حالة بياناتك (التنسيق، والحجم، ومدى نظافتها) دون مشاركة البيانات نفسها.`,
  },
  "data-sensitivity": {
    en: `State the general sensitivity level of the data involved, such as public, internal, or confidential, without naming specific records.`,
    ar: `حدد المستوى العام لحساسية البيانات المعنية (مثل عامة، أو داخلية، أو سرية) دون تسمية سجلات محددة.`,
  },
  "integration-deployment-needs": {
    en: `Describe where and how the result needs to run or connect -- platforms, environments, APIs -- without sharing credentials.`,
    ar: `صف أين وكيف يجب أن يعمل الناتج أو يتصل (المنصات، والبيئات، وواجهات البرمجة) دون مشاركة بيانات الدخول.`,
  },
  "evaluation-goals": {
    en: `List what success looks like or how the output should be evaluated, one criterion per bullet.`,
    ar: `اذكر كيف يبدو النجاح أو كيف ينبغي تقييم الناتج، معيار واحد في كل نقطة.`,
  },
  "redacted-sample-data": {
    en: `Upload a redacted sample dataset, with identifying values removed, so the provider can understand its shape.`,
    ar: `ارفع عينة بيانات منقحة (بعد إزالة القيم المعرِّفة) ليفهم مقدم الخدمة شكلها.`,
  },
  "marketing-objective-brief": {
    en: `State the marketing outcome you want, such as more leads or higher awareness, and any relevant background.`,
    ar: `حدد النتيجة التسويقية التي تريدها (مثل مزيد من العملاء المحتملين أو زيادة الوعي بالعلامة) وأي خلفية ذات صلة.`,
  },
  "audience-context": {
    en: `Describe who the target audience is -- demographics, interests, or behavior -- in general terms.`,
    ar: `صف الجمهور المستهدف (الفئة العمرية، والاهتمامات، والسلوك) بشكل عام.`,
  },
  "channel-context": {
    en: `List the marketing channels involved, such as Instagram, email, or Google Ads, one per bullet.`,
    ar: `اذكر القنوات التسويقية المعنية (مثل إنستغرام، أو البريد الإلكتروني، أو إعلانات جوجل)، قناة واحدة في كل نقطة.`,
  },
  "measurement-goals": {
    en: `List the metrics or KPIs that will define success, such as click-through rate or conversion rate.`,
    ar: `اذكر المؤشرات أو مقاييس الأداء التي ستحدد النجاح (مثل نسبة النقر إلى الظهور، أو معدل التحويل).`,
  },
  "brand-assets-file": {
    en: `Upload your logo, brand guidelines, or other existing brand assets.`,
    ar: `ارفع شعارك أو دليل الهوية البصرية أو أي أصول أخرى للعلامة التجارية موجودة لديك.`,
  },
  "finance-service-scope": {
    en: `Describe the specific financial service you need, such as monthly bookkeeping or VAT filing, and its scope.`,
    ar: `صف الخدمة المالية المحددة التي تحتاجها (مثل مسك الدفاتر الشهري أو تقديم إقرارات ضريبة القيمة المضافة) ونطاقها.`,
  },
  "reporting-period": {
    en: `State the reporting period involved, such as monthly, Q1 2026, or a fiscal year.`,
    ar: `حدد الفترة المحاسبية أو فترة التقرير المعنية (مثل شهرية، أو الربع الأول 2026، أو السنة المالية).`,
  },
  "record-availability": {
    en: `Describe what financial records are available and in what format, without attaching the records themselves.`,
    ar: `صف السجلات المالية المتوفرة وبأي تنسيق هي، دون إرفاق السجلات نفسها.`,
  },
  "finance-software-context": {
    en: `Name the accounting or finance software in use, such as QuickBooks or Zoho Books, without including login details.`,
    ar: `اذكر برنامج المحاسبة أو الشؤون المالية المستخدم (مثل QuickBooks أو Zoho Books)، دون تضمين بيانات الدخول.`,
  },
  "finance-deliverable": {
    en: `List the specific financial deliverables required, such as a P&L statement, VAT return, or reconciled ledger.`,
    ar: `اذكر المخرجات المالية المحددة المطلوبة (مثل قائمة الأرباح والخسائر، أو إقرار ضريبة القيمة المضافة، أو دفتر أستاذ مطابَق).`,
  },
  "design-use-context": {
    en: `Explain where and how the design will be used, such as print, web, or packaging, so it's fit for purpose.`,
    ar: `اشرح أين وكيف سيُستخدم التصميم (مثل الطباعة، أو الويب، أو التغليف) ليكون مناسبًا للغرض.`,
  },
  "brand-context": {
    en: `Describe your brand's personality, values, or positioning that the design should reflect.`,
    ar: `صف شخصية علامتك التجارية أو قيمها أو موضعها الذي ينبغي أن يعكسه التصميم.`,
  },
  "dimensions-format": {
    en: `Give the required output dimensions or file format, such as A4 print, 1080x1080px, or an editable PSD.`,
    ar: `أعطِ الأبعاد أو تنسيق الملف المطلوب للمخرجات (مثل طباعة A4، أو 1080×1080 بكسل، أو ملف PSD قابل للتعديل).`,
  },
  "style-references": {
    en: `Paste links to designs whose style you like, for inspiration only. Links are never automatically opened.`,
    ar: `الصق روابط لتصاميم يعجبك أسلوبها، للاستئناس فقط. لا يتم فتح الروابط تلقائيًا أبدًا.`,
  },
  "design-assets-file": {
    en: `Upload existing design files -- logos, templates, or source files -- the provider should build on.`,
    ar: `ارفع ملفات التصميم الحالية (الشعارات أو القوالب أو الملفات المصدرية) التي ينبغي لمقدم الخدمة البناء عليها.`,
  },
  "broad-service-area": {
    en: `Name only the general city or region where the service is needed -- no exact address.`,
    ar: `اذكر المدينة أو المنطقة العامة فقط التي تحتاج الخدمة فيها، دون عنوان دقيق.`,
  },
  "delivery-mode-context": {
    en: `State how the service should be delivered, such as on-site, remote, or hybrid.`,
    ar: `حدد طريقة تقديم الخدمة (مثل حضوريًا، أو عن بُعد، أو مختلطًا).`,
  },
  "availability-window": {
    en: `Give a general time window for availability, such as weekday mornings -- not an exact appointment time.`,
    ar: `أعطِ نافذة زمنية عامة للتوفر (مثل صباحات أيام الأسبوع)، وليس موعدًا دقيقًا.`,
  },
  "safety-boundaries": {
    en: `State any safety rules or boundaries the provider must respect while performing this service.`,
    ar: `اذكر أي قواعد أو حدود سلامة يجب على مقدم الخدمة الالتزام بها أثناء تأدية هذه الخدمة.`,
  },
  "audio-purpose": {
    en: `Explain what the audio is for, such as a podcast intro, ad jingle, or game sound, and where it will be used.`,
    ar: `اشرح الغرض من العمل الصوتي (مثل مقدمة بودكاست، أو جينغل إعلاني، أو صوت لعبة) وأين سيُستخدم.`,
  },
  "source-material-context": {
    en: `Describe the source material the provider will work from -- format, length, quality -- without attaching it here.`,
    ar: `صف المادة المصدرية التي سيعمل عليها مقدم الخدمة (التنسيق، والمدة، والجودة) دون إرفاقها هنا.`,
  },
  "duration-volume": {
    en: `Give the approximate duration or volume of work, such as a 3-minute track or 10 episodes.`,
    ar: `أعطِ المدة أو الحجم التقريبي للعمل (مثل مقطع مدته 3 دقائق، أو 10 حلقات).`,
  },
  "audio-usage-context": {
    en: `Describe where the final audio will be published or used, such as YouTube, radio, or in-app.`,
    ar: `صف أين سيُنشر أو يُستخدم العمل الصوتي النهائي (مثل يوتيوب، أو الراديو، أو داخل تطبيق).`,
  },
  "source-audio-file": {
    en: `Upload the raw or source audio the provider needs to work from.`,
    ar: `ارفع الملف الصوتي الخام أو المصدري الذي يحتاج مقدم الخدمة للعمل عليه.`,
  },
  "shoot-type": {
    en: `Describe the type of shoot needed, such as product photography, a portrait session, or event coverage.`,
    ar: `صف نوع التصوير المطلوب (مثل تصوير منتجات، أو جلسة بورتريه، أو تغطية فعالية).`,
  },
  "broad-location-context": {
    en: `Name only the general area or venue type for the shoot -- no exact address.`,
    ar: `اذكر المنطقة العامة أو نوع المكان فقط لمكان التصوير، دون عنوان دقيق.`,
  },
  "date-window": {
    en: `Give a general date range for the shoot, such as 'first week of March' -- not a fixed appointment.`,
    ar: `أعطِ نطاقًا زمنيًا عامًا للتصوير (مثل «الأسبوع الأول من مارس»)، وليس موعدًا ثابتًا.`,
  },
  "subject-count-brief": {
    en: `Give the approximate number of people, products, or items to be photographed.`,
    ar: `أعطِ العدد التقريبي للأشخاص أو المنتجات أو العناصر المراد تصويرها.`,
  },
  "photo-usage-context": {
    en: `Explain where the final images will be used, such as a website, print catalog, or social media ads.`,
    ar: `اشرح أين ستُستخدم الصور النهائية (مثل الموقع الإلكتروني، أو كتالوج مطبوع، أو إعلانات التواصل الاجتماعي).`,
  },
  "photography-references": {
    en: `Paste links to reference photos or styles you like. Links are stored as text and never automatically opened.`,
    ar: `الصق روابط لصور أو أساليب تصوير مرجعية تعجبك. تُحفظ الروابط كنص ولا يتم فتحها تلقائيًا.`,
  },
  "source-images-file": {
    en: `Upload source images you have consent to share, for editing or reference.`,
    ar: `ارفع الصور المصدرية التي لديك موافقة على مشاركتها، للتحرير أو كمرجع.`,
  },
  "technical-objective": {
    en: `Describe what the software or system should ultimately do, in plain terms.`,
    ar: `صف ما الذي ينبغي أن يفعله البرنامج أو النظام في النهاية، بعبارات واضحة.`,
  },
  "current-stack-context": {
    en: `List the languages, frameworks, or platforms currently in use, without sharing credentials.`,
    ar: `اذكر اللغات البرمجية أو الأطر أو المنصات المستخدمة حاليًا، دون مشاركة بيانات الدخول.`,
  },
  "technical-integration-needs": {
    en: `List the external systems or APIs the solution needs to connect to.`,
    ar: `اذكر الأنظمة الخارجية أو واجهات البرمجة التي يحتاج الحل إلى الاتصال بها.`,
  },
  "deployment-support-optionality": {
    en: `Note whether ongoing deployment or support is expected after delivery, and roughly how much.`,
    ar: `وضّح ما إذا كان النشر أو الدعم المستمر متوقعًا بعد التسليم، وبأي حجم تقريبي.`,
  },
  "acceptance-criteria": {
    en: `List the specific conditions that must be met for the work to be considered complete.`,
    ar: `اذكر الشروط المحددة التي يجب استيفاؤها لاعتبار العمل مكتملًا.`,
  },
  "sanitized-technical-reference": {
    en: `Upload a sanitized code sample, schema, or technical document, with secrets and credentials removed.`,
    ar: `ارفع عينة كود أو مخطط بيانات أو مستند تقني منقّح (بعد إزالة الأسرار وبيانات الدخول).`,
  },
  "subject-level-context": {
    en: `State the subject and the learner's current level, such as GCSE Math or beginner Python.`,
    ar: `حدد المادة ومستوى المتعلم الحالي (مثل رياضيات الثانوية، أو بايثون للمبتدئين).`,
  },
  "learning-goals": {
    en: `List what the learner should be able to do by the end of the sessions.`,
    ar: `اذكر ما ينبغي أن يكون المتعلم قادرًا على فعله بنهاية الجلسات.`,
  },
  "current-knowledge": {
    en: `Describe the learner's current strengths and gaps, so sessions can be pitched at the right level.`,
    ar: `صف نقاط قوة المتعلم الحالية والفجوات لديه، ليتم ضبط مستوى الجلسات بشكل مناسب.`,
  },
  "schedule-context": {
    en: `Give a general sense of preferred session frequency and timing, such as twice a week or evenings.`,
    ar: `أعطِ فكرة عامة عن وتيرة الجلسات وتوقيتها المفضل (مثل مرتين أسبوعيًا، مساءً).`,
  },
  "voluntary-accessibility-context": {
    en: `Optionally note any accessibility accommodations that would help the learner. This field is not required.`,
    ar: `اذكر اختياريًا أي تسهيلات وصول قد تساعد المتعلم. هذا الحقل غير إلزامي.`,
  },
  "learning-material-file": {
    en: `Optionally upload existing course material, textbooks, or a syllabus to work from.`,
    ar: `ارفع اختياريًا أي مادة دراسية أو كتب أو منهج موجود للعمل عليه.`,
  },
  "video-purpose-brief": {
    en: `Explain what the video is for and where it will be shown, such as an Instagram ad or product explainer.`,
    ar: `اشرح الغرض من الفيديو وأين سيُعرض (مثل إعلان إنستغرام، أو فيديو شرح منتج).`,
  },
  "source-footage-context": {
    en: `Describe the raw footage available -- length, resolution, format -- without attaching it here.`,
    ar: `صف اللقطات الخام المتوفرة (المدة، والدقة، والتنسيق) دون إرفاقها هنا.`,
  },
  "target-duration": {
    en: `Give the target length of the final video, such as 30 seconds or 5 minutes.`,
    ar: `أعطِ المدة المستهدفة للفيديو النهائي (مثل 30 ثانية أو 5 دقائق).`,
  },
  "video-output-context": {
    en: `Describe the required output format and platform specs, such as vertical 9:16 for Reels or MP4.`,
    ar: `صف تنسيق المخرجات المطلوب ومواصفات المنصة (مثل عمودي 9:16 لريلز، أو MP4).`,
  },
  "source-media-file": {
    en: `Upload the raw video or image files the edit should be built from.`,
    ar: `ارفع ملفات الفيديو أو الصور الخام التي ينبغي بناء التحرير عليها.`,
  },
  "content-purpose": {
    en: `Explain the purpose of the written content and where it will be published.`,
    ar: `اشرح الغرض من المحتوى المكتوب وأين سيُنشر.`,
  },
  "source-language-context": {
    en: `State the language of the original or source text.`,
    ar: `حدد لغة النص الأصلي أو المصدر.`,
  },
  "target-language-context": {
    en: `State the language the content should be translated or written into.`,
    ar: `حدد اللغة التي ينبغي ترجمة المحتوى أو كتابته إليها.`,
  },
  "word-volume": {
    en: `Give the approximate word count or volume of text involved.`,
    ar: `أعطِ عدد الكلمات أو حجم النص التقريبي المعني.`,
  },
  "audience-tone": {
    en: `Describe the intended reader and the tone the writing should have, such as formal or conversational.`,
    ar: `صف القارئ المستهدف والنبرة التي ينبغي أن يحملها النص (مثل رسمية أو ودّية).`,
  },
  "source-document-file": {
    en: `Upload the source document that needs to be written, edited, or translated.`,
    ar: `ارفع المستند المصدري الذي يحتاج إلى الكتابة أو التحرير أو الترجمة.`,
  },
  "issue-taxonomy-and-escalation": {
    en: `Describe the categories of support issues expected and how urgent ones should be escalated.`,
    ar: `صف فئات مشكلات الدعم المتوقعة وكيفية تصعيد الحالات العاجلة منها.`,
  },
  "source-and-output-format": {
    en: `Describe the format data comes in and the format it needs to be delivered in, such as PDF to Excel.`,
    ar: `صف التنسيق الذي تصل به البيانات والتنسيق الذي يجب تسليمها به (مثل من PDF إلى Excel).`,
  },
  "task-priority-and-cadence": {
    en: `Describe which tasks are highest priority and how often recurring tasks should happen.`,
    ar: `صف أي المهام لها الأولوية القصوى وما وتيرة تكرار المهام المتكررة.`,
  },
  "design-stage-and-output-set": {
    en: `State the design stage -- concept, schematic, or detailed -- and the set of drawings or outputs expected.`,
    ar: `حدد مرحلة التصميم (مفاهيمي، تخطيطي، تفصيلي) ومجموعة المخططات أو المخرجات المتوقعة.`,
  },
  "model-detail-and-exchange-format": {
    en: `Describe the required level of model detail (LOD) and the file exchange format, such as IFC or Revit.`,
    ar: `صف مستوى تفصيل النموذج المطلوب (LOD) وتنسيق تبادل الملفات (مثل IFC أو Revit).`,
  },
  "discipline-and-jurisdiction-boundary": {
    en: `State the engineering discipline involved and the jurisdiction whose codes and regulations apply.`,
    ar: `حدد التخصص الهندسي المعني والنطاق القضائي الذي تسري لوائحه وأكواده.`,
  },
  "customer-journey-scope": {
    en: `Describe which parts of the customer journey are in scope for this consulting work.`,
    ar: `صف أي أجزاء من رحلة العميل مشمولة بنطاق هذا العمل الاستشاري.`,
  },
  "people-policy-or-role-scope": {
    en: `Describe the HR policy area or role or roles this engagement covers, without naming individuals.`,
    ar: `صف مجال سياسة الموارد البشرية أو الدور (الأدوار) التي يغطيها هذا التعاون، دون ذكر أسماء أفراد.`,
  },
  "project-or-product-artifacts": {
    en: `List the planning artifacts expected, such as a roadmap, backlog, or project charter.`,
    ar: `اذكر مخرجات التخطيط المتوقعة (مثل خارطة الطريق، أو قائمة المهام، أو ميثاق المشروع).`,
  },
  "decision-and-recommendation-scope": {
    en: `Describe the specific decision this research or consulting should inform and what recommendations are expected.`,
    ar: `صف القرار المحدد الذي ينبغي أن يسترشد بهذا البحث أو الاستشارة، والتوصيات المتوقعة.`,
  },
  "model-use-and-evaluation-boundary": {
    en: `Describe how the AI or ML model will be used and the boundaries for evaluating it, such as metrics and test-data limits.`,
    ar: `صف كيفية استخدام نموذج الذكاء الاصطناعي أو التعلم الآلي وحدود تقييمه (المقاييس، وقيود بيانات الاختبار).`,
  },
  "analysis-and-reporting-scope": {
    en: `Describe the data to be analyzed at a high level and the reports or dashboards expected.`,
    ar: `صف البيانات المراد تحليلها بشكل عام والتقارير أو لوحات المعلومات المتوقعة.`,
  },
  "data-platform-and-governance-scope": {
    en: `Describe the data platform involved and any governance or access rules that apply, without sharing credentials.`,
    ar: `صف منصة البيانات المعنية وأي قواعد حوكمة أو صلاحيات وصول تسري عليها، دون مشاركة بيانات الدخول.`,
  },
  "channel-and-content-scope": {
    en: `Describe which marketing channels and content types are in scope for this engagement.`,
    ar: `صف القنوات التسويقية وأنواع المحتوى المشمولة بنطاق هذا التعاون.`,
  },
  "commerce-and-sales-artifacts": {
    en: `List the sales or e-commerce outputs expected, such as product listings, sales scripts, or storefront setup.`,
    ar: `اذكر مخرجات المبيعات أو التجارة الإلكترونية المتوقعة (مثل قوائم المنتجات، أو نصوص المبيعات، أو إعداد المتجر).`,
  },
  "measurement-and-optimization-scope": {
    en: `Describe which metrics should be tracked and what kind of optimization work is expected.`,
    ar: `صف أي المؤشرات ينبغي تتبعها ونوع أعمال التحسين المتوقعة.`,
  },
  "accounting-period-and-non-advisory-scope": {
    en: `State the accounting period covered and confirm this is bookkeeping or reporting only, not tax or legal advice.`,
    ar: `حدد الفترة المحاسبية المشمولة، وأكّد أن هذا العمل يقتصر على مسك الدفاتر أو إعداد التقارير دون استشارات ضريبية أو قانونية.`,
  },
  "analysis-horizon-and-assumptions": {
    en: `State the time horizon for the financial analysis and any key assumptions to use.`,
    ar: `حدد الأفق الزمني للتحليل المالي وأي افتراضات أساسية ينبغي استخدامها.`,
  },
  "brand-system-and-applications": {
    en: `Describe the brand elements needed -- logo, palette, typography -- and where they'll be applied.`,
    ar: `صف عناصر الهوية المطلوبة (الشعار، ولوحة الألوان، والخطوط) وأين ستُطبَّق.`,
  },
  "artwork-and-production-specs": {
    en: `Give the print or production specifications required, such as bleed, color profile, or material.`,
    ar: `أعطِ مواصفات الطباعة أو الإنتاج المطلوبة (مثل هامش القص، ونظام الألوان، والخامة).`,
  },
  "product-and-interface-output": {
    en: `Describe the UI/UX deliverables expected, such as wireframes, high-fidelity mockups, or a clickable prototype.`,
    ar: `صف مخرجات واجهة وتجربة المستخدم المتوقعة (مثل الإطارات السلكية، أو النماذج عالية الدقة، أو نموذج أولي قابل للتفاعل).`,
  },
  "non-medical-personal-care-scope": {
    en: `Describe the non-medical personal-care service needed, such as styling or grooming, confirming no medical treatment is involved.`,
    ar: `صف خدمة العناية الشخصية غير الطبية المطلوبة (مثل التصفيف أو العناية بالمظهر)، مع تأكيد عدم تضمن أي علاج طبي.`,
  },
  "safeguarding-policy-boundary": {
    en: `Describe the childcare policy or safety boundary needed, without including any child's personal information.`,
    ar: `صف سياسة أو حدود السلامة المتعلقة برعاية الأطفال المطلوبة، دون تضمين أي معلومات شخصية عن الطفل.`,
  },
  "event-or-trip-planning-scope": {
    en: `Describe the event or trip to be planned: type, general size, and what planning tasks are included.`,
    ar: `صف الفعالية أو الرحلة المراد تخطيطها: النوع، والحجم العام، ومهام التخطيط المشمولة.`,
  },
  "food-service-format-and-guest-band": {
    en: `Describe the catering format, such as buffet or plated service, and an approximate guest-count range.`,
    ar: `صف صيغة خدمة الطعام (مثل بوفيه أو أطباق مقدَّمة) ونطاقًا تقريبيًا لعدد الضيوف.`,
  },
  "non-clinical-health-boundary": {
    en: `Describe the general wellness or nutrition topic to be covered, confirming this is non-clinical guidance without personal health records.`,
    ar: `صف موضوع العافية أو التغذية العام المطلوب تناوله، مع تأكيد أن هذا إرشاد غير سريري ولا يتضمن سجلات صحية شخصية.`,
  },
  "property-task-without-address": {
    en: `Describe the property-related task, such as photography, staging, or a maintenance check, without giving the exact address.`,
    ar: `صف المهمة المتعلقة بالعقار (مثل التصوير، أو التجهيز، أو فحص الصيانة) دون ذكر العنوان الدقيق.`,
  },
  "non-transactional-property-scope": {
    en: `Describe the real-estate consulting or advisory scope needed, confirming this excludes brokering an actual transaction.`,
    ar: `صف نطاق الاستشارة العقارية المطلوبة، مع تأكيد أن ذلك لا يشمل التوسط في صفقة فعلية.`,
  },
  "transport-planning-without-route-data": {
    en: `Describe the transportation planning needed, such as logistics or scheduling approach, without sharing exact routes or passenger identities.`,
    ar: `صف تخطيط النقل المطلوب (مثل اللوجستيات أو أسلوب الجدولة) دون مشاركة المسارات الدقيقة أو هويات الركاب.`,
  },
  "composition-and-audio-output": {
    en: `Describe the musical style and the required audio output format, such as stems or a mastered stereo file.`,
    ar: `صف الأسلوب الموسيقي وتنسيق المخرجات الصوتية المطلوب (مثل المسارات المنفصلة أو ملف ستيريو نهائي).`,
  },
  "voice-or-episode-production-scope": {
    en: `Describe the voice-over or podcast episode production scope, such as recording, editing, or mixing.`,
    ar: `صف نطاق إنتاج التعليق الصوتي أو حلقة البودكاست (مثل التسجيل، والتحرير، والمزج).`,
  },
  "product-or-property-shot-list": {
    en: `List the specific shots needed -- angles, close-ups, room-by-room -- for the product or property.`,
    ar: `اذكر اللقطات المحددة المطلوبة (مثل الزوايا، واللقطات المقربة، وتغطية كل غرفة) للمنتج أو العقار.`,
  },
  "subject-and-consent-context": {
    en: `Describe who or what will be photographed and confirm consent has been or will be obtained.`,
    ar: `صف من أو ما سيُصوَّر، وأكّد أن الموافقة تم الحصول عليها أو ستُحصَّل.`,
  },
  "retouching-and-output-scope": {
    en: `Describe the level of retouching needed, light or heavy, and the required output files.`,
    ar: `صف مستوى التنقيح المطلوب (خفيف أو مكثف) وملفات المخرجات المطلوبة.`,
  },
  "automation-boundary-and-handover": {
    en: `Describe what the automation should and shouldn't do, and how it will be handed over for you to maintain.`,
    ar: `صف ما ينبغي للأتمتة القيام به وما لا ينبغي، وكيف سيتم تسليمها لتتولى صيانتها لاحقًا.`,
  },
  "architecture-or-platform-artifacts": {
    en: `List the architecture deliverables expected, such as a system diagram, tech decision doc, or infrastructure-as-code.`,
    ar: `اذكر مخرجات البنية المتوقعة (مثل مخطط النظام، أو وثيقة القرارات التقنية، أو الكود البرمجي للبنية التحتية).`,
  },
  "store-or-content-platform-scope": {
    en: `Describe which store or content platform is involved, such as Shopify or WordPress, and what work is in scope.`,
    ar: `صف منصة المتجر أو المحتوى المعنية (مثل Shopify أو WordPress) والعمل المشمول بالنطاق.`,
  },
  "authorized-test-scope": {
    en: `Describe exactly which systems are authorized to be tested and confirm you have permission to test them.`,
    ar: `صف بدقة الأنظمة المصرح باختبارها، وأكّد أن لديك الإذن اللازم لاختبارها.`,
  },
  "application-and-platform-target": {
    en: `State the target platform or platforms for the application, such as iOS, Android, or web, and any version constraints.`,
    ar: `حدد المنصة (أو المنصات) المستهدفة للتطبيق (مثل iOS أو Android أو الويب) وأي قيود على الإصدارات.`,
  },
  "interface-api-and-integration-scope": {
    en: `Describe the interfaces, APIs, and third-party integrations the work needs to cover.`,
    ar: `صف الواجهات وواجهات البرمجة والتكاملات الخارجية التي يجب أن يغطيها العمل.`,
  },
  "learning-support-and-integrity-boundary": {
    en: `Describe the tutoring support needed and confirm it stays within academic-integrity boundaries, without ghostwriting graded work.`,
    ar: `صف الدعم التعليمي المطلوب، مع تأكيد التزامه بحدود النزاهة الأكاديمية (دون كتابة أعمال مقيَّمة نيابة عن الطالب).`,
  },
  "coaching-or-training-boundary": {
    en: `Describe the coaching or training topic and scope, clarifying it is not medical or licensed therapeutic advice.`,
    ar: `صف موضوع ونطاق الإرشاد أو التدريب، مع توضيح أنه ليس استشارة طبية أو علاجية مرخّصة.`,
  },
  "language-pair-and-current-level": {
    en: `State the source and target languages and the learner's current proficiency level.`,
    ar: `حدد اللغة المصدر واللغة الهدف ومستوى إتقان المتعلم الحالي.`,
  },
  "animation-or-effects-shot-scope": {
    en: `Describe the animation or VFX shots needed: count, style, and complexity.`,
    ar: `صف لقطات الرسوم المتحركة أو المؤثرات البصرية المطلوبة: العدد، والأسلوب، ودرجة التعقيد.`,
  },
  "editing-and-delivery-specs": {
    en: `Describe the editing style expected and the final delivery specs, such as format, resolution, or codec.`,
    ar: `صف أسلوب التحرير المتوقع ومواصفات التسليم النهائية (التنسيق، والدقة، والترميز).`,
  },
  "career-or-research-document-scope": {
    en: `Describe the document needed, such as a CV, cover letter, or research summary, and its intended use.`,
    ar: `صف المستند المطلوب (مثل السيرة الذاتية، أو خطاب التقديم، أو ملخص بحثي) والغرض المقصود منه.`,
  },
  "content-format-and-purpose": {
    en: `Describe the content format, such as a blog post or product description, and the purpose it should serve.`,
    ar: `صف تنسيق المحتوى (مثل مقالة مدونة أو وصف منتج) والغرض الذي ينبغي أن يخدمه.`,
  },
  "language-direction-and-localization-scope": {
    en: `State the language direction, from source to target, and the localization scope, such as UI strings, marketing copy, or legal text.`,
    ar: `حدد اتجاه اللغة (من المصدر إلى الهدف) ونطاق التوطين (مثل نصوص الواجهة، أو المحتوى التسويقي، أو النصوص القانونية).`,
  },
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function main() {
  const predecessorPath = join(RELEASES, `${PREDECESSOR_ID}.json`)
  if (!existsSync(predecessorPath)) {
    throw new Error(`predecessor artifact missing: ${predecessorPath}`)
  }
  const actualSha = sha256File(predecessorPath)
  if (actualSha !== PREDECESSOR_SHA) {
    throw new Error(
      `predecessor sha mismatch: expected ${PREDECESSOR_SHA}, found ${actualSha}. Refusing to build on unverified lineage.`
    )
  }

  const predecessor = JSON.parse(readFileSync(predecessorPath, "utf8"))
  const fieldKeys = Object.keys(predecessor.fieldDefinitions)
  if (fieldKeys.length !== 129) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: expected exactly 129 fieldDefinitions, found ${fieldKeys.length}`
    )
  }

  const helpKeys = Object.keys(HELP_TEXT)
  const missingHelp = fieldKeys.filter((k) => !HELP_TEXT[k])
  if (missingHelp.length > 0) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: no field-specific help text authored for: ${missingHelp.join(", ")}`
    )
  }
  const extraHelp = helpKeys.filter((k) => !fieldKeys.includes(k))
  if (extraHelp.length > 0) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: help text authored for unknown field key(s): ${extraHelp.join(", ")}`
    )
  }

  let replacedCount = 0
  const fieldDefinitionsOut = {}
  for (const key of fieldKeys) {
    const field = predecessor.fieldDefinitions[key]
    const help = HELP_TEXT[key]
    if (help.en.includes(GENERIC_EN_FRAGMENT) || help.ar.includes(GENERIC_AR_FRAGMENT)) {
      throw new Error(
        `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: authored help text for ${key} still matches the generic template`
      )
    }
    fieldDefinitionsOut[key] = {
      ...field,
      helpTextLocalized: { en: help.en, ar: help.ar },
    }
    replacedCount += 1
  }

  // Verify no generic template text remains anywhere in the output.
  const serializedCheck = JSON.stringify(fieldDefinitionsOut)
  if (serializedCheck.includes(GENERIC_EN_FRAGMENT) || serializedCheck.includes(GENERIC_AR_FRAGMENT)) {
    throw new Error(
      "VNX1_E3_SKILL_MAPPING_AMBIGUOUS: generic template fragment still present after replacement"
    )
  }

  const successor = {
    ...predecessor,
    release: {
      ...predecessor.release,
      id: SUCCESSOR_ID,
      version: SUCCESSOR_VERSION,
      generatedAt: GENERATED_AT,
      sourceReleaseId: PREDECESSOR_ID,
      briefHelpTextCurationStatus: "complete",
    },
    fieldDefinitions: fieldDefinitionsOut,
    helpTextCorrections: {
      sourceReleaseId: PREDECESSOR_ID,
      sourceSha256: PREDECESSOR_SHA,
      appliedAt: GENERATED_AT,
      fieldsReplacedCount: replacedCount,
      genericTemplateRemainingCount: 0,
    },
  }

  const outPath = join(RELEASES, `${SUCCESSOR_ID}.json`)
  mkdirSync(RELEASES, { recursive: true })
  const write = writeImmutableJson(outPath, successor, {
    releaseId: SUCCESSOR_ID,
  })

  console.log(
    JSON.stringify(
      {
        predecessor: { id: PREDECESSOR_ID, sha256: PREDECESSOR_SHA },
        successor: { id: SUCCESSOR_ID, ...write },
        fieldsReplacedCount: replacedCount,
        genericTemplateRemainingCount: 0,
      },
      null,
      2
    )
  )
}

main()
