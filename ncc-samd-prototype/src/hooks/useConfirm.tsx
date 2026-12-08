import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { ConfirmationDialog, type ConfirmationDialogProps } from '../components/modals/ConfirmationDialog';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  remarks?: ConfirmationDialogProps['remarks'];
}

/** Resolves with remarks string (possibly empty) when confirmed, or null when cancelled. */
type ConfirmFn = (opts: ConfirmOptions) => Promise<string | null>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: string | null) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((o) => {
    setOpts(o);
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (v: string | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmationDialog
        open={!!opts}
        title={opts?.title ?? ''}
        message={opts?.message ?? ''}
        confirmLabel={opts?.confirmLabel}
        danger={opts?.danger}
        remarks={opts?.remarks}
        onConfirm={(r) => close(r)}
        onCancel={() => close(null)}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx;
}
