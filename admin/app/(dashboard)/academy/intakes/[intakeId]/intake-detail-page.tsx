"use client";

import {
  BanIcon,
  CircleCheckIcon,
  CirclePauseIcon,
  CirclePlayIcon,
  CircleStopIcon,
  DoorClosedIcon,
  DoorOpenIcon,
  FileTextIcon,
  PencilIcon,
  PlusIcon,
  SendIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import {
  ClassDialog,
  OfferingCapacityDialog,
  OfferProgrammeDialog,
  SetFeeDialog,
} from "@/components/academy/offering-dialogs";
import { IntakeSettingsDialog } from "@/components/academy/intake-dialogs";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { useCan } from "@/components/shared/require-permission";
import { DetailList, Page, PageHeader, PageSection } from "@/components/shared/page";
import { StaleNotice } from "@/components/shared/stale-notice";
import { EmptyState } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIntake, useIntakes } from "@/lib/academy/queries";
import { CLASS_STATUS, CLASS_TRANSITIONS, FEE_STATUS, INTAKE_STATUS, OFFERING_STATUS } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { Fee, IntakeDetail, IntakeStatus, Offering, TrainingClass } from "@/lib/api/types";
import { formatCalendarDate, formatDateTime, formatMinorUnits } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

type Target = Exclude<IntakeStatus, "draft">;

/* What each status change is called on this page, and what confirming it does. */
function transitionCopy(from: IntakeStatus, to: Target) {
  switch (to) {
    case "published":
      return from === "draft"
        ? {
            label: "Publish",
            icon: SendIcon,
            confirm: "Publish intake",
            description:
              "It appears on the Academy website with its open programmes, and takes applications between its dates. Outside them it stays visible, showing when applications open or that they are closed.",
          }
        : {
            label: "Reopen",
            icon: CirclePlayIcon,
            confirm: "Reopen intake",
            description:
              "It appears on the Academy website and takes applications between its dates. Applicants who still owe the registration fee can pay again while their payment period lasts.",
          };
    case "suspended":
      return {
        label: "Suspend",
        icon: CirclePauseIcon,
        confirm: "Suspend intake",
        description:
          "It disappears from the Academy website and takes no applications until you reopen it. Existing applicants can no longer pay the registration fee. Applications and payments already received are kept.",
      };
    case "closed":
      return {
        label: "Close applications",
        icon: CircleStopIcon,
        confirm: "Close applications",
        description:
          "It takes no new applications, and existing applicants can no longer pay the registration fee. It stays on the Academy website as “Applications closed”; suspend or cancel it to remove it. Applications and payments already received are kept, and it can be reopened. An intake also closes by itself after its closing date, without stopping existing applicants from paying.",
      };
    case "cancelled":
      return {
        label: "Cancel intake",
        icon: BanIcon,
        confirm: "Cancel intake",
        description:
          "It disappears from the Academy website and can no longer be changed or reopened. Existing applicants can no longer pay the registration fee. Applications and payments already received stay on record.",
      };
  }
}

export function IntakeDetailPage() {
  const { intakeId } = useParams<{ intakeId: string }>();
  const intake = useIntake(intakeId);
  useBreadcrumbTrail(intake.data ? [{ title: intake.data.intake.name }] : []);

  if (!intake.data) return <DetailFallback query={intake} notFoundTitle="Intake not found" />;
  return <IntakeDetail detail={intake.data} query={intake} />;
}

function IntakeDetail({ detail, query }: { detail: IntakeDetail; query: ReturnType<typeof useIntake> }) {
  const { api } = useAdminContext();
  const { intake } = detail;
  const canPublish = useCan("academy.intakes.publish");
  const canReadApplications = useCan("academy.applications.read");
  const canManageFees = useCan("academy.fees.manage");
  // The list names the edition and location; reading those directly needs other permissions.
  const listed = useIntakes().data?.find((i) => i.id === intake.id);
  const cancelled = intake.status === "cancelled";
  const status = INTAKE_STATUS[intake.status];

  const [editingSettings, setEditingSettings] = useState(false);
  const [transition, setTransition] = useState<Target | null>(null);

  const transitionMutation = useAdminMutation({
    mutationFn: (to: Target) =>
      unwrap(
        api.POST("/v1/admin/academy/intakes/{intakeId}/transitions", {
          params: { path: { intakeId: intake.id } },
          body: { status: to },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: (_, to) => `Intake ${INTAKE_STATUS[to].label.toLowerCase()}.`,
  });

  const transitions = detail.allowedTransitions.filter((s): s is Target => s !== "draft");
  const publishBlocked = detail.publishProblems.length > 0;
  const copy = transition ? transitionCopy(intake.status, transition) : null;

  return (
    <Page>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {intake.name}
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </span>
        }
        description={[listed?.edition.name, listed?.location.name].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {canReadApplications && intake.status !== "draft" && (
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/academy/admissions?intake=${intake.id}`} />}
              >
                <FileTextIcon data-icon="inline-start" />
                View applications
              </Button>
            )}
            {!cancelled && (
              <Button variant="outline" onClick={() => setEditingSettings(true)}>
                <PencilIcon data-icon="inline-start" />
                Edit settings
              </Button>
            )}
            {canPublish &&
              transitions.map((to) => {
                const { label, icon: Icon } = transitionCopy(intake.status, to);
                const blocked = to === "published" && publishBlocked;
                return (
                  <Button
                    key={to}
                    variant={to === "published" ? "default" : "outline"}
                    disabled={blocked}
                    onClick={() => setTransition(to)}
                  >
                    <Icon data-icon="inline-start" />
                    {label}
                  </Button>
                );
              })}
          </>
        }
      />

      <StaleNotice query={query} />
      {canPublish && transitions.includes("published") && publishBlocked && (
        <Alert>
          <AlertTitle>
            {intake.status === "draft" ? "Before this intake can be published" : "Before this intake can be reopened"}
          </AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">
              {detail.publishProblems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent>
          <DetailList
            items={[
              {
                label: "Applications open",
                value: intake.enrollmentOpensOn ? formatCalendarDate(intake.enrollmentOpensOn) : <NotSet />,
              },
              {
                label: "Applications close",
                value: intake.enrollmentClosesOn ? formatCalendarDate(intake.enrollmentClosesOn) : <NotSet />,
              },
              {
                label: "Intake capacity",
                value: intake.capacity == null ? "No intake limit" : `${intake.capacity} students`,
              },
              { label: "Time zone", value: intake.timeZone.replace(/_/g, " ") },
              { label: "Web address", value: <span className="font-mono text-xs">{intake.slug}</span> },
              { label: "Last changed", value: formatDateTime(intake.updatedAt) },
              ...(intake.statusChangedAt
                ? [{ label: "Status changed", value: formatDateTime(intake.statusChangedAt) }]
                : []),
            ]}
          />
        </CardContent>
      </Card>

      <Offerings detail={detail} />
      {canManageFees && <Fees detail={detail} />}

      <IntakeSettingsDialog open={editingSettings} onOpenChange={setEditingSettings} intake={intake} />
      <ConfirmDialog
        open={transition !== null}
        onOpenChange={(open) => !open && setTransition(null)}
        title={copy ? `${copy.confirm}?` : ""}
        description={copy?.description ?? ""}
        confirmLabel={copy?.confirm ?? ""}
        pendingLabel="Saving…"
        destructive={transition === "cancelled"}
        onConfirm={() => transitionMutation.mutateAsync(transition!)}
      />
    </Page>
  );
}

function NotSet() {
  return <span className="text-muted-foreground">Not set</span>;
}

/* ---------- Programmes offered, with their classes ---------- */

function Offerings({ detail }: { detail: IntakeDetail }) {
  const { api } = useAdminContext();
  const { intake } = detail;
  const cancelled = intake.status === "cancelled";
  const [offering, setOffering] = useState(false);
  const [capacityFor, setCapacityFor] = useState<Offering | null>(null);
  const [removing, setRemoving] = useState<Offering | null>(null);
  const [classDialog, setClassDialog] = useState<{ offering: Offering | null; trainingClass?: TrainingClass }>({
    offering: null,
  });
  const [classChange, setClassChange] = useState<{
    trainingClass: TrainingClass;
    to: "active" | "completed" | "cancelled";
  } | null>(null);

  const setOfferingStatus = useAdminMutation({
    mutationFn: ({ offering, status }: { offering: Offering; status: "open" | "closed" }) =>
      unwrap(
        api.PATCH("/v1/admin/academy/offerings/{offeringId}", {
          params: { path: { offeringId: offering.id } },
          body: { status },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: (_, { offering, status }) =>
      `${offering.programmeName} ${status === "open" ? "opened" : "closed"} for applications.`,
    failure: "The programme couldn’t be changed. Try again.",
  });
  const remove = useAdminMutation({
    mutationFn: (offering: Offering) =>
      unwrap(api.DELETE("/v1/admin/academy/offerings/{offeringId}", { params: { path: { offeringId: offering.id } } })),
    invalidates: [RESOURCES.intakes],
    success: (_, offering) => `${offering.programmeName} removed from this intake.`,
  });
  const changeClass = useAdminMutation({
    mutationFn: ({ trainingClass, to }: { trainingClass: TrainingClass; to: "active" | "completed" | "cancelled" }) =>
      unwrap(
        api.POST("/v1/admin/academy/classes/{classId}/status", {
          params: { path: { classId: trainingClass.id } },
          body: { status: to },
        }),
      ),
    invalidates: [RESOURCES.intakes, RESOURCES.classOptions],
    success: (_, { trainingClass, to }) => `${trainingClass.name} marked ${CLASS_STATUS[to].label.toLowerCase()}.`,
  });

  return (
    <PageSection
      title="Programmes offered"
      description="Applicants choose one of these. Closing a programme stops new applications for it without affecting the rest of the intake."
      actions={
        !cancelled && (
          <Button size="sm" onClick={() => setOffering(true)}>
            <PlusIcon data-icon="inline-start" />
            Offer a programme
          </Button>
        )
      }
    >
      {detail.offerings.length === 0 ? (
        <EmptyState
          title="No programmes offered yet"
          description="Offer at least one active programme before publishing."
        />
      ) : (
        <div className="flex flex-col gap-4">
          {detail.offerings.map((o) => {
            const offeringStatus = OFFERING_STATUS[o.status];
            return (
              <Card key={o.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {o.programmeName}
                    <StatusBadge tone={offeringStatus.tone}>{offeringStatus.label}</StatusBadge>
                  </CardTitle>
                  <CardDescription>
                    {o.placesTaken} {o.placesTaken === 1 ? "place" : "places"} taken
                    {o.capacity == null ? " · no programme limit" : ` of ${o.capacity}`}
                  </CardDescription>
                  {!cancelled && (
                    <CardAction>
                      <DataTableRowActions label={`Actions for ${o.programmeName}`}>
                        <DropdownMenuItem onClick={() => setCapacityFor(o)}>
                          <UsersIcon />
                          Change capacity
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            setOfferingStatus.mutate({ offering: o, status: o.status === "open" ? "closed" : "open" })
                          }
                        >
                          {o.status === "open" ? <DoorClosedIcon /> : <DoorOpenIcon />}
                          {o.status === "open" ? "Close for applications" : "Open for applications"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setClassDialog({ offering: o })}>
                          <PlusIcon />
                          Add class
                        </DropdownMenuItem>
                        {intake.status === "draft" && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => setRemoving(o)}>
                              <Trash2Icon />
                              Remove from intake
                            </DropdownMenuItem>
                          </>
                        )}
                      </DataTableRowActions>
                    </CardAction>
                  )}
                </CardHeader>
                <CardContent>
                  {o.classes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No classes yet. Classes group enrolled students for teaching.
                    </p>
                  ) : (
                    <Table aria-label={`Classes for ${o.programmeName}`}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Class</TableHead>
                          <TableHead>Dates</TableHead>
                          <TableHead>Capacity</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>
                            <span className="sr-only">Actions</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {o.classes.map((c) => {
                          const classStatus = CLASS_STATUS[c.status];
                          const next = CLASS_TRANSITIONS[c.status];
                          const editable = c.status === "planned" || c.status === "active";
                          return (
                            <TableRow key={c.id}>
                              <TableCell>
                                <span className="font-medium">{c.name}</span>
                                {c.scheduleNotes && (
                                  <p className="text-xs whitespace-pre-line text-muted-foreground">{c.scheduleNotes}</p>
                                )}
                              </TableCell>
                              <TableCell>
                                {c.startsOn || c.endsOn ? (
                                  `${formatCalendarDate(c.startsOn)} – ${formatCalendarDate(c.endsOn)}`
                                ) : (
                                  <NotSet />
                                )}
                              </TableCell>
                              <TableCell>{c.capacity ?? "—"}</TableCell>
                              <TableCell>
                                <StatusBadge tone={classStatus.tone}>{classStatus.label}</StatusBadge>
                              </TableCell>
                              <TableCell>
                                {!cancelled && (editable || next.length > 0) && (
                                  <div className="flex justify-end">
                                    <DataTableRowActions label={`Actions for ${c.name}`}>
                                      {editable && (
                                        <DropdownMenuItem
                                          onClick={() => setClassDialog({ offering: o, trainingClass: c })}
                                        >
                                          <PencilIcon />
                                          Edit
                                        </DropdownMenuItem>
                                      )}
                                      {next.map((to) => (
                                        <DropdownMenuItem
                                          key={to}
                                          variant={to === "cancelled" ? "destructive" : "default"}
                                          onClick={() => setClassChange({ trainingClass: c, to })}
                                        >
                                          {to === "active" ? (
                                            <CirclePlayIcon />
                                          ) : to === "completed" ? (
                                            <CircleCheckIcon />
                                          ) : (
                                            <BanIcon />
                                          )}
                                          {to === "active"
                                            ? "Start class"
                                            : to === "completed"
                                              ? "Mark completed"
                                              : "Cancel class"}
                                        </DropdownMenuItem>
                                      ))}
                                    </DataTableRowActions>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <OfferProgrammeDialog open={offering} onOpenChange={setOffering} intake={detail} />
      <OfferingCapacityDialog offering={capacityFor} onOpenChange={(open) => !open && setCapacityFor(null)} />
      <ClassDialog
        open={classDialog.offering !== null}
        onOpenChange={(open) => !open && setClassDialog({ offering: null })}
        offering={classDialog.offering}
        trainingClass={classDialog.trainingClass}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.programmeName ?? "programme"}?`}
        description="It's no longer offered in this intake, and its fees for this intake stop applying. Only possible while the intake is a draft with no applications."
        confirmLabel="Remove programme"
        pendingLabel="Removing…"
        destructive
        onConfirm={() => remove.mutateAsync(removing!)}
      />
      <ConfirmDialog
        open={classChange !== null}
        onOpenChange={(open) => !open && setClassChange(null)}
        title={
          classChange
            ? `${classChange.to === "active" ? "Start" : classChange.to === "completed" ? "Complete" : "Cancel"} ${classChange.trainingClass.name}?`
            : ""
        }
        description={
          classChange?.to === "cancelled"
            ? "The class can't be used again. Move any students in it to another class first."
            : classChange?.to === "completed"
              ? "Marks teaching as finished. This can't be undone here."
              : "Marks the class as running."
        }
        confirmLabel={classChange?.to === "cancelled" ? "Cancel class" : "Confirm"}
        pendingLabel="Saving…"
        destructive={classChange?.to === "cancelled"}
        onConfirm={() => changeClass.mutateAsync(classChange!)}
      />
    </PageSection>
  );
}

/* ---------- Fees ---------- */

const KIND_LABEL = { registration: "Registration fee", tuition: "Tuition fee" } as const;

function Fees({ detail }: { detail: IntakeDetail }) {
  const { api } = useAdminContext();
  const cancelled = detail.intake.status === "cancelled";
  const [setting, setSetting] = useState<{ open: boolean; initial?: { kind: Fee["kind"]; offeringId: string | null } }>(
    { open: false },
  );
  const [withdrawing, setWithdrawing] = useState<Fee | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const withdraw = useAdminMutation({
    mutationFn: (fee: Fee) =>
      unwrap(api.POST("/v1/admin/academy/fees/{feeId}/withdraw", { params: { path: { feeId: fee.id } } })),
    invalidates: [RESOURCES.intakes],
    success: "Fee withdrawn.",
  });

  const programmeName = new Map(detail.offerings.map((o) => [o.id, o.programmeName]));
  const scopeLabel = (fee: Fee) =>
    fee.offeringId ? (programmeName.get(fee.offeringId) ?? "Removed programme") : "All programmes";
  const current = detail.fees.filter((f) => f.status === "active");
  const history = detail.fees.filter((f) => f.status !== "active");
  const shown = showHistory ? [...current, ...history] : current;

  return (
    <PageSection
      title="Fees"
      description="A fee for all programmes applies unless a programme has its own. A new amount replaces the current one; applicants already charged keep the amount they owe."
      actions={
        !cancelled && (
          <Button size="sm" onClick={() => setSetting({ open: true })}>
            <PlusIcon data-icon="inline-start" />
            Set a fee
          </Button>
        )
      }
    >
      {detail.fees.length === 0 ? (
        <EmptyState title="No fees set" description="Set the registration fee applicants pay when they apply." />
      ) : (
        <Card>
          <CardContent>
            <Table aria-label="Fees">
              <TableHeader>
                <TableRow>
                  <TableHead>Fee</TableHead>
                  <TableHead>Applies to</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Since</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((fee) => {
                  const feeStatus = FEE_STATUS[fee.status];
                  return (
                    <TableRow key={fee.id} className={fee.status === "active" ? undefined : "text-muted-foreground"}>
                      <TableCell className="font-medium">{KIND_LABEL[fee.kind]}</TableCell>
                      <TableCell>{scopeLabel(fee)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMinorUnits(fee.amountMinor, fee.currency)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={feeStatus.tone}>{feeStatus.label}</StatusBadge>
                      </TableCell>
                      <TableCell>{formatDateTime(fee.createdAt)}</TableCell>
                      <TableCell>
                        {fee.status === "active" && !cancelled && (
                          <div className="flex justify-end">
                            <DataTableRowActions
                              label={`Actions for ${KIND_LABEL[fee.kind].toLowerCase()}, ${scopeLabel(fee)}`}
                            >
                              <DropdownMenuItem
                                onClick={() =>
                                  setSetting({ open: true, initial: { kind: fee.kind, offeringId: fee.offeringId } })
                                }
                              >
                                <PencilIcon />
                                Change amount
                              </DropdownMenuItem>
                              <DropdownMenuItem variant="destructive" onClick={() => setWithdrawing(fee)}>
                                <BanIcon />
                                Withdraw
                              </DropdownMenuItem>
                            </DataTableRowActions>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {history.length > 0 && (
              <Button variant="link" size="sm" className="mt-2 px-0" onClick={() => setShowHistory((v) => !v)}>
                {showHistory ? "Hide earlier fees" : `Show earlier fees (${history.length})`}
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      <SetFeeDialog
        open={setting.open}
        onOpenChange={(open) => setSetting((s) => ({ ...s, open }))}
        intake={detail}
        initial={setting.initial}
      />
      <ConfirmDialog
        open={withdrawing !== null}
        onOpenChange={(open) => !open && setWithdrawing(null)}
        title="Withdraw this fee?"
        description={
          withdrawing?.offeringId
            ? "New applicants for this programme are charged the fee for all programmes instead, if one is set. Applicants already charged keep the amount they owe."
            : "New applicants are no longer charged it, except where a programme has its own fee. Applicants already charged keep the amount they owe."
        }
        confirmLabel="Withdraw fee"
        pendingLabel="Withdrawing…"
        destructive
        onConfirm={() => withdraw.mutateAsync(withdrawing!)}
      />
    </PageSection>
  );
}
