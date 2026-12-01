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
          <p className="hero-examples">{t("examples")}</p>
          <Link className="btn home-text-cta" href="/login">
            {t("textCta")}
          </Link>
          <video
            className="home-demo"
            controls
            preload="metadata"
            playsInline
            poster="/media/agentkbase-demo-poster.jpg"
            width={1280}
            height={720}
          >
            <source src="/media/agentkbase-demo.mp4" type="video/mp4" />
          </video>
        </div>
      </section>
    </div>
  );
}
