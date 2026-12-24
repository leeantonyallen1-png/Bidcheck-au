import { HomeApp } from "@/components/home-app";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";

export default function HomePage() {
  return (
    <div className="site-shell">
      <SiteHeader />
      <HomeApp />
      <SiteFooter />
    </div>
  );
}
