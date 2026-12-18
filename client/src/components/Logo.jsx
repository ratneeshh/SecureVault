export default function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="3" fill="#17212f" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="#f0b429" strokeWidth="2" />
      <path d="M16 8v5" stroke="#f0b429" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2" fill="#f0b429" />
    </svg>
  );
}
