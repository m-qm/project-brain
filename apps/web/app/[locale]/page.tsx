import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { isAppLocale } from "@/i18n/routing";
import { pageMeta } from "@/lib/site";
import { SiteNav } from "../components/SiteNav";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMeta("/", t("homeTitle"), t("homeDescription"), isAppLocale(locale) ? locale : "en");
}

export default async function HomePage() {
  const t = await getTranslations("home");

  return (
    <div className="page-shell page-shell-minimal">
      <SiteNav />
      <section className="hero hero-minimal">
        <div className="hero-inner hero-inner-narrow">
          <h1 className="hero-title hero-title-plain">{t("title")}</h1>
          <p className="hero-lead">{t("interface")}</p>
          <p className="home-hero-audience">{t("audience")}</p>
          <h2 className="home-hero-category">{t("category")}</h2>
          <p className="hero-examples">{t("examples")}</p>
          <Link className="btn home-text-cta" href="/login">
            {t("textCta")}
          </Link>
          <video
            controls
            preload="metadata"
            playsInline
            aria-label="Agent KBase demo video"
            style={{ width: "100%", maxWidth: 720, marginTop: 32, borderRadius: 8 }}
          >
            <source src="/1-agentkbase-demo-v2-ab4c0452.mp4" type="video/mp4" />
          </video>
        </div>
      </section>
      <section className="home-folder">
        <div className="hero-inner hero-inner-narrow">
          <p className="home-folder-kicker">{t("folderKicker")}</p>
          <p className="home-folder-lead">{t("folderLead")}</p>
          <pre className="home-folder-tree home-folder-tree-wide">{t("folderTree")}</pre>
          <pre className="home-folder-tree home-folder-tree-narrow">{t("folderTreeNarrow")}</pre>
          <pre className="home-folder-tree home-folder-cmd">{t("folderCmd")}</pre>
          <p className="home-folder-close">{t("folderClose")}</p>
        </div>
      </section>
    </div>
  );
}
