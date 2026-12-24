import { createContext } from 'preact';
import type { ComponentChildren, PartialInputHTMLAttributes, PartialSelectHTMLAttributes } from 'preact';
import type { TextareaHTMLAttributes } from 'preact';
import { useContext, useId } from 'preact/hooks';

interface FieldLink {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
}

const FieldContext = createContext<FieldLink | undefined>(undefined);

/** Ties a control to the Field around it: the label names it, the hint and the error describe it. */
function useFieldLink(): { id?: string; 'aria-describedby'?: string; 'aria-invalid'?: 'true' } {
  const field = useContext(FieldContext);
  if (field === undefined) return {};
  return {
    id: field.id,
    'aria-describedby': field.describedBy,
    'aria-invalid': field.invalid ? 'true' : undefined,
  };
}

export interface FieldProps {
  label: string;
  /** Help that stays in view under the control. */
  hint?: string;
  /** What is wrong with the value and how to put it right. It marks the control as invalid. */
  error?: string;
  /** One control: a TextInput, a TextArea or a Select. */
  children: ComponentChildren;
}

/** A labelled control with room for a hint and an error. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const hintId = hint === undefined ? undefined : `${id}-hint`;
  const errorId = error === undefined ? undefined : `${id}-error`;
  const describedBy = [errorId, hintId].filter((part) => part !== undefined).join(' ') || undefined;

  return (
    <div class="field">
      <label class="field-label" for={id}>
        {label}
      </label>
      <FieldContext.Provider value={{ id, describedBy, invalid: error !== undefined }}>
        {children}
      </FieldContext.Provider>
      {error !== undefined && (
        <p class="field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
      {hint !== undefined && (
        <p class="field-hint" id={hintId}>
          {hint}
        </p>
      )}
    </div>
  );
}

type Sized = { size?: 'sm' | 'md'; class?: string };

const classes = (base: string, extra: string | undefined): string => (extra === undefined ? base : `${base} ${extra}`);

export type TextInputProps = Sized &
  Omit<PartialInputHTMLAttributes<HTMLInputElement>, 'class' | 'role' | 'size' | 'type'> & {
    /** 'search' adds the browser's own way to clear the box. 'text' unless given. */
    type?: 'text' | 'search';
  };

/** A one-line text box. Inside a Field it takes the field's label, hint and error. */
export function TextInput({ size = 'md', type = 'text', class: extra, ...rest }: TextInputProps) {
  const attributes = {
    ...useFieldLink(),
    ...rest,
    class: classes('input', extra),
    'data-size': size === 'md' ? undefined : size,
  };
  // Preact types every input type as a shape of its own, so each is written out.
  return type === 'search' ? <input type="search" {...attributes} /> : <input type="text" {...attributes} />;
}

export type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'class' | 'role'> & { class?: string };

/** A text box of several lines. Inside a Field it takes the field's label, hint and error. */
export function TextArea({ class: extra, ...rest }: TextAreaProps) {
  return <textarea {...useFieldLink()} {...rest} class={classes('textarea', extra)} />;
}

export type SelectProps = Sized &
  Omit<PartialSelectHTMLAttributes<HTMLSelectElement>, 'class' | 'role' | 'size'> & {
    /** The `<option>` elements. */
    children: ComponentChildren;
  };

/** The browser's own drop-down list. Inside a Field it takes the field's label, hint and error. */
export function Select({ size = 'md', class: extra, children, ...rest }: SelectProps) {
  return (
    <select
      {...useFieldLink()}
      {...rest}
      class={classes('select', extra)}
      data-size={size === 'md' ? undefined : size}
    >
      {children}
    </select>
  );
}
