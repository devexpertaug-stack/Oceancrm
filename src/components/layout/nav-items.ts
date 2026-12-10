import {
  Bell,
  Bot,
  Building2,
  CalendarCheck,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  Radio,
  Settings,
  Users,
  Workflow,
  Zap,
} from "lucide-react";

// Shared navigation catalogue for the sidebar (desktop + mobile drawer)
// and the page headings. Labels are keys in the "Sidebar" message
// namespace.

export interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
}

export interface NavSection {
  /** Key in the "Sidebar" namespace; null renders no heading. */
  labelKey: string | null;
  items: NavItem[];
}

export const navSections: NavSection[] = [
  {
    labelKey: null,
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { href: "/inbox", labelKey: "inbox", icon: MessageSquare },
      { href: "/notifications", labelKey: "notifications", icon: Bell },
    ],
  },
  {
    labelKey: "sectionSales",
    items: [
      { href: "/contacts", labelKey: "contacts", icon: Users },
      { href: "/pipelines", labelKey: "pipelines", icon: GitBranch },
      { href: "/tasks", labelKey: "tasks", icon: CalendarCheck },
      { href: "/calls", labelKey: "calls", icon: PhoneCall },
      { href: "/properties", labelKey: "properties", icon: Building2 },
    ],
  },
  {
    labelKey: "sectionGrowth",
    items: [
      { href: "/broadcasts", labelKey: "broadcasts", icon: Radio },
      { href: "/automations", labelKey: "automations", icon: Zap },
      { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
      { href: "/agents", labelKey: "aiAgents", icon: Bot },
    ],
  },
];

export const navItems: NavItem[] = navSections.flatMap((s) => s.items);

export const bottomNavItems: NavItem[] = [
  { href: "/settings", labelKey: "settings", icon: Settings },
];

export function isNavActive(pathname: string, href: string): boolean {
  return (
    pathname === href || (href !== "/dashboard" && pathname.startsWith(href))
  );
}
