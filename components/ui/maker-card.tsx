import { Card } from '@/components/ui/card';

export function MakerCard({
  name,
  location,
  craft,
  story,
}: {
  name: string;
  location: string;
  craft: string;
  story: string;
}) {
  return (
    <Card className="bg-clay p-5 sm:p-6">
      <p className="text-caption font-medium text-ink-soft">{craft}</p>
      <p className="mt-1 text-section font-semibold">{name}</p>
      <p className="mt-1 text-caption text-ink-soft">{location}</p>
      <p className="mt-4 text-reading">{story}</p>
    </Card>
  );
}
