import { useMutation } from '@tanstack/react-query';
import { X } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { describeError } from './format';
import { hasStatus } from './http';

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
  /** A button placed inside the control. */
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
      <label htmlFor={id}>{label}</label>
      <div className="control">
        {input}
        {action}
      </div>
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

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  isSmall?: boolean;
}

export function Dialog({ title, children, onClose, isSmall = false }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector('input')?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={isSmall ? 'dialog-small' : undefined}
      aria-labelledby="dialog-title"
      onClose={onClose}
    >
      <header className="dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="icon" onClick={onClose}>
          <X aria-hidden="true" />
          <span className="visually-hidden">Cerrar</span>
        </button>
      </header>
      {children}
    </dialog>
  );
}

interface DeleteButtonProps {
  question: string;
  /** What to say when it was already deleted elsewhere. */
  missing: string;
  onConfirm: () => Promise<void>;
  onDeleted: () => Promise<void>;
}

/** Deletes only after a second click. */
export function DeleteButton({ question, missing, onConfirm, onDeleted }: DeleteButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const remove = useMutation({ mutationFn: onConfirm, onSuccess: onDeleted });

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button type="button" className="quiet delete" onClick={() => setConfirming(true)}>
        Eliminar
      </button>
    );
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
    <div className="confirm" role="group" aria-labelledby="delete-question">
      <p id="delete-question">{question}</p>
      <button
        type="button"
        className="danger"
        aria-disabled={remove.isPending}
        onClick={() => remove.isPending || remove.mutate()}
      >
        {remove.isPending ? 'Eliminando…' : 'Sí, eliminar'}
      </button>
      <button type="button" ref={cancel} onClick={() => setConfirming(false)}>
        Cancelar
      </button>
      {remove.isError && (
        <ErrorNotice>
          {hasStatus(remove.error, 404) ? missing : describeError(remove.error)}
        </ErrorNotice>
      )}
    </div>
  );
}
