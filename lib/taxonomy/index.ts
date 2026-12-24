export * from "@/lib/taxonomy/access"
export * from "@/lib/taxonomy/tree"
export * from "@/lib/taxonomy/types"

// Domain resolvers, raw data, release history, and validation are intentionally
// direct imports so ordinary taxonomy utility consumers do not evaluate them.
