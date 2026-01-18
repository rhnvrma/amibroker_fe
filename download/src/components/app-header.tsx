"use client";

import {
  SignIn,
  SignedIn,
  SignedOut,
  UserButton,
} from "@clerk/clerk-react"; // Changed from @clerk/nextjs
import { dark } from '@clerk/themes';
import { Card, CardContent } from "@/components/ui/card";

export default function AppHeader({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="flex justify-end items-center p-4 gap-4 h-16">
        <SignedIn>
          <UserButton appearance={{theme: dark}}/>
        </SignedIn>
      </header>

      <SignedOut>
        <div className="flex items-center justify-center">
          <Card className="w-full max-w-md shadow-sm">
            <CardContent className="pt-6">
              <SignIn />
            </CardContent>
          </Card>
        </div>
      </SignedOut>

      <SignedIn>{children}</SignedIn>
    </>
  );
}