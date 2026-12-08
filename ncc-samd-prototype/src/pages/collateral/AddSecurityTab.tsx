import { useNavigate } from 'react-router-dom';
import { Banner } from '../../components/rm/ui';
import { SecurityForm } from './SecurityForm';

export function AddSecurityTab() {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <Banner tone="info" title="Add Customer Collateral Security">
        Register a new collateral security linked to a borrower &amp; loan account. Initial market value, valuation vendor, next valuation schedule, insurance policy dates, and reminder recipients/channels are persisted in LocalStorage and audited.
      </Banner>
      <SecurityForm onSaved={(col) => navigate(`/collateral/securities/${col.id}`)} />
    </div>
  );
}
