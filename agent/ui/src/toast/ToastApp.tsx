// Small notice in the corner of the screen (heads-up before an allow window ends, timers, new apps).
import { useEffect, useState } from "react";
import { api, onEvent, type Toast } from "../api";

export function ToastApp() {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    void api.toastCurrent().then(setToast);
    const un = onEvent<Toast>("toast:show", setToast);
    return () => void un.then((f) => f());
  }, []);

  if (!toast) return null;
  return (
    <div className="toast">
      <svg className="toast-dam" viewBox="0 0 48 64" aria-hidden="true">
        <path className="water" d="M0 26q6-4 12 0t12 0V64H0z" />
        <path className="stone" d="M19 14h10c0 20 6 36 16 50H16z" />
        <path className="joint" d="M20 26h11M19 38h15M18 50h21" />
      </svg>
      <strong>{toast.title}</strong>
      <p className="muted">{toast.body}</p>
      <div className="row" style={{ justifyContent: "flex-end" }}>
        {toast.action && (
          <button className="btn-primary small-btn" onClick={() => void api.toastDismiss(toast.action)}>
            Mở
          </button>
        )}
        <button className="btn-quiet small-btn" onClick={() => void api.toastDismiss(null)}>
          Đóng
        </button>
      </div>
    </div>
  );
}
