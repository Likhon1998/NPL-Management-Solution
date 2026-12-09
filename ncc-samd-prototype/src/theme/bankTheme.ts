import { useSyncExternalStore } from 'react';

/** Which public-site look the prototype is wearing. Persists across reloads. */
export type BankId = 'ncc' | 'nrb';

const STORAGE_KEY = 'lrs.bank';

export interface BankProfile {
  id: BankId;
  short: string;
  legal: string;
  full: string;
  logo: string;
  favicon: string;
  logoAlt: string;
  logoWidth: number;
  logoHeight: number;
  tagline: string;
  division: string;
  system: string;
  blurb: string;
  address: string[];
  phone: string;
  email: string;
  swift: string;
  copyright: string;
}

export const BANKS: Record<BankId, BankProfile> = {
  ncc: {
    id: 'ncc',
    short: 'NCC',
    legal: 'NCC Bank PLC',
    full: 'National Credit and Commerce Bank PLC',
    logo: '/ncc-logo.png',
    favicon: '/ncc-favicon.png',
    logoAlt: 'NCC Bank – with you always',
    logoWidth: 257,
    logoHeight: 76,
    tagline: 'With You Always',
    division: 'Special Asset Management Division',
    system: 'Loan Recovery & Special Asset Management System',
    blurb:
      'National Credit and Commerce Bank PLC – an interactive prototype of the Special Asset Management system covering 20 BRD modules: monitoring, recovery, legal, settlement, write-off, collateral, analytics and governance.',
    address: ['NCC Bank Bhaban, 13/1 - 13/2, Toyenbee Circular Road', 'Motijheel C/A, Dhaka - 1000, Bangladesh'],
    phone: '09666700008',
    email: 'info@nccbank.com.bd',
    swift: 'NCCLBDDH',
    copyright: '2026 © Copyright @ NCC Bank PLC. All Rights Reserved',
  },
  nrb: {
    id: 'nrb',
    short: 'NRB',
    legal: 'NRB Bank PLC',
    full: 'NRB Bank PLC',
    logo: '/nrb-logo.png',
    favicon: '/nrb-favicon.png',
    logoAlt: 'NRB Bank – Not Just Another Bank',
    logoWidth: 298,
    logoHeight: 60,
    tagline: 'Not Just Another Bank',
    division: 'Special Asset Management Division',
    system: 'Loan Recovery & Special Asset Management System',
    blurb:
      'NRB Bank PLC — Not Just Another Bank. An interactive prototype of the Special Asset Management system covering monitoring, recovery, legal, settlement, write-off, collateral, analytics and governance.',
    address: ['Uday Sanz, Block SE (A), Plot 2/B, Road 134', 'South Avenue, Gulshan-1, Dhaka-1212, Bangladesh'],
    phone: '16568',
    email: 'info@nrbbankbd.com',
    swift: 'NRBDBDDH',
    copyright: '2026 © Copyright @ NRB Bank PLC. All Rights Reserved',
  },
};

let current: BankId = readStored();
const listeners = new Set<() => void>();

function readStored(): BankId {
  try {
    // migrate legacy bank-format key if present
    const legacy = localStorage.getItem('samd.bank');
    if (legacy && !localStorage.getItem(STORAGE_KEY)) {
      localStorage.setItem(STORAGE_KEY, legacy);
      localStorage.removeItem('samd.bank');
    }
    return localStorage.getItem(STORAGE_KEY) === 'nrb' ? 'nrb' : 'ncc';
  } catch {
    return 'ncc';
  }
}

/** Paint the saved bank before React renders, so the first frame is already the right format. */
export function applyStoredBank() {
  applyBank(readStored());
}

export function applyBank(bank: BankId) {
  current = bank;
  const root = document.documentElement;
  root.dataset.bank = bank;
  const profile = BANKS[bank];
  document.title = `${profile.legal} – Loan Recovery Management`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bank === 'nrb' ? '#004a90' : '#1c3c6c');
  setFavicon(profile.favicon);
}

/** Swap the browser tab (title) icon to the active bank's mark. */
function setFavicon(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/png';
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

export function setBank(bank: BankId) {
  if (bank === current) return;
  try {
    localStorage.setItem(STORAGE_KEY, bank);
  } catch {
    // preference is still applied for this session
  }
  applyBank(bank);
  listeners.forEach((listener) => listener());
}

export function getBank(): BankId {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useBank(): BankProfile {
  const id = useSyncExternalStore(subscribe, getBank, getBank);
  return BANKS[id];
}
