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
import { t } from './i18n';
import { useNotify } from './notify';
import { useIsMounted } from './useIsMounted';

export function Brand() {
  return (
    <h1 className="brand">
      <img src="/favicon.svg" alt="" />
      TaskFlow
    </h1>
  );
}

interface ErrorNoticeProps {
  children: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorNotice({ children, onRetry, retryLabel = t.common.retry }: ErrorNoticeProps) {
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
          <span className="visually-hidden">{t.common.close}</span>
        </button>
      </header>
      {children}
    </dialog>
  );
}

interface DeleteButtonProps {
  name: string;
  question: string;
  /** What to say once it is deleted. */
  removed: string;
  /** What to say when it was already deleted elsewhere. */
  missing: string;
  onConfirm: () => Promise<void>;
  /** Takes it off the screen, also if it was already deleted elsewhere. */
  refresh: () => Promise<unknown>;
  onDeleted: () => void;
}

/** Deletes only after a second click. */
export function DeleteButton({
  name,
  question,
  removed,
  missing,
  onConfirm,
  refresh,
  onDeleted,
}: DeleteButtonProps) {
  const notify = useNotify();
  const isMounted = useIsMounted();
  const [confirming, setConfirming] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const describe = (error: unknown) => (hasStatus(error, 404) ? missing : describeError(error));
  const remove = useMutation({
    mutationFn: onConfirm,
    onSuccess: async () => {
      // First, so the focus does not go to something that is about to disappear.
      await refresh();
      notify(removed);
      if (isMounted()) onDeleted();
    },
    onError: (error) => {
      if (hasStatus(error, 404)) void refresh();
      if (!isMounted()) notify(`${t.common.notRemoved(name)} ${describe(error)}`, true);
    },
  });

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  if (!confirming) {
    return (
      <button type="button" className="quiet delete" onClick={() => setConfirming(true)}>
        {t.common.remove}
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
        {remove.isPending ? t.common.removing : t.common.confirmRemove}
      </button>
      <button type="button" ref={cancel} onClick={() => setConfirming(false)}>
        {t.common.cancel}
      </button>
      {remove.isError && <ErrorNotice>{describe(remove.error)}</ErrorNotice>}
    </div>
  );
}
