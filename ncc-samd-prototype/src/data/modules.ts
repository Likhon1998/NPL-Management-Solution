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

export interface ModuleDef {
  no: number;
  key: string;
  title: string;
  shortTitle: string;
  path: string;
  description: string;
  icon: LucideIcon;
  group: 'Core Recovery' | 'Legal & Assets' | 'Intelligence' | 'Configuration' | 'Governance';
}

export const MODULES: ModuleDef[] = [
  { no: 1, key: 'authentication', title: 'User Login & Authentication', shortTitle: 'Login & Authentication', path: '/authentication', description: 'Sessions, login history, password & access policy and profile security.', icon: ShieldCheck, group: 'Governance' },
  { no: 2, key: 'loan-monitoring', title: 'Loan Monitoring', shortTitle: 'Loan Monitoring', path: '/loan-monitoring', description: 'Monitor the defaulted loan portfolio, classification, ageing and borrowers.', icon: Landmark, group: 'Core Recovery' },
  { no: 3, key: 'rm-performance', title: 'Recovery Manager (RM) Performance', shortTitle: 'RM Performance', path: '/rm-performance', description: 'RM performance dashboard, directory, account allocation, tasks, visit schedule with geofence, incentives and supervisor escalations.', icon: TrendingUp, group: 'Core Recovery' },
  { no: 4, key: 'ptp-calls', title: 'PTP & Call Management', shortTitle: 'PTP & Calls', path: '/ptp-calls', description: 'Record and track promises-to-pay, schedule calls, log outcomes and recordings, and analyse PTP kept ratios and conversion.', icon: PhoneCall, group: 'Core Recovery' },
  { no: 5, key: 'legal', title: 'Legal Management', shortTitle: 'Legal Management', path: '/legal', description: 'Legal identification, case register, court diary, panel lawyers, auctions, legal costing and Section 33(5) / 33(7) tracking.', icon: Scale, group: 'Legal & Assets' },
  { no: 6, key: 'analytics', title: 'Analytics & Reporting', shortTitle: 'Analytics & Reporting', path: '/analytics', description: 'Head Office, Regional and Branch dashboards, filterable report centre (23 reports) and saved reports with CSV / print exports.', icon: BarChart3, group: 'Intelligence' },
  { no: 7, key: 'documentation', title: 'Information Management & Documentation', shortTitle: 'Documentation', path: '/documentation', description: 'Borrower directory, profile and 360° view, document repository (simulated DMS), expiry alerts and recovery activity timeline.', icon: FolderOpen, group: 'Governance' },
  { no: 8, key: 'ai-notifications', title: 'AI BOT & Notifications', shortTitle: 'AI BOT & Notifications', path: '/ai-notifications', description: 'AI BOT dashboard, simulated voice & SMS campaigns, repayment probability, behavior indicators, call outcome history and notification centre.', icon: Bot, group: 'Intelligence' },
  { no: 9, key: 'write-off', title: 'Write-Off Management', shortTitle: 'Write-Off', path: '/write-off', description: 'Write-off dashboard, customer profiles, post-write-off payment entry, expense & follow-up tracking, calculator and bulk CSV upload.', icon: FileMinus, group: 'Legal & Assets' },
  { no: 10, key: 'collateral', title: 'Customer Collateral Security', shortTitle: 'Collateral Security', path: '/collateral', description: 'Security register, BB valuation tracking, security profiles and 60/90-day insurance expiry dashboard with reminder configuration.', icon: Building2, group: 'Legal & Assets' },
  { no: 11, key: 'restructuring', title: 'Rescheduling & Restructuring', shortTitle: 'Rescheduling', path: '/restructuring', description: 'Simulated rescheduling, restructuring & OTS/compromise proposals, supervisor approval queue and generated office memos.', icon: RefreshCw, group: 'Core Recovery' },
  { no: 12, key: 'global-parameters', title: 'Global Parameter Definition & Configuration', shortTitle: 'Global Parameters', path: '/global-parameters', description: 'Law chambers, newspapers, valuation vendors, security types, insurance companies, reschedule & memo templates and system parameters.', icon: SlidersHorizontal, group: 'Configuration' },
  { no: 13, key: 'administration', title: 'System Administration & Configuration', shortTitle: 'System Administration', path: '/administration', description: 'Users, roles & RBAC permissions, regions, branches, departments, recovery configuration, user activity and sample data tools.', icon: UserCog, group: 'Configuration' },
  { no: 14, key: 'communication-config', title: 'SMS, Email & BOT Call Configuration', shortTitle: 'Communication Config', path: '/communication-config', description: 'Simulated SMS, email and AI BOT call rules, templates, gateways, live preview/test and unified communication log.', icon: MessageSquare, group: 'Configuration' },
  { no: 15, key: 'reminder-history', title: 'Reminder History & Monitoring', shortTitle: 'Reminder History', path: '/reminder-history', description: 'Delivery monitoring of every SMS, email and BOT call reminder.', icon: BellRing, group: 'Intelligence' },
  { no: 16, key: 'scheduler', title: 'Scheduler Management', shortTitle: 'Scheduler', path: '/scheduler', description: 'Background jobs, schedules, manual runs and execution history.', icon: CalendarClock, group: 'Configuration' },
  { no: 17, key: 'audit-log', title: 'Centralized Audit Log', shortTitle: 'Audit Log', path: '/audit-log', description: 'Immutable trail of every action and field-level modification history.', icon: ScrollText, group: 'Governance' },
  { no: 18, key: 'gps-tracking', title: 'GPS Tracking & RM Activity Dashboard', shortTitle: 'GPS & RM Activity', path: '/gps-tracking', description: 'Simulated live map, check-ins and RM field activity timeline.', icon: MapPin, group: 'Core Recovery' },
  { no: 19, key: 'compliance', title: 'Compliance Requirement', shortTitle: 'Compliance', path: '/compliance', description: 'Regulatory & internal compliance register with due-date tracking.', icon: ClipboardCheck, group: 'Governance' },
  { no: 20, key: 'settlement', title: 'Settlement Management', shortTitle: 'Settlement', path: '/settlement', description: 'One-time settlement proposals, waiver calculator and payments.', icon: Handshake, group: 'Core Recovery' },
];

export const PERMISSION_ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export'] as const;

export const MODULE_BY_KEY = Object.fromEntries(MODULES.map((m) => [m.key, m]));

export { Bell };
