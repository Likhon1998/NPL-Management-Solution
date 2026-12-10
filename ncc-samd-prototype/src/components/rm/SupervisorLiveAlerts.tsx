import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { isSupervisorPersona } from '../../services/supervisorNotify';
import { SupervisorPopupModal } from '../layout/SupervisorPopupModal';

/**
 * Compact helper + guaranteed local Test modal (does not depend on host timing).
 */
export function SupervisorLiveAlerts() {
  const { persona } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [demoOpen, setDemoOpen] = useState(false);

  if (!isSupervisorPersona(persona)) return null;

  const fireTest = () => {
    setDemoOpen(true);
    toast.success('Pop-up opened', 'Centered supervisor alert should be on screen now.');
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-slate-700">
        <span>
          <span className="font-semibold text-navy-800">Supervisor alerts:</span> RM PTP/visit activity opens a <b>centered pop-up</b> here. Click the button to verify.
        </span>
        <button type="button" className="btn btn-primary btn-sm shrink-0" onClick={fireTest}>
          <Zap size={14} /> Show pop-up now
        </button>
      </div>

      {demoOpen && (
        <SupervisorPopupModal
          current={{
            title: 'Test supervisor pop-up',
            message: 'Sample RM activity — this centered overlay is the supervisor pop-up.',
            type: 'Warning',
            activityKind: 'Other',
            source: 'RM Activity',
            createdAt: new Date().toISOString(),
          }}
          onDismiss={() => setDemoOpen(false)}
          onView={() => {
            setDemoOpen(false);
            navigate('/rm-performance?tab=dashboard');
          }}
        />
      )}
    </>
  );
}
