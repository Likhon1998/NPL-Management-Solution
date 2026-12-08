import { useState } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { Modal } from './Modal';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Ask the user for remarks (e.g. approval comments) */
  remarks?: { label: string; required?: boolean; placeholder?: string };
  onConfirm: (remarks: string) => void;
  onCancel: () => void;
}

export function ConfirmationDialog({ open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, remarks, onConfirm, onCancel }: ConfirmationDialogProps) {
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const invalid = !!remarks?.required && !text.trim();

  const submit = () => {
    if (invalid) {
      setTouched(true);
      return;
    }
    onConfirm(text.trim());
    setText('');
    setTouched(false);
  };
  const cancel = () => {
    setText('');
    setTouched(false);
    onCancel();
  };

  return (
    <Modal
      open={open}
      title={title}
      size="sm"
      onClose={cancel}
      footer={
        <>
          <button className="btn btn-secondary" onClick={cancel}>
            {cancelLabel}
          </button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={submit} autoFocus={!remarks}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? 'bg-red-100 text-red-600' : 'bg-navy-100 text-navy-700'}`}>
          {danger ? <AlertTriangle size={20} /> : <HelpCircle size={20} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-slate-700">{message}</p>
          {remarks && (
            <div className="mt-3">
              <label className="label">
                {remarks.label}
                {remarks.required && <span className="text-red-500"> *</span>}
              </label>
              <textarea className={`input min-h-[84px] ${touched && invalid ? 'input-error' : ''}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={remarks.placeholder} autoFocus />
              {touched && invalid && <p className="mt-1 text-xs text-red-600">This field is required.</p>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
