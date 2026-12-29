import { Page } from "@/components/shared/page";
import { LoadingState } from "@/components/shared/states";

/* A whole page while it loads. */
export function PageLoading() {
  return (
    <Page>
      <LoadingState />
    </Page>
  );
}
