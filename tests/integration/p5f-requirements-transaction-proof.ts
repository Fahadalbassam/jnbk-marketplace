import assert from "node:assert/strict"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Collection } from "mongodb"
import {
  setupRequirementsProof,
  fixtures,
  ok,
  delay,
} from "./p5f-requirements-proof-fixtures"
import type { RequirementsOperation } from "@/lib/contracts/services/managed-requirements-v2"

async function main() {
  const f = await setupRequirementsProof(await fixtures.freePort()),
    { db, app, deps, buyer, provider, attacker, key } = f
  const output = path.resolve("tmp/p5f-requirements/transaction", f.mongo.runId)
  mkdirSync(output, { recursive: true })
  const receipt = {
    runId: f.mongo.runId,
    mongo: f.mongo.uri,
    mongoRoot: f.mongo.root,
    mongoPid: f.mongo.process.pid,
    indexes: f.indexes.map((e) => e.name),
    assertions: [] as string[],
    cleanup: false,
    providerCalls: 0,
    atlasCalls: 0,
  }
  const save = () =>
    writeFileSync(
      path.join(output, "receipt.json"),
      JSON.stringify(receipt, null, 2)
    )
  const pass = (name: string) => {
    receipt.assertions.push(name)
    save()
    process.stdout.write(`PASS ${name}\n`)
  }
  let dispose: (() => void) | undefined
  const cmd = (
    op: RequirementsOperation,
    id: string,
    body: unknown,
    k = key(),
    actor = buyer,
    using = deps
  ) => app.executeRequirementsCommand(actor, op, id, body, k, using)
  const read = (id: string, actor = buyer) =>
    app.readRequirements(actor, { kind: "checkout", id }, deps)
  const fields = [
    {
      definitionKey: "overview",
      value: {
        kind: "text" as const,
        value: "Build an accessible bilingual public information page.",
      },
    },
    {
      definitionKey: "goals",
      value: {
        kind: "text" as const,
        value: "Explain the service clearly\nMake enquiry navigation easy",
      },
    },
  ]
  const submitBody = (version: number) => ({
    expectedVersion: version,
    expectedNoticeVersion: "p5f-collection-notice-v1",
    expectedDeclarationVersion: "p5f-submission-declaration-v1",
  })
  const footprint = async () =>
    Promise.all(
      [
        "client_briefs",
        "client_brief_submissions",
        "audit_events",
        "unsafe_command_idempotency",
        "checkout_sessions",
      ].map(async (c) => [
        c,
        await db.collection(c).find({}).sort({ _id: 1 }).toArray(),
      ])
    )
  const start = async (index = 0) => {
    const c = await f.createCheckout(index)
    return {
      checkout: c,
      head: ok(
        await cmd("start", c.sessionId, { expectedCheckoutVersion: c.version })
      ),
    }
  }
  const complete = async () => {
    const s = await start()
    s.head = ok(
      await cmd("save", s.head.briefId, {
        expectedVersion: s.head.version,
        answers: fields,
      })
    )
    return s
  }
  const submitted = async () => {
    const s = await complete()
    s.head = ok(await cmd("submit", s.head.briefId, submitBody(s.head.version)))
    return s
  }
  try {
    const c = await f.createCheckout(),
      before = await footprint()
    assert.equal(ok(await read(c.sessionId)).readiness, "POLICY_UNAVAILABLE")
    assert.deepEqual(
      await cmd("start", c.sessionId, { expectedCheckoutVersion: c.version }),
      { ok: false, code: "POLICY_UNAVAILABLE" }
    )
    assert.deepEqual(await footprint(), before)
    pass("production-policy-off-and-reads-never-create-requirements")
    dispose = (
      await import("@/lib/services/requirements/requirements-test-policy-seam")
    ).installRequirementsTestPolicy(f.mongo.client)
    const startKey = key(),
      race = await Promise.all(
        [startKey, startKey, key(), key()].map((k) =>
          cmd("start", c.sessionId, { expectedCheckoutVersion: c.version }, k)
        )
      )
    const head = ok(race[0])
    race.forEach((r) => assert.equal(ok(r).briefId, head.briefId))
    assert.equal(
      await db
        .collection("client_briefs")
        .countDocuments({ "binding.checkoutSessionId": c.sessionId }),
      1
    )
    assert.equal(
      ok(
        await cmd(
          "start",
          c.sessionId,
          { expectedCheckoutVersion: c.version },
          startKey
        )
      ).replayed,
      true
    )
    assert.equal(
      (
        await cmd(
          "start",
          c.sessionId,
          { expectedCheckoutVersion: c.version + 1 },
          startKey
        )
      ).ok,
      false
    )
    pass(
      "same-key-replay-changed-body-denial-and-different-key-checkout-uniqueness"
    )
    for (const actor of [provider, attacker]) {
      assert.deepEqual(await read(c.sessionId, actor), {
        ok: false,
        code: "RESOURCE_NOT_FOUND",
      })
      assert.deepEqual(
        await app.readRequirements(
          actor,
          { kind: "brief", id: head.briefId },
          deps
        ),
        { ok: false, code: "RESOURCE_NOT_FOUND" }
      )
      for (const op of ["save", "submit", "amend", "withdraw"] as const)
        assert.equal(
          (
            await cmd(
              op,
              head.briefId,
              op === "save"
                ? { expectedVersion: 1, answers: fields }
                : op === "submit"
                  ? submitBody(1)
                  : { expectedVersion: 1 },
              key(),
              actor
            )
          ).ok,
          false
        )
    }
    pass(
      "provider-service-owner-inquiry-participant-and-foreign-client-cannot-read-or-mutate"
    )
    const emptyBefore = await footprint()
    assert.equal((await cmd("submit", head.briefId, submitBody(1))).ok, false)
    assert.deepEqual(await footprint(), emptyBefore)
    for (const answers of [
      [
        {
          definitionKey: "overview",
          value: { kind: "text", value: "password: synthetic-p5f-only" },
        },
      ],
      [{ definitionKey: "foreign", value: { kind: "text", value: "safe" } }],
      [fields[0], fields[0]],
    ]) {
      assert.equal(
        (await cmd("save", head.briefId, { expectedVersion: 1, answers })).ok,
        false
      )
      assert.deepEqual(await footprint(), emptyBefore)
    }
    pass(
      "incomplete-secret-foreign-and-duplicate-answers-rejected-before-all-persistence"
    )
    const saves = await Promise.all(
      [
        fields,
        [
          {
            ...fields[0],
            value: {
              kind: "text" as const,
              value: "Different safe project description",
            },
          },
          fields[1],
        ],
      ].map((answers) =>
        cmd("save", head.briefId, { expectedVersion: 1, answers })
      )
    )
    assert.equal(saves.filter((r) => r.ok).length, 1)
    let current = ok(saves.find((r) => r.ok)!)
    const rawBefore = await db
      .collection("client_briefs")
      .findOne({ _id: current.briefId as never })
    assert(rawBefore)
    current = ok(
      await cmd("save", current.briefId, {
        expectedVersion: current.version,
        answers: rawBefore.answers,
      })
    )
    assert.deepEqual(
      await db
        .collection("client_briefs")
        .findOne({ _id: current.briefId as never }),
      rawBefore
    )
    pass("concurrent-save-CAS-and-noop-save-does-not-restart-retention")
    const submitKey = key(),
      competingSubmitKey = key(),
      submittedVersion = current.version,
      submittedRace = await Promise.all(
        [submitKey, submitKey, competingSubmitKey].map((k) =>
          cmd("submit", current.briefId, submitBody(submittedVersion), k)
        )
      )
    // Either logical key may win; invocation order is not transaction order.
    const competingWon = submittedRace[2].ok
    assert.deepEqual(
      submittedRace.map((r) => r.ok),
      competingWon ? [false, false, true] : [true, true, false]
    )
    for (const result of submittedRace)
      if (!result.ok) assert.equal(result.code, "VERSION_CONFLICT")
    current = ok(submittedRace[competingWon ? 2 : 0])
    const exactReplay = ok(
      await cmd(
        "submit",
        current.briefId,
        submitBody(submittedVersion),
        competingWon ? competingSubmitKey : submitKey
      )
    )
    assert.equal(exactReplay.replayed, true)
    assert.equal(exactReplay.submissionId, current.submissionId)
    assert.equal(
      await db
        .collection("client_brief_submissions")
        .countDocuments({ briefId: current.briefId }),
      1
    )
    assert.equal(current.revision, 1)
    const revision1 = await db
      .collection("client_brief_submissions")
      .findOne({ _id: current.submissionId as never })
    assert(revision1)
    assert.equal(ok(await read(c.sessionId)).readiness, "SUBMITTED_READY")
    current = ok(
      await cmd("amend", current.briefId, { expectedVersion: current.version })
    )
    assert.equal(ok(await read(c.sessionId)).readiness, "AMENDMENT_IN_PROGRESS")
    current = ok(
      await cmd("submit", current.briefId, submitBody(current.version))
    )
    assert.equal(current.revision, 2)
    assert.deepEqual(
      await db
        .collection("client_brief_submissions")
        .findOne({ _id: revision1._id }),
      revision1
    )
    current = ok(
      await cmd("withdraw", current.briefId, {
        expectedVersion: current.version,
      })
    )
    assert.equal(ok(await read(c.sessionId)).readiness, "SUBMISSION_WITHDRAWN")
    current = ok(
      await cmd("amend", current.briefId, { expectedVersion: current.version })
    )
    assert.equal(current.state, "DRAFT")
    pass(
      "duplicate-submit-immutable-revision-one-amend-revision-two-withdraw-and-reopen"
    )
    // Every write-stage failure aborts the actual MongoDB transaction.
    for (const op of [
      "start",
      "save",
      "submit",
      "amend",
      "withdraw",
    ] as const) {
      for (const stage of op === "submit"
        ? [
            "client_brief_submissions",
            "client_briefs",
            "unsafe_command_idempotency",
            "audit_events",
          ]
        : ["client_briefs", "unsafe_command_idempotency", "audit_events"]) {
        const s =
          op === "start"
            ? { checkout: await f.createCheckout(), head: null }
            : op === "submit"
              ? await complete()
              : op === "amend" || op === "withdraw"
                ? await submitted()
                : await start()
        const id = s.head?.briefId ?? s.checkout.sessionId,
          body =
            op === "start"
              ? { expectedCheckoutVersion: s.checkout.version }
              : op === "save"
                ? { expectedVersion: s.head!.version, answers: fields }
                : op === "submit"
                  ? submitBody(s.head!.version)
                  : { expectedVersion: s.head!.version }
        const previous = await footprint(),
          method =
            stage === "client_briefs" && op !== "start"
              ? "replaceOne"
              : "insertOne",
          original = Collection.prototype[method]
        let injected = false
        Object.defineProperty(Collection.prototype, method, {
          configurable: true,
          value: async function (this: Collection, ...args: unknown[]) {
            if (this.collectionName === stage && !injected) {
              injected = true
              throw new Error("Owned P5F injected write failure")
            }
            return Reflect.apply(original, this, args)
          },
        })
        try {
          assert.equal((await cmd(op, id, body)).ok, false)
          assert(injected)
        } finally {
          Object.defineProperty(Collection.prototype, method, {
            configurable: true,
            value: original,
          })
        }
        assert.deepEqual(await footprint(), previous)
      }
    }
    pass(
      "all-five-commands-actual-write-failure-rollback-submission-head-command-audit-checkout-fence"
    )
    const lost = await complete(),
      lostKey = key(),
      startSession = f.mongo.client.startSession.bind(f.mongo.client)
    Object.defineProperty(f.mongo.client, "startSession", {
      configurable: true,
      value: (...args: Parameters<typeof startSession>) => {
        const session = startSession(...args),
          original = session.withTransaction.bind(session)
        Object.defineProperty(session, "withTransaction", {
          configurable: true,
          value: async (...txArgs: Parameters<typeof original>) => {
            await original(...txArgs)
            throw Object.assign(new Error("Owned lost acknowledgement"), {
              hasErrorLabel: (label: string) =>
                label === "UnknownTransactionCommitResult",
            })
          },
        })
        return session
      },
    })
    try {
      assert.deepEqual(
        await cmd(
          "submit",
          lost.head.briefId,
          submitBody(lost.head.version),
          lostKey
        ),
        { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      )
    } finally {
      Object.defineProperty(f.mongo.client, "startSession", {
        configurable: true,
        value: startSession,
      })
    }
    const recovered = ok(
      await cmd(
        "submit",
        lost.head.briefId,
        submitBody(lost.head.version),
        lostKey
      )
    )
    assert(recovered.replayed)
    assert.equal(
      await db
        .collection("client_brief_submissions")
        .countDocuments({ briefId: lost.head.briefId }),
      1
    )
    pass(
      "lost-commit-acknowledgement-exact-key-recovers-one-immutable-submission"
    )
    for (const op of [
      "start",
      "save",
      "submit",
      "amend",
      "withdraw",
    ] as const) {
      const s =
        op === "start"
          ? { checkout: await f.createCheckout(), head: null }
          : op === "submit"
            ? await complete()
            : op === "amend" || op === "withdraw"
              ? await submitted()
              : await start()
      const body =
        op === "start"
          ? { expectedCheckoutVersion: s.checkout.version }
          : op === "save"
            ? { expectedVersion: s.head!.version, answers: fields }
            : op === "submit"
              ? submitBody(s.head!.version)
              : { expectedVersion: s.head!.version }
      const result = await Promise.all([
        cmd(op, s.head?.briefId ?? s.checkout.sessionId, body),
        f.checkoutApp.cancelServiceCheckout(
          buyer,
          s.checkout.sessionId,
          {
            expectedVersion: s.checkout.version,
            snapshotHash: s.checkout.snapshotHash,
          },
          key(),
          f.checkout
        ),
      ])
      assert(result[1].ok)
      assert.equal(
        ok(await read(s.checkout.sessionId)).readiness,
        "CHECKOUT_UNAVAILABLE"
      )
      assert.equal(
        (await cmd(op, s.head?.briefId ?? s.checkout.sessionId, body)).ok,
        false
      )
    }
    pass("all-five-commands-race-real-checkout-cancel-and-deny-later-mutation")
    ok(
      await f.checkoutApp.cancelServiceCheckout(
        buyer,
        lost.checkout.sessionId,
        {
          expectedVersion: lost.checkout.version,
          snapshotHash: lost.checkout.snapshotHash,
        },
        key(),
        f.checkout
      )
    )
    assert.equal(
      ok(
        await cmd(
          "submit",
          lost.head.briefId,
          submitBody(lost.head.version),
          lostKey
        )
      ).submissionId,
      recovered.submissionId
    )
    pass("exact-submit-recovery-after-cancellation-does-not-resurrect-checkout")
    const short = await f.createCheckout(0, {
      ...f.checkout,
      policy: () => ({ ...f.policy, checkoutLifetimeMs: 700 }),
    })
    await delay(750)
    const expiryBefore = await footprint()
    assert.equal(
      (
        await cmd("start", short.sessionId, {
          expectedCheckoutVersion: short.version,
        })
      ).ok,
      false
    )
    assert.deepEqual(await footprint(), expiryBefore)
    pass("database-expiry-boundary-denies-without-writes")
    for (const index of [2, 3]) {
      const c = await f.createCheckout(index),
        before = await db.collection("client_briefs").countDocuments()
      assert.equal(ok(await read(c.sessionId)).readiness, "NOT_REQUIRED")
      assert.equal(
        await db.collection("client_briefs").countDocuments(),
        before
      )
    }
    const file = await start(4)
    assert.equal(
      ok(await read(file.checkout.sessionId)).readiness,
      "ATTACHMENT_PURPOSE_UNAVAILABLE"
    )
    assert.equal(
      (await cmd("submit", file.head.briefId, submitBody(file.head.version)))
        .ok,
      false
    )
    const prohibited = await f.createCheckout(5)
    assert.equal(
      ok(await read(prohibited.sessionId)).readiness,
      "PROHIBITED_REQUIREMENT"
    )
    assert.equal(
      (
        await cmd("start", prohibited.sessionId, {
          expectedCheckoutVersion: prohibited.version,
        })
      ).ok,
      false
    )
    pass(
      "optional-and-empty-have-no-synthetic-brief-required-file-and-prohibited-source-fail-closed"
    )
    const pack = await start(1)
    assert.equal(ok(await read(pack.checkout.sessionId)).definitions.length, 4)
    const custom = await f.customCheckout(),
      originalCustom = await db
        .collection("checkout_sessions")
        .findOne({ _id: custom.sessionId as never })
    assert(originalCustom)
    const customHead = ok(
        await cmd("start", custom.sessionId, {
          expectedCheckoutVersion: originalCustom.version,
        })
      ),
      customRaw = await db
        .collection("client_briefs")
        .findOne({ _id: customHead.briefId as never })
    assert(customRaw)
    assert.equal(customRaw.binding.offerId, custom.offerId)
    assert.equal(customRaw.binding.checkoutSchemaVersion, 1)
    assert.deepEqual(
      (
        await db
          .collection("checkout_sessions")
          .findOne({ _id: custom.sessionId as never })
      )?.snapshot,
      originalCustom.snapshot
    )
    const newCustom = await f.checkout.legacy.offers.findCheckout(
      buyer,
      custom.sessionId,
      new Date()
    )
    assert(newCustom)
    assert.equal(newCustom.snapshotHash, originalCustom.snapshotHash)
    pass(
      "real-P5D-accepted-offer-and-P5E-package-frozen-hashes-remain-compatible"
    )
    const pinned = await deps.briefs.findManagedByOwner(
      buyer,
      pack.head.briefId
    )
    assert(pinned)
    const hashCanonicalJson = (
      await import("@/lib/domain/services/gigs/snapshot-hash")
    ).hashCanonicalJson
    const changedSource = {
      ...pinned.requirementsDefinitionSnapshot,
      sourceRef: {
        ...pinned.requirementsDefinitionSnapshot.sourceRef,
        id: "different-historical-release",
      },
    }
    await db.collection("client_briefs").updateOne(
      { _id: pinned._id as never },
      {
        $set: {
          requirementsDefinitionSnapshot: changedSource,
          requirementsDefinitionSnapshotHash: hashCanonicalJson(changedSource),
        },
      }
    )
    assert.equal((await read(pack.checkout.sessionId)).ok, false)
    await db
      .collection("client_briefs")
      .replaceOne({ _id: pinned._id as never }, pinned as never)
    const originalOffer = await db
      .collection("offers")
      .findOne({ _id: custom.offerId as never })
    assert(originalOffer)
    await db
      .collection("offers")
      .updateOne(
        { _id: originalOffer._id },
        { $set: { checkoutSessionId: crypto.randomUUID() } }
      )
    assert.equal((await read(custom.sessionId)).ok, false)
    await db
      .collection("offers")
      .replaceOne({ _id: originalOffer._id }, originalOffer)
    pass(
      "rehashed-foreign-publication-source-and-orphan-custom-checkout-rejected"
    )
    const held = await submitted(),
      heldRaw = await db
        .collection("client_briefs")
        .findOne({ _id: held.head.briefId as never })
    assert(heldRaw)
    await db.collection("client_briefs").updateOne(
      { _id: heldRaw._id },
      {
        $set: {
          legalHold: [
            {
              resourceId: held.head.briefId,
              purpose: "case-evidence",
              caseId: "owned-case",
              active: true,
            },
          ],
        },
      }
    )
    assert.equal((await read(held.checkout.sessionId, provider)).ok, false)
    ok(
      await cmd("amend", held.head.briefId, {
        expectedVersion: held.head.version,
      })
    )
    assert.deepEqual(
      (await db.collection("client_briefs").findOne({ _id: heldRaw._id }))
        ?.legalHold,
      [
        {
          resourceId: held.head.briefId,
          purpose: "case-evidence",
          caseId: "owned-case",
          active: true,
        },
      ]
    )
    pass("legal-hold-preserved-on-amendment-and-never-grants-provider-access")
    const { planRequirementsRetention, P5F_RETENTION_POLICY } =
      await import("@/lib/domain/services/requirements/retention")
    const retainedDraft = await deps.briefs.findManagedByOwner(
      buyer,
      held.head.briefId
    )
    assert(retainedDraft)
    const draftPlan = planRequirementsRetention({
      resourceId: retainedDraft._id,
      retentionClass: retainedDraft.retentionClass,
      lastMeaningfulMutation: retainedDraft.lastMeaningfulMutationAt,
      terminalUnpaidAt: null,
      payment: "NO_ATTEMPT",
      closureDates: [],
      allApplicableClosuresFinal: false,
      holds: retainedDraft.legalHold,
    })
    assert.equal(
      draftPlan.purgeAfter?.getTime(),
      retainedDraft.purgeAfter?.getTime()
    )
    assert.equal(draftPlan.destructionSuspended, true)
    assert.equal(
      draftPlan.backupPropagationDays,
      P5F_RETENTION_POLICY.backupPropagationDays
    )
    const terminal = await submitted()
    ok(
      await f.checkoutApp.cancelServiceCheckout(
        buyer,
        terminal.checkout.sessionId,
        {
          expectedVersion: terminal.checkout.version,
          snapshotHash: terminal.checkout.snapshotHash,
        },
        key(),
        f.checkout
      )
    )
    const terminalRecord = await f.checkout.checkouts.find(
      buyer,
      terminal.checkout.sessionId,
      new Date()
    )
    assert(
      terminalRecord &&
        terminalRecord.state === "cancelled" &&
        terminalRecord.cancelledAt
    )
    const unpaidPlan = planRequirementsRetention({
      resourceId: terminal.head.briefId,
      retentionClass: "client-requirements-submitted-unpaid-v1",
      lastMeaningfulMutation: terminalRecord.createdAt,
      terminalUnpaidAt: terminalRecord.cancelledAt,
      payment: "NO_ATTEMPT",
      closureDates: [],
      allApplicableClosuresFinal: false,
      holds: [],
    })
    assert.equal(
      unpaidPlan.purgeAfter?.getTime(),
      terminalRecord.cancelledAt.getTime() +
        P5F_RETENTION_POLICY.submittedUnpaidDays * 86400000
    )
    assert.equal(
      (await deps.briefs.findManagedByOwner(buyer, terminal.head.briefId))
        ?.purgeAfter,
      null
    )
    pass(
      "persisted-draft-hold-and-authoritative-terminal-unpaid-retention-plans-without-destruction-writes"
    )
    const {
      buildRequirementsPaymentBinding,
      futureEngagementRequirementsReference,
    } = await import("@/lib/domain/services/requirements/handoff")
    const bindingHead = await deps.briefs.findManagedByOwner(
        buyer,
        recovered.briefId
      ),
      bindingSubmission = await deps.submissions.findManagedByOwner(
        buyer,
        recovered.briefId,
        recovered.submissionId!
      )
    assert(bindingHead && bindingSubmission)
    const reference = buildRequirementsPaymentBinding({
      binding: bindingHead.binding,
      definitionHash: bindingHead.requirementsDefinitionSnapshotHash,
      definitions: bindingHead.requirementsDefinitionSnapshot,
      head: bindingHead,
      submission: bindingSubmission,
      checkoutEligible: true,
      policyAvailable: true,
      attachmentPurposeAvailable: false,
    })
    assert.throws(() =>
      futureEngagementRequirementsReference({
        payment: "NO_ATTEMPT",
        capturedCheckoutSessionId: bindingHead.binding.checkoutSessionId,
        capturedCheckoutSnapshotHash: bindingHead.binding.checkoutSnapshotHash,
        engagement: null,
        submission: bindingSubmission,
        requestingProviderUserId: provider.actorUserId,
      })
    )
    assert.equal(reference.submissionId, recovered.submissionId)
    pass("persisted-submission-exact-pure-payment-and-disclosure-boundaries")
    const auditText = JSON.stringify(
      await db
        .collection("audit_events")
        .find({ sourceSystem: "managed_service_requirements_v2" })
        .toArray()
    )
    assert(!auditText.includes(fields[0].value.value))
    assert(!auditText.includes("synthetic-p5f-only"))
    assert(!auditText.includes("answers"))
    for (const c of [
      "payments",
      "payment_intents",
      "service_engagements",
      "refunds",
      "settlements",
      "ledger_entries",
      "shipping_orders",
      "provider_liabilities",
    ])
      assert.equal(await db.collection(c).countDocuments(), 0)
    pass(
      "audit-has-references-only-zero-financial-engagement-provider-and-shipping-work"
    )
  } finally {
    dispose?.()
    receipt.cleanup = await f.cleanup()
    save()
    process.stdout.write(
      `P5F transaction receipt: ${path.join(output, "receipt.json")}\n`
    )
  }
}
try {
  await main()
  process.exit(0)
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.stack : "Proof failed"}\n`
  )
  process.exit(1)
}
