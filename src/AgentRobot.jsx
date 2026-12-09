import React, { useId } from "react";

export default function AgentRobot({ state = "ready", compact = false }) {
  const gradient = `agent-shell-${useId().replace(/:/g, "")}`;
  return (
    <div
      className={`yaku-robot yaku-robot--${state}${compact ? " yaku-robot--compact" : ""}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 280 240" fill="none">
        <defs>
          <linearGradient
            id={gradient}
            x1="81"
            y1="48"
            x2="206"
            y2="209"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#FFFFFF" />
            <stop offset="1" stopColor="#BDEDE3" />
          </linearGradient>
        </defs>
        <ellipse
          cx="140"
          cy="219"
          rx="61"
          ry="9"
          fill="#0B7C70"
          opacity=".12"
        />
        <g className="yaku-robot__float">
          <path
            d="M140 54V34"
            stroke="#238C7F"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <circle
            className="yaku-robot__signal"
            cx="140"
            cy="27"
            r="10"
            fill="#80E3C2"
            stroke="#F3FFFC"
            strokeWidth="5"
          />
          <path
            d="M68 94C49 93 43 107 50 127L69 138M211 94C230 93 236 107 229 127L210 138"
            fill="#58BBA8"
            stroke="#298F80"
            strokeWidth="3"
          />
          <rect
            x="67"
            y="52"
            width="147"
            height="113"
            rx="42"
            fill={`url(#${gradient})`}
            stroke="#9BD1C4"
            strokeWidth="3"
          />
          <path
            d="M88 68C100 61 111 61 122 61"
            stroke="white"
            strokeWidth="5"
            strokeLinecap="round"
            opacity=".9"
          />
          <rect x="81" y="77" width="119" height="65" rx="26" fill="#103F43" />
          <path
            d="M91 92C105 82 127 82 139 85"
            stroke="#3B7272"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <g className="yaku-robot__eyes" fill="#A8F7DA">
            <rect x="105" y="99" width="13" height="21" rx="6.5" />
            <rect x="163" y="99" width="13" height="21" rx="6.5" />
          </g>
          <path
            className="yaku-robot__smile"
            d="M132 122Q140 130 148 122"
            stroke="#A8F7DA"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="94" cy="123" r="4" fill="#78D7BB" opacity=".35" />
          <circle cx="187" cy="123" r="4" fill="#78D7BB" opacity=".35" />
          <path
            d="M100 165H181L188 186C191 199 182 209 169 209H111C98 209 90 199 93 186L100 165Z"
            fill={`url(#${gradient})`}
            stroke="#9BD1C4"
            strokeWidth="3"
          />
          <path
            d="M140 177C136 183 130 188 130 193A10 10 0 0 0 150 193C150 188 144 183 140 177Z"
            fill="#168F80"
          />
          <path
            d="M135 193Q135 198 140 198"
            stroke="#A8F7DA"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M92 178L76 188M188 178L204 188"
            stroke="#55AA99"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <circle cx="193" cy="66" r="5" fill="#F3BB6F" />
        </g>
        {!compact && (
          <g stroke="#55B59F" strokeLinecap="round">
            <path
              d="M38 65V77M32 71H44M237 161V171M232 166H242"
              strokeWidth="2"
            />
            <circle cx="233" cy="59" r="4" fill="#A2DECA" stroke="none" />
            <circle cx="43" cy="168" r="3" fill="#F3BB6F" stroke="none" />
            <path
              d="M213 198Q226 191 232 182"
              strokeWidth="2"
              strokeDasharray="3 6"
            />
          </g>
        )}
      </svg>
    </div>
  );
}
