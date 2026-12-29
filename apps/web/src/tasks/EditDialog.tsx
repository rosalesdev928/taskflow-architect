import { useLayoutEffect, useRef } from 'react';
import type { Task } from '../api';
import { EditTask } from './EditTask';

interface EditDialogProps {
  task: Task;
  announce: (message: string) => void;
  onClose: () => void;
  focusTask: (taskId: string) => void;
}

/** Outside the lists, so the draft survives if the task changes column or leaves the filter. */
export function EditDialog({ task, announce, onClose, focusTask }: EditDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const restoreFocus = useRef(() => focusTask(task.id));

  useLayoutEffect(() => {
    dialog.current?.showModal();
    return () => queueMicrotask(restoreFocus.current);
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="edit-title" onClose={onClose}>
      <h2 id="edit-title">Editar tarea</h2>
      <EditTask
        task={task}
        announce={announce}
        onCancel={onClose}
        onSaved={() => {
          announce('Guardamos los cambios.');
          onClose();
        }}
      />
    </dialog>
  );
}
