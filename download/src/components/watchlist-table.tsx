"use client";

import type { WatchlistItem } from "@/lib/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ItemActions } from "./item-actions";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useState } from "react";
import { Checkbox } from "./ui/checkbox";
import { Button } from "./ui/button";
import { ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

type SortKey = keyof Omit<WatchlistItem, 'id'>;
type SortDirection = "asc" | "desc";

interface WatchlistTableProps {
  items: WatchlistItem[];
  selectedItemIds: string[];
  setSelectedItemIds: (ids: string[]) => void;
  sortKey: SortKey;
  sortDirection: SortDirection;
  setSortKey: (key: SortKey) => void;
  setSortDirection: (dir: SortDirection) => void;
}

// ✅ FIX 1: Define widths that sum exactly to 100% (minus 15% for checkbox/actions)
// Checkbox (5%) + Actions (10%) = 15% used. 
// Remaining 85% distributed below:
const tableColumns: { key: SortKey; label: string; className: string }[] = [
    { key: 'trading_symbol', label: 'Trading Symbol', className: 'w-[25%]' },
    { key: 'name', label: 'Name', className: 'w-[15%]' },
    { key: 'strike_price', label: 'Strike Price', className: 'w-[15%]' },
    { key: 'instrument_key', label: 'Instrument Key', className: 'w-[20%]' },
    { key: 'expiry', label: 'Expiry', className: 'w-[10%]' },
];

export function WatchlistTable({ 
    items, 
    selectedItemIds, 
    setSelectedItemIds,
    sortKey,
    sortDirection,
    setSortKey,
    setSortDirection
}: WatchlistTableProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [lastSelectedIndex, setLastSelectedIndex] = useState<number | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 65,
    gap: 0,
  });

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "INR",
    }).format(value);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString();
  };

  const handleSelectAll = (checked: boolean) => {
    setSelectedItemIds(checked ? items.map(item => item.id) : []);
  };

  const handleRowClick = (
    clickedIndex: number,
    clickedId: string,
    event: React.MouseEvent
  ) => {
    if (event.nativeEvent.shiftKey && lastSelectedIndex !== null) {
      const start = Math.min(lastSelectedIndex, clickedIndex);
      const end = Math.max(lastSelectedIndex, clickedIndex);
      const rangeIds = items.slice(start, end + 1).map(item => item.id);

      const selection = new Set(selectedItemIds);
      rangeIds.forEach(id => selection.add(id));
      setSelectedItemIds(Array.from(selection));
    } else {
      const isSelected = selectedItemIds.includes(clickedId);
      setSelectedItemIds(
        isSelected
          ? selectedItemIds.filter(id => id !== clickedId)
          : [...selectedItemIds, clickedId]
      );
      setLastSelectedIndex(clickedIndex);
    }
  };
  
  const isAllSelected = items.length > 0 && selectedItemIds.length === items.length;

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  return (
    <div ref={parentRef} className="rounded-lg border bg-card overflow-auto h-[calc(100vh-14rem)] relative">
      <Table className="w-full"> 
        <TableHeader className="sticky top-0 bg-card z-10 block min-w-full">
          {/* ✅ FIX 2: Ensure Header Row is Flex and width is full */}
          <TableRow className="flex w-full items-center border-b">
            
            <TableHead className="p-2 pl-4 w-[5%] flex-shrink-0 flex items-center">
               <Checkbox 
                 checked={isAllSelected}
                 onCheckedChange={handleSelectAll}
                 aria-label="Select all rows"
               />
            </TableHead>

            {tableColumns.map(col => (
                <TableHead key={col.key} className={cn(col.className, 'p-2 flex-shrink-0 flex items-center')}>
                     <Button variant="ghost" onClick={() => handleSort(col.key)} className="px-2 py-1 h-auto -ml-2 hover:bg-transparent">
                        {col.label}
                        <ArrowUpDown className={cn(
                            "ml-2 h-4 w-4",
                            sortKey !== col.key && "text-muted-foreground/50"
                        )} />
                    </Button>
                </TableHead>
            ))}

            <TableHead className="text-right p-2 w-[10%] flex-shrink-0 flex items-center justify-end pr-4">Actions</TableHead>
          </TableRow>
        </TableHeader>

        <TableBody style={{ height: `${rowVirtualizer.getTotalSize()}px` }} className="relative block min-w-full">
          {rowVirtualizer.getVirtualItems().map((virtualItem) => {
            const item = items[virtualItem.index];
            const isSelected = selectedItemIds.includes(item.id);
            return (
              <TableRow 
                key={item.id}
                onClick={(e) => handleRowClick(virtualItem.index, item.id, e)}
                className={cn(
                  "absolute w-full hover:bg-muted/50 flex items-center",
                  "transition-transform duration-300 ease-in-out"
                )}
                data-state={isSelected ? "selected" : ""}
                style={{
                  height: `${virtualItem.size}px`,
                  transform: `translateY(${virtualItem.start}px)`,
                }}
              >
                <TableCell className="p-2 pl-4 w-[5%] flex-shrink-0">
                  <Checkbox 
                    checked={isSelected}
                    aria-label={`Select row for ${item.name}`}
                    className="pointer-events-none"
                  />
                </TableCell>
                
                {/* --- TRUNCATION APPLIED BELOW --- */}
                <TableCell className="w-[25%] p-2 flex-shrink-0 overflow-hidden">
                  {/* Add truncate to the text divs */}
                  <div className="font-medium truncate" title={item.trading_symbol}>
                    {item.trading_symbol}
                  </div>
                  <div className="text-sm text-muted-foreground truncate" title={item.underlying_symbol}>
                    {item.underlying_symbol}
                  </div>
                </TableCell>
                
                {/* Add truncate directly to the cell content if it's just text */}
                <TableCell className="w-[15%] p-2 flex-shrink-0 truncate" title={item.name}>
                    {item.name}
                </TableCell>
                
                <TableCell className="w-[15%] p-2 flex-shrink-0 truncate">
                    {formatCurrency(item.strike_price)}
                </TableCell>
                
                <TableCell className="w-[20%] p-2 flex-shrink-0 truncate" title={item.instrument_key}>
                    {item.instrument_key}
                </TableCell>
                
                <TableCell className="w-[10%] p-2 flex-shrink-0 truncate">
                    {formatDate(item.expiry)}
                </TableCell>
                
                <TableCell className="text-right w-[10%] p-2 flex-shrink-0 flex justify-end pr-4">
                    <ItemActions item={item} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}