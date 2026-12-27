/** Visor and paired circuit traces on the same grid as the app icons. */
export function RadarAiMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <g
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 8V6L6.5 3.5M15 8V6l2.5-2.5M12 8V2" />
        <path
          d="M2 14.5C2 10.4 4.8 8 9 8h6c4.2 0 7 2.4 7 6.5S19.2 21 15 21H9c-4.2 0-7-2.4-7-6.5Z"
          fill="currentColor"
          fillOpacity=".12"
        />
      </g>
      <g fill="currentColor">
        <circle cx="6" cy="3.5" r="1.5" />
        <circle cx="18" cy="3.5" r="1.5" />
        <circle cx="12" cy="2" r="1.5" />
        <path
          fillRule="evenodd"
          d="M8.5 11h7a3.5 3.5 0 0 1 0 7h-7a3.5 3.5 0 0 1 0-7Zm0 2.5a1 1 0 0 1 2 0v2a1 1 0 0 1-2 0Zm5 0a1 1 0 0 1 2 0v2a1 1 0 0 1-2 0Z"
        />
      </g>
    </svg>
  );
}
