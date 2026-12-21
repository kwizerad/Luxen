"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit,
  Layers,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authFetch } from "@/lib/e2e-crypto";
import type { RotaCategoryRecord } from "@/lib/rota/types";

interface RotaCategoriesManagerProps {
  canManage: boolean;
  onSyncExamCategories?: () => void;
}

export function RotaCategoriesManager({
  canManage,
  onSyncExamCategories,
}: RotaCategoriesManagerProps) {
  const [categories, setCategories] = useState<RotaCategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingOrder, setSavingOrder] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [newEn, setNewEn] = useState("");
  const [newRw, setNewRw] = useState("");
  const [newFr, setNewFr] = useState("");
  const [creating, setCreating] = useState(false);

  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [editEn, setEditEn] = useState("");
  const [editRw, setEditRw] = useState("");
  const [editFr, setEditFr] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/rota/questions?mode=categories", {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.categories)) {
        setCategories(data.categories);
      }
    } catch {
      toast.error("Failed to load Rota traffic categories");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const en = newEn.trim();
    if (en.length < 2) {
      toast.error("Category name must be at least 2 characters");
      return;
    }
    setCreating(true);
    try {
      const res = await authFetch("/api/rota/questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: en,
          labels: {
            en,
            rw: newRw.trim() || en,
            fr: newFr.trim() || en,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to create Rota category");
      }
      if (Array.isArray(data.categories)) {
        setCategories(data.categories);
      }
      setNewEn("");
      setNewRw("");
      setNewFr("");
      setShowCreate(false);
      toast.success(data.created ? "Traffic category created & linked" : "Category already exists");
      onSyncExamCategories?.();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create category");
    } finally {
      setCreating(false);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= categories.length) return;
    const prev = [...categories];
    const next = [...categories];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setCategories(next);
    setSavingOrder(true);
    try {
      const res = await authFetch("/api/rota/questions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slugs: next.map((c) => c.slug) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to arrange categories");
      }
      if (Array.isArray(data.categories)) {
        setCategories(data.categories);
      }
      toast.success("Traffic category order updated");
    } catch (err: any) {
      setCategories(prev);
      toast.error(err?.message || "Failed to save arrangement");
    } finally {
      setSavingOrder(false);
    }
  };

  const startEdit = (cat: RotaCategoryRecord) => {
    setEditingSlug(cat.slug);
    setEditEn(cat.labels.en);
    setEditRw(cat.labels.rw);
    setEditFr(cat.labels.fr);
  };

  const saveEdit = async (slug: string) => {
    if (!editEn.trim()) {
      toast.error("English label is required");
      return;
    }
    setSavingEdit(true);
    try {
      const res = await authFetch("/api/rota/questions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          labels: {
            en: editEn.trim(),
            rw: editRw.trim() || editEn.trim(),
            fr: editFr.trim() || editEn.trim(),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update category");
      }
      if (Array.isArray(data.categories)) {
        setCategories(data.categories);
      }
      setEditingSlug(null);
      toast.success("Category labels updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update labels");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (slug: string) => {
    setDeletingSlug(slug);
    try {
      const res = await authFetch(`/api/rota/questions?slug=${encodeURIComponent(slug)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete category");
      }
      if (Array.isArray(data.categories)) {
        setCategories(data.categories);
      }
      toast.success("Custom Rota category removed");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove category");
    } finally {
      setDeletingSlug(null);
    }
  };

  return (
    <div className="admin-card p-5 sm:p-6 border border-[var(--admin-border)] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 flex items-center justify-center shrink-0">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[var(--admin-text)]">
                Rota Traffic Categories
              </h2>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 tabular-nums">
                {categories.length}
              </span>
              {savingOrder && <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--admin-muted)]" />}
            </div>
            <p className="text-xs text-[var(--admin-muted)]">
              Create and arrange traffic-rule categories shown to students in Rota (synced with exam categories).
            </p>
          </div>
        </div>
        {canManage && (
          <Button
            type="button"
            size="sm"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((prev) => !prev)}
          >
            {showCreate ? (
              <>
                <X className="h-4 w-4" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Add Traffic Category
              </>
            )}
          </Button>
        )}
      </div>

      {showCreate && canManage && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label htmlFor="rota-cat-en" className="text-xs font-semibold">
                English Name *
              </Label>
              <Input
                id="rota-cat-en"
                value={newEn}
                onChange={(e) => setNewEn(e.target.value)}
                placeholder="e.g. Night Driving"
                required
                className="bg-[var(--admin-card-bg)] border-[var(--admin-border)]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rota-cat-rw" className="text-xs font-semibold">
                Kinyarwanda Name
              </Label>
              <Input
                id="rota-cat-rw"
                value={newRw}
                onChange={(e) => setNewRw(e.target.value)}
                placeholder="e.g. Gutwara nijoro"
                className="bg-[var(--admin-card-bg)] border-[var(--admin-border)]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rota-cat-fr" className="text-xs font-semibold">
                French Name
              </Label>
              <Input
                id="rota-cat-fr"
                value={newFr}
                onChange={(e) => setNewFr(e.target.value)}
                placeholder="e.g. Conduite de nuit"
                className="bg-[var(--admin-card-bg)] border-[var(--admin-border)]"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={creating}>
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Create &amp; Sync Category
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--admin-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading traffic categories...
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {categories.map((cat, idx) => {
            const isEditing = editingSlug === cat.slug;
            return (
              <div
                key={cat.slug}
                className="p-3.5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] flex flex-col gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-indigo-500/15 text-indigo-400 text-xs font-bold tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-sm font-bold text-[var(--admin-text)] truncate">
                        {cat.labels.en}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-zinc-500/15 text-[var(--admin-muted)]">
                        {cat.isBuiltin ? "Core" : "Custom"}
                      </span>
                      {cat.examCategoryId && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400">
                          Linked
                        </span>
                      )}
                    </div>
                    {!isEditing && (
                      <p className="text-xs text-[var(--admin-muted)] mt-1 truncate">
                        RW: {cat.labels.rw} · FR: {cat.labels.fr}
                      </p>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={idx === 0 || savingOrder}
                        onClick={() => handleMove(idx, -1)}
                        title="Move up"
                        aria-label="Move category up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        disabled={idx === categories.length - 1 || savingOrder}
                        onClick={() => handleMove(idx, 1)}
                        title="Move down"
                        aria-label="Move category down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        onClick={() => (isEditing ? setEditingSlug(null) : startEdit(cat))}
                        title="Edit labels"
                        aria-label="Edit category labels"
                      >
                        {isEditing ? <X className="h-3.5 w-3.5" /> : <Edit className="h-3.5 w-3.5" />}
                      </Button>
                      {!cat.isBuiltin && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-rose-400 hover:text-rose-300"
                          disabled={deletingSlug === cat.slug}
                          onClick={() => handleDelete(cat.slug)}
                          title="Remove custom category"
                          aria-label="Remove custom category"
                        >
                          {deletingSlug === cat.slug ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {isEditing && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--admin-border)]">
                    <Input
                      value={editEn}
                      onChange={(e) => setEditEn(e.target.value)}
                      placeholder="English"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={editRw}
                      onChange={(e) => setEditRw(e.target.value)}
                      placeholder="Kinyarwanda"
                      className="h-8 text-xs"
                    />
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={editFr}
                        onChange={(e) => setEditFr(e.target.value)}
                        placeholder="French"
                        className="h-8 text-xs flex-1"
                      />
                      <Button
                        type="button"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        disabled={savingEdit}
                        onClick={() => saveEdit(cat.slug)}
                        aria-label="Save labels"
                      >
                        {savingEdit ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
