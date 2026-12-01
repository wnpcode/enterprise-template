import type { ComponentProps } from "react";
import { badgeVariants } from "../../generated/tokens";
import { cn } from "../../utils/cn";

// Warna tiap varian datang dari tokens/tokens.json (component.badge).
const badgeClasses =
  "inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-(--ds-badge-radius) " +
  "bg-(color:--ds-badge-bg) text-(color:--ds-badge-fg) border-(length:--ds-badge-border-width) border-(color:--ds-badge-border)";

export interface BadgeProps extends ComponentProps<"span"> {
  variant?: (typeof badgeVariants)[number] | null;
}

export function Badge({ variant = "neutral", className, ...props }: BadgeProps) {
  return <span data-ds="badge" data-variant={variant ?? undefined} className={cn(badgeClasses, className)} {...props} />;
}
