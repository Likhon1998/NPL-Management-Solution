import { useId, useMemo } from 'react';
import { Save } from 'lucide-react';
import { DynamicForm } from './DynamicForm';
import type { FieldDef } from './types';
import { useCollection } from '../../hooks/useData';
import { useToast } from '../../hooks/useToast';
import { updateRecord } from '../../services/repository';

interface ParameterFormProps {
  codes: string[];
  title?: string;
  description?: string;
}

/** Inline editor for a set of Global Parameters (values are saved back to the `parameters` collection with history). */
export function ParameterForm({ codes, title, description }: ParameterFormProps) {
  const params = useCollection('parameters');
  const toast = useToast();
  const formId = useId().replace(/:/g, '');

  const selected = useMemo(() => codes.map((c) => params.find((p) => p.code === c)).filter((p): p is NonNullable<typeof p> => !!p), [codes, params]);

  const fields: FieldDef[] = selected.map((p) => ({
    name: p.code,
    label: p.name,
    type: p.dataType === 'boolean' ? 'checkbox' : p.dataType === 'text' ? 'text' : 'number',
    suffix: p.dataType === 'percent' ? '%' : undefined,
    hint: p.description,
    min: p.dataType === 'number' || p.dataType === 'percent' ? 0 : undefined,
    max: p.dataType === 'percent' ? 100 : undefined,
    required: p.dataType !== 'boolean',
  }));
  const defaults = Object.fromEntries(selected.map((p) => [p.code, p.dataType === 'boolean' ? p.value === 'true' : p.dataType === 'text' ? p.value : Number(p.value)]));
  const key = selected.map((p) => `${p.code}:${p.value}`).join('|');

  const save = (values: Record<string, unknown>) => {
    let changed = 0;
    for (const p of selected) {
      const next = String(values[p.code]);
      if (next !== p.value) {
        updateRecord('parameters', p.id, { value: next }, { description: `Parameter ${p.code} changed ${p.value} → ${next}` });
        changed += 1;
      }
    }
    if (changed) toast.success('Settings saved', `${changed} parameter(s) updated.`);
    else toast.info('No changes', 'Nothing was modified.');
  };

  return (
    <div className="card p-5">
      {title && <h3 className="section-title">{title}</h3>}
      {description && <p className="mb-4 mt-0.5 text-xs text-slate-500">{description}</p>}
      <DynamicForm key={key} formId={formId} fields={fields} defaultValues={defaults} isEdit onSubmit={save} />
      <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
        <button type="submit" form={formId} className="btn btn-primary">
          <Save size={15} /> Save settings
        </button>
      </div>
    </div>
  );
}
