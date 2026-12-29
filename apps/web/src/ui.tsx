import type { ComponentProps, ReactNode } from 'react';

export function Brand() {
  return (
    <h1 className="brand">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" />
        <path d="M9 17l5 5 9-12" />
      </svg>
      TaskFlow
    </h1>
  );
}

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
  /** A button placed next to the label. */
  action?: ReactNode;
} & (
  | ({ multiline: true } & ComponentProps<'textarea'>)
  | ({ multiline?: false } & ComponentProps<'input'>)
);

/** A labelled control whose hint and error are announced with it. */
export function Field({ id, label, hint, error, action, ...control }: FieldProps) {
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
      <div className="field-heading">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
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
