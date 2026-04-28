// src/contexts/watchlist-context.tsx
"use client";

import type { Watchlist, WatchlistItem } from "@/lib/types";
import { initialData } from "@/lib/initial-data";
import { useToast } from "@/hooks/use-toast";
import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from "react";
import { preprocessInstruments } from "@/lib/utils"; // Make sure you have this utility function

// This will hold the items fetched from the backend.
// Removed global availableItems variable
// Removed updateAvailableItems export
// Define the type for our preprocessed data
type PreprocessedData = Map<string, Map<string, { expiries: Set<string>, strikes: Set<number> }>>;

interface WatchlistContextType {
  watchlists: Watchlist[];
  activeWatchlist: Watchlist | null;
  setActiveWatchlistId: (id: string) => void;
  addWatchlist: (name: string) => void;
  renameWatchlist: (id: string, newName: string) => void;
  deleteWatchlist: (id: string) => void;
  setDefaultWatchlist: (id: string) => void;
  addItem: (item: Omit<WatchlistItem, "id" | "dateAdded">) => void;
  addItems: (items: Omit<WatchlistItem, "id" | "dateAdded">[]) => void;
  updateItem: (item: WatchlistItem) => void;
  deleteItem: (itemId: string) => void;
  deleteItems: (itemIds: string[]) => void;
  importWatchlist: (file: File) => void;
  exportWatchlist: () => void;
  refreshItems: (showToast?: boolean) => Promise<void>;
  availableItems: Omit<WatchlistItem, "id" | "dateAdded">[];
  exportDefaultWatchlistJson: () => Promise<boolean>;
  instrumentData: PreprocessedData;
  downloadIntraday: () => Promise<void>;
  setAvailableItems: (items: Omit<WatchlistItem, "id" | "dateAdded">[]) => void;
  activeBroker: string;
  setActiveBroker: (brokerId: string) => void;
  availableBrokers: string[];
}

const WatchlistContext = createContext<WatchlistContextType | null>(null);

const LOCAL_STORAGE_KEY = "watchtower_data_v2";

// Helper to get initial state
const getInitialState = () => {
  try {
    const storedData = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (storedData) {
      const parsedData = JSON.parse(storedData) as Watchlist[];

      // Synchronize with available items ONLY if we have them (moved to effect)
      // For initial load, we trust the storage.
      const syncedWatchlists = parsedData.map((watchlist: Watchlist) => ({
        ...watchlist,
        brokerId: watchlist.brokerId || 'upstox',
      }));

      // Try to get last used broker
      let savedBroker = "upstox";
      try {
        const lastBroker = localStorage.getItem("last_active_broker");
        if (lastBroker) savedBroker = lastBroker;
      } catch (e) {
        console.error("Failed to load last broker", e);
      }

      return { watchlists: syncedWatchlists, savedBroker };
    }
  } catch (error) {
    console.error("Failed to parse data from localStorage, using initial data.", error);
  }

  // If no stored data or parsing failed, save initial data to localStorage
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(initialData));
  return { watchlists: initialData, savedBroker: "upstox" };
};


export function WatchlistProvider({ children }: { children: React.ReactNode }) {
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [activeWatchlistId, setActiveWatchlistId] = useState<string | null>(null);
  const [activeBroker, setActiveBrokerState] = useState<string>("upstox");
  const [availableItems, setAvailableItemsState] = useState<Omit<WatchlistItem, "id" | "dateAdded">[]>([]);

  // Custom setter to persist broker choice
  const setActiveBroker = (brokerId: string) => {
    setActiveBrokerState(brokerId);
    localStorage.setItem("last_active_broker", brokerId);
  }

  const availableBrokers = ["upstox", "dummy"];
  const { toast } = useToast();
  const [refreshed, setRefreshed] = useState(false); // Renamed for clarity

  const refreshItems = useCallback(async (showToast: boolean = true) => {
    try {
      console.log(`[WatchlistContext] Refreshing items for broker: ${activeBroker}`);
      const items = await window.electron.refreshItems(activeBroker);
      console.log(`[WatchlistContext] Received ${items.length} items from backend.`);
      setAvailableItemsState(items);
      if (showToast) {
        toast({
          title: "Items refreshed",
          description: `The list of available items has been updated for ${activeBroker}.`,
        });
      }
    } catch (error) {
      console.error("Failed to refresh items", error);
      toast({
        variant: "destructive",
        title: "Refresh failed",
        description: "Could not update the list of available items.",
      });
    }
  }, [toast, activeBroker]);

  // New function to update items directly without fetching
  const setAvailableItems = useCallback((items: Omit<WatchlistItem, "id" | "dateAdded">[]) => {
    setAvailableItemsState(items);
  }, []);

  // COMBINED EFFECT for initial startup logic
  useEffect(() => {
    const initializeData = async () => {
      // REMOVED: Automatic refreshItems() call to prevent double-fetching on startup.
      // The AppHeader component will handle the initial silent login and data fetching.

      // Load watchlists and broker from local storage
      const { watchlists: data, savedBroker } = getInitialState();

      setWatchlists(data);
      if (savedBroker) setActiveBrokerState(savedBroker);

      const defaultWatchlist = data.find((wl: Watchlist) => wl.isDefault);
      if (defaultWatchlist) {
        try {
          const filename = `new_stocks.json`;
          const result = await window.electron.exportWatchlistJson(defaultWatchlist, filename);
          if (result.success) {
            toast({ title: `Default watchlist "${defaultWatchlist.name}" processed.` });
          } else {
            throw new Error(result.error);
          }
        } catch (error) {
          toast({
            variant: "destructive",
            title: "Processing failed",
            description: (error as Error).message,
          });
        }
      }
      setActiveWatchlistId(defaultWatchlist ? defaultWatchlist.id : data[0]?.id || null);

      // Trigger the initial processing
      // setRefreshed(r => !r); // No longer needed
    };

    initializeData();
  }, [toast]);

  // Preprocess the instrument data whenever `availableItems` is updated
  const instrumentData = useMemo(() => {
    return preprocessInstruments(availableItems as WatchlistItem[]);
  }, [availableItems]);

  useEffect(() => {
    // This effect persists changes to watchlists back to localStorage.
    if (watchlists.length > 0) {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(watchlists));
      } catch (error) {
        console.error("Failed to save data to localStorage", error);
      }
    }
  }, [watchlists]);

  const filteredWatchlists = useMemo(() => {
    return watchlists.filter(wl => (wl.brokerId || 'upstox') === activeBroker);
  }, [watchlists, activeBroker]);

  const activeWatchlist = filteredWatchlists.find((wl) => wl.id === activeWatchlistId) || null;

  // Effect to switch active watchlist when broker changes or if current active is not in filtered list
  // Effect 1: Trigger refresh only when Active Broker Changes
  useEffect(() => {
    console.log("[Effect] Active Broker Changed, cancelling timers and refreshing...");
    const timer = setTimeout(() => {
      refreshItems(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [activeBroker]); // Intentionally minimal dependency array

  // Effect 2: Ensure an active watchlist is selected when list changes
  useEffect(() => {
    // If current active watchlist is not in the filtered list (e.g. belonged to old broker)
    // Select a new one from the current filtered list.
    const isValid = activeWatchlistId && filteredWatchlists.find(wl => wl.id === activeWatchlistId);

    if (!isValid) {
      const defaultWl = filteredWatchlists.find(wl => wl.isDefault);
      const nextId = defaultWl ? defaultWl.id : filteredWatchlists[0]?.id || null;

      // Only update if different to avoid potential loops
      if (activeWatchlistId !== nextId) {
        console.log(`[Effect] Switching Active Watchlist to: ${nextId}`);
        setActiveWatchlistId(nextId);
      }
    }
  }, [filteredWatchlists, activeWatchlistId]);

  const addWatchlist = (name: string) => {
    const newWatchlist: Watchlist = {
      id: `wl-${Date.now()}`,
      name,
      items: [],
      brokerId: activeBroker,
    };
    setWatchlists((prev) => [...prev, newWatchlist]);
    setActiveWatchlistId(newWatchlist.id);
  };

  const renameWatchlist = (id: string, newName: string) => {
    setWatchlists((prev) =>
      prev.map((wl) => (wl.id === id ? { ...wl, name: newName } : wl))
    );
    toast({ title: "Watchlist renamed" });
  };

  const deleteWatchlist = (id: string) => {
    setWatchlists((prev) => {
      const newWatchlists = prev.filter((wl) => wl.id !== id);
      if (activeWatchlistId === id) {
        const defaultWl = newWatchlists.find(wl => wl.isDefault);
        setActiveWatchlistId(defaultWl ? defaultWl.id : newWatchlists[0]?.id || null);
      }
      // If we delete the last watchlist, clear local storage
      if (newWatchlists.length === 0) {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      }
      return newWatchlists;
    });
    toast({ title: "Watchlist deleted" });
  };

  const setDefaultWatchlist = (id: string) => {
    setWatchlists((prev) =>
      prev.map((wl) => ({ ...wl, isDefault: wl.id === id }))
    );
  };

  const addItem = (itemData: Omit<WatchlistItem, "id" | "dateAdded">) => {
    if (!activeWatchlistId) return;
    const newItem: WatchlistItem = {
      ...itemData,
      id: `item-${Date.now()}`,
      dateAdded: new Date().toISOString(),
    };
    setWatchlists((prev) =>
      prev.map((wl) =>
        wl.id === activeWatchlistId
          ? { ...wl, items: [...wl.items, newItem] }
          : wl
      )
    );
    toast({ title: "Item added" });
  };

  const addItems = (itemsData: Omit<WatchlistItem, "id" | "dateAdded">[]) => {
    if (!activeWatchlistId) return;
    const newItems: WatchlistItem[] = itemsData.map((item, index) => ({
      ...item,
      id: `item-${Date.now()}-${index}`,
      dateAdded: new Date().toISOString(),
    }))

    setWatchlists((prev) =>
      prev.map((wl) =>
        wl.id === activeWatchlistId
          ? { ...wl, items: [...wl.items, ...newItems] }
          : wl
      )
    );
    toast({ title: `${newItems.length} ${newItems.length > 1 ? 'items' : 'item'} added` });
  }

  const updateItem = (updatedItem: WatchlistItem) => {
    if (!activeWatchlistId) return;
    setWatchlists((prev) =>
      prev.map((wl) =>
        wl.id === activeWatchlistId
          ? {
            ...wl,
            items: wl.items.map((item) =>
              item.id === updatedItem.id ? updatedItem : item
            ),
          }
          : wl
      )
    );
    toast({ title: "Item updated" });
  };

  const deleteItem = (itemId: string) => {
    if (!activeWatchlistId) return;
    setWatchlists((prev) =>
      prev.map((wl) =>
        wl.id === activeWatchlistId
          ? { ...wl, items: wl.items.filter((item) => item.id !== itemId) }
          : wl
      )
    );
    toast({ title: "Item removed" });
  };

  const deleteItems = (itemIds: string[]) => {
    if (!activeWatchlistId) return;
    setWatchlists((prev) =>
      prev.map((wl) =>
        wl.id === activeWatchlistId
          ? { ...wl, items: wl.items.filter((item) => !itemIds.includes(item.id)) }
          : wl
      )
    );
    toast({ title: `${itemIds.length} ${itemIds.length > 1 ? 'items' : 'item'} removed` });
  }

  const importWatchlist = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const imported = JSON.parse(content) as Watchlist;
        // Basic validation
        if (imported.name && Array.isArray(imported.items)) {
          const newWatchlist = { ...imported, id: `wl-${Date.now()}`, isDefault: false };
          setWatchlists(prev => [...prev, newWatchlist]);
          setActiveWatchlistId(newWatchlist.id);
          toast({ title: `Watchlist "${newWatchlist.name}" imported.` });
        } else {
          throw new Error("Invalid file format");
        }
      } catch (e) {
        toast({ variant: "destructive", title: "Import failed", description: "Invalid watchlist file." });
      }
    };
    reader.readAsText(file);
  };

  const exportWatchlist = () => {
    if (!activeWatchlist) return;
    const dataStr = JSON.stringify(activeWatchlist, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const exportFileDefaultName = `${activeWatchlist.name.replace(/\s+/g, '_')}.json`;
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
    toast({ title: "Watchlist exported." });
  };

  const exportDefaultWatchlistJson = async (): Promise<boolean> => {
    const defaultWatchlist = watchlists.find(wl => wl.isDefault);
    if (!defaultWatchlist) {
      toast({
        variant: "destructive",
        title: "Export failed",
        description: "No default watchlist set.",
      });
      return false;
    }

    const filename = `new_stocks.json`;
    try {
      const result = await window.electron.exportWatchlistJson(defaultWatchlist, filename);
      if (result.success) {
        toast({ title: `Watchlist "${defaultWatchlist.name}" exported.` });
        return true;
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Export failed",
        description: (error as Error).message,
      });
    }
    return false;
  };
  const downloadIntraday = async () => {
    if (!activeWatchlist) {
      toast({
        variant: "destructive",
        title: "No Watchlist Selected",
        description: "Please select a watchlist first.",
      });
      return;
    }

    // 1. Show "Started" Toast immediately
    toast({
      title: "Download Started",
      description: `Fetching intraday data for ${activeWatchlist.name}...`,
    });

    try {
      // 2. Call Electron process
      const result = await window.electron.downloadIntraday({
        watchlist: activeWatchlist
      });

      if (result.success) {
        toast({
          title: "Download Complete",
          description: "Intraday data has been saved successfully.",
        });
      } else {
        throw new Error(result.error);
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Download Failed",
        description: (error as Error).message,
      });
    }
  };

  return (
    <WatchlistContext.Provider
      value={{
        watchlists: filteredWatchlists,
        activeWatchlist,
        setActiveWatchlistId,
        addWatchlist,
        renameWatchlist,
        deleteWatchlist,
        setDefaultWatchlist,
        addItem,
        addItems,
        updateItem,
        deleteItem,
        deleteItems,
        importWatchlist,
        exportWatchlist,
        refreshItems,
        availableItems,
        exportDefaultWatchlistJson,
        instrumentData,
        downloadIntraday,
        setAvailableItems,
        activeBroker,
        setActiveBroker,
        availableBrokers,
      }}
    >
      {children}
    </WatchlistContext.Provider>
  );
}

export function useWatchlist() {
  const context = useContext(WatchlistContext);
  if (!context) {
    throw new Error("useWatchlist must be used within a WatchlistProvider");
  }
  return context;
}