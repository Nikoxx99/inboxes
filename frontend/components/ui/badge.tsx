import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap bg-plate-2 px-2 py-0.5 text-xs font-medium",
  {
    variants: {
      variant: {
        default:
          "text-success before:h-1.5 before:w-1.5 before:bg-current before:content-['']",
        secondary:
          "text-foreground",
        warning:
          "text-warning before:h-1.5 before:w-1.5 before:bg-current before:content-['']",
        destructive:
          "text-destructive before:h-1.5 before:w-1.5 before:bg-current before:content-['']",
        outline: "text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
