// reset.html: where the link in Supabase's password e-mail lands. The access token stays in this script's
// memory only: it is taken out of the address bar at once, and never stored or logged.
import { parseAuthHash } from "./authHash";

const EXPIRED = "Liên kết đã hết hạn hoặc không đúng. Mở app DopaDam, bấm Quên mật khẩu để nhận thư mới.";
const DONE = "Đã đổi mật khẩu. Quay lại DopaDam và đăng nhập bằng mật khẩu mới.";
const FAILED = "Chưa đổi được mật khẩu, thử lại sau ít phút.";

interface Server {
  url: string;
  key: string;
}

const link = parseAuthHash(location.hash);
history.replaceState(null, "", location.pathname + location.search);

const app = document.getElementById("app")!;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: object, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

function say(text: string): void {
  app.replaceChildren(element("p", { id: "result", textContent: text }));
}

async function loadServer(): Promise<Server | null> {
  try {
    const res = await fetch("app-config.json", { cache: "no-store" });
    if (!res.ok) return null;
    const config = (await res.json()) as { supabaseUrl?: unknown; supabaseAnonKey?: unknown };
    const { supabaseUrl: url, supabaseAnonKey: key } = config;
    return typeof url === "string" && url.startsWith("https://") && typeof key === "string" && key ? { url, key } : null;
  } catch {
    return null;
  }
}

function showForm(token: string): void {
  let server = loadServer();
  const field = (id: string, label: string) => {
    const input = element("input", { id, type: "password", autocomplete: "new-password", required: true });
    return { input, row: element("label", { className: "field" }, document.createTextNode(label), input) };
  };
  const first = field("password", "Mật khẩu mới (ít nhất 6 ký tự)");
  const second = field("repeat", "Nhập lại mật khẩu mới");
  const show = element("input", { id: "show", type: "checkbox" });
  show.addEventListener("change", () => {
    for (const { input } of [first, second]) input.type = show.checked ? "text" : "password";
  });
  const toggle = element("label", { className: "row" }, show, document.createTextNode("Hiện mật khẩu"));
  const submit = element("button", { className: "btn-primary", type: "submit", textContent: "Đổi mật khẩu" });
  const notice = element("p", { id: "notice", className: "notice", hidden: true });
  notice.setAttribute("role", "status");
  const detail = element("p", { id: "detail", className: "meta", hidden: true });
  const form = element("form", { className: "card grid-form", noValidate: true }, first.row, second.row, toggle, submit, notice, detail);

  const complain = (text: string, fromServer = "") => {
    notice.textContent = text;
    notice.hidden = false;
    detail.textContent = fromServer;
    detail.hidden = !fromServer;
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const password = first.input.value;
    if ([...password].length < 6) return complain("Mật khẩu cần ít nhất 6 ký tự.");
    if (password !== second.input.value) return complain("Hai lần nhập chưa giống nhau.");
    notice.hidden = detail.hidden = true;
    submit.disabled = true;
    try {
      const to = await server;
      if (!to) {
        server = loadServer(); // the next try asks for the file again
        return complain(FAILED);
      }
      const res = await fetch(`${to.url}/auth/v1/user`, {
        method: "PUT",
        headers: { apikey: to.key, authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) return say(DONE);
      if (res.status === 401 || res.status === 403) return say(EXPIRED);
      const body = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
      const message = [body.error_description, body.msg, body.message, body.error].find((m) => typeof m === "string");
      complain(FAILED, (message as string | undefined) ?? "");
    } catch {
      complain(FAILED);
    } finally {
      submit.disabled = false;
    }
  });
  app.replaceChildren(form);
}

if (link.kind === "token") showForm(link.accessToken);
else say(EXPIRED);
