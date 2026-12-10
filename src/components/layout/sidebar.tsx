"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { LogOut, Settings, User, Waves, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { bottomNavItems, isNavActive, navSections, type NavItem } from "./nav-items";

interface SidebarProps {
  /** Mobile drawer state, controlled by the Header's hamburger button. */
  open?: boolean;
  onClose?: () => void;
  /** Conversations with unread inbound messages (computed once in the shell). */
  totalUnread?: number;
  /** Unread notifications (computed once in the shell). */
  unreadNotifications?: number;
}

/**
 * Primary navigation. A fixed navy rail on lg+, and the same content
 * in a slide-in drawer below that.
 */
export function Sidebar({
  open = false,
  onClose,
  totalUnread = 0,
  unreadNotifications = 0,
}: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();

  // Close the drawer when the route changes.
  useEffect(() => {
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-slate-950/40 backdrop-blur-[2px] transition-opacity lg:hidden",
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-sidebar-foreground",
          "transition-transform duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)] will-change-transform",
          open ? "translate-x-0 shadow-float" : "-translate-x-full",
          "lg:static lg:z-auto lg:translate-x-0 lg:shadow-none",
        )}
        aria-label={t("primaryNav")}
      >
        <SidebarBrand onClose={onClose} />

        <nav className="flex-1 overflow-y-auto px-3 pb-3">
          {navSections.map((section, i) => (
            <div key={section.labelKey ?? `s${i}`} className={cn(i > 0 && "mt-5")}>
              {section.labelKey ? (
                <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.08em] text-sidebar-foreground/45 uppercase">
                  {t(section.labelKey)}
                </p>
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {section.items.map((item) => (
                  <NavRow
                    key={item.href}
                    item={item}
                    active={isNavActive(pathname, item.href)}
                    badge={
                      item.href === "/inbox"
                        ? totalUnread
                        : item.href === "/notifications"
                          ? unreadNotifications
                          : 0
                    }
                    label={t(item.labelKey)}
                    betaLabel={t("beta")}
                  />
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-sidebar-border px-3 py-3">
          <ul className="mb-2 flex flex-col gap-0.5">
            {bottomNavItems.map((item) => (
              <NavRow
                key={item.href}
                item={item}
                active={isNavActive(pathname, item.href)}
                badge={0}
                label={t(item.labelKey)}
                betaLabel={t("beta")}
              />
            ))}
          </ul>
          <UserCard onNavigate={onClose} />
        </div>
      </aside>
    </>
  );
}

function SidebarBrand({ onClose }: { onClose?: () => void }) {
  const t = useTranslations("Sidebar");
  const { account, profileLoading } = useAuth();
  return (
    <div className="flex h-16 shrink-0 items-center gap-3 px-5">
      <Link href="/dashboard" className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-highlight text-highlight-foreground shadow-soft">
          <Waves className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] leading-tight font-semibold tracking-tight text-white">
            {t("title")}
          </span>
          <span className="block truncate text-xs text-sidebar-foreground/55">
            {!profileLoading && account?.name ? account.name : t("tagline")}
          </span>
        </span>
      </Link>
      <button
        type="button"
        onClick={onClose}
        aria-label={t("closeMenu")}
        className="flex size-9 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-white lg:hidden"
      >
        <X className="size-5" />
      </button>
    </div>
  );
}

function NavRow({
  item,
  active,
  badge,
  label,
  betaLabel,
}: {
  item: NavItem;
  active: boolean;
  badge: number;
  label: string;
  betaLabel: string;
}) {
  return (
    <li>
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex h-9 items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium transition-colors",
          active
            ? "bg-sidebar-accent text-white"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
        )}
      >
        {active ? (
          <span className="absolute inset-y-2 -left-3 w-[3px] rounded-r-full bg-highlight" aria-hidden />
        ) : null}
        <item.icon
          className={cn(
            "size-[18px] shrink-0",
            active ? "text-highlight" : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground",
          )}
        />
        <span className="flex-1 truncate">{label}</span>
        {item.beta ? (
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-sidebar-foreground/70 uppercase">
            {betaLabel}
          </span>
        ) : null}
        {badge > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-highlight px-1.5 text-[10px] font-bold text-highlight-foreground">
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function UserCard({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("Sidebar");
  const { profile, accountRole, signOut } = useAuth();
  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";
  const roleKey =
    accountRole === "owner"
      ? "roleOwner"
      : accountRole === "admin"
        ? "roleAdmin"
        : accountRole === "agent"
          ? "roleAgent"
          : accountRole === "viewer"
            ? "roleViewer"
            : null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-sidebar-accent focus:outline-none data-popup-open:bg-sidebar-accent">
        <Avatar className="size-8 shrink-0">
          {profile?.avatar_url ? (
            <AvatarImage src={profile.avatar_url} alt={profile.full_name ?? t("defaultAvatar")} />
          ) : null}
          <AvatarFallback className="bg-highlight text-xs font-semibold text-highlight-foreground">
            {initial}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-white">
            {profile?.full_name || t("defaultUser")}
          </p>
          <p className="truncate text-[11px] text-sidebar-foreground/55">
            {roleKey ? t(roleKey) : (profile?.email ?? "")}
          </p>
        </div>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="top"
        sideOffset={6}
        className="min-w-56 bg-popover text-popover-foreground"
      >
        <DropdownMenuItem
          render={
            <Link
              href="/settings?tab=profile"
              onClick={onNavigate}
              className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
            />
          }
        >
          <User className="size-4" />
          {t("menuProfile")}
        </DropdownMenuItem>
        <DropdownMenuItem
          render={
            <Link
              href="/settings"
              onClick={onNavigate}
              className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
            />
          }
        >
          <Settings className="size-4" />
          {t("menuSettings")}
        </DropdownMenuItem>
        <DropdownMenuSeparator className="bg-border" />
        <DropdownMenuItem
          onClick={signOut}
          className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
        >
          <LogOut className="size-4" />
          {t("menuSignOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
