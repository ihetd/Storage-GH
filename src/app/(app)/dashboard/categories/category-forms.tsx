"use client";

import { useRef, useState } from "react";
import {
  createCategory,
  updateCategory,
  deleteCategory,
} from "@/lib/actions/categories";
import { useFormAction } from "@/lib/use-form-action";
import { DeleteButton } from "@/components/delete-button";
import { btnPrimary, btnSecondary, inputClass } from "@/components/ui";

type Category = { id: string; name: string; sortOrder: number };

export function CategoryCreateForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const { run, pending, error } = useFormAction(createCategory, () =>
    formRef.current?.reset(),
  );

  return (
    <form ref={formRef} action={run} className="flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <label className="mb-1 block text-xs font-medium text-cream/60">
          Name
        </label>
        <input name="name" required placeholder="e.g. Hoodies" className={inputClass} />
      </div>
      <div className="w-24">
        <label className="mb-1 block text-xs font-medium text-cream/60">
          Sort
        </label>
        <input name="sortOrder" type="number" defaultValue={0} min={0} className={inputClass} />
      </div>
      <button type="submit" disabled={pending} className={btnPrimary}>
        Add category
      </button>
      {error ? (
        <p className="w-full text-sm text-danger">{error}</p>
      ) : null}
    </form>
  );
}

export function CategoryRow({ category }: { category: Category }) {
  const [editing, setEditing] = useState(false);
  const { run, pending, error } = useFormAction(updateCategory, () =>
    setEditing(false),
  );

  if (editing) {
    return (
      <tr className="border-t border-edge/60">
        <td colSpan={3} className="px-3 py-2">
          <form action={run} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="id" value={category.id} />
            <div className="min-w-48 flex-1">
              <input name="name" defaultValue={category.name} required className={inputClass} />
            </div>
            <div className="w-24">
              <input
                name="sortOrder"
                type="number"
                defaultValue={category.sortOrder}
                min={0}
                className={inputClass}
              />
            </div>
            <button type="submit" disabled={pending} className={btnPrimary}>
              Save
            </button>
            <button type="button" onClick={() => setEditing(false)} className={btnSecondary}>
              Cancel
            </button>
            {error ? (
              <p className="w-full text-sm text-danger">{error}</p>
            ) : null}
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-edge/60">
      <td className="px-3 py-2.5 font-medium text-cream">{category.name}</td>
      <td className="px-3 py-2.5 text-cream/60">{category.sortOrder}</td>
      <td className="px-3 py-2.5 text-right">
        <span className="inline-flex items-center gap-1 sm:gap-3">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-gold hover:underline sm:min-h-0 sm:px-0 sm:text-xs"
          >
            Edit
          </button>
          <DeleteButton
            action={deleteCategory.bind(null, category.id)}
            confirmLabel="Delete category?"
          />
        </span>
      </td>
    </tr>
  );
}
