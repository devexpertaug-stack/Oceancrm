import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { Building2, CalendarCheck, Flame, MapPinned, Users, Waves } from "lucide-react";

// Shared metadata for auth pages (login / signup / forgot-password).
// None of these should be indexed — they'd compete with the marketing
// landing in SERPs and offer nothing to a searcher who hasn't already
// signed up. Each page still gets its own <title> via its own
// metadata.title override below the route group layout.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("AuthBrand");

  const features = [
    { icon: Flame, text: t("featureScore") },
    { icon: Users, text: t("featureTeam") },
    { icon: CalendarCheck, text: t("featureVisits") },
  ];

  return (
    <div className="min-h-screen bg-background">
      <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
        {/* Brand panel — desktop only, decorative. */}
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
          <div className="relative z-10 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-highlight text-highlight-foreground">
              <Waves className="size-5" aria-hidden />
            </span>
            <span>
              <span className="block text-lg font-semibold leading-tight text-white">Ocean CRM</span>
              <span className="block text-xs text-white/60">{t("tagline")}</span>
            </span>
          </div>

          <div className="relative z-10 max-w-lg">
            <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">{t("headline")}</h1>
            <p className="mt-4 text-base text-white/70">{t("subhead")}</p>
            <ul className="mt-8 space-y-3">
              {features.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3 text-sm text-white/85">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-white/10 text-highlight">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>

          {/* Mock product fragments (decorative, not real data) */}
          <div className="relative z-10 grid max-w-lg grid-cols-[1.25fr_1fr] gap-4" aria-hidden>
            <div className="rounded-2xl bg-white p-4 text-slate-900 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">{t("mockLead")}</span>
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                  <Flame className="size-3" />
                  {t("mockHot")}
                </span>
              </div>
              <p className="mt-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-700">{t("mockMessage")}</p>
              <p className="mt-2 text-[11px] text-slate-500">{t("mockReason")}</p>
            </div>
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl bg-highlight p-4 text-highlight-foreground shadow-xl">
                <MapPinned className="size-4" />
                <p className="mt-2 text-sm font-semibold">{t("mockVisit")}</p>
                <p className="text-xs opacity-75">{t("mockVisitWhen")}</p>
              </div>
              <div className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
                <Building2 className="size-4 text-white/70" />
                <p className="mt-2 text-sm font-semibold text-white">{t("mockListing")}</p>
              </div>
            </div>
          </div>

          <div
            className="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage: "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)",
              backgroundSize: "22px 22px",
              maskImage: "linear-gradient(to bottom, black, transparent 85%)",
            }}
            aria-hidden
          />
          <div className="pointer-events-none absolute -bottom-40 -right-24 size-[30rem] rounded-full bg-highlight/20 blur-3xl" aria-hidden />
          <div className="pointer-events-none absolute -top-40 -left-24 size-[26rem] rounded-full bg-sky-400/10 blur-3xl" aria-hidden />
        </aside>

        {/* Form column */}
        <div className="relative">{children}</div>
      </div>
    </div>
  );
}
