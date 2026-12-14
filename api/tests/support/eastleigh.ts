import { createEdition } from "@/modules/academy/editions";
import { assignProgramme, createIntake } from "@/modules/academy/intakes";
import { createLocation } from "@/modules/academy/locations";
import { createProgramme } from "@/modules/academy/programmes";
import { setFee } from "@/modules/academy/fees";
import { createTrainingClass } from "@/modules/academy/classes";
import type { AdminContext } from "@/auth/admin-context";

/*
 * The Eastleigh intake, configured only through the services an admin
 * dashboard will call. These values are test data, not application logic.
 */
export async function configureEastleigh(ctx: AdminContext) {
  const location = await createLocation(ctx, {
    name: "Eastleigh",
    slug: "eastleigh",
    area: "Eastleigh",
    city: "Nairobi",
    timeZone: "Africa/Nairobi",
  });
  const edition = await createEdition(ctx, {
    name: "3rd Edition",
    slug: "3rd-edition",
    sequence: 3,
  });
  const intake = await createIntake(ctx, {
    editionId: edition.id,
    locationId: location.id,
    name: "Eastleigh Intake",
    slug: "eastleigh-intake",
    enrollmentOpensOn: "2026-12-14",
    enrollmentClosesOn: "2027-01-31",
  });
  const programme = await createProgramme(ctx, {
    name: "Beauty Training Programme",
    slug: "beauty-training-programme",
    summary: "Shared training programme, subject to final confirmation.",
  });
  const offering = await assignProgramme(ctx, intake.id, {
    programmeId: programme.id,
  });
  const registrationFee = await setFee(ctx, {
    intakeId: intake.id,
    kind: "registration",
    amount: "9,999",
  });
  const trainingClass = await createTrainingClass(ctx, offering.id, {
    name: "Eastleigh Class",
  });
  return {
    location,
    edition,
    intake,
    programme,
    offering,
    registrationFee,
    trainingClass,
  };
}
