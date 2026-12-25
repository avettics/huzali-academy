import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

import { formatDate, formatFee, type PublicIntake } from "@/lib/admissions";
import { cn } from "@/lib/utils";
import { panelVariants } from "@/components/layout/panel";
import { Eyebrow } from "@/components/layout/eyebrow";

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
 * An intake as the Admissions page presents it: a cream panel (the site's
 * card colour) with the intake, its place and dates and one clear "Apply
 * now" on the left, and on white, each programme with its fees on the
 * right. Stacks on small screens, programmes below the button.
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
  const headingId = `intake-${intake.slug}-title`;
  return (
    <article
      aria-labelledby={headingId}
      className={cn(
        panelVariants({ padding: "spacious" }),
        "grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12",
      )}
    >
      <div className="flex flex-col">
        <Eyebrow>{intake.edition}</Eyebrow>
        <h3
          id={headingId}
          className="mt-3 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground sm:text-3xl"
        >
          {intake.name}
        </h3>
        <ul className="mt-5 flex flex-col gap-2.5 text-base text-muted-foreground">
          <li className="flex items-start gap-2.5">
            <MapPin
              aria-hidden="true"
              className="mt-1 size-4 shrink-0 text-primary-hover"
            />
            {place}
          </li>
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
        </ul>
        <Link
          href={`/apply?intake=${encodeURIComponent(intake.slug)}`}
          className={cn(
            buttonVariants({ size: "cta" }),
            "mt-8 w-full sm:w-auto sm:self-start",
          )}
        >
          Apply now
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>

      <div className={panelVariants({ tone: "plain" })}>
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
              <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                <div>
                  <dt className="text-muted-foreground">Registration fee</dt>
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
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
