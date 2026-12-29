import { cn } from "@/lib/utils";

/*
 * Page patterns. Every screen is:
 *   <Page>
 *     <PageHeader title description actions />
 *     <PageSection title?>…</PageSection>
 *   </Page>
 * List pages put a DataTable in a section; detail pages stack sections
 * (summary, related records, actions); form pages put a form in one.
 */
export function Page({ className, ...props }: React.ComponentProps<"div">) {
  // Fills the space beside the sidebar at every width, aligned with the
  // header bar: never capped and centred, so wide screens don't float it.
  return <div className={cn("flex w-full flex-col gap-6 p-4 md:p-6 lg:p-8", className)} {...props} />;
}

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    // Beside the title while there is room for both; otherwise the actions go below it.
    <div className={cn("flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start", className)}>
      <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:basis-64">
        <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-[1.75rem]">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PageSection({
  title,
  description,
  actions,
  className,
  children,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-col gap-0.5">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/* Definition list for detail pages: label / value rows. */
export function DetailList({
  items,
  className,
}: {
  items: { label: string; value: React.ReactNode }[];
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(8rem,auto)_1fr]", className)}>
      {items.map((item) => (
        <div key={item.label} className="contents">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 break-words">{item.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/* Application references, payment references, request IDs. */
export function Reference({ children, className }: { children: React.ReactNode; className?: string }) {
  return <code className={cn("rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs", className)}>{children}</code>;
}
