import { cn } from '../../utils/cn';

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'purple' | 'orange' | 'darkred';

const TONES: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  gray: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  purple: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  orange: 'bg-orange-50 text-orange-700 ring-orange-600/20',
  darkred: 'bg-red-100 text-red-900 ring-red-800/30',
};

const MAP: Record<string, Tone> = {
  // positive
  Active: 'green', Kept: 'green', Approved: 'green', Settled: 'green', Delivered: 'green', Compliant: 'green', Success: 'green', Completed: 'green',
  Standard: 'green', Registered: 'green', Implemented: 'green', Served: 'green', Connected: 'green', 'Promise Obtained': 'green', Released: 'green', Ended: 'gray', Closed: 'gray',
  Verified: 'green', Normal: 'green', Sent: 'blue', Held: 'blue', Info: 'blue', Low: 'green', Public: 'blue',
  // in progress / warning
  Pending: 'amber', 'In Progress': 'amber', 'Under Review': 'amber', Proposed: 'amber', 'Branch Approved': 'blue', Draft: 'gray', Queued: 'amber', Scheduled: 'blue', Planned: 'blue',
  SMA: 'amber', Medium: 'amber', Warning: 'amber', Rescheduled: 'purple', 'Partially Kept': 'amber', 'Partially Paid': 'amber', Issued: 'blue', Running: 'blue', Paused: 'amber', 'On Hold': 'amber', Optional: 'gray', Bank: 'purple',
  'Notice Issued': 'amber', Filed: 'blue', Summons: 'blue', Hearing: 'purple', Judgment: 'orange', Execution: 'orange', Disposed: 'gray', Open: 'blue',
  'Under Auction': 'orange', Sold: 'gray', 'In Litigation': 'orange', 'Sub-Standard': 'orange', High: 'orange', Busy: 'amber', 'No Answer': 'amber',
  // negative
  Broken: 'red', Rejected: 'red', Failed: 'red', Overdue: 'red', Locked: 'red', Doubtful: 'red', Critical: 'red', Terminated: 'red', Missed: 'red', Returned: 'red', Refused: 'red', 'Wrong Number': 'red',
  'Bad/Loss': 'darkred', 'Written Off': 'darkred', Inactive: 'gray', Archived: 'gray', Never: 'gray',
  Acknowledged: 'blue', Resolved: 'green', 'Completed with errors': 'amber',
  Inbound: 'blue', Outbound: 'gray', Pending_: 'amber', Pending_Registration: 'amber',
  // RM performance / PTP & calls
  Calculated: 'blue', 'Pending Approval': 'amber', Paid: 'green', Cancelled: 'gray', 'Closed (No Action)': 'gray',
  Retrieved: 'blue', 'Scanned upload': 'purple', 'eDOC API': 'blue',
  Inside: 'green', Outside: 'red', 'Not captured': 'gray',
  Commitment: 'green', 'Callback Requested': 'blue', 'No Response': 'amber', Other: 'gray',
  Manual: 'gray', Automatic: 'purple', Reassignment: 'blue', 'Auto-detected': 'purple',
  Cooperative: 'green', Neutral: 'gray', Evasive: 'amber', Hostile: 'red', Distressed: 'orange',
  // legal management
  'Notice Published': 'blue', Unsold: 'orange', Postponed: 'amber', Estimated: 'gray', Adjourned: 'amber',
  'Not Started': 'gray', 'Application Filed': 'blue', 'Under Court Review': 'amber', 'Certificate Issued': 'green', 'Court Order Passed': 'purple', 'Mutation Pending': 'amber', 'Ownership Vested': 'green',
  'Refer for legal action': 'red', Defer: 'amber', 'Not required': 'gray', Light: 'green', Balanced: 'blue', Heavy: 'orange',
  Unpaid: 'red', 'Advance paid': 'amber', 'Part paid': 'amber', 'Fully paid': 'green', Ready: 'green', 'Not ready': 'amber',
  // information management
  Synced: 'green', 'Pending sync': 'amber', Expired: 'red', 'Expiring soon': 'amber', Valid: 'green', 'No expiry': 'gray', 'Pending Review': 'amber', Incomplete: 'red',
  Internal: 'gray', Confidential: 'amber', Restricted: 'red',
  Regularised: 'green', Upgraded: 'green', Downgraded: 'red', 'No change': 'gray', 'Settled / closed': 'green',
  // modules 8–11
  Stopped: 'gray', Answered: 'green', 'Commitment (PTP)': 'green', 'Partial Payment Promised': 'blue', 'Refused / Dispute': 'red', 'Wrong / Unreachable': 'red',
  'OTS / Compromise': 'purple', Rescheduling: 'blue', Restructuring: 'purple',
  'Expiring (≤60d)': 'amber', 'Expiring (61–90d)': 'blue', 'Not insured': 'gray',
  'Legal costs': 'red', 'Recovery costs': 'amber', 'Operational costs': 'blue',
  Simulated: 'blue', Error: 'red',
  // modules 12–14
  SIMULATED: 'amber', HTML: 'purple', 'Plain Text': 'gray', Bangla: 'blue', English: 'green', Bilingual: 'purple',
  'Head Office': 'purple', Region: 'blue', Branch: 'green',
  Immovable: 'blue', Movable: 'amber', Financial: 'green',
  'National Daily': 'blue', 'Regional Daily': 'amber', 'Financial Daily': 'purple',
  Administrator: 'purple', Supervisor: 'blue', RM: 'green', 'Legal Officer': 'orange', Auditor: 'gray',
  // modules 15–20
  Opened: 'purple', 'Out of Office': 'amber',
  NPL: 'orange', 'Write-Off': 'darkred', Partial: 'amber',
  'Bangladesh Bank NPL Circulars': 'blue', 'Internal SAM Protocols': 'purple', 'CBS Controls (Apr 2024 v2.0)': 'blue', 'DC/DR Infrastructure': 'amber',
  CREATE: 'green', READ: 'blue', UPDATE: 'amber', DELETE: 'red',
  LOGIN: 'green', LOGOUT: 'gray', LOGIN_FAILED: 'red', ACCOUNT_LOCKED: 'darkred',
  APPROVE: 'green', REJECT: 'red', JOB_RUN: 'purple', CBS_IMPORT: 'blue',
  COMM_DISPATCH: 'blue', CONFIG_CHANGE: 'amber', EXPORT: 'blue', IMPORT: 'blue', RESET: 'amber', ROLE_SWITCH: 'purple',
  Task: 'blue',
};

export function toneFor(status: string): Tone {
  return MAP[status] ?? 'gray';
}

export function StatusBadge({ status, className }: { status: string | boolean | undefined; className?: string }) {
  const label = typeof status === 'boolean' ? (status ? 'Yes' : 'No') : status || '—';
  const tone: Tone = typeof status === 'boolean' ? (status ? 'green' : 'gray') : toneFor(String(status));
  return (
    <span
      className={cn('inline-flex max-w-full items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-tight ring-1 ring-inset', TONES[tone], className)}
      title={label}
    >
      <span className="truncate">{label}</span>
    </span>
  );
}
