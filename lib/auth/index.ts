import "server-only"

export {
  isPrincipalAllowedAccountState,
  PRINCIPAL_ALLOWED_ACCOUNT_STATES,
} from "@/lib/auth/account-state"
export type { AccountState, OnboardingState } from "@/lib/auth/account-state"
export {
  createAccountSecurityEventRequest,
} from "@/lib/auth/account-security-events"
export type {
  AccountSecurityEventRequest,
  AccountSecurityEventType,
} from "@/lib/auth/account-security-events"
export {
  AuthBoundaryError,
  createAuthError,
  sanitizeAuthErrorMessage,
} from "@/lib/auth/auth-errors"
export type { AuthErrorCode } from "@/lib/auth/auth-errors"
export {
  createAuth0Client,
  getAuth0ClientStatus,
  resetAuth0ClientCache,
  setAuth0ClientFactoryForTests,
  tryCreateAuth0Client,
} from "@/lib/auth/auth0-client"
export type { Auth0ClientFactory } from "@/lib/auth/auth0-client"
export { toAuth0ClientOptions } from "@/lib/auth/auth0-config"
export {
  extractConnectionClaim,
  normalizeTrustedAuth0Claims,
} from "@/lib/auth/auth0-claims"
export type { NormalizeClaimsOptions } from "@/lib/auth/auth0-claims"
export {
  getInitialUserProvisioningPolicy,
  INITIAL_USER_DEFAULT_LOCALE,
} from "@/lib/auth/initial-user-policy"
export {
  formatReconcileDevAccountStateReport,
  RECONCILE_DEV_ACCOUNT_STATE_APPLY_CONFIRM_EXPECTED,
  runReconcileDevAccountState,
  validateReconcileDevAccountStateEnv,
} from "@/lib/auth/reconcile-dev-auth-account-state"
export type {
  ReconcileDevAccountStateEnv,
  ReconcileDevAccountStateMode,
  ReconcileDevAccountStateReport,
} from "@/lib/auth/reconcile-dev-auth-account-state"
export {
  AUTH0_PROXY_MATCHER,
  AUTH_PROXY_CONFIG,
  createAuth0ProxyHandler,
  getAuthRouteProxyStatus,
  handleAuthProxyRequest,
  isAuth0ProfileRouteEnabled,
  isAuthProfileRequest,
  shouldMountAuth0Proxy,
} from "@/lib/auth/auth0-proxy"
export type { Auth0ProxyHandler, AuthProxyDeps } from "@/lib/auth/auth0-proxy"
export {
  isAuthCallbackRequest,
  isAuthLoginRequest,
  isAuthLogoutRequest,
  prepareLogoutRequest,
} from "@/lib/auth/logout-request"
export {
  LOGOUT_DIAGNOSTIC_CODES,
  buildLogoutDiagnosticLogLine,
  classifyLogoutError,
  logLogoutDiagnostic,
} from "@/lib/auth/logout-diagnostic"
export type { LogoutDiagnosticCode } from "@/lib/auth/logout-diagnostic"
export {
  getOptionalJnbkPrincipal,
  getOptionalTrustedAuthIdentity,
  requireJnbkPrincipal,
  requireTrustedAuthIdentity,
  setAuthSessionDepsForTests,
} from "@/lib/auth/auth-session"
export {
  createAuthSessionError,
  sanitizeAuthSessionErrorMessage,
} from "@/lib/auth/auth-session-errors"
export type { AuthSessionError, AuthSessionErrorCode } from "@/lib/auth/auth-session-errors"
export type {
  AuthSessionDeps,
  AuthSessionReader,
  JnbkPrincipalSessionDeps,
  TrustedAuthIdentity,
} from "@/lib/auth/auth-session.types"
export { sanitizeReturnPath } from "@/lib/auth/return-path"
export type {
  Auth0ClientStatus,
  AuthRouteProxyStatus,
  JnbkPrincipal,
  NormalizedAuth0Identity,
  TrustedAuth0ClaimsInput,
} from "@/lib/auth/auth-types"
export { createPrincipal } from "@/lib/auth/principal"
export {
  assertResolvablePrincipal,
  buildResolutionDeniedEvent,
  buildResolutionSucceededEvent,
  resolvePrincipal,
} from "@/lib/auth/principal-resolution"
export type {
  PrincipalResolutionDeps,
  PrincipalResolutionResult,
  ResolvePrincipalInput,
} from "@/lib/auth/principal-resolution"
export {
  assertProvisioned,
  buildProvisioningEvent,
  provisionPrincipal,
} from "@/lib/auth/provisioning"
export type {
  ProvisionPrincipalInput,
  ProvisioningDeps,
  ProvisioningPolicy,
  ProvisioningResult,
} from "@/lib/auth/provisioning"
export {
  callbackIdempotencyDigest,
  createCallbackRepositoryContext,
  orchestrateAuthCallback,
  sanitizeCallbackFailureReason,
  sessionUserToTrustedClaims,
} from "@/lib/auth/callback-orchestration"
export type {
  CallbackOrchestrationDeps,
  CallbackOrchestrationResult,
} from "@/lib/auth/callback-orchestration"
export {
  createCallbackOrchestrationDeps,
  setCallbackRuntimeFactoryForTests,
} from "@/lib/auth/callback-runtime"
export {
  CALLBACK_DIAGNOSTIC_CODES,
  buildCallbackDiagnosticLogLine,
  classifyCallbackCatchError,
  classifyOrchestrationReasonCode,
  classifyOrchestrationResult,
  isConnectionClaimMissing,
  isMongoConnectivityError,
  isMongoDuplicateKeyError,
  logCallbackDiagnostic,
} from "@/lib/auth/callback-diagnostic"
export type { CallbackDiagnosticCode } from "@/lib/auth/callback-diagnostic"
export {
  formatAuthDevPreflightReport,
  runAuthDevPreflight,
} from "@/lib/auth/auth-dev-preflight"
export type { AuthDevPreflightResult } from "@/lib/auth/auth-dev-preflight"
export {
  createAuth0BeforeSessionSavedHook,
  createAuth0OnCallbackHook,
  createCallbackFailureResponse,
} from "@/lib/auth/auth0-hooks"
export {
  isDevAuthProofEnabled,
  principalToDevAuthProofResponse,
  resolveDevAuthProof,
} from "@/lib/auth/dev-auth-proof"
export type { DevAuthProofResponse, DevAuthProofResult } from "@/lib/auth/dev-auth-proof"
export { minimizeAuth0Session } from "@/lib/auth/session-minimization"
