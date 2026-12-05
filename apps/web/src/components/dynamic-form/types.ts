export type FieldType =
  | 'SECTION'
  | 'TEXT'
  | 'TEXTAREA'
  | 'RICH_TEXT'
  | 'EMAIL'
  | 'PHONE'
  | 'NUMBER'
  | 'CURRENCY'
  | 'DATE'
  | 'SELECT'
  | 'MULTISELECT'
  | 'RADIO'
  | 'CHECKBOX'
  | 'RATING'
  | 'FILE'
  | 'IMAGE'
  | 'URL';

export interface SnapshotField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  config: {
    options?: { value: string; label: string }[];
    placeholder?: string;
    help?: string;
    text?: string;
    scale?: number;
    accept?: string[];
    maxFiles?: number;
    mustBeTrue?: boolean;
    showIf?: { field: string; equals?: unknown; in?: unknown[]; notEmpty?: boolean };
    [k: string]: unknown;
  };
  isSensitive: boolean;
  systemKey: string | null;
}

export interface FormSnapshot {
  fields: SnapshotField[];
}
