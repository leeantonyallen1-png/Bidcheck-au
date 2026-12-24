import { BIDCHECK_MARK_PATHS } from "@/lib/bidcheck-mark";

const NAVY = "#0F172A";
const AMBER = "#EA580C";

export function BidCheckMark({
  className,
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="104 246 236 214"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <path fill={NAVY} d={BIDCHECK_MARK_PATHS.upperB} />
      <path fill={NAVY} d={BIDCHECK_MARK_PATHS.lowerB} />
      <path fill={NAVY} d={BIDCHECK_MARK_PATHS.check} />
      <path fill={AMBER} d={BIDCHECK_MARK_PATHS.checkTip} />
    </svg>
  );
}

export function BidCheckLogo({
  caption = true,
  captionHref,
}: {
  caption?: boolean;
  captionHref?: string;
}) {
  return (
    <span className="brand-lockup">
      <BidCheckMark className="brand-logo-mark" />
      <span className="brand-copy">
        <strong>
          <span className="brand-name">BidCheck</span>
          <span className="brand-au">AU</span>
        </strong>
        {caption ? (
          captionHref ? (
            <a
              className="brand-by"
              href={captionHref}
              target="_blank"
              rel="noopener noreferrer"
            >
              by Anaxa
            </a>
          ) : (
            <span className="brand-by">by Anaxa</span>
          )
        ) : null}
      </span>
    </span>
  );
}
