import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const candidate1Path =
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08.json"
const candidate2Path =
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json"
const registry2Path =
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json"

const candidate1 = JSON.parse(readFileSync(candidate1Path, "utf8"))
const reviewReference =
  "docs/release-reviews/2026-08-08_service-software-data-vocabulary-wave3-candidate2-review.md"

const preserved = new Set([
  "skill_android-development",
  "skill_app-store-submission",
  "skill_data-analysis",
  "skill_data-visualization",
  "skill_ios-development",
  "skill_machine-learning",
])

const decisions = {
  "skill_accessibility-a11y": ["MAP", "skill.accessibility-engineering", "skills", "capability", "ACCESSIBILITY_ENGINEERING_CAPABILITY"],
  "skill_api-integration": ["MAP", "skill.api-integration", "skills", "capability", "API_INTEGRATION_CAPABILITY"],
  "skill_app-performance": ["MAP", "skill.performance-optimization", "skills", "capability", "MOBILE_PERFORMANCE_CAPABILITY"],
  "skill_arabic-rtl": ["MAP", "skill.localization", "skills", "capability", "RTL_LOCALIZATION_CAPABILITY"],
  "skill_automation-testing": ["MERGE", "skill.test-automation", "skills", "capability", "TEST_AUTOMATION_DUPLICATE"],
  "skill_backups": ["MAP", "skill.backup-management", "skills", "capability", "BACKUP_MANAGEMENT_CAPABILITY"],
  "skill_bug-reporting": ["MAP", "deliverable.bug-report", "deliverables", "deliverable", "BUG_REPORT_DELIVERABLE"],
  "skill_cart-and-checkout": ["MAP", "skill.checkout-development", "skills", "capability", "CHECKOUT_DEVELOPMENT_CAPABILITY"],
  "skill_checkout-optimization": ["MAP", "skill.checkout-optimization", "skills", "capability", "CHECKOUT_OPTIMIZATION_CAPABILITY"],
  "skill_checkout-ui": ["MAP", "skill.checkout-ui-design", "skills", "capability", "CHECKOUT_UI_CAPABILITY"],
  "skill_ci-cd": ["MAP", "skill.devops", "skills", "capability", "DEVOPS_DELIVERY_PRACTICE"],
  "skill_classification": ["MAP", "skill.machine-learning", "skills", "capability", "ML_CLASSIFICATION_METHOD"],
  "skill_computer-vision": ["MAP", "specialization.computer-vision", "specializations", "specialization", "COMPUTER_VISION_SPECIALIZATION"],
  "skill_csp": ["MAP", "skill.security-hardening", "skills", "capability", "CONTENT_SECURITY_POLICY_HARDENING"],
  "skill_dashboard-design": ["MAP", "skill.dashboard-design", "skills", "capability", "DASHBOARD_DESIGN_CAPABILITY"],
  "skill_dashboard-storytelling": ["MAP", "skill.data-storytelling", "skills", "capability", "DASHBOARD_STORYTELLING_CAPABILITY"],
  "skill_dast": ["MAP", "skill.security-testing", "skills", "capability", "DYNAMIC_SECURITY_TESTING_METHOD"],
  "skill_data-cleaning": ["MAP", "skill.data-cleaning", "skills", "capability", "DATA_CLEANING_CAPABILITY"],
  "skill_data-labels": ["MAP", "deliverable.labeled-dataset", "deliverables", "deliverable", "LABELED_DATASET_DELIVERABLE"],
  "skill_data-modeling": ["MAP", "skill.data-modeling", "skills", "capability", "DATA_MODELING_CAPABILITY"],
  "skill_data-pipeline": ["MERGE", "skill.data-pipeline-engineering", "skills", "capability", "DATA_PIPELINE_SINGULAR_PLURAL_DUPLICATE"],
  "skill_data-pipelines": ["MERGE", "skill.data-pipeline-engineering", "skills", "capability", "DATA_PIPELINE_SINGULAR_PLURAL_DUPLICATE"],
  "skill_data-storytelling": ["MAP", "skill.data-storytelling", "skills", "capability", "DATA_STORYTELLING_CAPABILITY"],
  "skill_data-warehouse": ["MAP", "skill.data-warehousing", "skills", "capability", "DATA_WAREHOUSING_CAPABILITY"],
  "skill_ddos-protection": ["MAP", "skill.ddos-protection", "skills", "capability", "DDOS_PROTECTION_CAPABILITY"],
  "skill_deep-learning": ["MAP", "specialization.deep-learning", "specializations", "specialization", "DEEP_LEARNING_SPECIALIZATION"],
  "skill_deep-linking": ["MAP", "skill.deep-linking", "skills", "capability", "DEEP_LINKING_CAPABILITY"],
  "skill_disaster-recovery": ["MAP", "skill.disaster-recovery", "skills", "capability", "DISASTER_RECOVERY_CAPABILITY"],
  "skill_e-commerce-ux": ["MAP", "skill.ux-design", "skills", "capability", "ECOMMERCE_UX_CAPABILITY"],
  "skill_e2e-testing": ["MAP", "skill.end-to-end-testing", "skills", "capability", "END_TO_END_TESTING_CAPABILITY"],
  "skill_elt": ["MAP", "skill.elt-development", "skills", "capability", "ELT_PIPELINE_CAPABILITY"],
  "skill_etl": ["MAP", "skill.etl-development", "skills", "capability", "ETL_PIPELINE_CAPABILITY"],
  "skill_executive-dashboard": ["MAP", "deliverable.dashboard", "deliverables", "deliverable", "EXECUTIVE_DASHBOARD_DELIVERABLE"],
  "skill_feature-engineering": ["MAP", "skill.feature-engineering", "skills", "capability", "FEATURE_ENGINEERING_CAPABILITY"],
  "skill_headless-commerce": ["MAP", "specialization.ecommerce", "specializations", "specialization", "HEADLESS_COMMERCE_SPECIALIZATION"],
  "skill_iam": ["MAP", "skill.identity-access-management", "skills", "capability", "IAM_IMPLEMENTATION_CAPABILITY"],
  "skill_in-app-purchases": ["MAP", "skill.in-app-purchase-integration", "skills", "capability", "IN_APP_PURCHASE_INTEGRATION"],
  "skill_incident-response": ["MAP", "skill.incident-response", "skills", "capability", "INCIDENT_RESPONSE_CAPABILITY"],
  "skill_integration-testing": ["MAP", "skill.integration-testing", "skills", "capability", "INTEGRATION_TESTING_CAPABILITY"],
  "skill_internationalization-i18n": ["MAP", "skill.localization", "skills", "capability", "INTERNATIONALIZATION_CAPABILITY"],
  "skill_kpi-design": ["MAP", "skill.kpi-design", "skills", "capability", "KPI_DESIGN_CAPABILITY"],
  "skill_kpi-tracking": ["MAP", "skill.kpi-monitoring", "skills", "capability", "KPI_TRACKING_CAPABILITY"],
  "skill_load-testing": ["MAP", "skill.performance-testing", "skills", "capability", "LOAD_TESTING_CAPABILITY"],
  "skill_log-management": ["MAP", "skill.log-management", "skills", "capability", "LOG_MANAGEMENT_CAPABILITY"],
  "skill_manual-testing": ["MAP", "skill.manual-testing", "skills", "capability", "MANUAL_TESTING_CAPABILITY"],
  "skill_model-deployment": ["MAP", "skill.model-deployment", "skills", "capability", "MODEL_DEPLOYMENT_CAPABILITY"],
  "skill_model-evaluation": ["MAP", "skill.ai-evaluation", "skills", "capability", "MODEL_EVALUATION_CAPABILITY"],
  "skill_model-training": ["MAP", "skill.model-training", "skills", "capability", "MODEL_TRAINING_CAPABILITY"],
  "skill_monitoring": ["MAP", "skill.system-monitoring", "skills", "capability", "SYSTEM_MONITORING_CAPABILITY"],
  "skill_network-security": ["MAP", "skill.network-security", "skills", "capability", "NETWORK_SECURITY_CAPABILITY"],
  "skill_nginx-reverse-proxy": ["MAP", "skill.reverse-proxy-configuration", "skills", "capability", "NGINX_REVERSE_PROXY_CONFIGURATION"],
  "skill_nlp": ["MAP", "specialization.natural-language-processing", "specializations", "specialization", "NLP_SPECIALIZATION"],
  "skill_observability": ["MAP", "skill.observability-engineering", "skills", "capability", "OBSERVABILITY_ENGINEERING_CAPABILITY"],
  "skill_payment-integration": ["MAP", "skill.payment-integration", "skills", "capability", "PAYMENT_INTEGRATION_CAPABILITY"],
  "skill_payment-webhooks": ["MAP", "skill.webhook-integration", "skills", "capability", "PAYMENT_WEBHOOK_INTEGRATION"],
  "skill_penetration-testing": ["MAP", "skill.penetration-testing", "skills", "capability", "PENETRATION_TESTING_CAPABILITY"],
  "skill_performance-optimization": ["MERGE", "skill.performance-optimization", "skills", "capability", "PERFORMANCE_OPTIMIZATION_DUPLICATE"],
  "skill_pivot-tables": ["MAP", "skill.spreadsheet-analysis", "skills", "capability", "PIVOT_TABLE_ANALYSIS_CAPABILITY"],
  "skill_plugin-development": ["MAP", "skill.plugin-development", "skills", "capability", "PLUGIN_DEVELOPMENT_CAPABILITY"],
  "skill_plugin-setup": ["MAP", "skill.plugin-configuration", "skills", "capability", "PLUGIN_CONFIGURATION_CAPABILITY"],
  "skill_postman-testing": ["MAP", "skill.api-testing", "skills", "capability", "POSTMAN_API_TESTING_CAPABILITY"],
  "skill_product-feed": ["MAP", "deliverable.product-feed", "deliverables", "deliverable", "PRODUCT_FEED_DELIVERABLE"],
  "skill_product-page-optimization": ["MAP", "skill.product-page-optimization", "skills", "capability", "PRODUCT_PAGE_OPTIMIZATION_CAPABILITY"],
  "skill_push-notifications": ["MAP", "skill.push-notification-integration", "skills", "capability", "PUSH_NOTIFICATION_INTEGRATION"],
  "skill_qa-testing": ["MAP", "skill.qa-engineering", "skills", "capability", "QA_ENGINEERING_CAPABILITY"],
  "skill_rate-limiting": ["MAP", "skill.rate-limit-implementation", "skills", "capability", "RATE_LIMIT_IMPLEMENTATION"],
  "skill_regression": ["MAP", "skill.regression-testing", "skills", "capability", "REGRESSION_TESTING_CAPABILITY"],
  "skill_responsive-design": ["MAP", "skill.responsive-design", "skills", "capability", "RESPONSIVE_DESIGN_CAPABILITY"],
  "skill_sast": ["MAP", "skill.security-testing", "skills", "capability", "STATIC_SECURITY_TESTING_METHOD"],
  "skill_secure-code-review": ["MAP", "skill.secure-code-review", "skills", "capability", "SECURE_CODE_REVIEW_CAPABILITY"],
  "skill_security-audit": ["MAP", "skill.security-auditing", "skills", "capability", "SECURITY_AUDIT_CAPABILITY"],
  "skill_security-hardening": ["MAP", "skill.security-hardening", "skills", "capability", "SECURITY_HARDENING_CAPABILITY"],
  "skill_server-hardening": ["MAP", "skill.server-hardening", "skills", "capability", "SERVER_HARDENING_CAPABILITY"],
  "skill_shipping-integration": ["MAP", "skill.shipping-integration", "skills", "capability", "SHIPPING_INTEGRATION_CAPABILITY"],
  "skill_shopify-apps": ["MAP", "skill.plugin-development", "skills", "capability", "SHOPIFY_APP_DEVELOPMENT_CONTEXT"],
  "skill_shopify-theme": ["MAP", "skill.theme-development", "skills", "capability", "SHOPIFY_THEME_DEVELOPMENT_CONTEXT"],
  "skill_shopify-webhooks": ["MAP", "skill.webhook-integration", "skills", "capability", "SHOPIFY_WEBHOOK_INTEGRATION_CONTEXT"],
  "skill_speed-optimization": ["MERGE", "skill.performance-optimization", "skills", "capability", "PERFORMANCE_OPTIMIZATION_DUPLICATE"],
  "skill_ssg": ["MAP", "skill.static-site-generation", "skills", "capability", "STATIC_SITE_GENERATION_CAPABILITY"],
  "skill_ssr": ["MAP", "skill.server-side-rendering", "skills", "capability", "SERVER_SIDE_RENDERING_CAPABILITY"],
  "skill_statistical-analysis": ["MAP", "skill.statistical-analysis", "skills", "capability", "STATISTICAL_ANALYSIS_CAPABILITY"],
  "skill_test-automation": ["MERGE", "skill.test-automation", "skills", "capability", "TEST_AUTOMATION_DUPLICATE"],
  "skill_test-plan": ["MAP", "deliverable.test-plan", "deliverables", "deliverable", "TEST_PLAN_DELIVERABLE"],
  "skill_theme-customization": ["MAP", "skill.theme-customization", "skills", "capability", "THEME_CUSTOMIZATION_CAPABILITY"],
  "skill_theme-development": ["MAP", "skill.theme-development", "skills", "capability", "THEME_DEVELOPMENT_CAPABILITY"],
  "skill_threat-modeling": ["MAP", "skill.threat-modeling", "skills", "capability", "THREAT_MODELING_CAPABILITY"],
  "skill_unit-testing": ["MAP", "skill.unit-testing", "skills", "capability", "UNIT_TESTING_CAPABILITY"],
  "skill_vulnerability-assessment": ["MAP", "skill.vulnerability-assessment", "skills", "capability", "VULNERABILITY_ASSESSMENT_CAPABILITY"],
  "skill_vulnerability-scanning": ["MAP", "skill.vulnerability-scanning", "skills", "capability", "VULNERABILITY_SCANNING_CAPABILITY"],
  "skill_waf": ["MAP", "skill.web-application-firewall-configuration", "skills", "capability", "WAF_CONFIGURATION_CAPABILITY"],
  "skill_web-research": ["MAP", "skill.research-methods", "skills", "capability", "WEB_RESEARCH_METHOD"],
  "skill_web-security": ["MAP", "skill.web-security", "skills", "capability", "WEB_SECURITY_CAPABILITY"],
  "skill_webhook-integration": ["MAP", "skill.webhook-integration", "skills", "capability", "WEBHOOK_INTEGRATION_CAPABILITY"],
  "skill_webhook-security": ["MAP", "skill.webhook-security", "skills", "capability", "WEBHOOK_SECURITY_CAPABILITY"],
  "skill_webhook-signature": ["MAP", "skill.webhook-security", "skills", "capability", "WEBHOOK_SIGNATURE_SECURITY_METHOD"],
  "skill_woocommerce-rest-api": ["MAP", "skill.api-integration", "skills", "capability", "WOOCOMMERCE_API_INTEGRATION_CONTEXT"],
  "skill_woocommerce-setup": ["MAP", "skill.ecommerce-platform-setup", "skills", "capability", "WOOCOMMERCE_SETUP_CAPABILITY"],
  "skill_wordpress-migration": ["MAP", "skill.platform-migration", "skills", "capability", "WORDPRESS_MIGRATION_CAPABILITY"],
  "skill_zero-trust": ["MAP", "skill.zero-trust-architecture", "skills", "capability", "ZERO_TRUST_ARCHITECTURE_CAPABILITY"],
}

const deferred = {
  "skill_apns": ["APPLE_PUSH_SERVICE_IDENTITY", "APNs names Apple's push-notification service, not a provider action. The current frozen technical authority has no APNs identity; later technical-policy work must add or identify that context before an applied-capability relationship can be recorded."],
  "skill_custom-visuals": ["CUSTOM_VISUALS_SCOPE_AMBIGUITY", "Custom Visuals may mean bespoke data-visualization components or general graphic assets. The twelve-layer authority cannot select a capability or deliverable without that domain distinction; later editorial policy must define the intended output."],
  "skill_fcm": ["FIREBASE_CLOUD_MESSAGING_IDENTITY", "FCM names Firebase Cloud Messaging rather than a provider action. The frozen authority contains Firebase but not a distinct messaging identity; later technical-policy review must decide whether that platform context is required."],
  "skill_graphql": ["GRAPHQL_PROTOCOL_OR_CAPABILITY_BOUNDARY", "GraphQL can denote the query language/runtime identity or applied API design and integration. Current authority has no GraphQL technical target and the label does not select an applied service; later policy must distinguish technical context from provider capability."],
  "skill_grpc": ["GRPC_PROTOCOL_OR_CAPABILITY_BOUNDARY", "gRPC can denote the RPC framework/protocol identity or an implementation service. Current authority has no gRPC technical target and the source supplies no applied verb; later policy must establish the technical identity or approve a capability interpretation."],
  "skill_iso-27001": ["ISO_27001_STANDARD_BOUNDARY", "ISO 27001 identifies an information-security management standard, not necessarily an audit or implementation service. The mutable layers cannot truthfully represent the standard itself; later policy must decide whether compliance consulting is intended and define its target."],
  "skill_jwt": ["JWT_TOKEN_STANDARD_BOUNDARY", "JWT identifies a token format and may also imply authentication implementation. The current authority lacks a JWT technical identity and the source does not state an applied service; later technical/editorial policy must define the context-capability boundary."],
  "skill_linux": ["LINUX_ENVIRONMENT_IDENTITY", "Linux identifies an operating environment rather than a provider capability. No frozen Linux target is available for contextual reference, and W3 cannot add technical identities; later technical policy must supply the environment identity."],
  "skill_microservices": ["MICROSERVICES_ARCHITECTURE_BOUNDARY", "Microservices may describe an architecture style, a backend specialization, or a migration deliverable. The current label does not select one marketplace meaning; later editorial policy must define whether architecture design or implementation is intended."],
  "skill_nist": ["NIST_FRAMEWORK_BOUNDARY", "NIST refers to an institution and multiple security frameworks rather than one provider service. The current authority cannot identify which framework or engagement is intended; later policy must select the framework and applied capability, if any."],
  "skill_oauth": ["OAUTH_PROTOCOL_OR_INTEGRATION_BOUNDARY", "OAuth names an authorization protocol family and may also imply integration work. Current authority has no OAuth technical identity and the label lacks an applied verb; later policy must distinguish protocol context from authorization integration."],
  "skill_oauth-callback": ["OAUTH_CALLBACK_IMPLEMENTATION_SCOPE", "OAuth Callback could mean endpoint implementation, debugging, or configuration within an authorization flow. No truthful target captures that exact scope and the OAuth technical context is absent; later policy must define the intended service."],
  "skill_oauth2": ["OAUTH2_PROTOCOL_OR_INTEGRATION_BOUNDARY", "OAuth2 identifies a specific authorization protocol version and may also imply implementation. Current authority lacks that technical identity and the label does not state an applied service; later policy must define the capability/context boundary."],
  "skill_openapi": ["OPENAPI_STANDARD_BOUNDARY", "OpenAPI names an API-description standard. Frozen technical authority already owns Swagger as tool context, but OpenAPI is not an alias for that tool and this label does not explicitly mean API specification design; later policy must approve that applied interpretation or add technical context."],
  "skill_openid-connect": ["OPENID_CONNECT_PROTOCOL_BOUNDARY", "OpenID Connect identifies an authentication protocol layered on OAuth rather than a provider action. The current authority has no matching technical target; later policy must define an authentication-integration capability or establish the protocol context."],
  "skill_owasp-top-10": ["OWASP_TOP_10_STANDARD_BOUNDARY", "OWASP Top 10 is a security awareness and testing reference, not by itself a single provider service. The mutable layers must not duplicate the standard; later policy must decide whether an assessment explicitly against this standard is intended."],
  "skill_payment-gateway": ["PAYMENT_GATEWAY_ENTITY_OR_SERVICE_BOUNDARY", "Payment Gateway may identify a gateway product/category or a gateway-integration service. The source has no applied verb and current authority contains specific payment platforms; later editorial policy must select the intended marketplace meaning."],
  "skill_pci-dss": ["PCI_DSS_STANDARD_BOUNDARY", "PCI DSS identifies a payment-card security standard rather than a single capability. Current mutable authority cannot represent the standard itself; later policy must define whether readiness assessment, implementation, or audit support is intended."],
  "skill_rest-api": ["REST_API_PROTOCOL_OR_DELIVERABLE_BOUNDARY", "REST API can denote an architectural style, an API deliverable, or API implementation capability. Existing deliverable.api is broader and the label does not select one meaning; later policy must choose the intended semantic role."],
  "skill_siem": ["SIEM_TECHNOLOGY_OR_OPERATIONS_BOUNDARY", "SIEM can mean a technology category, platform implementation, or managed monitoring operation. Current authority has no generic SIEM technical identity and the label does not select an engagement; later policy must define the service boundary."],
  "skill_sms-otp": ["SMS_OTP_CHANNEL_OR_IMPLEMENTATION_BOUNDARY", "SMS OTP may mean an authentication method, message delivery configuration, or a specific provider integration. Current authority has Twilio but the label is provider-neutral; later policy must define the applied capability and technical relationship."],
  "skill_soc": ["SOC_ORGANIZATION_OR_SERVICE_BOUNDARY", "SOC can mean a security operations center, managed monitoring service, or organizational function. The current label does not identify a provider deliverable or capability; later policy must define the marketplace engagement model."],
  "skill_ssl-tls": ["TLS_PROTOCOL_OR_CONFIGURATION_BOUNDARY", "SSL/TLS identifies transport-security protocols and may also imply certificate or server configuration. Current authority has Let's Encrypt but no generic TLS identity, and the label lacks an applied verb; later policy must define the configuration service."],
  "skill_webhook": ["WEBHOOK_MECHANISM_OR_DELIVERABLE_BOUNDARY", "Webhook names an event-delivery mechanism and could also mean an endpoint deliverable. The applied Webhook Integration source is separately resolved, so this bare identity remains deferred until later policy defines a distinct output or technical context."],
  "skill_websockets": ["WEBSOCKETS_PROTOCOL_OR_IMPLEMENTATION_BOUNDARY", "WebSockets names a communications protocol and may also imply real-time implementation. Current frozen authority has Socket.IO but that library is not an alias for the protocol; later policy must define the protocol identity or applied capability."],
}

const relationships = [
  ["app-performance-mobile-context", "CAPABILITY_AND_SPECIALIZATION", ["skill.performance-optimization", "specialization.mobile"], ["skill_app-performance"]],
  ["arabic-rtl-language-context", "CAPABILITY_AND_NATURAL_LANGUAGE", ["skill.localization", "natural-language.arabic"], ["skill_arabic-rtl"]],
  ["ecommerce-ux-context", "CAPABILITY_AND_SPECIALIZATION", ["skill.ux-design", "specialization.ecommerce"], ["skill_e-commerce-ux"]],
  ["nginx-reverse-proxy-tool-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.reverse-proxy-configuration", "tool.nginx"], ["skill_nginx-reverse-proxy"]],
  ["payment-webhook-commerce-context", "CAPABILITY_AND_SPECIALIZATION", ["skill.webhook-integration", "specialization.ecommerce"], ["skill_payment-webhooks"]],
  ["postman-api-testing-tool-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.api-testing", "tool.postman"], ["skill_postman-testing"]],
  ["shopify-app-platform-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.plugin-development", "platform.shopify-admin-api"], ["skill_shopify-apps"]],
  ["shopify-theme-technical-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.theme-development", "programming-language.shopify-liquid"], ["skill_shopify-theme"]],
  ["shopify-webhook-platform-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.webhook-integration", "platform.shopify-admin-api"], ["skill_shopify-webhooks"]],
  ["woocommerce-api-platform-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.api-integration", "platform.woocommerce"], ["skill_woocommerce-rest-api"]],
  ["woocommerce-setup-platform-context", "CAPABILITY_AND_TECHNICAL_CONTEXT", ["skill.ecommerce-platform-setup", "platform.woocommerce"], ["skill_woocommerce-setup"]],
]

const relationOps = relationships.map(([relationshipId, relationshipType, memberIds, sourceDecisionIds]) => ({
  relationshipId,
  relationshipType,
  memberIds,
  sourceDecisionIds,
  reason: `Preserves the applied capability as the migration target while recording ${memberIds[1]} as explicit context.`,
}))
const relationBySource = new Map()
for (const relation of relationOps) {
  for (const sourceId of relation.sourceDecisionIds) {
    const values = relationBySource.get(sourceId) ?? []
    values.push({
      relationshipId: relation.relationshipId,
      relationshipType: relation.relationshipType,
      memberIds: relation.memberIds,
    })
    relationBySource.set(sourceId, values)
  }
}

const sourceDecisions = candidate1.sourceDecisions.map((source) => {
  if (preserved.has(source.sourceSkillId)) return source
  const deferredDecision = deferred[source.sourceSkillId]
  if (deferredDecision) {
    return {
      ...source,
      reasonCode: deferredDecision[0],
      rationale: deferredDecision[1],
      evidenceKind: "EDITORIAL_JUDGMENT",
      evidenceReference: reviewReference,
      notes: `Deferred on a source-specific boundary; ${source.sourceLabels.en} is not treated as a generic capability fallback.`,
    }
  }
  const disposition = decisions[source.sourceSkillId]
  if (!disposition) throw new Error(`Missing individual disposition: ${source.sourceSkillId}`)
  const [proposedAction, targetId, registry, semanticRole, reasonCode] = disposition
  return {
    ...source,
    decisionStatus: "RESOLVED_CANDIDATE",
    proposedAction,
    targetIds: [targetId],
    targetRegistry: registry,
    targetLayers: [{ targetId, registry, semanticRole }],
    confidence: "MEDIUM",
    reasonCode,
    rationale: `${source.sourceLabels.en} is a recognizable JNBK provider/client ${semanticRole}; candidate.2 assigns the explicit ${targetId} authority without treating a tool, platform, standard, protocol, or environment as a migration target.`,
    evidenceKind: "EDITORIAL_JUDGMENT",
    evidenceReference: reviewReference,
    editorialReviewRequired: false,
    relationshipRequirements: relationBySource.get(source.sourceSkillId) ?? [],
    notes: `Individually reviewed for W3.1 as ${semanticRole}; Arabic wording remains native-review-gated.`,
  }
})

const existingTargetIds = new Set([
  "skill.accessibility-engineering", "skill.ai-evaluation", "skill.android-development",
  "skill.data-analysis", "skill.data-visualization", "skill.devops", "skill.ios-development",
  "skill.localization", "skill.machine-learning", "skill.performance-testing", "skill.qa-engineering",
  "skill.research-methods", "skill.security-testing", "skill.ux-design",
  "specialization.ecommerce", "deliverable.app-store-submission", "deliverable.dashboard",
])
const targetContributors = new Map()
for (const decision of sourceDecisions.filter((item) => item.decisionStatus === "RESOLVED_CANDIDATE")) {
  for (const targetId of decision.targetIds) {
    const contributors = targetContributors.get(targetId) ?? []
    contributors.push(decision.sourceSkillId)
    targetContributors.set(targetId, contributors)
  }
}

const byId = new Map(sourceDecisions.map((item) => [item.sourceSkillId, item]))
const targetOperations = []
for (const [targetId, sourceDecisionIds] of [...targetContributors].sort(([a], [b]) => a.localeCompare(b))) {
  if (existingTargetIds.has(targetId)) continue
  const first = byId.get(sourceDecisionIds[0])
  const layer = first.targetLayers.find((item) => item.targetId === targetId)
  const labelOverrides = {
    "deliverable.bug-report": "Bug Report",
    "deliverable.labeled-dataset": "Labeled Dataset",
    "skill.api-testing": "API Testing",
    "skill.backup-management": "Backup Management",
    "skill.checkout-development": "Checkout Development",
    "skill.data-storytelling": "Data Storytelling",
    "skill.data-pipeline-engineering": "Data Pipeline Engineering",
    "skill.data-warehousing": "Data Warehousing",
    "skill.ecommerce-platform-setup": "E-commerce Platform Setup",
    "skill.elt-development": "ELT Pipeline Development",
    "skill.end-to-end-testing": "End-to-End Testing",
    "skill.etl-development": "ETL Pipeline Development",
    "skill.identity-access-management": "Identity and Access Management",
    "skill.in-app-purchase-integration": "In-App Purchase Integration",
    "skill.kpi-monitoring": "KPI Monitoring",
    "skill.observability-engineering": "Observability Engineering",
    "skill.performance-optimization": "Performance Optimization",
    "skill.platform-migration": "Platform Migration",
    "skill.plugin-configuration": "Plugin Configuration",
    "skill.push-notification-integration": "Push Notification Integration",
    "skill.regression-testing": "Regression Testing",
    "skill.reverse-proxy-configuration": "Reverse Proxy Configuration",
    "skill.security-hardening": "Security Hardening",
    "skill.server-side-rendering": "Server-Side Rendering",
    "skill.static-site-generation": "Static Site Generation",
    "skill.system-monitoring": "System Monitoring",
    "skill.test-automation": "Test Automation",
    "skill.theme-development": "Theme Development",
    "skill.web-application-firewall-configuration": "Web Application Firewall Configuration",
    "skill.webhook-integration": "Webhook Integration",
    "skill.webhook-security": "Webhook Security",
    "specialization.natural-language-processing": "Natural Language Processing",
  }
  const labels = {
    en: labelOverrides[targetId] ?? first.sourceLabels.en,
    ar: first.sourceLabels.ar,
  }
  const aliases = { en: [], ar: [] }
  if (targetId === "skill.data-pipeline-engineering") aliases.en = ["Data Pipeline", "Data Pipelines"]
  if (targetId === "skill.performance-optimization") aliases.en = ["Speed Optimization"]
  if (targetId === "skill.test-automation") aliases.en = ["Automation Testing"]
  if (targetId === "skill.webhook-security") aliases.en = ["Webhook Signature"]
  targetOperations.push({
    operation: "ADD",
    targetId,
    registry: layer.registry,
    labels,
    aliases,
    applicableCategoryKeys: [...new Set(sourceDecisionIds.flatMap((id) => byId.get(id).categoryApplicability))].sort(),
    nativeReviewRequired: true,
    provenance: first.provenance,
    sourceDecisionIds,
    reason: `${labels.en} is a legitimate provider-marketplace ${layer.semanticRole} absent from current mutable authority; contributors are the exact reviewed source rows.`,
  })
}

const actionKeys = ["RETAIN_AS_CAPABILITY", "MAP", "MERGE", "SPLIT", "DEPRECATE", "REVIEW_REQUIRED"]
const confidenceKeys = ["DETERMINISTIC", "HIGH", "MEDIUM", "LOW", "EDITORIAL_REVIEW_REQUIRED"]
const actionCounts = Object.fromEntries(actionKeys.map((key) => [key, sourceDecisions.filter((item) => item.proposedAction === key).length]))
const confidenceCounts = Object.fromEntries(confidenceKeys.map((key) => [key, sourceDecisions.filter((item) => item.confidence === key).length]))
const unresolvedEditorialQueue = sourceDecisions
  .filter((item) => item.decisionStatus === "DEFERRED_EDITORIAL")
  .map(({ sourceSkillId, reasonCode, rationale }) => ({ sourceSkillId, reasonCode, rationale, nativeReviewRequired: true }))
const summary = {
  sourceSkillCount: sourceDecisions.length,
  resolvedCandidateCount: sourceDecisions.filter((item) => item.decisionStatus === "RESOLVED_CANDIDATE").length,
  deferredEditorialCount: unresolvedEditorialQueue.length,
  actionCounts,
  confidenceCounts,
  targetAddCount: targetOperations.length,
  targetAmendCount: 0,
  targetDeprecateCount: 0,
  relationshipOperationCount: relationOps.length,
  arabicNativeReviewCount: sourceDecisions.filter((item) => item.nativeReviewRequired).length,
  editorialQueueCount: unresolvedEditorialQueue.length,
  publishReadyCount: 0,
}

const candidate2 = {
  ...candidate1,
  release: {
    ...candidate1.release,
    id: "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2",
    version: "0.1.0-candidate.2",
  },
  decisionRegistryId: "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2",
  predecessorCandidateId: candidate1.release.id,
  sourceDecisions,
  targetOperations,
  relationshipOperations: relationOps,
  unresolvedEditorialQueue,
  summary,
}
const registry2 = {
  schema: "b2a3-wave3-software-data-explicit-decision-registry/v1",
  id: candidate2.decisionRegistryId,
  candidateId: candidate2.release.id,
  generatedAt: candidate2.release.generatedAt,
  timezone: candidate2.release.timezone,
  ownerApproved: false,
  runtimeActive: false,
  publishReady: false,
  authority: candidate2.authority,
  scope: candidate2.scope,
  decisions: sourceDecisions,
  summary,
}

writeImmutableJson(candidate2Path, candidate2, {
  releaseId: candidate2.release.id,
})
writeImmutableJson(registry2Path, registry2, {
  releaseId: registry2.id,
})
