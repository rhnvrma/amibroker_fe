"use client";

import { ClerkProvider } from "@clerk/clerk-react";
import { dark } from '@clerk/themes';
import { useRouter } from "next/navigation";

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

if (!publishableKey) {
  throw new Error("Missing Publishable Key");
}

export default function ClientClerkProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();

  return (
    <ClerkProvider 
      publishableKey={publishableKey as string} 
      routerPush={(to) => router.push(to)}
      routerReplace={(to) => router.replace(to)}
      appearance={{theme: dark}}
    >
      {children}
    </ClerkProvider>
  );
}