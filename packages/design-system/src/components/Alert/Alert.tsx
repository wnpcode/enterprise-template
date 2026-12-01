import type { ComponentProps, ReactNode } from "react";
import { alertVariants } from "../../generated/tokens";
import { cn } from "../../utils/cn";

// Warna tiap varian datang dari tokens/tokens.json (component.alert).
const alertClasses =
  "px-4 py-3 text-sm rounded-(--ds-alert-radius) bg-(color:--ds-alert-bg) text-(color:--ds-alert-fg) " +
  "border-(length:--ds-alert-border-width) border-(color:--ds-alert-border)";

export interface AlertProps extends Omit<ComponentProps<"div">, "title"> {
  variant?: (typeof alertVariants)[number] | null;
  title?: ReactNode;
  /** true untuk pesan yang harus segera dibacakan pembaca layar (role="alert"); default role="status". */
  live?: boolean;
}

export function Alert({ variant = "info", title, live = false, className, children, ...props }: AlertProps) {
  return (
    <div
      role={live ? "alert" : "status"}
      data-ds="alert"
      data-variant={variant ?? undefined}
      className={cn(alertClasses, className)}
      {...props}
    >
      {title && <p className="font-medium">{title}</p>}
      {children && <div className={cn(title && "mt-1")}>{children}</div>}
    </div>
  );
}
