export function Skeleton({ className = 'h-4 w-full' }) {
  return (
    <div aria-hidden="true" className={`animate-pulse rounded-xl bg-surface-subtle ${className}`} />
  );
}

export { Skeleton as LoadingSkeleton };
