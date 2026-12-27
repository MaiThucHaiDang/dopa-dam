// "Canh giữ": what the dam holds back (programs, websites) and when it gets stricter.
import { PageHead, Segments } from "../components/ui";
import { Layers } from "../lib/anim";
import type { GuardView } from "../routes";
import { AppsPage } from "./AppsPage";
import { useNavigate } from "./context";
import { RiskCard } from "./RiskCard";
import { SitesPage } from "./SitesPage";

export function GuardPage({ view }: { view: GuardView }) {
  const navigate = useNavigate();
  return (
    <div className="page">
      <PageHead title="Canh giữ" sub="Chương trình và trang web nào phải đứng trước tường đá." />
      <Segments<GuardView>
        label="Canh giữ"
        value={view}
        options={[
          ["programs", "Chương trình"],
          ["sites", "Trang web"],
          ["risk", "Giờ nguy cơ"],
        ]}
        onChange={(v) => navigate({ tab: "guard", view: v })}
      />
      <Layers id={view} className="swap">
        <div className="stack">
          {view === "programs" && <AppsPage />}
          {view === "sites" && <SitesPage />}
          {view === "risk" && <RiskCard />}
        </div>
      </Layers>
    </div>
  );
}
