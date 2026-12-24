import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import type { Db } from "mongodb"
import {
  checkoutPublication,
  syntheticCheckoutPolicy,
} from "../helpers/general-checkout-fixtures"
import {
  createServiceGigHeadRecord,
  FIXED_TIME,
} from "../unit/db/service-gig-test-fixtures"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import { mapServicePublicationV2ToDocument } from "@/lib/db/repositories/service-publication-document"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"

/** Only called after the existing proof harness has verified its owned loopback replica set. */
export async function seedCheckoutSources(db: Db) {
  assert.equal(db.databaseName, "jnbk_v2_test")
  const sources = [
    checkoutPublication(),
    ...([1, 2, 3] as const).map((count) =>
      checkoutPublication({
        mode: "packages",
        count,
        prefix: `p5e-c${count}`,
        serviceId: randomUUID(),
        publicationId: randomUUID(),
      })
    ),
  ]
  for (const source of sources) {
    const snapshot = source.snapshot.snapshot
    const head = createServiceGigHeadRecord({
      serviceId: source.serviceId,
      content: snapshot.content,
      createIdempotencyKeyDigest: source.serviceId
        .replaceAll("-", "")
        .repeat(2),
      draftState: "SUBMITTED",
      readinessState: "READY",
      moderationState: "APPROVED",
      visibilityState: "ACTIVE",
      readiness: {
        sourceDraftVersion: 1,
        contentHash: `sha256:${"1".repeat(64)}`,
        dependencyHash: `sha256:${"2".repeat(64)}`,
        issues: [],
        checkedAt: FIXED_TIME,
      },
      activePublicationId: source.publicationId,
      lastPublicationRevision: source.revision,
      activeCategoryKey: snapshot.content.categoryKey,
      activeSkillIds: snapshot.content.selectedSkillIds,
      activeCurrencyCode: snapshot.startingPrice.currencyCode,
      activeStartingPriceMinor: BigInt(snapshot.startingPrice.amountMinor),
      activePublishedAt: FIXED_TIME,
    })
    await db
      .collection("services")
      .replaceOne(
        { _id: source.serviceId as never },
        mapServiceGigHeadToDocument(head),
        { upsert: true }
      )
    await db
      .collection("service_publications")
      .replaceOne(
        { _id: source.publicationId as never },
        mapServicePublicationV2ToDocument(source),
        { upsert: true }
      )
  }
  for (const entry of INDEX_MANIFEST.filter((e) =>
    [
      "offers",
      "checkout_sessions",
      "unsafe_command_idempotency",
      "audit_events",
      "seller_settlement_beneficiaries",
      "notifications",
      "rate_limit_state",
    ].includes(e.collection)
  )) {
    await db
      .collection(entry.collection)
      .createIndex(entry.keys, {
        name: entry.name,
        ...(entry.unique === undefined ? {} : { unique: entry.unique }),
        ...(entry.partialFilterExpression
          ? { partialFilterExpression: entry.partialFilterExpression }
          : {}),
        ...(entry.expireAfterSeconds === undefined
          ? {}
          : { expireAfterSeconds: entry.expireAfterSeconds }),
      })
  }
  const policy = syntheticCheckoutPolicy(sources[0].snapshot)
  policy.rules[0].extras = sources.flatMap(
    (source) => syntheticCheckoutPolicy(source.snapshot).rules[0].extras
  )
  return { sources, policy }
}
