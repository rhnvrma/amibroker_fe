"use client";

import { useEffect } from "react";
import {
  SignIn,
  SignedIn,
  SignedOut,
  UserButton,
  useAuth,
  useSignIn
} from "@clerk/nextjs";
import { dark } from '@clerk/themes';
import { useWatchlist } from "@/contexts/watchlist-context";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";

// Simple Loading Component
const LoadingScreen = () => (
  <div className="flex flex-col items-center justify-center h-full w-full space-y-4">
    <div className="text-lg font-semibold animate-pulse">Initializing Watchtower...</div>
    <div className="flex space-x-2">
      <Skeleton className="h-3 w-3 rounded-full bg-primary animate-bounce delay-0" />
      <Skeleton className="h-3 w-3 rounded-full bg-primary animate-bounce delay-150" />
      <Skeleton className="h-3 w-3 rounded-full bg-primary animate-bounce delay-300" />
    </div>
  </div>
);

export default function AppHeader({
  children,
}: {
  children: React.ReactNode;
}) {

  const { toast } = useToast();
  const { setAvailableItems } = useWatchlist();
  const { isLoaded, isSignedIn } = useAuth();
  const { signIn, setActive, isLoaded: isSignInLoaded } = useSignIn();
  const [isDataReady, setIsDataReady] = useState(false);
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  // TODO: Replace this with your actual Vercel/Production URL where the user logs in
  // The login flow there should redirect to: watchtower-login://callback?token=<ticket_or_token>
  const LOGIN_URL = "https://pretty-mantis-82.accounts.dev/sign-in";

  useEffect(() => {
    if (!isLoaded) return;

    // Listen for auth token from Electron (Deep Link)
    if (typeof window !== "undefined" && (window as any).electron) {
      const cleanup = (window as any).electron.on("auth-token", async (token: string) => {
        console.log("Received auth token from main process" + token);

        if (!signIn || !setActive) {
          console.error("SignIn or SetActive not ready");
          return;
        }

        setIsAuthorizing(true);
        try {
          const signInAttempt = await signIn.create({
            strategy: "ticket",
            ticket: token,
          });
          console.log("Sign in attempt", signInAttempt);

          if (signInAttempt.status === "complete") {
            await setActive({ session: signInAttempt.createdSessionId });
            toast({
              title: "Signed In",
              description: "Successfully authenticated via browser.",
            });
          } else {
            console.error("Sign in not complete", signInAttempt);
            toast({
              variant: "destructive",
              title: "Auth Failed",
              description: "Sign in status incomplete.",
            });
          }
        } catch (err: any) {
          console.error("Error signing in with token:", err);
          toast({
            variant: "destructive",
            title: "Authentication Error",
            description: err.message || "Failed to sign in with token.",
          });
        } finally {
          setIsAuthorizing(false);
        }
      });

      return () => cleanup();
    }
  }, [isLoaded, signIn, setActive, toast]);

  useEffect(() => {
    // Wait for Clerk to load its state
    if (!isLoaded) return;

    const initApp = async () => {
      // Logic:
      // 1. If NOT Signed In: Send app-ready immediately so user sees Login Screen.
      // 2. If Signed In: Do NOT send app-ready yet. Fetch data first.

      if (!isSignedIn) {
        // Case: User needs to login to Clerk.
        if (typeof window !== "undefined" && (window as any).electron) {
          (window as any).electron.send("app-ready");
        }
        return;
      }

      // Case: User IS Signed In (or just signed in). 
      // Initialize Upstox/Data connection.
      if (typeof window !== "undefined" && (window as any).electron) {
        try {
          // Get last used broker from local storage to ensure correct initialization
          let lastBroker = "upstox";
          try {
            const storedBroker = localStorage.getItem("last_active_broker");
            if (storedBroker) lastBroker = storedBroker;
          } catch (e) {
            console.error("Could not read last active broker", e);
          }

          // Fetch credentials specific to the last active broker
          const specificCredentials = await (window as any).electron.getCredentials(lastBroker);

          if (specificCredentials) {
            // Attempt login/fetch using the LAST ACTIVE BROKER
            const response = await (window as any).electron.login({ credentials: specificCredentials, brokerId: lastBroker });
            if (response.success) {
              setAvailableItems(response.refreshedItems);
              toast({
                title: "Connected",
                description: `Connected to ${lastBroker.toUpperCase()}`,
              });
            } else {
              // Credentials exist but might be invalid or network fail
              console.warn("Auto-login failed:", response.error);
            }
          } else {
            // No saved credentials for this specific broker.
            console.log(`No saved credentials found for ${lastBroker}, skipping auto-login.`);
          }
        } catch (error) {
          console.error("Initialization failed:", error);
        } finally {
          // Data fetch attempt done.
          setIsDataReady(true);
          // NOW show the window (if hidden)
          (window as any).electron.send("app-ready");
        }
      } else {
        // Fallback for non-electron (web dev)
        setIsDataReady(true);
      }
    };

    initApp();
  }, [isLoaded, isSignedIn, toast, setAvailableItems]);

  // Safety timeout: If Clerk or data fetching hangs, force show the window so the user isn't stuck.
  useEffect(() => {
    const safetyTimer = setTimeout(() => {
      if (typeof window !== "undefined" && (window as any).electron) {
        console.warn("Initialization timed out. Forcing window to show.");
        (window as any).electron.send("app-ready");
      }
    }, 10000); // 10 seconds timeout

    return () => clearTimeout(safetyTimer);
  }, []);

  // If Auth is still loading, show the loading screen instead of null
  // This ensures that if we force-show the window, there is something to see (and debug)
  if (!isLoaded) return <LoadingScreen />;

  const handleBrowserLogin = () => {
    if (typeof window !== "undefined" && (window as any).electron) {
      (window as any).electron.send("open-external-url", LOGIN_URL);
      toast({
        title: "Browser Opened",
        description: "Please sign in via the browser window.",
      });
    } else {
      // Fallback for web dev
      window.open(LOGIN_URL, "_blank");
    }
  };

  return (
    <>
      <header className="flex justify-end items-center px-4 pt-10 pb-2 gap-4 h-auto">
        <SignedIn>
          <UserButton appearance={{ theme: dark }} />
        </SignedIn>
      </header>

      <SignedOut>
        <div className="flex items-center justify-center h-full">
          <Card className="w-full max-w-md shadow-sm border-0 bg-background/50 backdrop-blur-sm">
            <CardContent className="pt-6 flex flex-col items-center gap-4">
              <div className="text-center space-y-2">
                <h2 className="text-2xl font-bold tracking-tight">Welcome Back</h2>
                <p className="text-sm text-muted-foreground">Sign in securely via your browser to continue.</p>
              </div>

              {isAuthorizing ? (
                <div className="flex flex-col items-center gap-2">
                  <Skeleton className="h-10 w-full" />
                  <span className="text-xs text-muted-foreground">Verifying token...</span>
                </div>
              ) : (
                <button
                  onClick={handleBrowserLogin}
                  className="inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                >
                  Sign In with Browser
                </button>
              )}
            </CardContent>
          </Card>
        </div>
      </SignedOut>

      <SignedIn>
        {isDataReady ? children : <LoadingScreen />}
      </SignedIn>
    </>
  );
}