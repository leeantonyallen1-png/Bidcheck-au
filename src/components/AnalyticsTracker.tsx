"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { rememberAttribution, trackEvent } from "@/lib/analytics";

export function AnalyticsTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    rememberAttribution(searchParams, document.referrer);
    trackEvent("pageview", { path: pathname || "/" });
  }, [pathname, searchParams]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a");
      if (!link) return;
      const href = link.getAttribute("href") || "";
      if (href === "/sample" || href.startsWith("/sample?")) {
        trackEvent("sample_open", { path: window.location.pathname || "/" });
      }
      if (/^https:\/\/(www\.)?anaxabids\.com\.au\b/i.test(href)) {
        trackEvent("anaxa_click", { path: window.location.pathname || "/" });
      }
      if (href.startsWith("mailto:support@bidcheck.au")) {
        trackEvent("support_contact", { path: window.location.pathname || "/" });
      }
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  return null;
}
