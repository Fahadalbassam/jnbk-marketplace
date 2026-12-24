/**
 * Auth0 Post-Login Action artifact (source only — not deployed).
 * Secrets: JNBK_WEB_CLIENT_ID and JNBK_NATIVE_CLIENT_ID identify approved clients.
 */
exports.onExecutePostLogin = async (event, api) => {
  const expectedClientId = event.secrets.JNBK_WEB_CLIENT_ID
  const expectedNativeClientId = event.secrets.JNBK_NATIVE_CLIENT_ID
  const actualClientId = event.client?.client_id
  const webClient =
    typeof expectedClientId === "string" && actualClientId === expectedClientId
  const nativeClient =
    typeof expectedNativeClientId === "string" &&
    actualClientId === expectedNativeClientId

  if (!webClient && !nativeClient) {
    return
  }

  const connectionName = event.connection?.name

  if (
    typeof connectionName !== "string" ||
    connectionName.length < 1 ||
    connectionName.length > 128
  ) {
    api.access.deny(
      "invalid_connection",
      "The authenticated connection is not approved.",
    )
    return
  }

  const claim = "https://jnbk.sa/claims/connection"
  if (webClient) {
    api.idToken.setCustomClaim(claim, connectionName)
  }
  if (nativeClient) {
    api.accessToken.setCustomClaim(claim, connectionName)
  }
}
