import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 design:min-h-control design:rounded-control design:text-reading design:duration-(--duration-quick) design:focus-visible:ring-0 design:disabled:bg-clay design:disabled:text-ink-soft design:disabled:opacity-100',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary/90 design:hover:bg-turquoise-hover',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90 design:hover:bg-danger-hover',
        outline:
          'border border-input bg-background hover:bg-accent hover:text-accent-foreground design:bg-card',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 design:border design:border-input design:hover:bg-clay-strong',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline design:text-turquoise-hover design:underline',
      },
      size: {
        default: 'h-10 px-4 py-2 design:h-auto',
        sm: 'h-9 rounded-md px-3 design:h-auto',
        lg: 'h-11 rounded-md px-8 design:h-auto',
        icon: 'h-10 w-10 design:size-control',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
