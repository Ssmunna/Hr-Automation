import * as React from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '@/lib/cn';

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuContent = ({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Content>) => (
  <Menu.Portal>
    <Menu.Content
      align="end"
      sideOffset={6}
      className={cn(
        'z-50 min-w-48 rounded-lg border border-border bg-popover p-1 text-body shadow-dialog',
        className,
      )}
      {...props}
    />
  </Menu.Portal>
);
export const DropdownMenuItem = ({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Item>) => (
  <Menu.Item
    className={cn(
      'flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-foreground-2 outline-none data-[highlighted]:bg-muted',
      className,
    )}
    {...props}
  />
);
export const DropdownMenuLabel = ({
  className,
  ...props
}: React.ComponentProps<typeof Menu.Label>) => (
  <Menu.Label
    className={cn('px-3 py-1.5 text-caption text-muted-foreground', className)}
    {...props}
  />
);
export const DropdownMenuSeparator = () => <Menu.Separator className="my-1 h-px bg-border" />;

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverContent = ({
  className,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      align="end"
      sideOffset={6}
      className={cn(
        'z-50 w-96 rounded-lg border border-border bg-popover shadow-dialog',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
);
