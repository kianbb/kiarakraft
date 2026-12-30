import { Inbox } from 'lucide-react';
import { Card } from '@/components/ui/card';

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Card className="flex flex-col items-center gap-2 p-6 text-center sm:p-8">
      <Inbox aria-hidden="true" className="size-6 text-muted-foreground" />
      <p className="text-intro font-semibold">{title}</p>
      <p className="max-w-sm text-reading text-muted-foreground">
        {description}
      </p>
    </Card>
  );
}
