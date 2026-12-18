// The window that lights up when the older person checks in. The one signature element.
// Its lit and unlit looks live in app/globals.css.

export function Window({ lit, className = "" }: { lit: boolean; className?: string }) {
  return (
    <div className={`window${lit ? " is-lit" : ""} ${className}`}>
      <svg viewBox="0 0 200 252" aria-hidden="true" focusable="false">
        <path className="w-frame" d="M18 238V102a82 82 0 0 1 164 0v136z" />
        <path className="w-glass" d="M32 232V102a68 68 0 0 1 136 0v130z" />
        <g className="w-frost">
          <circle cx="56" cy="92" r="3.5" />
          <circle cx="74" cy="118" r="2.5" />
          <circle cx="48" cy="160" r="3" />
          <circle cx="80" cy="190" r="2.5" />
          <circle cx="62" cy="214" r="3.5" />
          <circle cx="128" cy="72" r="3" />
          <circle cx="146" cy="108" r="2.5" />
          <circle cx="120" cy="116" r="3.5" />
        </g>
        <path className="w-lamp-shade" d="M114 178h40l-9-28h-22z" />
        <path className="w-lamp-stand" d="M132 178h4v38h10v6h-24v-6h10z" />
        <path className="w-bars" d="M100 34v198M32 134h136" />
        <rect className="w-sill" x="6" y="232" width="188" height="14" rx="5" />
        <path
          className="w-snow"
          d="M14 233c8-9 20-10 30-3 11-9 27-8 38 0 13-9 31-9 43 0 11-8 25-7 35 0 7-4 14-2 18 3z"
        />
      </svg>
    </div>
  );
}
