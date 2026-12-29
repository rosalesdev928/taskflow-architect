import type { ComponentProps, ReactNode } from 'react';

interface ErrorNoticeProps {
  children: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorNotice({ children, onRetry, retryLabel = 'Reintentar' }: ErrorNoticeProps) {
  return (
    <div className="notice notice-error" role="alert">
      <div>{children}</div>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
} & (
  | ({ multiline: true } & ComponentProps<'textarea'>)
  | ({ multiline?: false } & ComponentProps<'input'>)
);

/** A labelled control whose hint and error are announced with it. */
export function Field({ id, label, hint, error, ...control }: FieldProps) {
  const shared = {
    id,
    'aria-invalid': error !== undefined,
    'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  };
  let input: ReactNode;
  if (control.multiline) {
    const { multiline, ...props } = control;
    input = <textarea {...props} {...shared} />;
  } else {
    const { multiline, ...props } = control;
    input = <input {...props} {...shared} />;
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {input}
      {error ? (
        <p className="field-error" id={`${id}-error`}>
          {error}
        </p>
      ) : (
        hint && (
          <p className="field-hint" id={`${id}-hint`}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}
