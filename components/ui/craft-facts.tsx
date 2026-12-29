export function CraftFacts({
  facts,
}: {
  facts: ReadonlyArray<{ label: string; value: string }>;
}) {
  return (
    <dl className="divide-y divide-seam">
      {facts.map(({ label, value }) => (
        <div key={label} className="grid grid-cols-[2fr_3fr] gap-4 py-3">
          <dt className="text-ink-soft">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
