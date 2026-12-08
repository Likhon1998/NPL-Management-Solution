import { useId } from 'react';
import { Modal } from './Modal';
import { DynamicForm } from '../forms/DynamicForm';
import type { FieldDef } from '../forms/types';

interface FormModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  fields: FieldDef[];
  defaultValues: Record<string, unknown>;
  isEdit?: boolean;
  submitLabel?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  onSubmit: (values: Record<string, unknown>) => void;
  onClose: () => void;
}

/** Modal wrapper around DynamicForm (react-hook-form + zod). Form remounts each time it opens. */
export function FormModal({ open, title, subtitle, fields, defaultValues, isEdit = false, submitLabel, size = 'md', onSubmit, onClose }: FormModalProps) {
  const formId = useId().replace(/:/g, '');
  return (
    <Modal
      open={open}
      title={title}
      subtitle={subtitle}
      size={size}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            {submitLabel ?? (isEdit ? 'Save changes' : 'Create')}
          </button>
        </>
      }
    >
      {/* Remount on each open so defaults and validation reset cleanly for the next record */}
      {open && (
        <DynamicForm
          key={`${formId}-${isEdit ? 'edit' : 'new'}-${String(defaultValues.id ?? defaultValues.loanId ?? defaultValues.scheduledFor ?? title)}`}
          formId={formId}
          fields={fields}
          defaultValues={defaultValues}
          isEdit={isEdit}
          onSubmit={onSubmit}
        />
      )}
    </Modal>
  );
}
