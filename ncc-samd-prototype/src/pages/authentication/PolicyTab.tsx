import { ParameterForm } from '../../components/forms/ParameterForm';

export function PolicyTab() {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="xl:col-span-2">
        <ParameterForm
          title="Password, lockout & session policy"
          description="Saved to Global Parameters (category: Security). The minimum password length and failed-attempt lockout are applied immediately by the login screen and the Change Password form."
          codes={['SEC_MIN_PWD_LEN', 'SEC_MAX_FAILED', 'SEC_SESSION_TIMEOUT', 'SEC_MFA']}
        />
      </div>
      <div className="card h-fit p-5 text-sm text-slate-600">
        <h3 className="section-title mb-2">How this works in the prototype</h3>
        <ul className="list-disc space-y-1.5 pl-4 text-xs">
          <li>Try signing out and entering a wrong password repeatedly for a user – the account locks after the configured attempts.</li>
          <li>Unlock it from the <strong>Account Security</strong> tab.</li>
          <li>Terminate an active session from <strong>Sessions</strong> to force that user out.</li>
          <li>MFA is a simulated switch only – no one-time-password service is connected.</li>
        </ul>
      </div>
    </div>
  );
}
