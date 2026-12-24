import { notFound } from "next/navigation"

import { WallboardDisplay } from "@/components/wallboard/wallboard-display"
import { assertWallboardPageAccess } from "@/lib/wallboard/page-access"

export default async function WallboardPage() {
  const allowed = await assertWallboardPageAccess()
  if (!allowed) {
    notFound()
  }

  return <WallboardDisplay />
}
