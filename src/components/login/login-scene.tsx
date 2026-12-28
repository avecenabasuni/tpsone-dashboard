import { useState } from "react";
import radar from "./radar.webp";
import "./login-scene.css";

export function LoginScene() {
  const [ready, setReady] = useState(false);
  return (
    <aside className="login-scene">
      <div className="login-art" aria-hidden="true">
        <img
          src={radar}
          alt=""
          width="1404"
          height="1620"
          onLoad={() => setReady(true)}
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
                stroke="#fff2b7"
                d="M145 695C235 675 276 663 256 643S280 611 367 586S370 557 425 542"
              />
              <path
                pathLength="100"
                stroke="#ccfff9"
                d="M401 714C362 665 408 645 428 617S400 563 425 542"
              />
              <path
                pathLength="100"
                stroke="#e5faff"
                d="M608 713C575 676 691 655 482 600C393 568 487 556 425 542"
              />
            </g>
            <g transform="translate(456 356)">
              <g className="login-sweep">
                <path
                  d="M0 0L423 -197A467 467 0 0 1 467 0Z"
                  fill="url(#login-beam)"
                />
                <path d="M0 0H467" stroke="#edffff" strokeWidth="2.5" />
              </g>
              <circle className="login-ring" r="330" />
              <circle className="login-ring" r="330" />
              <circle className="login-beacon" r="6" fill="#fff5cd" />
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
