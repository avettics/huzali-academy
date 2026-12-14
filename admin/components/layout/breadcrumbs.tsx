"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Fragment, useContext, useEffect, useState } from "react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { breadcrumbsFor, type Crumb } from "@/lib/permissions/navigation";

const TrailContext = createContext<{ trail: Crumb[]; setTrail: (trail: Crumb[]) => void } | null>(null);

export function BreadcrumbTrailProvider({ children }: { children: React.ReactNode }) {
  const [trail, setTrail] = useState<Crumb[]>([]);
  return <TrailContext.Provider value={{ trail, setTrail }}>{children}</TrailContext.Provider>;
}

/*
 * Detail pages add their own last crumbs (e.g. an application reference):
 *   useBreadcrumbTrail([{ title: "HZ-ABCD-EFGH" }])
 */
export function useBreadcrumbTrail(trail: Crumb[]) {
  const context = useContext(TrailContext);
  const serialized = JSON.stringify(trail);
  useEffect(() => {
    context?.setTrail(JSON.parse(serialized) as Crumb[]);
    return () => context?.setTrail([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized]);
}

/* Breadcrumbs derived from the navigation for the current path, plus any page trail. */
export function AppBreadcrumbs() {
  const pathname = usePathname();
  const context = useContext(TrailContext);
  const crumbs = [...breadcrumbsFor(pathname), ...(context?.trail ?? [])];
  if (!crumbs.length) return null;
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <Fragment key={`${crumb.title}-${index}`}>
              {index > 0 && <BreadcrumbSeparator className="hidden md:block" />}
              <BreadcrumbItem className={last ? undefined : "hidden md:block"}>
                {last ? (
                  <BreadcrumbPage>{crumb.title}</BreadcrumbPage>
                ) : crumb.href ? (
                  <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.title}</BreadcrumbLink>
                ) : (
                  <span>{crumb.title}</span>
                )}
              </BreadcrumbItem>
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
