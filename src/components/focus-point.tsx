import { useId } from "react";

export function FocusPoint() {
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="pointer-events-none absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 text-primary"
    >
      <defs>
        <linearGradient id={id} x1="20%" y1="0%" x2="75%" y2="100%">
          <stop stopColor="#508efc" />
          <stop offset=".5" stopColor="#1754cf" />
          <stop offset="1" stopColor="#0a329a" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="8.3" fill="white" />
      <path
        d="M2.75 7.58C5.57 1.58 13.67 0 18.59 4.15M21.25 16.42C18.43 22.42 10.33 24 5.41 19.85"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="5.8" fill={`url(#${id})`} />
    </svg>
  );
}
