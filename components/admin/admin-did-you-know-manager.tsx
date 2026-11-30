"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Edit,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Plus,
  Smile,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { authFetch } from "@/lib/e2e-crypto";
import {
  DID_YOU_KNOW_EMOJIS,
  EMOJI_ANIMATION_OPTIONS,
  type DidYouKnowTip,
  type EmojiAnimationPreset,
} from "@/lib/navo-features";

function AdminAnimatedEmojiPreview({
  emoji,
  preset,
}: {
  emoji: string;
  preset: EmojiAnimationPreset;
}) {
  const prefersReduced = useReducedMotion();

  if (!emoji) return null;
  if (prefersReduced || preset === "none") {
    return <span className="text-2xl leading-none select-none">{emoji}</span>;
  }

  const animateProps =
    preset === "bounce"
      ? { y: [0, -6, 0] }
      : preset === "pulse"
      ? { scale: [1, 1.16, 1] }
      : preset === "wiggle"
      ? { rotate: [0, -10, 10, -6, 6, 0] }
      : { y: [0, -4, 0], rotate: [0, 3, -3, 0] };

  return (
    <motion.span
      className="inline-block text-2xl leading-none select-none"
      animate={animateProps}
      transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
    >
      {emoji}
    </motion.span>
  );
}

export function AdminDidYouKnowManager({ readOnly = false }: { readOnly?: boolean }) {
  const [tips, setTips] = useState<DidYouKnowTip[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingGif, setUploadingGif] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [emoji, setEmoji] = useState<string>("💡");
  const [emojiAnimation, setEmojiAnimation] = useState<EmojiAnimationPreset>("float");
  const [gifUrl, setGifUrl] = useState("");
  const [isActive, setIsActive] = useState(true);

  const gifInputRef = useRef<HTMLInputElement>(null);

  const loadTips = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch("/api/did-you-know?all=1");
      const data = await res.json();
      if (res.ok && Array.isArray(data.tips)) {
        setTips(data.tips);
      }
    } catch {
      toast.error("Failed to load Waruziko tips");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTips();
  }, [loadTips]);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setMessage("");
    setEmoji("💡");
    setEmojiAnimation("float");
    setGifUrl("");
    setIsActive(true);
  };

  const handleGifFileSelect = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Select a GIF or image file");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error("File must be smaller than 12MB");
      return;
    }

    setUploadingGif(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("folder", "did-you-know-gifs");

      const res = await authFetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || "Upload failed");
      }
      setGifUrl(data.url);
      toast.success("GIF uploaded");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload GIF");
    } finally {
      setUploadingGif(false);
      if (gifInputRef.current) gifInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !message.trim()) return;

    setSaving(true);
    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        title: title.trim(),
        message: message.trim(),
        emoji: emoji.trim(),
        emoji_animation: emojiAnimation,
        gif_url: gifUrl.trim(),
        is_active: isActive,
      };

      const res = await authFetch("/api/did-you-know", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save tip");

      setTips(data.tips || []);
      toast.success(editingId ? "Tip updated" : "Tip published");
      resetForm();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save tip");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (tip: DidYouKnowTip) => {
    setEditingId(tip.id);
    setTitle(tip.title || "");
    setMessage(tip.message || "");
    setEmoji(tip.emoji || "");
    setEmojiAnimation(tip.emoji_animation || "float");
    setGifUrl(tip.gif_url || "");
    setIsActive(tip.is_active);
  };

  const handleToggleActive = async (tip: DidYouKnowTip) => {
    if (readOnly) return;
    try {
      const res = await authFetch("/api/did-you-know", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: tip.id, is_active: !tip.is_active }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update");
      setTips(data.tips || []);
      toast.success(!tip.is_active ? "Tip activated" : "Tip paused");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update tip");
    }
  };

  const handleDelete = async (id: string) => {
    if (readOnly) return;
    try {
      const res = await authFetch(`/api/did-you-know?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to delete");
      setTips(data.tips || []);
      if (editingId === id) resetForm();
      toast.success("Tip deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete tip");
    }
  };

  return (
    <div className="admin-card p-6 sm:p-8 border border-[var(--admin-border)] space-y-6">
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--admin-border)]">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/25">
            <Lightbulb className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--admin-text)]">
              Waruziko? / Did You Know Tips
            </h2>
            <p className="text-xs text-[var(--admin-muted)]">
              Publish desktop tips & feature updates with animated emojis or GIF pictures.
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-[var(--admin-muted)] tabular-nums">
          {tips.filter((t) => t.is_active).length} active · {tips.length} total
        </span>
      </div>

      {/* Tip Authoring Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
              Short Title (Optional)
            </Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. New Feature Update"
              disabled={saving || readOnly}
              maxLength={120}
              className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)] h-11"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
              Visible on Student Desktop
            </Label>
            <div className="flex items-center justify-between h-11 px-3.5 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)]">
              <span className="text-sm text-[var(--admin-text)]">
                {isActive ? "Published to Students" : "Draft (Hidden)"}
              </span>
              <Switch
                checked={isActive}
                onCheckedChange={setIsActive}
                disabled={saving || readOnly}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
            Tip Message
          </Label>
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write a clear, short tip or update for students..."
            rows={2}
            required
            maxLength={400}
            disabled={saving || readOnly}
            className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          />
        </div>

        {/* Animated Emoji Picker */}
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="space-y-2 p-4 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)]">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)] flex items-center gap-1.5">
                <Smile className="h-3.5 w-3.5" />
                Animated Emoji
              </Label>
              <div className="flex items-center gap-2">
                {emoji && <AdminAnimatedEmojiPreview emoji={emoji} preset={emojiAnimation} />}
                {emoji && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEmoji("")}
                    className="h-7 px-2 text-xs"
                  >
                    None
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {DID_YOU_KNOW_EMOJIS.map((item) => (
                <button
                  key={item}
                  type="button"
                  disabled={readOnly}
                  onClick={() => setEmoji(item)}
                  className={`h-9 w-9 rounded-lg border text-lg flex items-center justify-center transition-colors cursor-pointer ${
                    emoji === item
                      ? "border-indigo-500 bg-indigo-500/20"
                      : "border-[var(--admin-border)] hover:bg-[var(--admin-hover-bg)]"
                  }`}
                >
                  {item}
                </button>
              ))}
              <Input
                value={emoji}
                onChange={(e) => setEmoji(e.target.value)}
                placeholder="Custom"
                maxLength={8}
                disabled={readOnly}
                className="w-20 h-9 text-center rounded-lg bg-[var(--admin-card-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2">
              {EMOJI_ANIMATION_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="sm"
                  variant={emojiAnimation === opt.value ? "default" : "outline"}
                  onClick={() => setEmojiAnimation(opt.value)}
                  disabled={readOnly}
                  className="h-7 px-2.5 text-xs"
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>

          {/* GIF Picture Attachment */}
          <div className="space-y-2 p-4 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)]">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)] flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5" />
                GIF Picture (Optional)
              </Label>
              {gifUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setGifUrl("")}
                  className="h-7 px-2 text-xs text-rose-400"
                >
                  <X className="h-3.5 w-3.5 mr-1" />
                  Remove
                </Button>
              )}
            </div>

            <div className="flex gap-2">
              <Input
                value={gifUrl}
                onChange={(e) => setGifUrl(e.target.value)}
                placeholder="Paste GIF URL or upload a .gif..."
                disabled={saving || readOnly || uploadingGif}
                className="flex-1 h-9 rounded-lg bg-[var(--admin-card-bg)] border-[var(--admin-border)] text-[var(--admin-text)] text-xs"
              />
              <input
                ref={gifInputRef}
                type="file"
                accept="image/gif,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleGifFileSelect(file);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || readOnly || uploadingGif}
                onClick={() => gifInputRef.current?.click()}
                className="h-9 shrink-0"
              >
                {uploadingGif ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                <span>Upload GIF</span>
              </Button>
            </div>

            {gifUrl && (
              <div className="mt-2 rounded-lg overflow-hidden border border-[var(--admin-border)] bg-black/20 max-h-28 flex items-center justify-center">
                <img
                  src={gifUrl}
                  alt="GIF preview"
                  referrerPolicy="no-referrer"
                  className="max-h-28 w-auto object-contain"
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {editingId && (
            <Button type="button" variant="outline" onClick={resetForm} disabled={saving}>
              Cancel Edit
            </Button>
          )}
          <Button type="submit" disabled={saving || readOnly || !message.trim()}>
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>{editingId ? "Update Tip" : "Publish Tip"}</span>
          </Button>
        </div>
      </form>

      {/* Published / Saved Tips List */}
      <div className="space-y-2.5 pt-2 border-t border-[var(--admin-border)]">
        {loading ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          </div>
        ) : tips.length === 0 ? (
          <p className="text-xs text-[var(--admin-muted)] py-4 text-center">
            No tips created yet. Add one above to display Waruziko? on the student desktop.
          </p>
        ) : (
          tips.map((tip) => (
            <div
              key={tip.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)]"
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                {tip.emoji && (
                  <div className="h-10 w-10 rounded-lg bg-[var(--admin-card-bg)] border border-[var(--admin-border)] flex items-center justify-center shrink-0">
                    <AdminAnimatedEmojiPreview
                      emoji={tip.emoji}
                      preset={tip.emoji_animation || "float"}
                    />
                  </div>
                )}
                {tip.gif_url && (
                  <img
                    src={tip.gif_url}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-10 w-14 rounded-lg object-cover border border-[var(--admin-border)] shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {tip.title && (
                      <span className="text-sm font-semibold text-[var(--admin-text)]">
                        {tip.title}
                      </span>
                    )}
                    <span
                      className={`text-[11px] font-semibold ${
                        tip.is_active ? "text-emerald-400" : "text-[var(--admin-muted)]"
                      }`}
                    >
                      {tip.is_active ? "Active" : "Paused"}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--admin-muted)] mt-0.5 break-words">
                    {tip.message}
                  </p>
                </div>
              </div>

              {!readOnly && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleToggleActive(tip)}
                    title={tip.is_active ? "Pause tip" : "Activate tip"}
                  >
                    {tip.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleEdit(tip)}
                    title="Edit tip"
                  >
                    <Edit className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={() => handleDelete(tip.id)}
                    title="Delete tip"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
