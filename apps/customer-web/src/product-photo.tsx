import type { PublicProduct } from '@freshfactory/contracts';
import { cn } from '@freshfactory/ui';
import { Milk } from 'lucide-react';

export function ProductPhoto({
  image,
  className,
}: {
  image: PublicProduct['images'][number] | undefined;
  className?: string;
}) {
  if (!image) {
    return (
      <div className={cn('flex items-center justify-center rounded-lg bg-primary/8', className)}>
        <Milk aria-hidden className="size-10 text-primary/60" />
      </div>
    );
  }
  return (
    <img
      src={image.url}
      alt={image.alt}
      width={image.width}
      height={image.height}
      className={cn('rounded-lg object-cover', className)}
    />
  );
}
