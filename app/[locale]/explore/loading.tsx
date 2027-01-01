export default function ExploreLoading() {
  return (
    <div
      aria-hidden="true"
      className="mx-auto max-w-page px-gutter pt-8 pb-12 motion-safe:animate-pulse lg:pt-12 lg:pb-16"
    >
      <div className="mb-2 h-10 w-64 max-w-full rounded-control bg-muted lg:h-14" />
      <div className="h-5 w-36 max-w-full rounded-control bg-muted" />
      <div className="my-4 flex gap-2 overflow-hidden py-1.5 lg:my-5">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="h-control w-24 shrink-0 rounded-full bg-muted"
          />
        ))}
      </div>
      <div className="h-24 rounded-panel bg-muted" />
      <div className="mt-6 grid grid-cols-pair gap-3 lg:grid-cols-4 lg:gap-5.5">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-panel border">
            <div className="aspect-square rounded-t-panel bg-muted" />
            <div className="space-y-2 p-3">
              <div className="h-4 w-2/3 rounded bg-muted" />
              <div className="h-5 rounded bg-muted" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
