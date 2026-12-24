import type { Direction } from "@/lib/i18n/locales"
import { DirectionProvider } from "@/components/ui/direction"

export function AppDirectionProvider({
  direction,
  children,
}: {
  direction: Direction
  children: React.ReactNode
}) {
  return <DirectionProvider direction={direction}>{children}</DirectionProvider>
}
