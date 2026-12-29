"use client";

import { useCan } from "@/components/shared/require-permission";
import { useIntakes } from "@/lib/academy/queries";

/*
 * The name of the intake a list is filtered by. The listed records carry it;
 * only when there are none is the intake looked up, and only by someone who
 * may read intakes (the API refuses the request otherwise).
 */
export function useIntakeName(intakeId: string | undefined, fromRecord: { name: string } | undefined) {
  const canReadIntakes = useCan("academy.intakes.manage");
  const intakes = useIntakes({ enabled: Boolean(intakeId) && !fromRecord && canReadIntakes });
  if (!intakeId) return undefined;
  return fromRecord?.name ?? intakes.data?.find((intake) => intake.id === intakeId)?.name;
}
