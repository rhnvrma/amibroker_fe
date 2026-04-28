import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { WatchlistProvider } from "@/contexts/watchlist-context";
import { LoginDialogProvider } from "@/contexts/login-dialog-context";
import TitleBar from "@/components/titlebar";
import ClientClerkProvider from "@/components/clerk-provider";
// Fix for "ReferenceError: packageName is not defined" during build
if (typeof globalThis !== 'undefined' && !(globalThis as any).packageName) {
  (globalThis as any).packageName = "watchtower";
}

import AppHeader from "@/components/app-header";
import SubscriptionGuard from "@/components/subscription-guard";

export const metadata: Metadata = {
  title: "Watchtower",
  description: "A modern Watchlist Manager",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta
          httpEquiv="Content-Security-Policy"
          content="default-src 'self' https:; script-src 'self' 'unsafe-eval' 'unsafe-inline' https://*.clerk.accounts.dev https://clerk.browser.js https://*.clerk.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: https:; font-src 'self' data: https: https://fonts.gstatic.com; connect-src 'self' https: ws:;"
        />
      </head>
      {/* ADDED: bg-background and text-foreground to apply the dark theme colors */}
      <body className="font-body antialiased h-screen flex flex-col overflow-hidden bg-background text-foreground">

        {/* TitleBar stays fixed at the top */}
        <TitleBar />

        {/* Content area takes remaining space (flex-1) */}
        <div className="content-area flex-1 flex flex-col min-h-0 relative">

          {/* AppHeader sits nicely below TitleBar */}
          <WatchlistProvider>
            <ClientClerkProvider>
              <AppHeader>
                <LoginDialogProvider>
                  {children}
                </LoginDialogProvider>
              </AppHeader>
              <SubscriptionGuard />
            </ClientClerkProvider>
          </WatchlistProvider>
          <Toaster />
        </div>
      </body>
    </html>
  );
}