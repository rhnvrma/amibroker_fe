"use client";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { SidebarNav } from "@/components/sidebar-nav";
import { WatchtowerLogo } from "@/components/icons";
import { WatchlistContent } from "@/components/watchlist-content";
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
} from "./ui/sidebar";
import { KeyRound, RefreshCw,HardDriveDownload  } from "lucide-react";
import { useWatchlist } from "@/contexts/watchlist-context";
import { useLoginDialog } from "@/contexts/login-dialog-context";
import { isElectron } from "@/lib/utils";

export function Dashboard() {
  const { refreshItems, downloadIntraday } = useWatchlist();
  const { openLoginDialog } = useLoginDialog();

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 p-2">
            <WatchtowerLogo className="w-7 h-7 text-primary" />
            <span className="text-lg font-semibold">Arkalogi</span>
          </div>
        </SidebarHeader>
        <SidebarContent className="flex flex-col">
          <SidebarNav />
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
               <SidebarMenuButton className="w-full" onClick={downloadIntraday}>
                <HardDriveDownload />
                Intraday Store
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
               <SidebarMenuButton className="w-full" onClick={() => refreshItems(true)}>
                <RefreshCw />
                Refresh Items
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                className="w-full"
                onClick={() => openLoginDialog()}
              >
                <KeyRound />
                Generate Token
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <div 
          className="h-[38px] w-full shrink-0 bg-transparent"
        />
        <header className="flex items-center gap-2 px-4 pb-4 md:px-6 md:pb-6 shrink-0">
          <SidebarTrigger className="md:hidden" />
           <h1 className="text-2xl font-semibold grow md:hidden">
              Watchtower
            </h1>
        </header>
        <div className="flex-1 overflow-y-auto px-4 md:px-6 pb-6">
          <WatchlistContent />
        </div>

      </SidebarInset>
    </SidebarProvider>
  );
}