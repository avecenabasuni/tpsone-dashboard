import { useTheme } from "next-themes";
import { useState } from "react";
import radar from "./radar.webp";
import radarDark from "./radar-dark.webp";
import "./login-scene.css";

export function LoginScene() {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const [ready, setReady] = useState(false);
  return (
    <aside className="login-scene">
      <div className="login-art" aria-hidden="true">
        <img
          src={radar}
          alt=""
          width="1167"
          height="1347"
          fetchPriority={dark ? "low" : "high"}
          onLoad={() => !dark && setReady(true)}
        />
        <img
          src={radarDark}
          alt=""
          width="1168"
          height="1347"
          fetchPriority={dark ? "high" : "low"}
          onLoad={() => dark && setReady(true)}
        />
        {ready && (
          <svg
            viewBox="0 0 780 900"
            aria-hidden="true"
            className="absolute inset-0 w-full motion-reduce:hidden"
          >
            <defs>
              <linearGradient id="login-beam" x2="0" y2="1">
                <stop stopColor="#c3fffe" stopOpacity="0" />
                <stop offset="1" stopColor="#ddffff" stopOpacity=".48" />
              </linearGradient>
            </defs>
            <g className="login-trails" fill="none" strokeLinecap="round">
              <path
                pathLength="100"
                stroke="#e3ecff"
                d="M145 695C235 675 276 663 257 643S280 611 367 586S370 557 424 542"
              />
              <path
                pathLength="100"
                stroke="#ccfff9"
                d="M401 714C353 651 433 644 437 599C439 578 409 561 424 542"
              />
              <path
                pathLength="100"
                stroke="#e5faff"
                d="M605 715C560 676 698 661 504 606C396 574 489 558 425 542"
              />
            </g>
            <g transform="translate(455 356)">
              <g className="login-sweep">
                <path
                  d="M0 0L423 -197A467 467 0 0 1 467 0Z"
                  fill="url(#login-beam)"
                />
                <path d="M0 0H467" stroke="#edffff" strokeWidth="2.5" />
              </g>
              <circle className="login-ring" r="330" />
              <circle className="login-ring" r="330" />
              <circle className="login-beacon" r="6" fill="#efffff" />
            </g>
          </svg>
        )}
      </div>
      <div className="login-caption">
        <p className="font-[650] tracking-tight">
          Apa yang masuk radar hari ini?
        </p>
        <p className="mt-4 max-w-[49ch] text-[#d1e5ff] text-lg leading-normal">
          Pantau aktivitas harian, progres project, dan capaian KPI bersama tim
          PS, TPS, dan Marketing.
        </p>
      </div>
    </aside>
  );
}
