"use client";

import { type ReactNode, useState, useCallback } from "react";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "@/components/ui/table";

// Adapted from the free shadcnblocks.com block data-table1. See components/ui/NOTICE.md
// for provenance and licensing. The original used @tanstack/react-table; this
// adapts the column/sorting shape using the existing shadcn table parts and
// manual sort state. No new dependencies.

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  numeric?: boolean;
  render: (row: T, index: number) => ReactNode;
  sortValue?: (row: T) => string | number | null | undefined;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  caption?: string;
  captionClassName?: string;
  sortable?: boolean;
  rowHeader?: boolean;
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  className?: string;
}

export default function DataTable<T>({
  columns,
  rows,
  caption,
  captionClassName,
  sortable = false,
  rowHeader = false,
  defaultSortKey,
  defaultSortDir = "asc",
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);

  const handleSort = useCallback(
    (key: string) => {
      if (sortKey === key) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setSortKey(key);
        setSortDir("asc");
      }
    },
    [sortKey],
  );

  const sortedRows = (() => {
    if (!sortable || !sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    const sortFn = col?.sortValue;
    if (!sortFn) return rows;
    return [...rows].sort((a, b) => {
      const va = sortFn(a);
      const vb = sortFn(b);
      // null/undefined always sort last regardless of direction
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const cmp = typeof va === "number" && typeof vb === "number"
        ? (va < vb ? -1 : va > vb ? 1 : 0)
        : String(va).localeCompare(String(vb), "en-GB");
      return sortDir === "asc" ? cmp : -cmp;
    });
  })();

  return (
    <div className={className}>
      <Table>
        {caption ? <TableCaption className={captionClassName}>{caption}</TableCaption> : null}
        <TableHeader>
          <TableRow>
            {columns.map((col) => {
              const isSorted = sortable && sortKey === col.key;
              const ariaSort = isSorted ? (sortDir === "asc" ? "ascending" : "descending") : sortable && col.sortValue ? "none" : undefined;
              return (
                <TableHead
                  key={col.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={col.align === "right" ? "text-right" : "text-left"}
                >
                  {sortable && col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="inline-flex min-h-11 items-center gap-1 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {col.header}
                      {isSorted ? (
                        <span aria-hidden="true" className="text-[10px]">{sortDir === "asc" ? "\u25B2" : "\u25BC"}</span>
                      ) : null}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sortedRows.map((row, i) => (
            <TableRow key={i}>
              {columns.map((col, ci) => {
                if (rowHeader && ci === 0) {
                  return (
                    <th key={col.key} scope="row" className="p-2 align-middle font-normal text-left">
                      {col.render(row, i)}
                    </th>
                  );
                }
                return (
                  <TableCell
                    key={col.key}
                    className={
                      col.align === "right"
                        ? "text-right tabular-nums"
                        : col.numeric
                          ? "text-right tabular-nums"
                          : undefined
                    }
                  >
                    {col.render(row, i)}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
