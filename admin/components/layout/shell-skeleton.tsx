import { Skeleton } from "@/components/ui/skeleton";

/* Neutral placeholder while the server verifies access. Shows no navigation or data. */
export function ShellSkeleton() {
  return (
    <div role="status" aria-label="Checking access" className="flex min-h-svh">
      <div className="hidden w-64 shrink-0 flex-col gap-3 border-r bg-sidebar p-3 md:flex">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="mt-4 h-6 w-full" />
        <Skeleton className="h-6 w-5/6" />
        <Skeleton className="h-6 w-4/6" />
      </div>
      <div className="flex flex-1 flex-col">
        <div className="flex h-14 items-center gap-2 border-b px-4">
          <Skeleton className="size-7" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex flex-col gap-4 p-4 md:p-8">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-32 w-full max-w-3xl" />
        </div>
      </div>
      <span className="sr-only">Checking access…</span>
    </div>
  );
}
