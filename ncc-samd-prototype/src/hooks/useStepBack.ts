import { useCallback } from 'react';
import { useConfirm } from './useConfirm';
import { useToast } from './useToast';
import { describeStepBack, stepBackWorkflow, type WorkflowKind } from '../services/workflowBack';

/** Ask for a reason, then move the record one workflow stage back. */
export function useStepBack() {
  const confirm = useConfirm();
  const toast = useToast();
  return useCallback(
    async (kind: WorkflowKind, id: string, subject: string) => {
      const preview = describeStepBack(kind, id);
      if (!preview) {
        toast.info('Already at the first stage', 'There is no previous state to restore.');
        return false;
      }
      const reason = await confirm({
        title: 'Step back one stage?',
        message: `${subject} will move from ${preview.from} back to ${preview.to}. This is recorded in the audit log.`,
        confirmLabel: `Step back to ${preview.to}`,
        remarks: { label: 'Reason', required: true, placeholder: 'Why should this return to the previous stage? (at least 3 characters)' },
      });
      if (reason === null) return false;
      if (reason.trim().length < 3) {
        toast.error('Reason too short', 'Enter a reason of at least 3 characters.');
        return false;
      }
      try {
        stepBackWorkflow(kind, id, reason);
        toast.success('Moved back one stage', `${preview.from} → ${preview.to}`);
        return true;
      } catch (e) {
        toast.error('Could not step back', e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [confirm, toast],
  );
}
