import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App';
import { bindCrossTabSync, DPD_SYNC_KEY, initializeDatabase } from './services/storage';
import { recomputeAllLoans, registerLoanHooks } from './services/loanService';
import { sanitizeAuditSecrets } from './services/repository';
import { todayISO } from './utils/format';
import { ToastProvider } from './hooks/useToast';
import { ConfirmProvider } from './hooks/useConfirm';
import { AuthProvider } from './hooks/useAuth';
import { applyStoredBank } from './theme/bankTheme';

applyStoredBank();

try {
  // 1. Validate LocalStorage and seed fictional sample data only for collections that do not exist yet.
  initializeDatabase();
  sanitizeAuditSecrets();
  // 2. Keep loan-derived fields (recovery status, collateral summary, balances) in sync whenever related records change.
  registerLoanHooks();
  // 3. DPD moves with the calendar: re-derive overdue / DPD / classification once per day (and on first load).
  const today = todayISO();
  if (localStorage.getItem(DPD_SYNC_KEY) !== today) {
    recomputeAllLoans({ source: 'Start-up daily sync' });
    localStorage.setItem(DPD_SYNC_KEY, today);
  }
  bindCrossTabSync();
} catch (err) {
  console.error('Start-up database init failed', err);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <ConfirmProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ConfirmProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
