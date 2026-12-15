"use client";

import { createContext, useContext } from "react";

export type CatalogProduct = {
  id: string;
  name: string;
  variants: { id: string; label: string; quantity: number }[];
};

type Value = { catalog: CatalogProduct[]; provinces: string[] };
const Ctx = createContext<Value>({ catalog: [], provinces: [] });

// The stock list and the province list are the same for every order on the
// page. Sending them once here, instead of once per card, keeps a busy day's
// page small.
export function CatalogProvider({ catalog, provinces, children }: Value & { children: React.ReactNode }) {
  return (
    <Ctx.Provider value={{ catalog, provinces }}>
      {children}
      <datalist id="province-list">
        {provinces.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </Ctx.Provider>
  );
}

export const useCatalog = () => useContext(Ctx);
