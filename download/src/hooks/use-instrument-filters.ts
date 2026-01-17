import { useState, useMemo, useDeferredValue, useEffect } from "react";
import type { WatchlistItem } from "@/lib/types";

// 1. Define a helper type for items (allows missing IDs for new items)
type AvailableItem = Omit<WatchlistItem, "id" | "dateAdded">;

export function useInstrumentFilters(
  availableItems: AvailableItem[], // <--- FIX 1: Accepts items without IDs
  activeWatchlistItems: WatchlistItem[],
  instrumentData: any
) {
  // --- IMMEDIATE STATE ---
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState({
    segment: null as string | null,
    underlying: null as string | null,
    expiry: null as string | null,
    strike: null as string | null,
  });

  // --- DEFERRED STATE (Performance) ---
  const deferredSearch = useDeferredValue(searchQuery);
  const deferredFilters = useDeferredValue(filters);

  // --- OPTIONS GENERATION ---
  const segmentOptions = useMemo(() => 
    // <--- FIX 2: Explicitly cast keys to string[] to prevent 'unknown' error
    Array.from(instrumentData.keys()) as string[], 
  [instrumentData]);

  const underlyingOptions = useMemo(() => {
    if (!filters.segment) return [];
    const underlyingMap = instrumentData.get(filters.segment);
    if (!underlyingMap) return [];
    
    // <--- FIX 3: Cast underlying keys to string[] as well
    return (Array.from(underlyingMap.keys()) as string[]).sort();
  }, [filters.segment, instrumentData]);

  const { expiryOptions, strikeOptions } = useMemo(() => {
    if (!filters.segment || !filters.underlying) 
      return { expiryOptions: [], strikeOptions: [] };

    const underlyingMap = instrumentData.get(filters.segment);
    if (!underlyingMap) return { expiryOptions: [], strikeOptions: [] };
    
    const instrument = underlyingMap.get(filters.underlying);
    if (!instrument) return { expiryOptions: [], strikeOptions: [] };

    return {
      expiryOptions: Array.from(instrument.expiries as Set<string>).sort((a, b) => a.localeCompare(b)),
      strikeOptions: Array.from(instrument.strikes as Set<number>)
        .sort((a, b) => a - b)
        .map(String),
    };
  }, [filters.segment, filters.underlying, instrumentData]);

  // --- CASCADING RESET ---
  useEffect(() => {
    setFilters(prev => ({ ...prev, underlying: null, expiry: null, strike: null }));
  }, [filters.segment]);

  useEffect(() => {
    setFilters(prev => ({ ...prev, expiry: null, strike: null }));
  }, [filters.underlying]);

  // --- MAIN FILTER LOGIC ---
  const filteredItems = useMemo(() => {
    let candidates = availableItems;
    
    const { segment, underlying, expiry, strike } = deferredFilters;
    
    if (segment) {
      const underlyingMap = instrumentData.get(segment);
      if (underlying && underlyingMap) {
        const instrument = underlyingMap.get(underlying);
        if (instrument && (instrument as any).items) {
           candidates = (instrument as any).items;
        } else {
           // Type assertion needed here because candidates was initialized with availableItems
           candidates = availableItems.filter(i => i.segment === segment && i.underlying_symbol === underlying);
        }
      } else {
        candidates = availableItems.filter(i => i.segment === segment);
      }
    }

    const existingKeys = new Set(activeWatchlistItems.map(i => i.instrument_key));
    const searchTerms = deferredSearch.toLowerCase().split(" ").filter(t => t.trim() !== "");
    const hasSearch = searchTerms.length > 0;

    let results = candidates.filter(item => {
      if (existingKeys.has(item.instrument_key)) return false;
      if (segment && item.segment !== segment) return false;
      if (underlying && item.underlying_symbol !== underlying) return false;
      if (expiry && item.expiry !== expiry) return false;
      if (strike && String(item.strike_price) !== strike) return false;

      if (hasSearch) {
        if (item.trading_symbol.toLowerCase().includes(searchTerms[0])) return true;
        
        return searchTerms.every(term =>
          item.name.toLowerCase().includes(term) ||
          item.instrument_key.toLowerCase().includes(term) ||
          String(item.strike_price).includes(term)
        );
      }
      return true;
    });

    if (underlying) {
      results.sort((a: any, b: any) => a.strike_price - b.strike_price);
    }

    return results;
  }, [deferredSearch, deferredFilters, availableItems, activeWatchlistItems, instrumentData]);

  return {
    searchQuery,
    setSearchQuery,
    filters,
    setFilters,
    options: { segmentOptions, underlyingOptions, expiryOptions, strikeOptions },
    filteredItems
  };
}