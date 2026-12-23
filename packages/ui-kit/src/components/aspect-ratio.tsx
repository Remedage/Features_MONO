import type { ComponentProps, CSSProperties } from "react"
import { cn } from "../lib/cn"

// Shared layout primitive for keeping media proportions stable in page content.
export function AspectRatio({
  ratio,
  className,
  ...props
}: ComponentProps<"div"> & { ratio: number }) {
  return (
    <div
      data-slot="aspect-ratio"
      style={{ "--ratio": ratio } as CSSProperties}
      className={cn("relative aspect-(--ratio)", className)}
      {...props}
    />
  )
}
