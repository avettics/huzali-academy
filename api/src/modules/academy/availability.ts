import { localDate } from "@/shared/dates";

export type IntakeStatus = "draft" | "published" | "suspended" | "closed" | "cancelled";

export type EnrollmentState =
  "open" | "not_yet_open" | "closed" | "full" | "suspended" | "unavailable";

export type AvailabilityInput = {
  status: IntakeStatus;
  timeZone: string;
  opensOn: string | null;
  closesOn: string | null;
  /*
   * Each applicable limit with the pending and active enrolments counted
   * against it: the intake (all programmes) and, per programme, the offering.
   * A null capacity means no limit.
   */
  limits: ReadonlyArray<{ capacity: number | null; enrolled: number }>;
  /* False when an operational restriction (a closed offering) applies. */
  offeringOpen?: boolean;
};

/*
 * Whether enrolment is open at `now`. The window uses calendar dates in the
 * intake's own time zone, both inclusive, so an intake closing on 31 January
 * in Africa/Nairobi accepts enrolments until 23:59:59 Nairobi time that day.
 */
export function enrollmentState(input: AvailabilityInput, now: Date): EnrollmentState {
  if (input.status === "draft" || input.status === "cancelled") return "unavailable";
  if (input.status === "suspended") return "suspended";
  if (input.status === "closed" || input.offeringOpen === false) return "closed";
  if (!input.opensOn || !input.closesOn) return "unavailable";

  const today = localDate(now, input.timeZone);
  if (today < input.opensOn) return "not_yet_open";
  if (today > input.closesOn) return "closed";
  if (input.limits.some((l) => l.capacity !== null && l.enrolled >= l.capacity)) return "full";
  return "open";
}
