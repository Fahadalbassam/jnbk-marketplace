import "server-only"

import type { Db } from "mongodb"

import type {
  CallbackOrchestrationDeps,
  CallbackOrchestrationRepositories,
} from "@/lib/auth/callback-orchestration"
import { loadConfig } from "@/lib/config"
import { getInitialUserProvisioningPolicy } from "@/lib/auth/initial-user-policy"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { connectMongo } from "@/lib/db/client"
import { runRequiredTransaction } from "@/lib/db/run-with-transaction"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"

export type CallbackRuntimeFactory = (
  config: EnabledAuth0Config
) => CallbackOrchestrationDeps

function defaultCreateRepositories(db: Db): CallbackOrchestrationRepositories {
  return {
    users: new UserRepository({ db }),
    identityLinks: new IdentityLinkRepository({ db }),
    profiles: new ProfileRepository({ db }),
    auditEvents: new AccountProfileAuditRepository({ db }),
    idempotency: new AuthCallbackIdempotencyRepository({ db }),
    webSessions: new WebSessionRepository({ db }),
  }
}

const defaultFactory: CallbackRuntimeFactory = (config) => {
  const appConfig = loadConfig()
  return {
    config,
    sessionConfig: appConfig.session,
    getDb: async () => {
      const client = await connectMongo()
      return client.db(appConfig.mongodb.dbName)
    },
    createRepositories: defaultCreateRepositories,
    provisioningPolicy: getInitialUserProvisioningPolicy(),
    runTransaction: async (context, run) => {
      const client = await connectMongo()
      return runRequiredTransaction(client, context, run)
    },
  }
}

let injectableFactory: CallbackRuntimeFactory | null = null

export function setCallbackRuntimeFactoryForTests(
  factory: CallbackRuntimeFactory | null
): void {
  injectableFactory = factory
}

export function createCallbackOrchestrationDeps(
  config: EnabledAuth0Config
): CallbackOrchestrationDeps {
  const factory = injectableFactory ?? defaultFactory
  return factory(config)
}
