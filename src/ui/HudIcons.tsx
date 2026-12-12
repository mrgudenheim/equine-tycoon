/**
 * Bespoke Storybook Botanical Ligne Claire SVG HUD Icons.
 * Drawn with warm sepia ink (#403226) and warm sunlit watercolor-ink fills
 * to match the procedural isometric world art.
 */

const INK = '#403226';

export function HeraldicCrestIcon() {
  return (
    <svg
      className="hud-crest-svg"
      viewBox="0 0 52 60"
      width="48"
      height="55"
      aria-hidden="true"
    >
      {/* Outer cream & brass-rimmed heraldic shield */}
      <path
        d="M26 3 L47 9.5 L47 28 C47 41.5 38.5 51 26 57 C13.5 51 5 41.5 5 28 L5 9.5 Z"
        fill="#d4c7a5"
        stroke={INK}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Inner forest-green heraldic field */}
      <path
        d="M26 7.5 L42.8 12.8 L42.8 27.6 C42.8 38.6 35.8 46.8 26 52 C16.2 46.8 9.2 38.6 9.2 27.6 L9.2 12.8 Z"
        fill="#396643"
        stroke="#274a30"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Subtle top-left sunlit highlight sheen */}
      <path
        d="M26 8.5 L10.2 13.4 L10.2 27.5 C10.2 34.5 13.2 40.5 18 45.2 C16.5 35 18.5 20.5 26 8.5 Z"
        fill="rgba(255, 248, 224, 0.14)"
      />
      {/* Sculpted antique-gold horseshoe */}
      <path
        d="M17.5 16.5 C15 20.8 14.5 28.5 16.5 35.2 C18.2 40.8 21.8 43.8 26 43.8 C30.2 43.8 33.8 40.8 35.5 35.2 C37.5 28.5 37 20.8 34.5 16.5 L30.2 18.2 C32 21.6 32.3 28 31 33.2 C29.9 37.2 28.1 39 26 39 C23.9 39 22.1 37.2 21 33.2 C19.7 28 20 21.6 21.8 18.2 Z"
        fill="#e2c36b"
        stroke={INK}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Horseshoe nail dots */}
      <circle cx="17.8" cy="24.5" r="1.15" fill={INK} />
      <circle cx="18.2" cy="31.2" r="1.15" fill={INK} />
      <circle cx="20.6" cy="37.2" r="1.15" fill={INK} />
      <circle cx="34.2" cy="24.5" r="1.15" fill={INK} />
      <circle cx="33.8" cy="31.2" r="1.15" fill={INK} />
      <circle cx="31.4" cy="37.2" r="1.15" fill={INK} />
    </svg>
  );
}

export function StarRatingIcon() {
  return (
    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
      <path
        d="M10 1.8 L12.5 7 L18.2 7.7 L14 11.6 L15.1 17.3 L10 14.5 L4.9 17.3 L6 11.6 L1.8 7.7 L7.5 7 Z"
        fill="#e7bd4c"
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CalendarMiniIcon() {
  return (
    <svg viewBox="0 0 18 18" width="13" height="13" aria-hidden="true">
      <rect x="2" y="3.5" width="14" height="12.5" rx="2" fill="#f7f2e4" stroke={INK} strokeWidth="1.2" />
      <rect x="2" y="3.5" width="14" height="4" rx="1.5" fill="#a93c33" stroke={INK} strokeWidth="1.1" />
      <line x1="5.5" y1="2" x2="5.5" y2="5" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      <line x1="12.5" y1="2" x2="12.5" y2="5" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      <rect x="5" y="9.5" width="2.2" height="2" fill="#8c7a62" />
      <rect x="8.5" y="9.5" width="2.2" height="2" fill="#8c7a62" />
      <rect x="5" y="12.6" width="2.2" height="2" fill="#8c7a62" />
    </svg>
  );
}

export function GuestsMiniIcon() {
  return (
    <svg viewBox="0 0 20 18" width="14" height="13" aria-hidden="true">
      <circle cx="7.5" cy="5.5" r="2.8" fill="#5e5244" />
      <path d="M2.5 15.5 C2.5 11.5 5 9.8 7.5 9.8 C10 9.8 12.5 11.5 12.5 15.5 Z" fill="#5e5244" />
      <circle cx="13.8" cy="6.6" r="2.2" fill="#7c6e5c" />
      <path d="M10.8 15.5 C11 12.6 12.4 11 14.3 11 C16.2 11 17.8 12.5 18 15.5 Z" fill="#7c6e5c" />
    </svg>
  );
}

export function RibbonHorsesIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Warm bay horse head & arched neck */}
      <path
        d="M8 25 L10 15.5 C10.6 12 13.5 8.5 17 6.8 L17.8 3.6 L20.4 6.2 L22.5 4.2 L22.2 7.6 C24.5 9.2 26 12.6 25.4 15.6 C24.9 17.8 23 18.8 21.3 18.2 L19.6 16.4 L19.4 25 Z"
        fill="#9a5c36"
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* Dark mane crest */}
      <path
        d="M17.2 6.8 C13.2 8.2 10.2 12 8.6 16.5 L10.8 16.8 C12.4 12.6 14.8 9.8 18 8.4 Z"
        fill="#3b261b"
        stroke={INK}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
      {/* White blaze & warm eye */}
      <path d="M22.2 10 L24.2 14.2" stroke="#f7f2e4" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="20.4" cy="10.8" r="1.05" fill="#231810" />
      {/* Leather bridle cheek strap */}
      <path d="M17.5 13 L24.2 15.5" stroke="#5e371f" strokeWidth="1.0" />
    </svg>
  );
}

export function RibbonStaffIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Equestrian shoulders & collar */}
      <path
        d="M6.5 25.5 C6.8 19.6 10.6 17 16 17 C21.4 17 25.2 19.6 25.5 25.5 Z"
        fill="#4f748f"
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M13 17.5 L16 21.5 L19 17.5 Z" fill="#f7f2e4" stroke={INK} strokeWidth="0.8" />
      {/* Face */}
      <circle cx="16" cy="12" r="4.6" fill="#efd0ae" stroke={INK} strokeWidth="1.15" />
      {/* Classic velvet riding helmet & visor */}
      <path
        d="M11 11.2 C11 6.5 13.2 4.4 16 4.4 C18.8 4.4 21 6.5 21 11.2 Z"
        fill="#2e3e4d"
        stroke={INK}
        strokeWidth="1.15"
      />
      <path d="M10.4 11.2 L22.4 11.2" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function RibbonFeedIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Golden wheat / hay sheaf poking from top */}
      <path
        d="M13 9 L10.5 4 M16 8.5 L16 3.5 M19 9 L21.5 4.2"
        stroke="#cfa142"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      {/* Tied burlap feed sack */}
      <path
        d="M12 9.5 C8.2 12.2 6.8 18.2 8.2 22.8 C9.2 25.2 22.8 25.2 23.8 22.8 C25.2 18.2 23.8 12.2 20 9.5 L21.4 6.5 L10.6 6.5 Z"
        fill="#d6b47c"
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* Twine tie ribbon */}
      <path d="M11.6 10.2 L20.4 10.2" stroke="#8c582b" strokeWidth="2.0" strokeLinecap="round" />
      {/* Subtle sack grain emblem */}
      <path d="M14 15.5 C16 14.5 18 15.5 16 19.5" fill="none" stroke="#9e7844" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function RibbonBoardIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Classic dusty-crimson gambrel barn icon */}
      <path
        d="M6.5 13 L10 7.2 L16 4.2 L22 7.2 L25.5 13 L25.5 24.5 L6.5 24.5 Z"
        fill="#a93c33"
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {/* Cedar roof trim */}
      <path
        d="M4.8 13.6 L9.5 6.8 L16 3.6 L22.5 6.8 L27.2 13.6"
        fill="none"
        stroke="#7a5e44"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Cream X-braced barn doors */}
      <rect x="11.5" y="14.5" width="9" height="10" fill="#8c2e26" stroke="#f0ead9" strokeWidth="1.2" />
      <path d="M11.8 14.8 L20.2 24.2 M20.2 14.8 L11.8 24.2" stroke="#f0ead9" strokeWidth="1.05" />
      {/* Loft square */}
      <rect x="14" y="8.6" width="4" height="3.6" fill="#4f221b" stroke="#f0ead9" strokeWidth="0.9" />
    </svg>
  );
}

export function RibbonEventsIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      <rect x="5.5" y="5.5" width="21" height="19" rx="2.4" fill="#f7f2e4" stroke={INK} strokeWidth="1.25" />
      <path
        d="M5.5 8 C5.5 6.5 6.5 5.5 8 5.5 L24 5.5 C25.5 5.5 26.5 6.5 26.5 8 L26.5 11.2 L5.5 11.2 Z"
        fill="#a93c33"
        stroke={INK}
        strokeWidth="1.15"
      />
      <line x1="11" y1="3.4" x2="11" y2="7.2" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
      <line x1="21" y1="3.4" x2="21" y2="7.2" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
      {/* Event calendar cells */}
      <rect x="9" y="14" width="3.4" height="3" rx="0.5" fill="#b8a88d" />
      <rect x="14.3" y="14" width="3.4" height="3" rx="0.5" fill="#d9b04c" />
      <rect x="19.6" y="14" width="3.4" height="3" rx="0.5" fill="#b8a88d" />
      <rect x="9" y="19" width="3.4" height="3" rx="0.5" fill="#b8a88d" />
      <rect x="14.3" y="19" width="3.4" height="3" rx="0.5" fill="#4a7a52" />
      <rect x="19.6" y="19" width="3.4" height="3" rx="0.5" fill="#b8a88d" />
    </svg>
  );
}

export function RibbonGoalsIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Oak clipboard */}
      <rect x="7" y="5" width="18" height="20.5" rx="2" fill="#b58656" stroke={INK} strokeWidth="1.25" />
      <rect x="9.5" y="7.8" width="13" height="15.2" rx="1" fill="#f7f2e4" stroke={INK} strokeWidth="0.9" />
      {/* Brass top clip */}
      <rect x="12" y="3.2" width="8" height="3.6" rx="1.2" fill="#d9b04c" stroke={INK} strokeWidth="1.0" />
      {/* Green checkmarks */}
      <path d="M11.6 12.5 L13.1 14 L15.8 11" fill="none" stroke="#396b43" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="17.2" y1="12.8" x2="20.6" y2="12.8" stroke="#7d6b56" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M11.6 18.2 L13.1 19.7 L15.8 16.7" fill="none" stroke="#396b43" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="17.2" y1="18.5" x2="20.6" y2="18.5" stroke="#7d6b56" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export function RibbonInspectIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Wooden magnifying glass handle */}
      <line x1="18.5" y1="17.5" x2="25.5" y2="24.2" stroke={INK} strokeWidth="4.2" strokeLinecap="round" />
      <line x1="18.5" y1="17.5" x2="25.5" y2="24.2" stroke="#9e6d41" strokeWidth="2.3" strokeLinecap="round" />
      {/* Brass rim & clear aqua lens */}
      <circle cx="13.8" cy="12.5" r="7.2" fill="#b4dde4" stroke="#857865" strokeWidth="2.4" />
      <circle cx="13.8" cy="12.5" r="7.2" fill="none" stroke={INK} strokeWidth="1.15" />
      <path d="M10.5 9.8 C11.4 8.2 13.2 7.6 14.8 7.8" fill="none" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function RibbonBulldozeIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Vintage yellow bulldozer body & cab */}
      <path d="M7 11 L15 11 L16.5 15 L23 15 L23 20.5 L6.5 20.5 Z" fill="#e2b444" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
      <rect x="8.8" y="6.5" width="7.2" height="5.5" rx="1" fill="#a8d1db" stroke={INK} strokeWidth="1.1" />
      <line x1="8" y1="6.5" x2="16.8" y2="6.5" stroke="#c9962b" strokeWidth="2.0" strokeLinecap="round" />
      {/* Front curved dozer blade */}
      <path d="M23.2 17.5 L26 17.5 C27.2 15.2 27.6 12.6 26.8 11.4 L28.2 11.4 C29 14.4 28.4 20 26.5 22.5 L23.5 22.5" fill="#c7952d" stroke={INK} strokeWidth="1.15" strokeLinejoin="round" />
      {/* Caterpillar treads */}
      <rect x="6" y="19.6" width="16.2" height="4.8" rx="2.4" fill="#52493f" stroke={INK} strokeWidth="1.15" />
      <circle cx="9.2" cy="22" r="1.2" fill="#b8aa95" />
      <circle cx="14.1" cy="22" r="1.2" fill="#b8aa95" />
      <circle cx="19" cy="22" r="1.2" fill="#b8aa95" />
    </svg>
  );
}

export function RibbonRoofCutawayIcon() {
  return (
    <svg viewBox="0 0 32 28" width="28" height="24" aria-hidden="true">
      {/* Exposed barn walls with golden straw interior */}
      <path d="M8 14 L8 24 L17 26.5 L25 22.5 L25 13 L17 16.5 Z" fill="#e5c882" stroke={INK} strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M8 14 L17 17.5 L17 26.5 L8 23.5 Z" fill="#b5493e" stroke={INK} strokeWidth="1.1" strokeLinejoin="round" />
      {/* Lifted cutaway shingled roof floating cleanly above */}
      <path
        d="M5 12 L15 5 L27.5 10.5 L17.5 16 Z"
        fill="#a88464"
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M15 5 L27.5 10.5 L17.5 16 Z" fill="#8a6a4e" stroke={INK} strokeWidth="1.0" strokeLinejoin="round" />
    </svg>
  );
}
