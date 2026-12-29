import { X } from 'lucide-react';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { t } from './i18n';

interface Notice {
  text: string;
  isError: boolean;
}

const SUCCESS_MS = 5_000;
const NotifyContext = createContext<(text: string, isError?: boolean) => void>(() => {});

/** Tells the result of an action. Failures stay until the user closes them. */
export const useNotify = () => useContext(NotifyContext);

export function Notifications({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = setTimeout(() => setNotice(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  return (
    <NotifyContext value={(text, isError = false) => setNotice({ text, isError })}>
      {children}
      <div className="toasts">
        <div role="status">
          {notice && !notice.isError && <p className="toast">{notice.text}</p>}
        </div>
        {notice?.isError && (
          <div className="toast toast-error" role="alert">
            <p>{notice.text}</p>
            <button type="button" className="icon" onClick={() => setNotice(null)}>
              <X aria-hidden="true" />
              <span className="visually-hidden">{t.common.closeNotice}</span>
            </button>
          </div>
        )}
      </div>
    </NotifyContext>
  );
}
