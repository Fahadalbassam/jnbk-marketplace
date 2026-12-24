export type P5C1A2DisposableMongoTarget = Readonly<{
  uri: string
  databaseName: string
  runId: string
}>

export function readP5C1A2DisposableMongoTarget(): P5C1A2DisposableMongoTarget | null {
  const uri = process.env.JNBK_P5C1A2_TEST_MONGODB_URI
  const databaseName = process.env.JNBK_P5C1A2_TEST_MONGODB_DB_NAME
  const runId = process.env.JNBK_P5C1A2_DISPOSABLE_RUN_ID
  if (!uri && !databaseName && !runId) return null
  if (
    !uri ||
    !databaseName ||
    !runId ||
    !/^[0-9a-f]{32}$/u.test(runId) ||
    databaseName !== `jnbk_v2_test_p5c1a2_${runId}`
  ) {
    throw new Error("P5C1A2 disposable Mongo target is invalid")
  }
  let target: URL
  try {
    target = new URL(uri)
  } catch {
    throw new Error("P5C1A2 disposable Mongo target is invalid")
  }
  const port = Number(target.port)
  const queryKeys = [...target.searchParams.keys()].sort()
  if (
    target.protocol !== "mongodb:" ||
    target.hostname !== "127.0.0.1" ||
    !Number.isSafeInteger(port) ||
    port < 1024 ||
    port > 65_535 ||
    target.username !== "" ||
    target.password !== "" ||
    target.pathname !== `/${databaseName}` ||
    target.hash !== "" ||
    queryKeys.join(",") !== "directConnection,replicaSet" ||
    target.searchParams.get("replicaSet") !== "rs0" ||
    target.searchParams.get("directConnection") !== "true"
  ) {
    throw new Error("P5C1A2 disposable Mongo target is invalid")
  }
  return Object.freeze({ uri, databaseName, runId })
}
