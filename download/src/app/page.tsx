// src/app/page.tsx
"use client";

import { Dashboard } from "@/components/dashboard";
import { LoginForm } from "@/components/login-form";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import { useToast } from "@/hooks/use-toast";
import { useWatchlist, updateAvailableItems } from "@/contexts/watchlist-context";
import { useLoginDialog } from "@/contexts/login-dialog-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

function ClientPage() {
  const { isLoginDialogOpen, openLoginDialog, closeLoginDialog } = useLoginDialog();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const { refreshItems } = useWatchlist();

  useEffect(() => {
    // Check if we need to prompt for login (if AppHeader's silent login failed or didn't run)
    const checkLoginStatus = async () => {
      if (typeof window.electron !== 'undefined') {
        const savedCredentials = await window.electron.getCredentials();
        if (!savedCredentials) {
          openLoginDialog();
        } else {
          // Optional: verify if token works? 
          // For now, if credentials exist, assume AppHeader handled it or will handle it.
          // But if we want to be sure:
          // Checks handled by AppHeader and WatchlistContext
          // We assume if credentials exist, AppHeader attempted login.
          // If it failed, user can manually login.
          if (!savedCredentials) {
            openLoginDialog();
          }
        }
      }
    };

    checkLoginStatus();

  }, [openLoginDialog]);

  const handleLoginSuccess = () => {
    closeLoginDialog();
    refreshItems(true);
  };

  return (
    <>
      <Dashboard />
      <Dialog open={isLoginDialogOpen} onOpenChange={(open) => !open && closeLoginDialog()}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Login</DialogTitle>
            <DialogDescription>
              Enter your credentials to access your watchlist.
            </DialogDescription>
          </DialogHeader>
          <LoginForm onLoginSuccess={handleLoginSuccess} />
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <ClientPage />
    </Suspense>
  );
}