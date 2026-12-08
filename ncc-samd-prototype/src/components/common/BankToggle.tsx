import { BANKS, setBank, useBank, type BankId } from '../../theme/bankTheme';

/**
 * Discreet developer-only format switch for the login page.
 * "A" applies the first bank format, "B" the second. No bank names are shown.
 */
export function BankToggle() {
  const bank = useBank();
  return (
    <div className="bank-toggle no-print" role="group" aria-label="Developer display format">
      <span aria-hidden="true">fmt</span>
      {(Object.keys(BANKS) as BankId[]).map((id, i) => (
        <button
          key={id}
          type="button"
          aria-pressed={bank.id === id}
          aria-label={`Format ${i === 0 ? 'A' : 'B'}`}
          title={`Format ${i === 0 ? 'A' : 'B'}`}
          onClick={() => setBank(id)}
        >
          {i === 0 ? 'A' : 'B'}
        </button>
      ))}
    </div>
  );
}
