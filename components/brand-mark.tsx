/** Знак бренду Akin. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <defs>
        <linearGradient id="akin-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6a95e6" />
          <stop offset="1" stopColor="#7a74d4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#akin-mark)" />
      <path
        d="M18 47 32 17l14 30"
        fill="none"
        stroke="#ffffff"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M24 37h16"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.6"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </svg>
  );
}
