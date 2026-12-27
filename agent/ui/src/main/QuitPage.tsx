import { api } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { PageHead } from "../components/ui";
import { useNavigate } from "./context";

/** Reached from the tray menu: quitting turns desktop protection off, so it needs the confirmation. */
export function QuitPage() {
  const navigate = useNavigate();
  const { submit, error, dialog } = useSubmit();
  return (
    <>
      <PageHead title="Thoát DopaDam" onBack={() => navigate({ tab: "me", view: "data" })} />
      <section className="card">
      <p className="muted">
        Khi thoát, các chương trình trên máy tính sẽ không bị cảnh báo nữa và extension trình duyệt chạy riêng cho đến khi DopaDam mở
        lại.
      </p>
      <ErrorBanner error={error} />
      <div className="row">
        <button className="btn-primary" onClick={() => navigate({ tab: "dam" })}>
          Giữ DopaDam chạy
        </button>
        <button
          className="btn-quiet"
          onClick={() => void submit("Thoát DopaDam: máy tính không được bảo vệ cho đến khi mở lại.", (c) => api.quitAgent(c))}
        >
          Thoát
        </button>
      </div>
      </section>
      {dialog}
    </>
  );
}
