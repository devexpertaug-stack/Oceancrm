"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bell, LogOut, Menu, Settings as SettingsIcon, User } from "lucide-react";

import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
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
import { ModeToggle } from "@/components/layout/mode-toggle";
import { bottomNavItems, navItems } from "./nav-items";

const ICON_BTN =
  "relative flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** Longest nav href that prefixes the path, so nested routes keep their section title. */
function sectionFor(pathname: string) {
  const all = [...navItems, ...bottomNavItems];
  return all
    .filter((n) => pathname === n.href || pathname.startsWith(n.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

interface HeaderProps {
  /** Opens the mobile navigation drawer (hamburger is hidden on lg+). */
  onOpenSidebar?: () => void;
  totalUnread?: number;
  unreadNotifications?: number;
}

export function Header({ onOpenSidebar, unreadNotifications = 0 }: HeaderProps) {
  const t = useTranslations("Header");
  const tNav = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, account, signOut } = useAuth();
  const section = sectionFor(pathname);
  const notificationsActive = pathname.startsWith("/notifications");

  const initial =
    profile?.full_name?.charAt(0)?.toUpperCase() ??
    profile?.email?.charAt(0)?.toUpperCase() ??
    "U";

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card/80 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/70 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenSidebar}
          aria-label={t("openMenu")}
          className={cn(ICON_BTN, "lg:hidden")}
        >
          <Menu className="size-5" />
        </button>
        {section ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="hidden size-8 items-center justify-center rounded-lg bg-primary-soft text-primary sm:flex">
              <section.icon className="size-4" />
            </span>
            <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
              {tNav(section.labelKey)}
            </h1>
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-1">
        {account?.name ? (
          <span className="mr-2 hidden max-w-56 truncate rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground md:inline">
            {account.name}
          </span>
        ) : null}

        <ModeToggle className={ICON_BTN} />

        <Link
          href="/notifications"
          aria-label={
            unreadNotifications > 0
              ? tNav("unreadNotifications", { count: unreadNotifications })
              : tNav("notifications")
          }
          className={cn(ICON_BTN, notificationsActive && "bg-muted text-foreground")}
        >
          <Bell className="size-[18px]" />
          {unreadNotifications > 0 ? (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-semibold text-white ring-2 ring-card">
              {unreadNotifications > 9 ? "9+" : unreadNotifications}
            </span>
          ) : null}
        </Link>

        <Link href="/settings" aria-label={tNav("settings")} className={cn(ICON_BTN, "hidden sm:flex")}>
          <SettingsIcon className="size-[18px]" />
        </Link>

        <DropdownMenu>
          <DropdownMenuTrigger
            className="ml-1 rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-popup-open:ring-2 data-popup-open:ring-ring"
            aria-label={t("openAccountMenu")}
          >
            <Avatar className="size-8">
              {profile?.avatar_url ? (
                <AvatarImage src={profile.avatar_url} alt={profile.full_name ?? t("defaultAvatar")} />
              ) : null}
              <AvatarFallback className="bg-ink text-xs font-semibold text-ink-foreground">
                {initial}
              </AvatarFallback>
            </Avatar>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={8} className="min-w-60 bg-popover text-popover-foreground">
            <div className="flex items-center gap-3 px-2.5 py-2">
              <Avatar className="size-9">
                {profile?.avatar_url ? <AvatarImage src={profile.avatar_url} alt="" /> : null}
                <AvatarFallback className="bg-ink text-sm font-semibold text-ink-foreground">
                  {initial}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-muted-foreground">{profile?.email ?? ""}</p>
              </div>
            </div>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              render={
                <Link
                  href="/settings?tab=profile"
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
                  className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                />
              }
            >
              <SettingsIcon className="size-4" />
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
      </div>
    </header>
  );
}
