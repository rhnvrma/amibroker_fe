import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { WatchlistProvider } from "@/contexts/watchlist-context";
import { LoginDialogProvider } from "@/contexts/login-dialog-context";
import TitleBar from "@/components/titlebar";
import ClientClerkProvider from "@/components/clerk-provider";
import AppHeader from "@/components/app-header";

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
    <ClientClerkProvider >
      <html lang="en" className="dark">
        {/* ADDED: bg-background and text-foreground to apply the dark theme colors */}
        <body className="font-body antialiased h-screen flex flex-col overflow-hidden bg-background text-foreground">
          
          {/* TitleBar stays fixed at the top */}
          <TitleBar />

          {/* Content area takes remaining space (flex-1) */}
          <div className="content-area flex-1 flex flex-col min-h-0 relative">
            
            {/* AppHeader sits nicely below TitleBar */}
            <AppHeader>
              <WatchlistProvider>
                <LoginDialogProvider>
                  {children}
                </LoginDialogProvider>
              </WatchlistProvider>
            </AppHeader>
            <Toaster />
          </div>
        </body>
      </html>
    </ClientClerkProvider>
  );
}