import { Link } from 'react-router-dom';
import { cn } from '../../utils/cn';
import { useBank } from '../../theme/bankTheme';

/** Header logo for the active bank format (NCC, NRB or Bank Asia). */
export function BrandLogo({ className, to = '/' }: { className?: string; to?: string }) {
  const bank = useBank();
  return (
    <Link to={to} aria-label={`${bank.legal} – Home`} className="inline-flex max-w-full items-center">
      <img
        src={bank.logo}
        alt={bank.logoAlt}
        width={bank.logoWidth}
        height={bank.logoHeight}
        draggable={false}
        decoding="async"
        className={cn(
          'w-auto max-w-full object-contain object-left select-none [image-rendering:auto]',
          className ?? 'h-[52px]',
        )}
      />
    </Link>
  );
}
