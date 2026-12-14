"use client";

import { useSyncExternalStore } from "react";

// The cart lives in this browser only (localStorage): no account, no server
// state until the customer orders. Prices kept here are for display; the
// server looks every price and stock count up again when the order is placed.
export type CartLine = {
  variantId: string;
  productId: string;
  title: string;
  subtitle: string | null;
  size: string;
  price: number;
  imageUrl: string | null;
  qty: number;
};

const KEY = "gymhood-cart-v1";
const MAX_QTY = 10;
const EMPTY: CartLine[] = [];
let cache: { raw: string | null; lines: CartLine[] } = { raw: null, lines: EMPTY };
const listeners = new Set<() => void>();

function read(): CartLine[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (raw === cache.raw) return cache.lines;
  let lines: CartLine[] = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) lines = parsed as CartLine[];
  } catch {
    lines = EMPTY;
  }
  cache = { raw, lines };
  return lines;
}

function write(lines: CartLine[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(lines));
  } catch {
    // Private mode or full storage: the cart just won't persist.
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function useCart(): CartLine[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function addToCart(line: Omit<CartLine, "qty">) {
  const lines = read();
  const found = lines.find((l) => l.variantId === line.variantId);
  write(
    found
      ? lines.map((l) => (l === found ? { ...l, qty: Math.min(MAX_QTY, l.qty + 1) } : l))
      : [...lines, { ...line, qty: 1 }],
  );
}

export function setQty(variantId: string, qty: number) {
  const lines = read();
  write(
    qty <= 0
      ? lines.filter((l) => l.variantId !== variantId)
      : lines.map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(MAX_QTY, qty) } : l)),
  );
}

export function clearCart() {
  write([]);
}
