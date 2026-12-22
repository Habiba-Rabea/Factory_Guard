const PATHS = {
  shield: "M12 3l7.5 3v5.2c0 4.6-3.1 8.2-7.5 9.8-4.4-1.6-7.5-5.2-7.5-9.8V6L12 3z",
  shieldCheck: "M12 3l7.5 3v5.2c0 4.6-3.1 8.2-7.5 9.8-4.4-1.6-7.5-5.2-7.5-9.8V6L12 3z M8.8 12.2l2.2 2.2 4.2-4.4",
  alert: "M12 3.8l9.2 16H2.8L12 3.8z M12 10v4.6 M12 17.4v.2",
  door: "M7 21V4.5L17 3v18 M4 21h16 M13.8 12v.2",
  doorOpen: "M4 21h16 M6 21V5l8-2.2V21 M14 6h4v15 M11 12.5v.2",
  cog: "M12 15a3 3 0 100-6 3 3 0 000 6z M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M18.4 5.6l-2.1 2.1 M7.7 16.3l-2.1 2.1",
  wifi: "M4 9.5a11 11 0 0116 0 M7 13a6.6 6.6 0 0110 0 M10 16.4a2.6 2.6 0 014 0 M12 20v.1",
  wifiOff: "M4 9.5a11 11 0 0116 0 M7 13a6.6 6.6 0 0110 0 M10 16.4a2.6 2.6 0 014 0 M12 20v.1 M4 4l16 16",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18z M12 7v5l3 2",
  calendar: "M5 5h14v15H5z M5 10h14 M9 3v4 M15 3v4",
  logout: "M10 4H5v16h5 M15 8l4 4-4 4 M19 12H9",
  briefcase: "M4 8h16v11H4z M9 8V5h6v3 M4 13h16",
  trash: "M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13",
  plug: "M9 3v5 M15 3v5 M6 8h12v3a6 6 0 01-12 0V8z M12 17v4",
  check: "M5 12.5l4.5 4.5L19 7.5",
};

export default function Icon({ name, size = 22 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
