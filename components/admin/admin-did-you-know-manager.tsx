"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Check,
  Edit,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lightbulb,
  Loader2,
  Plus,
  Smile,
  Sparkles,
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
  sanitizeSafeImageUrl,
  type DidYouKnowTip,
  type EmojiAnimationPreset,
} from "@/lib/navo-features";

function AdminAnimatedEmojiPreview({
  emoji,
  preset,
  sizeClass = "text-2xl",
}: {
  emoji: string;
  preset: EmojiAnimationPreset;
  sizeClass?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (!emoji) return null;
  if (prefersReduced || preset === "none") {
    return <span className={`${sizeClass} leading-none select-none`}>{emoji}</span>;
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
      className={`inline-block ${sizeClass} leading-none select-none`}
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
  const [previewGifError, setPreviewGifError] = useState(false);
  const [isActive, setIsActive] = useState(true);

  // Per-tip inline quick asset editor state
  const [assetEditorTipId, setAssetEditorTipId] = useState<string | null>(null);
  const [inlineEmoji, setInlineEmoji] = useState("");
  const [inlineEmojiAnimation, setInlineEmojiAnimation] = useState<EmojiAnimationPreset>("float");
  const [inlineGifUrl, setInlineGifUrl] = useState("");
  const [inlineGifError, setInlineGifError] = useState(false);
  const [savingInlineAsset, setSavingInlineAsset] = useState(false);
  const [uploadingInlineGif, setUploadingInlineGif] = useState(false);

  const formRef = useRef<HTMLFormElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);
  const inlineGifInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    setPreviewGifError(false);
  }, [gifUrl]);

  useEffect(() => {
    setInlineGifError(false);
  }, [inlineGifUrl]);

  const safeComposerGif = useMemo(() => sanitizeSafeImageUrl(gifUrl), [gifUrl]);
  const safeInlineGif = useMemo(() => sanitizeSafeImageUrl(inlineGifUrl), [inlineGifUrl]);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setMessage("");
    setEmoji("💡");
    setEmojiAnimation("float");
    setGifUrl("");
    setPreviewGifError(false);
    setIsActive(true);
  };

  const uploadGifFile = async (file: File): Promise<string | null> => {
    if (!file.type.startsWith("image/")) {
      toast.error("Select a GIF or image file");
      return null;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error("File must be smaller than 12MB");
      return null;
    }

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
    return data.url as string;
  };

  const handleGifFileSelect = async (file: File) => {
    setUploadingGif(true);
    try {
      const uploadedUrl = await uploadGifFile(file);
      if (uploadedUrl) {
        setGifUrl(uploadedUrl);
        toast.success("GIF uploaded");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload GIF");
    } finally {
      setUploadingGif(false);
      if (gifInputRef.current) gifInputRef.current.value = "";
    }
  };

  const handleInlineGifFileSelect = async (file: File) => {
    setUploadingInlineGif(true);
    try {
      const uploadedUrl = await uploadGifFile(file);
      if (uploadedUrl) {
        setInlineGifUrl(uploadedUrl);
        toast.success("GIF uploaded");
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload GIF");
    } finally {
      setUploadingInlineGif(false);
      if (inlineGifInputRef.current) inlineGifInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !message.trim()) return;
    if (gifUrl.trim() && !safeComposerGif) {
      toast.error("Enter a valid GIF URL starting with https://, http://, or /");
      return;
    }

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
    setAssetEditorTipId(null);
    setEditingId(tip.id);
    setTitle(tip.title || "");
    setMessage(tip.message || "");
    setEmoji(tip.emoji || "");
    setEmojiAnimation(tip.emoji_animation || "float");
    setGifUrl(tip.gif_url || "");
    setIsActive(tip.is_active);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const openInlineAssetEditor = (tip: DidYouKnowTip) => {
    if (assetEditorTipId === tip.id) {
      setAssetEditorTipId(null);
      return;
    }
    setAssetEditorTipId(tip.id);
    setInlineEmoji(tip.emoji || "");
    setInlineEmojiAnimation(tip.emoji_animation || "float");
    setInlineGifUrl(tip.gif_url || "");
    setInlineGifError(false);
  };

  const handleSaveInlineAsset = async (tipId: string) => {
    if (readOnly) return;
    if (inlineGifUrl.trim() && !safeInlineGif) {
      toast.error("Enter a valid GIF URL starting with https://, http://, or /");
      return;
    }
    setSavingInlineAsset(true);
    try {
      const res = await authFetch("/api/did-you-know", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: tipId,
          emoji: inlineEmoji.trim(),
          emoji_animation: inlineEmojiAnimation,
          gif_url: inlineGifUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update assets");

      setTips(data.tips || []);
      setAssetEditorTipId(null);
      toast.success("Tip visual assets updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save tip assets");
    } finally {
      setSavingInlineAsset(false);
    }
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
      if (assetEditorTipId === id) setAssetEditorTipId(null);
      toast.success("Tip deleted");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete tip");
    }
  };

  const animLabel = (preset?: EmojiAnimationPreset) =>
    EMOJI_ANIMATION_OPTIONS.find((o) => o.value === preset)?.label || "Float";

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
              Create tips and assign animated emojis or GIF URLs displayed on the student dashboard.
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-[var(--admin-muted)] tabular-nums">
          {tips.filter((t) => t.is_active).length} active · {tips.length} total
        </span>
      </div>

      {/* Tip Authoring Form */}
      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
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

        {/* Asset Assignment: Animated Emoji + GIF URL / Upload */}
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
                    Clear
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

          {/* GIF URL / Upload Picture */}
          <div className="space-y-2 p-4 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)]">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)] flex items-center gap-1.5">
                <ImageIcon className="h-3.5 w-3.5" />
                GIF URL or Upload (Optional)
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
                placeholder="https://... (Paste GIF URL or upload)"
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

            {gifUrl.trim() && !safeComposerGif && (
              <p className="text-[11px] text-rose-400">
                URL must start with https://, http://, or /
              </p>
            )}

            {safeComposerGif && !previewGifError && (
              <div className="mt-2 rounded-lg overflow-hidden border border-[var(--admin-border)] bg-black/20 max-h-28 flex items-center justify-center p-1">
                <img
                  src={safeComposerGif}
                  alt="GIF preview"
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewGifError(true)}
                  className="max-h-24 w-auto object-contain rounded"
                />
              </div>
            )}

            {previewGifError && (
              <p className="text-[11px] text-amber-400">
                Unable to preview this GIF URL. Verify the link points directly to an image or GIF.
              </p>
            )}
          </div>
        </div>

        {/* Live Student Dashboard Widget Preview */}
        {(message.trim() || emoji || safeComposerGif) && (
          <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] p-3.5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--admin-muted)]">
              Student Dashboard Widget Preview
            </p>
            <div className="relative w-full rounded-xl bg-white dark:bg-[#111318] border border-zinc-200 dark:border-zinc-800 p-3.5 text-zinc-900 dark:text-zinc-100">
              <div className="flex items-center gap-2 mb-2">
                <span className="h-6 w-6 rounded-md bg-amber-500 text-white flex items-center justify-center shrink-0">
                  <Lightbulb className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-bold">Waruziko?</span>
              </div>
              <div className="flex items-center gap-3">
                {(emoji || (safeComposerGif && !previewGifError)) && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    {emoji && (
                      <div className="h-11 w-11 rounded-xl bg-zinc-100 dark:bg-[#181B22] border border-zinc-200 dark:border-zinc-800 flex items-center justify-center shrink-0">
                        <AdminAnimatedEmojiPreview emoji={emoji} preset={emojiAnimation} />
                      </div>
                    )}
                    {safeComposerGif && !previewGifError && (
                      <div className="rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#181B22] shrink-0 p-0.5">
                        <img
                          src={safeComposerGif}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-14 w-auto max-w-[120px] object-contain block rounded-lg"
                        />
                      </div>
                    )}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  {title.trim() && (
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {title.trim()}
                    </p>
                  )}
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 break-words">
                    {message.trim() || "Tip preview text..."}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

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

      {/* Published / Saved Tips List with Per-Tip Asset Assignment */}
      <div className="space-y-3 pt-3 border-t border-[var(--admin-border)]">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
            Manage Tips & Assigned Assets
          </h3>
          <span className="text-[11px] text-[var(--admin-muted)]">
            Click &ldquo;Assign Asset&rdquo; on any tip to attach or change its emoji or GIF URL
          </span>
        </div>

        {loading ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          </div>
        ) : tips.length === 0 ? (
          <p className="text-xs text-[var(--admin-muted)] py-4 text-center">
            No tips created yet. Add one above to display Waruziko? on the student desktop.
          </p>
        ) : (
          tips.map((tip) => {
            const safeTipGif = sanitizeSafeImageUrl(tip.gif_url);
            const isAssignOpen = assetEditorTipId === tip.id;

            return (
              <div
                key={tip.id}
                className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {tip.emoji && (
                      <div className="h-10 w-10 rounded-lg bg-[var(--admin-card-bg)] border border-[var(--admin-border)] flex items-center justify-center shrink-0">
                        <AdminAnimatedEmojiPreview
                          emoji={tip.emoji}
                          preset={tip.emoji_animation || "float"}
                          sizeClass="text-xl"
                        />
                      </div>
                    )}
                    {safeTipGif && (
                      <img
                        src={safeTipGif}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-10 w-14 rounded-lg object-contain bg-[var(--admin-card-bg)] border border-[var(--admin-border)] shrink-0"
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
                        <span className="text-[11px] text-[var(--admin-muted)]">
                          ·{" "}
                          {tip.emoji
                            ? `Emoji (${animLabel(tip.emoji_animation)})`
                            : "No emoji"}
                          {safeTipGif ? " + GIF" : ""}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--admin-muted)] mt-0.5 break-words">
                        {tip.message}
                      </p>
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      <Button
                        type="button"
                        variant={isAssignOpen ? "default" : "outline"}
                        size="sm"
                        onClick={() => openInlineAssetEditor(tip)}
                        title="Assign animated emoji or GIF URL"
                        className="gap-1.5"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Assign Asset</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleToggleActive(tip)}
                        title={tip.is_active ? "Pause tip" : "Activate tip"}
                      >
                        {tip.is_active ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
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

                {/* Inline Per-Tip Asset Assignment Drawer */}
                {isAssignOpen && !readOnly && (
                  <div className="border-t border-[var(--admin-border)] bg-[var(--admin-card-bg)] p-4 space-y-4">
                    <div className="grid md:grid-cols-2 gap-4">
                      {/* Inline Emoji + Preset */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)] flex items-center gap-1.5">
                            <Smile className="h-3.5 w-3.5" />
                            Assign Animated Emoji
                          </Label>
                          <div className="flex items-center gap-2">
                            {inlineEmoji && (
                              <AdminAnimatedEmojiPreview
                                emoji={inlineEmoji}
                                preset={inlineEmojiAnimation}
                                sizeClass="text-xl"
                              />
                            )}
                            {inlineEmoji && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setInlineEmoji("")}
                                className="h-6 px-2 text-[11px]"
                              >
                                Clear
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {DID_YOU_KNOW_EMOJIS.map((item) => (
                            <button
                              key={item}
                              type="button"
                              onClick={() => setInlineEmoji(item)}
                              className={`h-8 w-8 rounded-lg border text-base flex items-center justify-center transition-colors cursor-pointer ${
                                inlineEmoji === item
                                  ? "border-indigo-500 bg-indigo-500/20"
                                  : "border-[var(--admin-border)] hover:bg-[var(--admin-hover-bg)]"
                              }`}
                            >
                              {item}
                            </button>
                          ))}
                          <Input
                            value={inlineEmoji}
                            onChange={(e) => setInlineEmoji(e.target.value)}
                            placeholder="Custom"
                            maxLength={8}
                            className="w-20 h-8 text-center rounded-lg bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)] text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {EMOJI_ANIMATION_OPTIONS.map((opt) => (
                            <Button
                              key={opt.value}
                              type="button"
                              size="sm"
                              variant={inlineEmojiAnimation === opt.value ? "default" : "outline"}
                              onClick={() => setInlineEmojiAnimation(opt.value)}
                              className="h-7 px-2.5 text-xs"
                            >
                              {opt.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* Inline GIF URL / Upload */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)] flex items-center gap-1.5">
                            <ImageIcon className="h-3.5 w-3.5" />
                            Assign GIF URL
                          </Label>
                          {inlineGifUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setInlineGifUrl("")}
                              className="h-6 px-2 text-[11px] text-rose-400"
                            >
                              <X className="h-3 w-3 mr-1" />
                              Clear
                            </Button>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <Input
                            value={inlineGifUrl}
                            onChange={(e) => setInlineGifUrl(e.target.value)}
                            placeholder="https://... (Paste GIF URL)"
                            disabled={savingInlineAsset || uploadingInlineGif}
                            className="flex-1 h-8 rounded-lg bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)] text-xs"
                          />
                          <input
                            ref={inlineGifInputRef}
                            type="file"
                            accept="image/gif,image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleInlineGifFileSelect(file);
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={savingInlineAsset || uploadingInlineGif}
                            onClick={() => inlineGifInputRef.current?.click()}
                            className="h-8 shrink-0 text-xs"
                          >
                            {uploadingInlineGif ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>Upload</span>
                          </Button>
                        </div>

                        {inlineGifUrl.trim() && !safeInlineGif && (
                          <p className="text-[11px] text-rose-400">
                            URL must start with https://, http://, or /
                          </p>
                        )}

                        {safeInlineGif && !inlineGifError && (
                          <div className="rounded-lg overflow-hidden border border-[var(--admin-border)] bg-black/20 max-h-24 flex items-center justify-center p-1">
                            <img
                              src={safeInlineGif}
                              alt="Assigned GIF preview"
                              referrerPolicy="no-referrer"
                              onError={() => setInlineGifError(true)}
                              className="max-h-20 w-auto object-contain rounded"
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setAssetEditorTipId(null)}
                        disabled={savingInlineAsset}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveInlineAsset(tip.id)}
                        disabled={savingInlineAsset}
                      >
                        {savingInlineAsset ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Save Asset</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
