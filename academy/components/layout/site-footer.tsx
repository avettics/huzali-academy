import { cacheLife } from "next/cache";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { socialIcons } from "@/components/brand/social-icons";
import { Container } from "@/components/layout/container";
import {
  footerNavigation,
  socialNavigation,
} from "@/components/layout/navigation";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Separator } from "@/components/ui/separator";
import { onlineFeaturesEnabled } from "@/lib/api/client";
import { contactEmail, contactPhone } from "@/lib/contact";

/*
 * Footer links are quiet editorial text links: muted text that turns to the
 * foreground colour on hover or keyboard focus, never a background surface
 * (the accent surface + shared control radius belong to header/controls).
 * Keyboard focus also gets the global plum focus ring.
 */
const footerLinkClassName =
  "text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:text-foreground";

/* Small, decorative "external" arrow that follows a label. */
function ExternalArrow() {
  return <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />;
}

const contactMethods = [contactPhone, contactEmail];

const socialItemClassName =
  "flex size-11 items-center justify-center text-muted-foreground";

/*
 * Social platforms as icons under the brand line, 20px glyphs in 44px
 * boxes (pulled left so the first glyph aligns with the text above). A
 * platform without a confirmed URL is a plain, named icon: not a link and
 * not focusable.
 */
function SocialIcons() {
  return (
    <ul aria-label="Social media" className="mt-1 -ml-3 flex">
      {socialNavigation.map(({ label, href }) => {
        const Icon = socialIcons[label];

        return (
          <li key={label}>
            {href ? (
              <Link
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={`${socialItemClassName} transition-colors duration-200 hover:text-foreground`}
              >
                <Icon className="size-5" />
                <span className="sr-only">{label} (opens in a new tab)</span>
              </Link>
            ) : (
              <span className={socialItemClassName}>
                <Icon className="size-5" />
                <span className="sr-only">{label}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/* Refreshed daily, so the pages stay prerendered and still turn with the year. */
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

export function Footer() {
  return (
    <footer className="border-t border-border/60 bg-muted/30">
      <Container className="py-5 sm:py-6">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-[1.8fr_repeat(3,1fr)] lg:gap-8">
          <div className="sm:col-span-2 lg:col-span-1">
            {/* A quiet typographic signature; the logo lives in the header. */}
            <Link
              href="/"
              className="inline-block rounded-sm font-heading text-xl leading-none font-semibold tracking-[-0.01em] whitespace-nowrap text-foreground"
            >
              Huzali Academy
            </Link>

            <SocialIcons />
          </div>

          {footerNavigation.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h2 className="text-sm font-semibold text-foreground">
                {group.title}
              </h2>

              <ul className="mt-2.5 space-y-1.5">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`text-[13px] font-medium ${footerLinkClassName}`}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div>
            <h2 className="text-sm font-semibold text-foreground">Contact</h2>

            <ul className="mt-2.5 space-y-1.5">
              {contactMethods.map(({ display, href }) => (
                <li key={href}>
                  <a
                    href={href}
                    className={`text-[13px] font-medium break-words ${footerLinkClassName}`}
                  >
                    {display}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-5 border-t border-border/60 pt-3">
          <div className="flex flex-col items-center gap-1.5 text-center text-[12px] text-muted-foreground sm:flex-row sm:justify-between sm:text-left">
            <p>
              © <CurrentYear /> Huzali Academy. All rights reserved.
              {onlineFeaturesEnabled ? (
                <>
                  {" "}
                  <Link
                    href="/privacy-notice"
                    className={`font-medium ${footerLinkClassName}`}
                  >
                    Privacy notice
                  </Link>
                </>
              ) : null}
            </p>

            <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-4">
              <p>
                Built by{" "}
                <Link
                  href="https://avettics.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 font-medium ${footerLinkClassName}`}
                >
                  <span>Avettics Limited</span>
                  <span className="sr-only">(opens in a new tab)</span>
                  <ExternalArrow />
                </Link>
              </p>
              {/* The theme control follows the credit, set apart by a divider. */}
              <Separator
                orientation="vertical"
                className="hidden sm:block data-vertical:h-4 data-vertical:self-center"
              />
              <ThemeSwitcher />
            </div>
          </div>
        </div>
      </Container>
    </footer>
  );
}
