"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { TextAreaField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { DetailList, Page, PageHeader } from "@/components/shared/page";
import { StaleNotice } from "@/components/shared/stale-notice";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useServerForm } from "@/hooks/use-server-form";
import { unwrap } from "@/lib/api/client";
import type { EnquiryDetail, EnquiryStatus } from "@/lib/api/types";
import { formatDateTime, formatPhone } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";
import { useEnquiry } from "@/lib/website/queries";
import { ENQUIRY_KIND, ENQUIRY_STATUS } from "@/lib/website/status";

/*
 * One enquiry: who sent it, their message, and its follow-up. Staff reply
 * outside the system (email or phone) and record what they did as a status
 * change with a note. Opening it is recorded in the audit log.
 */

/* The button for each move, as the API allows it. */
const ACTION: Record<EnquiryStatus, { label: string; title: string; description: string; done: string }> = {
  new: {
    label: "Mark as new",
    title: "Mark as new",
    description: "Puts it back in the queue.",
    done: "Marked as new.",
  },
  in_progress: {
    label: "Start follow-up",
    title: "Start follow-up",
    description: "You or a colleague are handling it.",
    done: "Follow-up started.",
  },
  closed: { label: "Close", title: "Close enquiry", description: "Nothing more to do.", done: "Enquiry closed." },
};

export function EnquiryDetailPage() {
  const { enquiryId } = useParams<{ enquiryId: string }>();
  const enquiry = useEnquiry(enquiryId);
  useBreadcrumbTrail(enquiry.data ? [{ title: enquiry.data.enquiry.fullName }] : []);

  if (!enquiry.data)
    return (
      <DetailFallback query={enquiry} notFoundTitle="Enquiry not found" notFoundDescription="The link may be wrong." />
    );
  return <EnquiryView detail={enquiry.data} query={enquiry} />;
}

function EnquiryView({ detail, query }: { detail: EnquiryDetail; query: ReturnType<typeof useEnquiry> }) {
  const { enquiry, allowedStatuses, history } = detail;
  const [moving, setMoving] = useState<EnquiryStatus | null>(null);
  const status = ENQUIRY_STATUS[enquiry.status];
  const partnership = enquiry.kind === "partnership";

  return (
    <Page>
      <PageHeader
        title={enquiry.fullName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            <span>
              {ENQUIRY_KIND[enquiry.kind]}
              {enquiry.organisation ? ` · ${enquiry.organisation}` : ""} · {formatDateTime(enquiry.submittedAt)}
            </span>
          </span>
        }
        actions={
          <>
            <Button variant="outline" nativeButton={false} render={<a href={`mailto:${enquiry.email}`} />}>
              Reply by email
            </Button>
            {allowedStatuses.map((next) => (
              <Button key={next} variant={next === "closed" ? "outline" : "default"} onClick={() => setMoving(next)}>
                {ACTION[next].label}
              </Button>
            ))}
          </>
        }
      />

      <StaleNotice query={query} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{partnership ? "Partnership request" : "Message"}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{enquiry.message}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Sender</CardTitle>
            <CardDescription>As entered on the website.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList
              className="sm:grid-cols-1 sm:gap-y-1 [&_dd]:mb-2"
              items={[
                {
                  label: "Email",
                  value: (
                    <a href={`mailto:${enquiry.email}`} className="underline-offset-4 hover:underline">
                      {enquiry.email}
                    </a>
                  ),
                },
                {
                  label: "Phone",
                  value: enquiry.phone ? (
                    <a href={`tel:${enquiry.phone}`} className="underline-offset-4 hover:underline">
                      {formatPhone(enquiry.phone)}
                    </a>
                  ) : null,
                },
                ...(partnership
                  ? [
                      { label: "Organisation", value: enquiry.organisation },
                      { label: "Type of partner", value: enquiry.organisationType },
                    ]
                  : []),
                {
                  label: "Privacy notice",
                  value: `Version ${enquiry.privacyNoticeVersion}, accepted ${formatDateTime(enquiry.consentedAt)}`,
                },
                ...(enquiry.handledBy ? [{ label: "Handled by", value: enquiry.handledBy }] : []),
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Follow-up</CardTitle>
          <CardDescription>Status changes and notes, newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
          ) : (
            <ol className="flex flex-col gap-4">
              {history.map((event) => {
                const to = typeof event.data.to === "string" ? (event.data.to as EnquiryStatus) : null;
                const note = typeof event.data.note === "string" ? event.data.note : null;
                return (
                  <li key={event.id} className="flex flex-col gap-0.5 border-l-2 border-border pl-4 text-sm">
                    <span className="font-medium">
                      {to && ENQUIRY_STATUS[to] ? `Marked ${ENQUIRY_STATUS[to].label.toLowerCase()}` : "Updated"}
                    </span>
                    <span className="text-muted-foreground">
                      {formatDateTime(event.occurredAt)} · {event.actorEmail ?? "An administrator"}
                    </span>
                    {note && <span className="text-muted-foreground">Note: {note}</span>}
                  </li>
                );
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      <StatusDialog enquiryId={enquiry.id} status={moving} onOpenChange={(open) => !open && setMoving(null)} />
    </Page>
  );
}

const schema = z.object({ note: z.string().trim().max(2000, "Keep it under 2,000 characters.") });
type Values = z.input<typeof schema>;

function StatusDialog({
  enquiryId,
  status,
  onOpenChange,
}: {
  enquiryId: string;
  status: EnquiryStatus | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { note: "" } });
  const { error, clearError, submit } = useServerForm(form, ["note"]);

  useEffect(() => {
    if (status) {
      form.reset({ note: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const move = useAdminMutation({
    mutationFn: (values: Values & { status: EnquiryStatus }) =>
      unwrap(
        api.POST("/v1/admin/enquiries/{enquiryId}/status", {
          params: { path: { enquiryId } },
          body: { status: values.status, note: values.note.trim() || null },
        }),
      ),
    invalidates: [RESOURCES.enquiries],
    success: (_result, values) => ACTION[values.status].done,
  });

  const copy = status ? ACTION[status] : null;
  return (
    <FormDialog
      open={status !== null}
      onOpenChange={onOpenChange}
      title={copy?.title ?? ""}
      description={copy?.description}
      submitLabel={copy?.label ?? ""}
      pending={move.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await move.mutateAsync({ ...values, status: status! });
        onOpenChange(false);
      })}
    >
      <TextAreaField
        control={form.control}
        name="note"
        label="Note"
        description="Optional. What you did, for example “Replied by email, call booked for Monday.” Kept in the audit log."
        rows={3}
      />
    </FormDialog>
  );
}
