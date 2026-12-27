import { APP_NAME } from "@shared/brand";

/** The compact sidebar keeps the BERCA seal. The full lockup adds RADAR. */
export function BrandMark() {
  return (
    <div
      role="img"
      aria-label={`BERCA ${APP_NAME}`}
      className="flex shrink-0 items-center gap-3"
    >
      <img src="/favicon.svg" alt="" width={44} height={44} />
      <svg
        aria-hidden="true"
        viewBox="0 0 162 32"
        className="w-[122px] text-[#0b2a6f] dark:text-foreground group-data-[collapsible=icon]:hidden"
        fill="currentColor"
        fillRule="evenodd"
      >
        <path d="M1 31V1h15c7 0 11.5 4 11.5 10.3 0 4.5-2.2 7.8-6.4 9.5L29 31h-8.5l-7-9.3H8V31Zm7-15.4h7.6c3.1 0 4.8-1.5 4.8-4.2s-1.7-4.2-4.8-4.2H8Z" />
        <path d="M30 31 43.6 1h7L64 31h-7.6l-2.6-6H40l-2.6 6Zm12.5-12h8.8L47 8.8Z" />
        <path d="M67 31V1h12.5C90 1 96 7.3 96 16S90 31 79.5 31Zm7-6.3h5.4c6.1 0 9.4-3.4 9.4-8.7s-3.3-8.7-9.4-8.7H74Z" />
        <g className="text-brand-bright">
          <path d="M79 16 91 4l-8 14Z" />
          <circle cx="80" cy="16" r="3" />
        </g>
        <path
          transform="translate(67)"
          d="M30 31 43.6 1h7L64 31h-7.6l-2.6-6H40l-2.6 6Zm12.5-12h8.8L47 8.8Z"
        />
        <path
          transform="translate(133)"
          d="M1 31V1h15c7 0 11.5 4 11.5 10.3 0 4.5-2.2 7.8-6.4 9.5L29 31h-8.5l-7-9.3H8V31Zm7-15.4h7.6c3.1 0 4.8-1.5 4.8-4.2s-1.7-4.2-4.8-4.2H8Z"
        />
      </svg>
    </div>
  );
}
