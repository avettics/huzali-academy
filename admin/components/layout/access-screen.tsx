import { Brand } from "./brand";

/* Full-page frame for states shown instead of the shell: not configured, access denied, unavailable. */
export function AccessScreen({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col bg-muted/40">
      <header className="flex h-14 items-center px-4 md:px-6">
        <Brand />
      </header>
      <main id="main" className="flex flex-1 items-center justify-center p-4 pb-16">
        <div className="w-full max-w-md rounded-xl border bg-background shadow-xs">{children}</div>
      </main>
    </div>
  );
}
