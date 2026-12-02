import type { Metadata } from "next";
import "./globals.css";
import { Workspace } from "../components/workspace";

export const metadata: Metadata = {
  title: "Innovera NOC",
  description: "Network operations portal: device status, alerts, incidents, SLA reports, and live metrics.",
};

const loadTheme = 'try{document.documentElement.dataset.theme=localStorage.getItem("innovera-theme")==="light"?"light":"dark"}catch{}';

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: loadTheme }} /></head>
      <body><Workspace />{children}</body>
    </html>
  );
}
