import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Obol: memo-less checkout on Stellar",
  description:
    "Every invoice gets its own Stellar address. Customers pay from any wallet and never need a memo.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f3efe6" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap"
        />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="top">
          <Link href="/" className="brand" aria-label="Obol home">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
              <circle cx="12" cy="12" r="4" fill="currentColor" />
            </svg>
            Obol
          </Link>
          <nav className="nav" aria-label="Main">
            <Link href="/how">How it works</Link>
            <Link href="/start">Start</Link>
            <span className="net">Testnet</span>
          </nav>
        </header>
        <main id="main">{children}</main>
        <footer className="foot">
          Built for Stellar Hacks: Full Orbit. Testnet only; do not send real funds.{" "}
          <a href="https://github.com/0xNexuz/obol">Source on GitHub</a>
        </footer>
      </body>
    </html>
  );
}
