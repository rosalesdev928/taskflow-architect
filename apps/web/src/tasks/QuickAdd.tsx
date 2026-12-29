import { Plus } from 'lucide-react';
import { type FormEvent, useRef } from 'react';
import { t } from '../i18n';
import { ErrorNotice } from '../ui';
import { describeCreateError } from './TaskDialog';
import { useCreateTask } from './useCreateTask';

/** Several tasks in a row: type, Enter, type. */
export function QuickAdd({ projectId }: { projectId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const create = useCreateTask(() => {
    if (input.current) input.current.value = '';
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const title = input.current?.value.trim();
    if (title && !create.isPending) create.mutate({ title, projectId });
  }

  return (
    <form className="quick-add" onSubmit={submit}>
      <input
        ref={input}
        aria-label={t.tasks.quickAddLabel}
        placeholder={t.tasks.quickAdd}
        maxLength={200}
        autoComplete="off"
        readOnly={create.isPending}
      />
      <button type="submit" className="icon">
        <Plus aria-hidden="true" />
        <span className="visually-hidden">{t.tasks.add}</span>
      </button>
      {create.isError && <ErrorNotice>{describeCreateError(create.error)}</ErrorNotice>}
    </form>
  );
}
