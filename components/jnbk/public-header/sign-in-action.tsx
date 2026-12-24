import { Button } from "@/components/ui/button"
import type { Dictionary } from "@/lib/i18n/dictionary"

export function SignInAction({
  signInHref,
  dictionary,
}: {
  signInHref: string
  dictionary: Dictionary
}) {
  return (
    <Button
      nativeButton={false}
      render={<a href={signInHref} />}
      variant="ghost"
      size="sm"
      className="min-h-11 bg-foreground px-4 text-background no-underline hover:bg-foreground/90 hover:text-background"
    >
      {dictionary.signIn}
    </Button>
  )
}
