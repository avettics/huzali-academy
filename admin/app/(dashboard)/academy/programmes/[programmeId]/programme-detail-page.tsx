"use client";

import { ArchiveIcon, ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";

import { CurriculumModuleDialog, ProgrammeDialog } from "@/components/academy/programme-dialogs";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { DetailList, Page, PageHeader, PageSection } from "@/components/shared/page";
import { EmptyState } from "@/components/shared/states";
import { StaleNotice } from "@/components/shared/stale-notice";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useProgramme } from "@/lib/academy/queries";
import { RECORD_STATUS } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import { isApiError } from "@/lib/api/errors";
import type { CurriculumModule } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

export function ProgrammeDetailPage() {
  const { programmeId } = useParams<{ programmeId: string }>();
  const { api } = useAdminContext();
  const programme = useProgramme(programmeId);
  useBreadcrumbTrail(programme.data ? [{ title: programme.data.name }] : []);

  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [moduleDialog, setModuleDialog] = useState<{ open: boolean; module?: CurriculumModule }>({ open: false });
  const [removing, setRemoving] = useState<CurriculumModule | null>(null);

  const archive = useAdminMutation({
    mutationFn: () =>
      unwrap(api.POST("/v1/admin/academy/programmes/{programmeId}/archive", { params: { path: { programmeId } } })),
    invalidates: [RESOURCES.programmes],
    success: "Programme archived.",
  });
  const remove = useAdminMutation({
    mutationFn: (module: CurriculumModule) =>
      unwrap(api.DELETE("/v1/admin/academy/curriculum/{moduleId}", { params: { path: { moduleId: module.id } } })),
    invalidates: [RESOURCES.programmes],
    success: (_, module) => `“${module.title}” removed.`,
  });
  const reorder = useAdminMutation({
    mutationFn: (moduleIds: string[]) =>
      unwrap(
        api.PUT("/v1/admin/academy/programmes/{programmeId}/curriculum/order", {
          params: { path: { programmeId } },
          body: { moduleIds },
        }),
      ),
    invalidates: [RESOURCES.programmes],
  });

  if (!programme.data) return <DetailFallback query={programme} notFoundTitle="Programme not found" />;

  const data = programme.data;
  const modules = data.modules;
  const archived = data.status === "archived";
  const status = RECORD_STATUS[data.status];
  const move = (index: number, by: -1 | 1) => {
    const ids = modules.map((m) => m.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    reorder.mutate(ids);
  };

  return (
    <Page>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {data.name}
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </span>
        }
        description={data.summary ?? "No summary yet."}
        actions={
          !archived && (
            <>
              <Button variant="outline" onClick={() => setEditing(true)}>
                <PencilIcon data-icon="inline-start" />
                Edit details
              </Button>
              <Button variant="outline" onClick={() => setArchiving(true)}>
                <ArchiveIcon data-icon="inline-start" />
                Archive
              </Button>
            </>
          )
        }
      />

      <StaleNotice query={programme} />
      <Card>
        <CardContent>
          <DetailList
            items={[
              { label: "Slug", value: <span className="font-mono text-xs">{data.slug}</span> },
              { label: "Created", value: formatDateTime(data.createdAt) },
              { label: "Last changed", value: formatDateTime(data.updatedAt) },
              ...(data.archivedAt ? [{ label: "Archived", value: formatDateTime(data.archivedAt) }] : []),
            ]}
          />
        </CardContent>
      </Card>

      <PageSection
        title="Curriculum"
        description="The modules taught, in order."
        actions={
          !archived && (
            <Button size="sm" onClick={() => setModuleDialog({ open: true })}>
              <PlusIcon data-icon="inline-start" />
              Add module
            </Button>
          )
        }
      >
        {modules.length === 0 ? (
          <EmptyState title="No modules yet" description="Add the modules this programme covers, in teaching order." />
        ) : (
          <ol className="flex flex-col divide-y rounded-lg border" aria-label="Curriculum modules">
            {modules.map((module, index) => (
              <li key={module.id} className="flex items-start gap-4 p-4">
                <span className="mt-0.5 w-6 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                  {index + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{module.title}</p>
                  {module.description && (
                    <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{module.description}</p>
                  )}
                </div>
                {!archived && (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move “${module.title}” up`}
                      disabled={index === 0 || reorder.isPending}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUpIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Move “${module.title}” down`}
                      disabled={index === modules.length - 1 || reorder.isPending}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDownIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit “${module.title}”`}
                      onClick={() => setModuleDialog({ open: true, module })}
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove “${module.title}”`}
                      onClick={() => setRemoving(module)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {reorder.isError && (
          <p role="alert" className="text-sm text-destructive">
            The new order couldn’t be saved. {isApiError(reorder.error) ? reorder.error.message : "Try again."}
          </p>
        )}
      </PageSection>

      <ProgrammeDialog open={editing} onOpenChange={setEditing} programme={data} />
      <CurriculumModuleDialog
        open={moduleDialog.open}
        onOpenChange={(open) => setModuleDialog((s) => ({ ...s, open }))}
        programmeId={programmeId}
        module={moduleDialog.module}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={`Archive ${data.name}?`}
        description="It stays on record, but can't be edited or offered in new intakes. This can't be undone here. It's refused while the programme is open in a published or suspended intake."
        confirmLabel="Archive programme"
        pendingLabel="Archiving…"
        destructive
        onConfirm={() => archive.mutateAsync()}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove “${removing?.title ?? "module"}”?`}
        description="The module is removed from this programme's curriculum."
        confirmLabel="Remove module"
        pendingLabel="Removing…"
        destructive
        onConfirm={() => remove.mutateAsync(removing!)}
      />
    </Page>
  );
}
