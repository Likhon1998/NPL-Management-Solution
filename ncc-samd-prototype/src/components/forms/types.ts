import type { Option } from '../../types';

export type FieldType = 'text' | 'textarea' | 'number' | 'date' | 'datetime' | 'time' | 'select' | 'checkbox' | 'email' | 'tel' | 'password';
export type FieldFormat = 'currency' | 'percent' | 'date' | 'datetime' | 'number' | 'status' | 'boolean';

export type FormValues = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface FieldEffectCtx {
  value: unknown;
  values: FormValues;
  setValue: (name: string, value: unknown) => void;
  isEdit: boolean;
}

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Option[] | (() => Option[]) | ((values: FormValues) => Option[]);
  placeholder?: string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  /** grid span inside the 2-column form (default 1) */
  span?: 1 | 2;
  prefix?: string;
  suffix?: string;
  /** Disable the field entirely, or only when editing an existing record */
  disabled?: boolean | ((values: FormValues, isEdit: boolean) => boolean);
  hidden?: (values: FormValues, isEdit: boolean) => boolean;
  validate?: (value: any, values: FormValues) => string | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Side-effects when this field changes (e.g. sync related fields). */
  effects?: (ctx: FieldEffectCtx) => void;
  /** How to display this field's value in detail views */
  format?: FieldFormat;
  /** Hide from detail view */
  hideInDetail?: boolean;
}
