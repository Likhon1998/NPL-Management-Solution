import {
  BarChart3,
  Bell,
  BellRing,
  Bot,
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileMinus,
  FolderOpen,
  Handshake,
  Landmark,
  MapPin,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Scale,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  UserCog,
  type LucideIcon,
} from 'lucide-react';

/** Exactly nine primary sidebar sections — no extra top-level groups. */
export type ModuleGroup =
  | 'Loan Management'
  | 'Follow-up'
  | 'Rescheduling'
  | 'Write-off'
  | 'MIS and Reporting'
  | 'Customer Security'
  | 'Legal Module'
  | 'RM Performance'
  | 'PTP';

export interface ModuleDef {
  no: number;
  key: string;
  title: string;
  shortTitle: string;
  path: string;
  description: string;
  icon: LucideIcon;
  group: ModuleGroup;
  /** When false, feature stays routable but is omitted from the sidebar (e.g. profile via topbar). Default true. */
  nav?: boolean;
}

export const SIDEBAR_GROUPS: ModuleGroup[] = [
  'Loan Management',
  'Follow-up',
  'Rescheduling',
  'Write-off',
  'MIS and Reporting',
  'Customer Security',
  'Legal Module',
  'RM Performance',
  'PTP',
];

export const MODULES: ModuleDef[] = [
  // —— Loan Management ——
  { no: 2, key: 'loan-monitoring', title: 'Loan Monitoring', shortTitle: 'Loan Monitoring', path: '/loan-monitoring', description: 'Monitor the defaulted loan portfolio, classification, ageing and borrowers.', icon: Landmark, group: 'Loan Management' },
  { no: 7, key: 'documentation', title: 'Information Management & Documentation', shortTitle: 'Documentation', path: '/documentation', description: 'Borrower directory, profile and 360° view, document repository (simulated DMS), expiry alerts and recovery activity timeline.', icon: FolderOpen, group: 'Loan Management' },
  { no: 20, key: 'settlement', title: 'Settlement Management', shortTitle: 'Settlement', path: '/settlement', description: 'One-time settlement proposals, waiver calculator and payments.', icon: Handshake, group: 'Loan Management' },

  // —— Follow-up ——
  { no: 8, key: 'ai-notifications', title: 'AI BOT & Notifications', shortTitle: 'AI BOT & Alerts', path: '/ai-notifications', description: 'AI BOT dashboard, simulated voice & SMS campaigns, repayment probability, behavior indicators, call outcome history and notification centre.', icon: Bot, group: 'Follow-up' },
  { no: 15, key: 'reminder-history', title: 'Reminder History & Monitoring', shortTitle: 'Reminder History', path: '/reminder-history', description: 'Delivery monitoring of every SMS, email and BOT call reminder.', icon: BellRing, group: 'Follow-up' },
  { no: 14, key: 'communication-config', title: 'SMS, Email & BOT Call Configuration', shortTitle: 'Comm. Config', path: '/communication-config', description: 'Simulated SMS, email and AI BOT call rules, templates, gateways, live preview/test and unified communication log.', icon: MessageSquare, group: 'Follow-up' },

  // —— Rescheduling ——
  { no: 11, key: 'restructuring', title: 'Rescheduling & Restructuring', shortTitle: 'Reschedule / Restructure', path: '/restructuring', description: 'Simulated rescheduling, restructuring & OTS/compromise proposals, supervisor approval queue and generated office memos.', icon: RefreshCw, group: 'Rescheduling' },

  // —— Write-off ——
  { no: 9, key: 'write-off', title: 'Write-Off Management', shortTitle: 'Write-Off', path: '/write-off', description: 'Write-off dashboard, customer profiles, post-write-off payment entry, expense & follow-up tracking, calculator and bulk CSV upload.', icon: FileMinus, group: 'Write-off' },

  // —— MIS and Reporting (includes former Administration / governance tools) ——
  { no: 6, key: 'analytics', title: 'Analytics & Reporting', shortTitle: 'Analytics & Reports', path: '/analytics', description: 'Head Office, Regional and Branch dashboards, filterable report centre (23 reports) and saved reports with CSV / print exports.', icon: BarChart3, group: 'MIS and Reporting' },
  { no: 17, key: 'audit-log', title: 'Centralized Audit Log', shortTitle: 'Audit Log', path: '/audit-log', description: 'Immutable trail of every action and field-level modification history.', icon: ScrollText, group: 'MIS and Reporting' },
  { no: 19, key: 'compliance', title: 'Compliance Requirement', shortTitle: 'Compliance', path: '/compliance', description: 'Regulatory & internal compliance register with due-date tracking.', icon: ClipboardCheck, group: 'MIS and Reporting' },
  { no: 16, key: 'scheduler', title: 'Scheduler Management', shortTitle: 'Scheduler', path: '/scheduler', description: 'Background jobs, schedules, manual runs and execution history.', icon: CalendarClock, group: 'MIS and Reporting' },
  { no: 12, key: 'global-parameters', title: 'Global Parameter Definition & Configuration', shortTitle: 'Global Parameters', path: '/global-parameters', description: 'Law chambers, newspapers, valuation vendors, security types, insurance companies, reschedule & memo templates and system parameters.', icon: SlidersHorizontal, group: 'MIS and Reporting' },
  { no: 13, key: 'administration', title: 'System Administration & Configuration', shortTitle: 'System Admin', path: '/administration', description: 'Users, roles & RBAC permissions, regions, branches, departments, recovery configuration, user activity and sample data tools.', icon: UserCog, group: 'MIS and Reporting' },

  // —— Customer Security ——
  { no: 10, key: 'collateral', title: 'Customer Collateral Security', shortTitle: 'Collateral', path: '/collateral', description: 'Security register, BB valuation tracking, security profiles and 60/90-day insurance expiry dashboard with reminder configuration.', icon: Building2, group: 'Customer Security' },

  // —— Legal Module ——
  { no: 5, key: 'legal', title: 'Legal Management', shortTitle: 'Legal', path: '/legal', description: 'Legal identification, case register, court diary, panel lawyers, auctions, legal costing and Section 33(5) / 33(7) tracking.', icon: Scale, group: 'Legal Module' },

  // —— RM Performance ——
  { no: 3, key: 'rm-performance', title: 'Recovery Manager (RM) Performance', shortTitle: 'RM Performance', path: '/rm-performance', description: 'RM performance dashboard, directory, account allocation, tasks, visit schedule with geofence, incentives and supervisor escalations.', icon: TrendingUp, group: 'RM Performance' },
  { no: 18, key: 'gps-tracking', title: 'GPS Tracking & RM Activity Dashboard', shortTitle: 'GPS Activity', path: '/gps-tracking', description: 'Simulated live map, check-ins and RM field activity timeline.', icon: MapPin, group: 'RM Performance' },

  // —— PTP ——
  { no: 4, key: 'ptp-calls', title: 'PTP & Call Management', shortTitle: 'PTP & Calls', path: '/ptp-calls', description: 'Record and track promises-to-pay, schedule calls, log outcomes and recordings, and analyse PTP kept ratios and conversion.', icon: PhoneCall, group: 'PTP' },

  // —— Account (topbar only — not a 10th sidebar module) ——
  { no: 1, key: 'authentication', title: 'User Login & Authentication', shortTitle: 'Login & Authentication', path: '/authentication', description: 'Sessions, login history, password & access policy and profile security.', icon: ShieldCheck, group: 'MIS and Reporting', nav: false },
];

export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;

export const MODULE_BY_KEY = Object.fromEntries(MODULES.map((m) => [m.key, m]));

export { Bell };
