import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CircleSlash,
  MapPin,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import {
  availabilityMessage,
  availabilityOf,
  formatDate,
  formatFee,
  type PublicIntake,
} from "@/lib/admissions";
import { cn } from "@/lib/utils";
import { panelVariants } from "@/components/layout/panel";
import { Eyebrow } from "@/components/layout/eyebrow";
import makeupSessionPhoto from "@/public/academy/huzali-beauty-world-team-makeup-session.jpeg";

/*
 * An intake taking applications, as the API reports it: edition, name,
 * place and closing date. Shared by Admissions and Apply so both always
 * describe an intake the same way.
 */
export function IntakeSummary({
  intake,
  as: Heading = "h2",
}: {
  intake: PublicIntake;
  as?: "h2" | "h3";
}) {
  const place = [intake.location.name, intake.location.city].filter(
    (v, i, all) => all.indexOf(v) === i,
  );
  return (
    <>
      <Eyebrow>{intake.edition}</Eyebrow>
      <Heading
        className={cn(
          "mt-3 font-heading font-semibold tracking-tight text-foreground",
          Heading === "h2" ? "text-2xl sm:text-3xl" : "text-xl lg:text-2xl",
        )}
      >
        {intake.name}
      </Heading>
      <p className="mt-2 text-muted-foreground">
        {place.join(", ")} · Applications close{" "}
        {formatDate(intake.applications.closesOn)}
      </p>
    </>
  );
}

/*
 * A whole intake as a link to its application form, on the shared card
 * surface (FeatureCard): token border, hover lift, global focus ring.
 */
export function IntakeCard({
  intake,
  headingLevel = "h2",
}: {
  intake: PublicIntake;
  headingLevel?: "h2" | "h3";
}) {
  return (
    <Link
      href={`/apply?intake=${encodeURIComponent(intake.slug)}`}
      className="group block rounded-xl bg-card p-6 text-card-foreground ring-1 ring-border transition-shadow duration-200 hover:shadow-md hover:ring-primary/25"
    >
      <IntakeSummary intake={intake} as={headingLevel} />
      <ul className="mt-4 flex flex-col gap-2">
        {intake.programmes.map((programme) => (
          <li
            key={programme.slug}
            className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
          >
            <span className="font-medium">{programme.name}</span>
            <span className="text-sm text-muted-foreground">
              Registration fee {formatFee(programme.registrationFee)}
              {programme.tuitionFee
                ? ` · Tuition ${formatFee(programme.tuitionFee)}`
                : null}
            </span>
          </li>
        ))}
      </ul>
      <span className="mt-5 inline-flex items-center gap-1.5 font-semibold text-primary">
        Apply
        <ArrowRight
          aria-hidden="true"
          className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 motion-safe:group-focus-visible:translate-x-0.5"
        />
      </span>
    </Link>
  );
}

/*
 * Where an intake that can't be applied for stands: a clear notice, not a
 * control. The brand tint for an opening date to look forward to, neutral
 * once applications are full or closed.
 */
function AvailabilityNotice({ intake }: { intake: PublicIntake }) {
  const message = availabilityMessage(intake);
  if (!message) return null;
  const upcoming = availabilityOf(intake) === "upcoming";
  const Icon = upcoming ? CalendarClock : CircleSlash;
  return (
    <p
      className={cn(
        "mt-6 flex items-center gap-3 rounded-lg border px-4 py-3.5 text-lg leading-snug font-semibold sm:px-5 sm:text-xl",
        upcoming
          ? "border-primary/20 bg-secondary text-secondary-foreground"
          : "border-border bg-muted text-foreground",
      )}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0 sm:size-6" />
      {message}
    </p>
  );
}

/*
 * An intake as the Admissions page presents it, whatever its availability:
 * a cream card with a makeup session photograph (the site's own, the same for
 * every intake) filling its left half, or its top below `xl`, then
 * the intake, its place and dates, and its programmes on white. Only an open
 * intake has "Apply now"; the others have the notice above. Fees are left
 * out once nobody can apply.
 */
export function IntakePanel({ intake }: { intake: PublicIntake }) {
  const place = [
    intake.location.name,
    intake.location.area,
    intake.location.city,
  ]
    .filter(Boolean)
    .filter((v, i, all) => all.indexOf(v) === i)
    .join(", ");
  const availability = availabilityOf(intake);
  const mayApply = availability === "open" || availability === "upcoming";
  const headingId = `intake-${intake.slug}-title`;
  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        panelVariants({ padding: "none" }),
        "grid overflow-hidden xl:grid-cols-2",
      )}
    >
      {/* The whole photograph, edge to edge and never cropped: the card is
          at least as tall, and where it is taller the photograph's own plain
          backdrop colour carries on above. */}
      <div className="flex flex-col justify-end bg-[#634239]">
        <div className="relative aspect-3/2">
          <Image
            src={makeupSessionPhoto}
            alt="Two Huzali trainers in Huzali Beauty World T-shirts apply eye makeup to a seated model in the studio."
            fill
            sizes="(min-width: 1440px) 680px, (min-width: 1280px) 50vw, 100vw"
            className="object-cover"
          />
        </div>
      </div>

      <div className="flex flex-col p-6 sm:p-8 lg:p-10">
        <Eyebrow>{intake.edition}</Eyebrow>
        <h3
          id={headingId}
          className="mt-3 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-3xl"
        >
          {intake.name}
        </h3>
        <ul className="mt-4 flex flex-col gap-x-8 gap-y-2.5 text-base text-muted-foreground sm:flex-row sm:flex-wrap">
          <li className="flex items-start gap-2.5">
            <MapPin
              aria-hidden="true"
              className="mt-1 size-4 shrink-0 text-primary-hover"
            />
            {place}
          </li>
          {mayApply ? (
            <li className="flex items-start gap-2.5">
              <CalendarDays
                aria-hidden="true"
                className="mt-1 size-4 shrink-0 text-primary-hover"
              />
              <span>
                Applications close{" "}
                <span className="font-semibold text-foreground">
                  {formatDate(intake.applications.closesOn)}
                </span>
              </span>
            </li>
          ) : null}
        </ul>

        <AvailabilityNotice intake={intake} />

        {intake.programmes.length > 0 ? (
          <div className={cn(panelVariants({ tone: "plain" }), "mt-6")}>
            <Eyebrow>
              {intake.programmes.length === 1 ? "Programme" : "Programmes"}
            </Eyebrow>
            <ul className="mt-2 divide-y divide-border">
              {intake.programmes.map((programme) => (
                <li
                  key={programme.slug}
                  className="flex flex-col gap-3 py-4 first:pt-3 last:pb-0"
                >
                  <div>
                    <p className="font-heading text-xl font-semibold tracking-tight text-foreground">
                      {programme.name}
                    </p>
                    {programme.summary ? (
                      <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground">
                        {programme.summary}
                      </p>
                    ) : null}
                  </div>
                  {mayApply ? (
                    <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                      <div>
                        <dt className="text-muted-foreground">
                          Registration fee
                        </dt>
                        <dd className="font-semibold text-foreground">
                          {formatFee(programme.registrationFee)}
                        </dd>
                      </div>
                      {programme.tuitionFee ? (
                        <div>
                          <dt className="text-muted-foreground">Tuition</dt>
                          <dd className="font-semibold text-foreground">
                            {formatFee(programme.tuitionFee)}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {availability === "open" ? (
          <Link
            href={`/apply?intake=${encodeURIComponent(intake.slug)}`}
            className={cn(
              buttonVariants({ size: "cta" }),
              "mt-6 w-full sm:w-auto sm:self-start",
            )}
          >
            Apply now
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </article>
  );
}

/* An IntakePanel still loading: the same card, photograph and text shapes. */
export function IntakePanelSkeleton() {
  return (
    <div
      className={cn(
        panelVariants({ padding: "none" }),
        "grid overflow-hidden xl:grid-cols-2",
      )}
    >
      <Skeleton className="aspect-3/2 rounded-none xl:h-full" />
      <div className="flex flex-col p-6 sm:p-8 lg:p-10">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-8 w-3/4" />
        <Skeleton className="mt-5 h-4 w-2/3" />
        <Skeleton className="mt-6 h-14" />
        <div className={cn(panelVariants({ tone: "plain" }), "mt-6")}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-5 h-6 w-1/2" />
          <Skeleton className="mt-3 h-4 w-full" />
          <Skeleton className="mt-5 h-4 w-32" />
        </div>
      </div>
    </div>
  );
}
