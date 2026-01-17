"use client";

import { useState, useMemo, useRef, memo, useCallback } from "react";
import { Search, X, Check, ChevronsUpDown } from "lucide-react";
import { useVirtualizer } from "@tanstack/react-virtual";

// UI Components
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "./ui/scroll-area";
import { Checkbox } from "./ui/checkbox";

// Hooks & Types
import { useWatchlist } from "@/contexts/watchlist-context";
import { useToast } from "@/hooks/use-toast";
import { useInstrumentFilters } from "@/hooks/use-instrument-filters"; // Import the new hook
import type { WatchlistItem } from "@/lib/types";
import { cn } from "@/lib/utils"; // Assuming you have utility class merger

// --- OPTIMIZED ROW COMPONENT ---
const InstrumentRow = memo(({ 
  item, 
  isSelected, 
  style, 
  onClick 
}: { 
  item: Omit<WatchlistItem, 'id' | 'dateAdded'>,
  isSelected: boolean, 
  style: React.CSSProperties, 
  onClick: (e: React.MouseEvent) => void 
}) => (
  <div 
    style={style}
    onClick={onClick}
    className={cn(
      "flex items-center gap-3 p-2 rounded-md cursor-pointer absolute top-0 left-0 w-full transition-colors",
      isSelected ? "bg-blue-100 dark:bg-blue-900/20" : "hover:bg-muted/50"
    )}
  >
    <Checkbox checked={isSelected} className="pointer-events-none" />
    <div className="flex-1 overflow-hidden pointer-events-none">
      <div className="font-medium truncate">{item.trading_symbol}</div>
      <div className="text-sm text-muted-foreground truncate">{item.name}</div>
    </div>
  </div>
));
InstrumentRow.displayName = "InstrumentRow";

interface AddItemDialogProps {
  children: React.ReactNode;
}

export function AddItemDialog({ children }: AddItemDialogProps) {
  const { addItems, activeWatchlist, availableItems, instrumentData } = useWatchlist();
  const { toast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  
  // Extract Logic to Hook
  const { 
    searchQuery, 
    setSearchQuery, 
    filters, 
    setFilters, 
    options, 
    filteredItems 
  } = useInstrumentFilters(availableItems, activeWatchlist?.items || [], instrumentData);

  // Selection Logic
  const [selectedItems, setSelectedItems] = useState<Omit<WatchlistItem, 'id' | 'dateAdded'>[]>([]);
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);
  const [underlyingOpen, setUnderlyingOpen] = useState(false); // Controls Popover state

  const parentRef = useRef<HTMLDivElement>(null);

  const selectedKeysSet = useMemo(() => 
    new Set(selectedItems.map(i => i.instrument_key)), 
  [selectedItems]);

  const rowVirtualizer = useVirtualizer({
    count: filteredItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 52,
    overscan: 5,
  });

  // --- HANDLERS ---
  const handleSelect = useCallback((item: Omit<WatchlistItem, 'id' | 'dateAdded'>) => {
    setSelectedItems(prev => {
        const isSelected = prev.some(selected => selected.instrument_key === item.instrument_key);
        return isSelected 
          ? prev.filter(selected => selected.instrument_key !== item.instrument_key)
          : [...prev, item];
    });
  }, []);

  const handleRowClick = useCallback((index: number, event: React.MouseEvent) => {
    const item = filteredItems[index];
    if (!item) return;
    
    if (event.shiftKey && lastSelectedIndex !== null) {
      // Range Selection Logic
      const start = Math.min(lastSelectedIndex, index);
      const end = Math.max(lastSelectedIndex, index);
      const itemsInRange = filteredItems.slice(start, end + 1);
      
      setSelectedItems(prev => {
        const currentKeys = new Set(prev.map(i => i.instrument_key));
        const adding = !selectedKeysSet.has(item.instrument_key);
        
        itemsInRange.forEach(i => {
           if (adding) currentKeys.add(i.instrument_key);
           else currentKeys.delete(i.instrument_key);
        });

        // Rebuild array from Set (maintaining object references is tricky, reusing filteredItems lookup)
        // Simple approach: filter range items + prev items
        const newSelectionMap = new Map();
        prev.forEach(p => newSelectionMap.set(p.instrument_key, p));
        itemsInRange.forEach(i => newSelectionMap.set(i.instrument_key, i));
        
        return Array.from(newSelectionMap.values()).filter((i: any) => currentKeys.has(i.instrument_key));
      });
    } else {
        handleSelect(item);
        setLastSelectedIndex(index);
    }
  }, [filteredItems, lastSelectedIndex, selectedKeysSet, handleSelect]);

  const handleSubmit = () => {
    if (selectedItems.length > 0) {
      addItems(selectedItems);
      setIsOpen(false);
      // Reset
      setSelectedItems([]);
      setSearchQuery("");
      setFilters({ segment: null, underlying: null, expiry: null, strike: null });
    } else {
        toast({ variant: "destructive", title: "No items selected" });
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-w-4xl h-[70vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Add Instruments</DialogTitle>
          <DialogDescription>Search and filter to add to your watchlist.</DialogDescription>
        </DialogHeader>

        <div className="flex-1 grid grid-cols-2 gap-6 min-h-0">
            {/* LEFT COLUMN: FILTERS & LIST */}
            <div className="flex flex-col gap-4 min-h-0">
                <div className="grid grid-cols-2 gap-2">
                    {/* 1. SEGMENT SELECT */}
                    <Select 
                      value={filters.segment || ""} 
                      onValueChange={(val) => setFilters(prev => ({ ...prev, segment: val }))}
                    >
                        <SelectTrigger><SelectValue placeholder="Segment" /></SelectTrigger>
                        <SelectContent>
                            {options.segmentOptions.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    
                    {/* 2. DIRECT SEARCH INPUT (Replaces Popover) */}
                    <div className="relative z-50"> {/* z-50 ensures list floats above everything */}
                      <Input
                        placeholder="Underlying"
                        className="h-10 text-sm" // <--- ADDED: Matches SelectTrigger height and font size
                        value={filters.underlying || ""}
                        onChange={(e) => {
                          // 1. Allow typing freely
                          setFilters(prev => ({ ...prev, underlying: e.target.value.toUpperCase() }));
                          // 2. Open the suggestion list when typing
                          setUnderlyingOpen(true); 
                        }}
                        onFocus={() => setUnderlyingOpen(true)}
                        // On blur, we delay slightly to allow clicking an item before the list vanishes
                        onBlur={() => setTimeout(() => setUnderlyingOpen(false), 200)}
                        
                      />

                      {/* Auto-suggest List - Only shows when open and filters match */}
                      {underlyingOpen && (
                      <div className="absolute top-full left-0 w-full mt-1 z-50 bg-popover text-popover-foreground border rounded-md shadow-md max-h-[300px] overflow-y-auto">
                        {(() => {
                          // 1. Calculate matches first
                          const matches = options.underlyingOptions.filter((opt) =>
                            !filters.underlying ||
                            opt.includes((filters.underlying || "").toUpperCase())
                          );

                          // 2. Handle Empty State
                          if (matches.length === 0) {
                            return (
                              <div className="p-2 text-sm text-muted-foreground text-center">
                                No results found.
                              </div>
                            );
                          }

                          // 3. Render Matches
                          return matches.map((option) => (
                            <div
                              key={option}
                              className="flex items-center px-3 py-2 text-sm cursor-pointer hover:bg-accent hover:text-accent-foreground transition-colors"
                              onMouseDown={(e) => {
                                // Prevent blur from firing before click registers
                                e.preventDefault();
                              }}
                              onClick={() => {
                                setFilters((prev) => ({ ...prev, underlying: option }));
                                setUnderlyingOpen(false);
                              }}
                            >
                              {/* Checkmark icon */}
                              <Check
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  filters.underlying === option ? "opacity-100" : "opacity-0"
                                )}
                              />
                              {option}
                            </div>
                          ));
                        })()}
                      </div>
                    )}
                    </div>

                    {/* 3. EXPIRY SELECT */}
                    <Select 
                       value={filters.expiry || ""} 
                       onValueChange={(val) => setFilters(prev => ({ ...prev, expiry: val }))}
                       disabled={!filters.underlying}
                    >
                        <SelectTrigger><SelectValue placeholder="Expiry" /></SelectTrigger>
                        <SelectContent>
                            {options.expiryOptions.map(e => <SelectItem key={e} value={e}>{e}</SelectItem>)}
                        </SelectContent>
                    </Select>

                    {/* 4. STRIKE SELECT */}
                    <Select 
                       value={filters.strike || ""} 
                       onValueChange={(val) => setFilters(prev => ({ ...prev, strike: val }))}
                       disabled={!filters.underlying}
                    >
                        <SelectTrigger><SelectValue placeholder="Strike" /></SelectTrigger>
                        <SelectContent>
                            {options.strikeOptions.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>

                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                        placeholder="Search instruments..."
                        className="pl-10"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>

                {/* VIRTUALIZED LIST */}
                <div ref={parentRef} className="flex-1 border rounded-md overflow-y-auto contain-strict min-h-0">
                    <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
                        {rowVirtualizer.getVirtualItems().map(virtualItem => {
                            const item = filteredItems[virtualItem.index];
                            if (!item) return null;
                            return (
                                <InstrumentRow 
                                    key={item.instrument_key}
                                    item={item}
                                    isSelected={selectedKeysSet.has(item.instrument_key)}
                                    onClick={(e) => handleRowClick(virtualItem.index, e)}
                                    style={{
                                      position: 'absolute',
                                      top: 0,
                                      left: 0,
                                      width: '100%',
                                      height: `${virtualItem.size}px`,
                                      transform: `translateY(${virtualItem.start}px)`,
                                    }}
                                />
                            )
                        })}
                        {filteredItems.length === 0 && (
                             <div className="absolute top-0 left-0 w-full p-4 text-center text-muted-foreground">
                                No instruments found.
                             </div>
                        )}
                    </div>
                </div>
            </div>

            {/* RIGHT COLUMN: SELECTED ITEMS */}
            <div className="flex flex-col gap-4 overflow-hidden">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{selectedItems.length} selected</h3>
                  {selectedItems.length > 0 && (
                    <Button variant="ghost" size="sm" onClick={() => setSelectedItems([])} className="h-auto py-1">Clear all</Button>
                  )}
                </div>
                <ScrollArea className="flex-1 border rounded-md bg-muted/10">
                    <div className="p-2 space-y-1">
                        {selectedItems.map(item => (
                            <div key={item.instrument_key} className="flex items-center justify-between p-2 rounded-md bg-background border shadow-sm group">
                                <div className="overflow-hidden">
                                    <div className="font-medium truncate">{item.trading_symbol}</div>
                                    <div className="text-xs text-muted-foreground truncate">{item.name}</div>
                                </div>
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity" 
                                  onClick={() => handleSelect(item)}
                                >
                                    <X className="h-3 w-3" />
                                </Button>
                            </div>
                        ))}
                    </div>
                </ScrollArea>
            </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setIsOpen(false)}>Cancel</Button>
          <Button onClick={handleSubmit} disabled={selectedItems.length === 0}>
            Add Items
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}