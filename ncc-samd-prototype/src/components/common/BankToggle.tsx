import { BANK_ORDER, formatLetter, setBank, useBank, type BankId } from '../../theme/bankTheme';

/**
 * Discreet developer-only format switch for the login page.
 * "A" / "B" / "C" apply the first, second and third bank formats. No bank names are shown.
 */
export function BankToggle() {
  const bank = useBank();
  return (
    <div className="bank-toggle no-print" role="group" aria-label="Developer display format">
      <span aria-hidden="true">fmt</span>
      {BANK_ORDER.map((id) => {
        const letter = formatLetter(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={bank.id === id}
            aria-label={`Format ${letter}`}
            title={`Format ${letter}`}
            onClick={() => setBank(id as BankId)}
          >
            {letter}
          </button>
        );
      })}
    </div>
  );
}
