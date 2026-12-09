import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import type { FieldDef, FormValues } from './types';
import { SearchableSelect } from '../common/SearchableSelect';
import { cn } from '../../utils/cn';
import type { Option } from '../../types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));
}

export function normalizeDefaults(fields: FieldDef[], source: Record<string, unknown>): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = source[f.name];
    if (f.type === 'date') out[f.name] = typeof v === 'string' ? v.slice(0, 10) : '';
    else if (f.type === 'datetime') out[f.name] = typeof v === 'string' ? toLocalInput(v) : '';
    else if (f.type === 'checkbox') out[f.name] = Boolean(v);
    else if (f.type === 'number') out[f.name] = typeof v === 'number' ? v : undefined;
    else out[f.name] = v === undefined || v === null ? '' : String(v);
  }
  return out;
}

function buildSchema(fields: FieldDef[], isEdit: boolean) {
  return z
    .object({})
    .passthrough()
    .superRefine((values, ctx) => {
      const vals = values as FormValues;
      for (const f of fields) {
        if (f.hidden?.(vals, isEdit)) continue;
        const dis = typeof f.disabled === 'function' ? f.disabled(vals, isEdit) : f.disabled;
        if (dis) continue;
        const v = vals[f.name];
        const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [f.name], message });
        if (f.required && f.type !== 'checkbox' && (isEmpty(v) || (typeof v === 'string' && !v.trim()))) {
          fail(`${f.label} is required`);
          continue;
        }
        if (isEmpty(v)) continue;
        if (f.type === 'number') {
          if (typeof v !== 'number' || Number.isNaN(v)) fail('Enter a valid number');
          else if (f.min !== undefined && v < f.min) fail(`${f.label} must be at least ${f.min}`);
          else if (f.max !== undefined && v > f.max) fail(`${f.label} must be at most ${f.max}`);
        }
        if (f.type === 'email' && !EMAIL_RE.test(String(v))) fail('Enter a valid email address');
        if (f.type === 'tel' && !/^[0-9+\-\s()]{6,20}$/.test(String(v))) fail('Enter a valid phone number');
        if (f.validate) {
          const msg = f.validate(v, vals);
          if (msg) fail(msg);
        }
      }
    });
}

interface DynamicFormProps {
  formId: string;
  fields: FieldDef[];
  defaultValues: Record<string, unknown>;
  isEdit: boolean;
  onSubmit: (values: Record<string, unknown>) => void;
}

export function DynamicForm({ formId, fields, defaultValues, isEdit, onSubmit }: DynamicFormProps) {
  const initial = useMemo(() => normalizeDefaults(fields, defaultValues), [fields, defaultValues]);
  const schema = useMemo(() => buildSchema(fields, isEdit), [fields, isEdit]);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<FormValues>({ defaultValues: initial, resolver: zodResolver(schema), mode: 'onTouched' });

  const values = watch();

  const applyEffects = (field: FieldDef, raw: unknown) => {
    if (!field.effects) return;
    field.effects({
      value: raw,
      values: getValues(),
      isEdit,
      setValue: (name, value) => setValue(name, value, { shouldDirty: true, shouldValidate: true }),
    });
  };

  const submit = (data: FormValues) => {
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      if (f.hidden?.(data, isEdit)) continue;
      const dis = typeof f.disabled === 'function' ? f.disabled(data, isEdit) : f.disabled;
      if (dis) {
        if (!isEdit && initial[f.name] !== undefined && initial[f.name] !== '') out[f.name] = initial[f.name];
        continue;
      }
      let v = data[f.name];
      if (f.type === 'number') v = isEmpty(v) ? undefined : Number(v);
      else if (f.type === 'checkbox') v = Boolean(v);
      else if (f.type === 'datetime') v = isEmpty(v) ? undefined : new Date(String(v)).toISOString();
      else if (typeof v === 'string') {
        v = v.trim();
        if (v === '' && (f.type === 'date' || f.type === 'select')) v = undefined;
      }
      out[f.name] = v;
    }
    onSubmit(out);
  };

  return (
    <form id={formId} onSubmit={handleSubmit(submit)} noValidate className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
      {fields.map((f) => {
        if (f.hidden?.(values, isEdit)) return null;
        const disabled = typeof f.disabled === 'function' ? f.disabled(values, isEdit) : f.disabled;
        const err = errors[f.name]?.message as string | undefined;
        const id = `${formId}-${f.name}`;
        const baseOpts: Option[] | undefined = typeof f.options === 'function' ? (f.options as (v: FormValues) => Option[])(values) : f.options;
        // Keep legacy / imported values selectable so existing records can still be edited and saved.
        const current = values[f.name];
        const opts: Option[] | undefined =
          f.type === 'select' && baseOpts && typeof current === 'string' && current !== '' && !baseOpts.some((o) => o.value === current) ? [...baseOpts, { value: current, label: current }] : baseOpts;
        const cls = cn('input', err && 'input-error', f.prefix && 'pl-8', f.suffix && 'pr-9');
        return (
          <div key={f.name} className={cn(f.span === 2 || f.type === 'textarea' ? 'sm:col-span-2' : '')}>
            {f.type === 'checkbox' ? (
              <label htmlFor={id} className="flex cursor-pointer items-center gap-2 pt-5 text-sm text-slate-700">
                <input
                  id={id}
                  type="checkbox"
                  disabled={disabled}
                  className="h-4 w-4 rounded border-slate-300 text-navy-700 focus:ring-navy-500"
                  {...register(f.name, {
                    onChange: (e) => applyEffects(f, e.target.checked),
                  })}
                />
                {f.label}
              </label>
            ) : (
              <>
                <label htmlFor={id} className="label">
                  {f.label}
                  {f.required && <span className="text-red-500"> *</span>}
                </label>
                {f.type === 'textarea' ? (
                  <textarea
                    id={id}
                    rows={3}
                    disabled={disabled}
                    placeholder={f.placeholder}
                    className={cn(cls, 'min-h-[76px]')}
                    {...register(f.name, { onChange: (e) => applyEffects(f, e.target.value) })}
                  />
                ) : f.type === 'select' ? (
                  <SearchableSelect
                    id={id}
                    disabled={disabled}
                    className={cls}
                    value={String(values[f.name] ?? '')}
                    placeholder={f.placeholder ?? 'Select…'}
                    options={opts ?? []}
                    onChange={(v) => {
                      setValue(f.name, v, { shouldDirty: true, shouldValidate: true, shouldTouch: true });
                      applyEffects(f, v);
                    }}
                  />
                ) : (
                  <div className="relative">
                    {f.prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{f.prefix}</span>}
                    <input
                      id={id}
                      disabled={disabled}
                      autoComplete="off"
                      type={f.type === 'datetime' ? 'datetime-local' : f.type === 'number' ? 'number' : f.type}
                      step={f.type === 'number' ? f.step ?? 'any' : undefined}
                      min={f.type === 'number' ? f.min : undefined}
                      max={f.type === 'number' ? f.max : undefined}
                      placeholder={f.placeholder}
                      className={cls}
                      {...register(f.name, {
                        ...(f.type === 'number' ? { valueAsNumber: true } : {}),
                        onChange: (e) => applyEffects(f, f.type === 'number' ? e.target.valueAsNumber : e.target.value),
                      })}
                    />
                    {f.suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{f.suffix}</span>}
                  </div>
                )}
              </>
            )}
            {err ? <p className="mt-1 text-xs text-red-600">{err}</p> : f.hint ? <p className="mt-1 text-[11px] text-slate-400">{f.hint}</p> : null}
          </div>
        );
      })}
    </form>
  );
}
