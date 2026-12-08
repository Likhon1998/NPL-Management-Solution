import { Link } from 'react-router-dom';
import { Mail, MapPin, Phone } from 'lucide-react';
import { MODULES } from '../../data/modules';
import { useBank } from '../../theme/bankTheme';

/** Footer – same structure as nccbank.com.bd: gradient body with link columns + contact block, dark copyright strip. */
export function SiteFooter() {
  const bank = useBank();
  const half = Math.ceil(MODULES.length / 2);
  const cols = [MODULES.slice(0, half), MODULES.slice(half)];
  return (
    <footer className="no-print mt-10 text-[#eeeeee]">
      <div className="ncc-footer">
        <div className="ncc-container mx-auto grid gap-8 px-4 py-9 md:grid-cols-2 lg:grid-cols-[1.1fr_1fr_1fr_1.3fr]">
          <div>
            <div className="inline-block rounded-[5px] bg-white p-2.5">
              <img src={bank.logo} alt={bank.logoAlt} className="h-12 w-auto" />
            </div>
            <p className="mt-4 max-w-xs text-[12px] leading-relaxed text-white/80">
              {bank.full}. {bank.division} – recovery, legal, settlement and write-off management.
            </p>
          </div>
          {cols.map((c, i) => (
            <div key={i}>
              <h2 className="mb-3 text-[16px] font-extrabold uppercase tracking-wide text-white">{i === 0 ? 'Modules' : 'More Modules'}</h2>
              <ul className="space-y-1.5">
                {c.map((m) => (
                  <li key={m.key}>
                    <Link to={m.path} className="text-[12px] uppercase text-white/85 hover:text-white hover:underline">
                      {m.shortTitle}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h2 className="mb-3 text-[16px] font-extrabold uppercase tracking-wide text-white">Contact Us</h2>
            <address className="space-y-2 text-[12px] not-italic leading-relaxed text-white/85">
              <div className="flex gap-2">
                <MapPin size={14} className="mt-0.5 shrink-0" />
                <span>
                  {bank.address[0]}
                  <br />
                  {bank.address[1]}
                </span>
              </div>
              <div className="flex gap-2">
                <Phone size={14} className="mt-0.5 shrink-0" /> Phone: {bank.phone}
              </div>
              <div className="flex gap-2">
                <Mail size={14} className="mt-0.5 shrink-0" /> {bank.email}
              </div>
              <div className="pl-[22px]">SWIFT: {bank.swift}</div>
            </address>
          </div>
        </div>
      </div>
      <div className="ncc-copyright">
        <div className="ncc-container mx-auto flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-[12px]">
          <span>{bank.copyright}</span>
          <span className="text-white/60">Interactive prototype · All records are fictional · Data persists in this browser (LocalStorage)</span>
        </div>
      </div>
    </footer>
  );
}
