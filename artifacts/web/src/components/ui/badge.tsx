import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "whitespace-nowrap inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--tg-red)]/30 focus:ring-offset-1",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[var(--tg-red)] text-white",
        secondary:
          "border-transparent bg-[var(--bg-hover)] text-[var(--fg-1)]",
        destructive:
          "border-transparent bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]",
        outline:
          "text-[var(--fg-1)] border-[var(--stroke-1)] bg-white",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
