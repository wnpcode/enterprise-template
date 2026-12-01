import type { ComponentProps, ReactNode } from "react";
import { buttonSizes, buttonVariants } from "../../generated/tokens";
import { cn } from "../../utils/cn";
import { Spinner } from "../Spinner";

// Warna dan ukuran tiap varian datang dari tokens/tokens.json (component.button).
const buttonClasses =
  "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 transition-colors duration-150 " +
  "h-(--ds-button-height) px-(--ds-button-padding-x) text-(length:--ds-button-font-size) leading-(--ds-button-line-height) rounded-(--ds-button-radius) " +
  "bg-(color:--ds-button-bg) text-(color:--ds-button-fg) hover:bg-(color:--ds-button-bg-hover) border-(length:--ds-button-border-width) border-(color:--ds-button-border) " +
  "shadow-(--ds-button-shadow) active:shadow-(--ds-button-shadow-active)";

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: (typeof buttonVariants)[number] | null;
  size?: (typeof buttonSizes)[number] | null;
  loading?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
}

const slot = (node: ReactNode) => (
  <span aria-hidden="true" className="inline-flex shrink-0">
    {node}
  </span>
);

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  leading,
  trailing,
  type = "button",
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-ds="button"
      data-variant={variant ?? undefined}
      data-size={size ?? undefined}
      className={cn(buttonClasses, className)}
      {...props}
    >
      {loading ? <Spinner size="sm" aria-hidden="true" /> : leading ? slot(leading) : null}
      {children}
      {trailing ? slot(trailing) : null}
    </button>
  );
}
