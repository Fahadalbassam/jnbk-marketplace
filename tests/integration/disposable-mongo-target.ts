type DisposableMongoTarget = Readonly<{
  uri: string
  databaseName: string
}>

function configurationError(): Error {
  return new Error("Disposable Mongo integration configuration is unavailable")
}

export function readDisposableMongoTarget(): DisposableMongoTarget {
  const uri = process.env.JNBK_T2B2_TEST_MONGODB_URI
  const databaseName = process.env.JNBK_T2B2_TEST_MONGODB_DB_NAME
  const runId = process.env.JNBK_T2B2_DISPOSABLE_RUN_ID
  if (
    !uri ||
    !databaseName ||
    !runId ||
    !/^[0-9a-f]{32}$/u.test(runId) ||
    databaseName !== `jnbk_t2b2_${runId}`
  ) {
    throw configurationError()
  }

  let target: URL
  try {
    target = new URL(uri)
  } catch {
    throw configurationError()
  }
  const port = Number(target.port)
  const queryKeys = [...target.searchParams.keys()].sort()
  if (
    target.protocol !== "mongodb:" ||
    target.hostname !== "127.0.0.1" ||
    !Number.isSafeInteger(port) ||
    port < 1024 ||
    port > 65_535 ||
    target.username !== `t2b2_${runId}` ||
    !/^[A-Za-z0-9]{48}$/u.test(target.password) ||
    target.pathname !== `/${databaseName}` ||
    target.hash !== "" ||
    queryKeys.join(",") !== "authSource,directConnection,replicaSet" ||
    target.searchParams.get("authSource") !== "admin" ||
    target.searchParams.get("replicaSet") !== "rs0" ||
    target.searchParams.get("directConnection") !== "true"
  ) {
    throw configurationError()
  }

  return Object.freeze({ uri, databaseName })
}

export const DISPOSABLE_MONGO_TARGET = readDisposableMongoTarget()
