"use client";

import { useEffect } from "react";
import { useUser, useClerk } from "@clerk/nextjs";
import { useToast } from "@/hooks/use-toast";

export default function SubscriptionGuard() {
    const { user, isLoaded } = useUser();
    const { signOut } = useClerk();
    const { toast } = useToast();

    useEffect(() => {
        if (!isLoaded || !user) return;

        const checkSubscription = async () => {
            const { publicMetadata } = user;

            // Customize these keys based on your actual metadata structure
            const trialEnd = publicMetadata.trialEndsAt as number | string | undefined;
            const subscriptionEnd = publicMetadata.subscriptionEndsAt as number | string | undefined;
            const plan = publicMetadata.plan as string | undefined;

            const now = Date.now();
            let isExpired = false;
            let reason = "";

            // Check Trial
            if (trialEnd) {
                const trialEndDate = new Date(trialEnd).getTime();
                if (now > trialEndDate) {
                    // If subscription exists and is valid, ignore trial expiration
                    // But if no subscription or subscription also expired, then it's expired.
                    if (!subscriptionEnd) {
                        isExpired = true;
                        reason = "Your free trial has ended to continue using the app please subscribe.";
                    }
                }
            }

            // Check Subscription
            if (subscriptionEnd) {
                const subscriptionEndDate = new Date(subscriptionEnd).getTime();
                if (now > subscriptionEndDate) {
                    isExpired = true;
                    reason = "Your subscription has expired.";
                }
            }

            // If no trial and no subscription info, maybe default to expired? 
            // Or maybe allow access if "plan" is "free" or something.
            // For now, only enforce expiration if dates are present and passed.

            if (isExpired) {
                toast({
                    variant: "destructive",
                    title: "Access Denied",
                    description: reason,
                });

                // Sign out the user
                await signOut();

                // Optionally redirect or reload
                // window.location.reload(); 
            }
        };

        checkSubscription();
    }, [isLoaded, user, signOut, toast]);

    return null; // This component doesn't render anything visible
}
