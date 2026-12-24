/* eslint-disable @typescript-eslint/no-require-imports */
const { parentPort } = require("node:worker_threads")
const { pathToFileURL } = require("node:url")
const { resolve } = require("node:path")

let exporterPromise

async function getExporter() {
  if (!exporterPromise) {
    const exporterPath = pathToFileURL(
      resolve(process.cwd(), "scripts/taxonomy/export-mobile-taxonomy.mjs")
    )
    exporterPromise = import(exporterPath.href)
  }
  return exporterPromise
}

parentPort.on("message", async (message) => {
  try {
    const { buildMobileTaxonomyFixture } = await getExporter()
    parentPort.postMessage({
      id: message.id,
      ok: true,
      fixture: buildMobileTaxonomyFixture(message.workerData),
    })
  } catch (error) {
    parentPort.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
})
