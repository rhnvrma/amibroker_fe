import type { Watchlist } from "@/lib/types";

export { };

declare global {
  interface Window {
    electron: {
      send: (channel: string, data?: any) => void;
      login: (payload: { credentials: any; brokerId: string }) => Promise<any>;
      getCredentials: (brokerId?: string) => Promise<any>;
      refreshItems: (brokerId?: string) => Promise<any>;
      clearStore: () => Promise<any>;
      exportWatchlistCsv: (watchlist: Watchlist, filename: string) => Promise<any>;
      exportWatchlistJson: (watchlist: Watchlist, filename: string) => Promise<any>;
      selectFolder: () => Promise<string | undefined>;
      saveCredentials: (data: any) => Promise<any>;
      saveAccessToken: () => Promise<any>;
      minimizeWindow: () => void;
      maximizeWindow: () => void;
      closeWindow: () => void;
      downloadIntraday: (payload: { watchlist: any }) => Promise<{ success: boolean; error?: string; message?: string }>;
      showLoading: () => void;
      hideLoading: () => void;
    };
  }
}