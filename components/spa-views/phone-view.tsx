"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Edit3,
  LayoutGrid,
  List,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth-context";
import { useLanguage } from "@/lib/language-context";
import { createClient } from "@/lib/supabase/client";
import { authFetch } from "@/lib/e2e-crypto";

interface DirectoryContact {
  id: string;
  full_name: string;
  phone_number: string;
  email: string | null;
  updated_at: string | null;
}

interface PhoneViewProps {
  navigate?: (view: string, params?: Record<string, string>) => void;
}

type SortOrder = "az" | "za";
type ViewMode = "list" | "grid";

const AVATAR_TONES = [
  "bg-[#00B86B] text-white",
  "bg-emerald-600 text-white",
  "bg-teal-600 text-white",
  "bg-emerald-700 text-white",
  "bg-zinc-700 text-white",
  "bg-slate-700 text-white",
];

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || "")
      .join("")
      .toUpperCase() || "NV"
  );
}

function getAvatarTone(id: string, idx: number) {
  const sum = id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), idx);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

export function PhoneView({ navigate: _navigate }: PhoneViewProps) {
  const { user } = useAuth();
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = useCallback(
    (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en),
    [isRw, isFr]
  );

  const [myPhone, setMyPhone] = useState<string | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);

  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [savingPhone, setSavingPhone] = useState(false);

  const [contacts, setContacts] = useState<DirectoryContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [refreshingContacts, setRefreshingContacts] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("az");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const studentName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split("@")[0] ||
    loc("Umunyeshuri", "Étudiant", "Student");
  const studentAvatar =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;

  const loadMyPhone = useCallback(async () => {
    if (!user?.id) {
      setLoadingProfile(false);
      return;
    }
    const metaPhone = user.user_metadata?.phone_number as string | undefined;
    if (metaPhone && metaPhone.trim()) {
      setMyPhone(metaPhone.trim());
      setPhoneInput(metaPhone.trim());
    }
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("user_profiles")
        .select("phone_number, phone")
        .eq("id", user.id)
        .maybeSingle();
      const dbPhone = data?.phone_number?.trim() || data?.phone?.trim() || "";
      if (dbPhone) {
        setMyPhone(dbPhone);
        setPhoneInput(dbPhone);
      } else if (!metaPhone?.trim()) {
        setMyPhone(null);
        setPhoneInput("");
      }
    } catch {
      // keep metadata fallback
    } finally {
      setLoadingProfile(false);
    }
  }, [user?.id, user?.user_metadata?.phone_number]);

  const loadDirectory = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshingContacts(true);
      else setLoadingContacts(true);
      setDirectoryError(null);
      try {
        const res = await fetch(`/api/contacts/directory?t=${Date.now()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.error || "Failed to load directory");
        }
        setContacts(Array.isArray(json?.contacts) ? json.contacts : []);
      } catch (err) {
        console.error("Failed to fetch directory contacts:", err);
        setDirectoryError(
          loc(
            "Ntibyakunze gufungura urutonde rw'abantu.",
            "Impossible de charger l'annuaire.",
            "Could not load contacts directory."
          )
        );
      } finally {
        setLoadingContacts(false);
        setRefreshingContacts(false);
      }
    },
    [loc]
  );

  useEffect(() => {
    void loadMyPhone();
    void loadDirectory(false);

    const handlePhoneUpdated = (e: Event) => {
      const next = (e as CustomEvent<{ phoneNumber?: string }>)?.detail?.phoneNumber;
      if (next) {
        setMyPhone(next);
        setPhoneInput(next);
      }
    };
    const handleContactsUpdated = () => {
      void loadDirectory(true);
    };
    const handleVisibilityRefresh = () => {
      if (document.visibilityState === "visible") {
        void loadDirectory(true);
      }
    };

    window.addEventListener("navo-phone-updated", handlePhoneUpdated);
    window.addEventListener("navo-contacts-updated", handleContactsUpdated);
    window.addEventListener("focus", handleContactsUpdated);
    document.addEventListener("visibilitychange", handleVisibilityRefresh);

    return () => {
      window.removeEventListener("navo-phone-updated", handlePhoneUpdated);
      window.removeEventListener("navo-contacts-updated", handleContactsUpdated);
      window.removeEventListener("focus", handleContactsUpdated);
      document.removeEventListener("visibilitychange", handleVisibilityRefresh);
    };
  }, [loadMyPhone, loadDirectory]);

  const sortedAndFilteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? contacts.filter(
          (c) =>
            c.full_name.toLowerCase().includes(q) ||
            c.phone_number.toLowerCase().includes(q) ||
            (c.email && c.email.toLowerCase().includes(q))
        )
      : [...contacts];

    list.sort((a, b) => {
      const cmp = a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" });
      return sortOrder === "az" ? cmp : -cmp;
    });
    return list;
  }, [contacts, searchQuery, sortOrder]);

  const handleCopy = async (id: string, phoneNumber: string) => {
    try {
      await navigator.clipboard.writeText(phoneNumber);
      setCopiedId(id);
      toast.success(loc("Nimero yakoporowe!", "Numéro copié !", "Phone number copied!"));
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {
      toast.error(
        loc(
          "Ntibyakunze gukoporora nimero.",
          "Impossible de copier le numéro.",
          "Could not copy phone number."
        )
      );
    }
  };

  const handleOpenMyNumberDialog = () => {
    setPhoneError(null);
    setPhoneInput(myPhone || "");
    setSaveDialogOpen(true);
  };

  const handleSaveMyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneError(null);

    const trimmed = phoneInput.trim();
    const digits = trimmed.replace(/\D/g, "");
    if (!trimmed || digits.length < 7 || !/^[+\d\s().-]+$/.test(trimmed)) {
      setPhoneError(
        loc(
          "Shyiramo nimero ya telefone nyayo (nibura imibare 7).",
          "Veuillez saisir un numéro valide (au moins 7 chiffres).",
          "Please enter a valid phone number with at least 7 digits."
        )
      );
      return;
    }

    setSavingPhone(true);
    try {
      const res = await authFetch("/api/profile/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone_number: trimmed }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          json?.error ||
            loc(
              "Ntibyakunze kubika nimero.",
              "Échec de l'enregistrement.",
              "Failed to save phone number."
            )
        );
      }

      const savedPhone = json?.phone_number || trimmed;
      setMyPhone(savedPhone);
      setPhoneInput(savedPhone);

      try {
        const supabase = createClient();
        await supabase.auth.refreshSession();
      } catch {
        // Ignore refresh error
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("navo-phone-updated", {
            detail: { phoneNumber: savedPhone },
          })
        );
      }

      toast.success(
        loc(
          "Nimero yawe yabitswe neza!",
          "Numéro enregistré avec succès !",
          "Phone number saved successfully!"
        )
      );
      setSaveDialogOpen(false);
    } catch (err) {
      setPhoneError(
        err instanceof Error
          ? err.message
          : loc("Ntibyakunze kubika.", "Échec de la sauvegarde.", "Failed to save.")
      );
    } finally {
      setSavingPhone(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F7FB] dark:bg-[#0D111A] text-slate-900 dark:text-zinc-100">
      {/* Clean Contacts Header Bar (No bottom tabs, no fake phone frame) */}
      <div className="px-4 sm:px-6 py-3.5 bg-white dark:bg-[#131823] border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={handleOpenMyNumberDialog}
          title={
            myPhone
              ? loc("Vugurura nimero yawe", "Modifier mon numéro", "Update My Phone")
              : loc("Shyiramo nimero yawe", "Ajouter mon numéro", "Add My Phone")
          }
          aria-label={
            myPhone
              ? loc("Vugurura nimero yawe", "Modifier mon numéro", "Update My Phone")
              : loc("Shyiramo nimero yawe", "Ajouter mon numéro", "Add My Phone")
          }
          className="h-9 px-3 rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#1A202E] hover:border-[#00B86B]/60 hover:text-[#00B86B] text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">
            {myPhone
              ? loc("Vugurura Nimero", "Mon Numéro", "My Number")
              : loc("Shyiramo Nimero", "Ajouter N°", "Add Number")}
          </span>
        </button>

        <div className="text-center min-w-0">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
            {loc("Contact", "Contacts", "Contacts")}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadDirectory(true)}
            disabled={refreshingContacts}
            title={loc("Vugurura urutonde", "Actualiser", "Refresh contacts")}
            aria-label={loc("Vugurura urutonde", "Actualiser", "Refresh contacts")}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#1A202E] hover:bg-slate-50 dark:hover:bg-white/10 text-slate-600 dark:text-zinc-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshingContacts ? "animate-spin text-[#00B86B]" : ""}`} />
          </button>

          <button
            type="button"
            onClick={handleOpenMyNumberDialog}
            title={studentName}
            className="rounded-full ring-2 ring-slate-200 dark:ring-white/15 hover:ring-[#00B86B] transition-all cursor-pointer shrink-0"
          >
            <Avatar className="w-9 h-9">
              {studentAvatar && <AvatarImage src={studentAvatar} alt={studentName} />}
              <AvatarFallback className="bg-[#00B86B] text-white text-xs font-bold">
                {getInitials(studentName)}
              </AvatarFallback>
            </Avatar>
          </button>
        </div>
      </div>

      {/* Main Contacts Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-5xl mx-auto w-full px-3 sm:px-6 py-4 space-y-4">
          {/* Sort + Search + List/Grid Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setSortOrder((s) => (s === "az" ? "za" : "az"))}
                className="h-9 px-2.5 sm:px-3 rounded-lg bg-white dark:bg-[#131823] border border-slate-200/90 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-[#00B86B]/50 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <span className="text-slate-400 dark:text-zinc-500 font-medium hidden min-[380px]:inline">
                  {loc("Shungura", "Trier", "Sort")}:
                </span>
                <span>{sortOrder === "az" ? "A–Z" : "Z–A"}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              <div className="relative flex-1 min-w-[150px] sm:max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={loc(
                    "Shakisha izina cyangwa nimero...",
                    "Rechercher nom ou numéro...",
                    "Search name or phone..."
                  )}
                  className="h-9 pl-8 pr-8 rounded-lg bg-white dark:bg-[#131823] border-slate-200/90 dark:border-white/10 text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="inline-flex sm:hidden items-center rounded-lg bg-white dark:bg-[#131823] border border-slate-200/90 dark:border-white/10 p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-label="List view"
                  className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    viewMode === "list"
                      ? "bg-[#00B86B]/12 text-[#00A35E] dark:text-emerald-400"
                      : "text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  aria-label="Grid view"
                  className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    viewMode === "grid"
                      ? "bg-[#00B86B]/12 text-[#00A35E] dark:text-emerald-400"
                      : "text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="hidden sm:inline-flex items-center rounded-lg bg-white dark:bg-[#131823] border border-slate-200/90 dark:border-white/10 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode("list")}
                aria-label="List view"
                className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-[#00B86B]/12 text-[#00A35E] dark:text-emerald-400"
                    : "text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                aria-label="Grid view"
                className={`h-8 w-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-[#00B86B]/12 text-[#00A35E] dark:text-emerald-400"
                    : "text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* User's Saved Phone Number Card */}
          <div className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-full bg-[#00B86B]/12 text-[#00A35E] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {studentName}
                  </span>
                  <span className="text-xs text-slate-400 dark:text-zinc-500">·</span>
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {loc("Nimero yawe", "Mon Numéro", "Your Phone")}
                  </span>
                </div>
                {loadingProfile ? (
                  <div className="h-4 w-36 rounded bg-slate-200 dark:bg-white/10 animate-pulse mt-1" />
                ) : myPhone ? (
                  <p className="text-xs font-mono font-semibold text-[#00A35E] dark:text-emerald-400 tabular-nums mt-0.5">
                    {myPhone}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {loc(
                      "Nta nimero yawe irabikwa — yishyiremo abarimu bakubone.",
                      "Aucun numéro enregistré — ajoutez le vôtre pour vos instructeurs.",
                      "No phone number saved yet — add yours so instructors can reach you."
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              {myPhone && (
                <button
                  type="button"
                  onClick={() => void handleCopy("my_phone", myPhone)}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-medium text-slate-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedId === "my_phone" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{loc("Koporora", "Copier", "Copy")}</span>
                </button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={handleOpenMyNumberDialog}
                className="h-8 px-3.5 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold gap-1.5"
              >
                {myPhone ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>
                  {myPhone
                    ? loc("Vugurura", "Modifier", "Edit Number")
                    : loc("Bika Nimero", "Ajouter", "Save Number")}
                </span>
              </Button>
            </div>
          </div>

          {/* Section Caption */}
          <div className="flex items-center justify-between px-1 pt-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00B86B]" />
              <span>
                {loc(
                  "Urutonde rw'Abarimu n'Ubuyobozi",
                  "Annuaire Instructeurs & Administration",
                  "Instructors & Admin Directory"
                )}
              </span>
            </div>
            <span className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
              {sortedAndFilteredContacts.length}{" "}
              {loc(
                "abantu",
                sortedAndFilteredContacts.length === 1 ? "contact" : "contacts",
                sortedAndFilteredContacts.length === 1 ? "contact" : "contacts"
              )}
            </span>
          </div>

          {/* Error Banner if Fetch Failed */}
          {directoryError && (
            <div className="bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {directoryError}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void loadDirectory(true)}
                className="h-7 px-2.5 text-xs"
              >
                {loc("Ongera ugerageze", "Réessayer", "Retry")}
              </Button>
            </div>
          )}

          {/* Directory Rows / Grid / Empty State */}
          {loadingContacts ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-slate-500 dark:text-zinc-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#00B86B]" />
              <span className="text-xs font-medium">
                {loc("Birimo gufungurwa...", "Chargement des contacts...", "Loading contacts...")}
              </span>
            </div>
          ) : sortedAndFilteredContacts.length === 0 ? (
            <div className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 rounded-2xl py-14 px-6 flex flex-col items-center text-center space-y-4">
              <div className="relative w-24 h-24 flex items-center justify-center">
                <div className="w-20 h-20 rounded-full bg-[#00B86B]/12 flex items-center justify-center">
                  <Users className="w-9 h-9 text-[#00A35E] dark:text-emerald-400" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-xl bg-[#00B86B] text-white flex items-center justify-center shadow-sm">
                  <Search className="w-4 h-4" />
                </div>
              </div>
              <div className="space-y-1 max-w-sm">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {loc("Nta nimero zibonetse?", "Aucun contact trouvé ?", "No contacts found?")}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {contacts.length === 0
                    ? loc(
                        "Ubuyobozi ntiburashyiraho nimero z'abarimu. Ushobora ariko kubika nimero yawe.",
                        "L'administration n'a pas encore ajouté de numéros d'instructeurs.",
                        "Admin hasn't published any instructor numbers yet. You can still save your own number."
                      )
                    : loc(
                        "Gerageza gushakisha irindi zina cyangwa nimero.",
                        "Essayez un autre mot-clé ou réinitialisez la recherche.",
                        "Try searching another name or clear your current filter."
                      )}
                </p>
              </div>
              {searchQuery ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSearchQuery("")}
                  className="rounded-lg text-xs"
                >
                  {loc("Siba ishakiro", "Effacer la recherche", "Clear Search")}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleOpenMyNumberDialog}
                  className="rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{loc("Shyiramo Nimero Yawe", "Ajouter Mon Numéro", "Save My Number")}</span>
                </Button>
              )}
            </div>
          ) : viewMode === "list" ? (
            <div className="space-y-2">
              {sortedAndFilteredContacts.map((contact, idx) => {
                const isCopied = copiedId === contact.id;
                return (
                  <div
                    key={contact.id}
                    className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 hover:border-[#00B86B]/45 rounded-xl px-3 py-2.5 sm:px-4 sm:py-3 flex items-center justify-between gap-2.5 sm:gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${getAvatarTone(
                          contact.id,
                          idx
                        )}`}
                      >
                        {getInitials(contact.full_name)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-full">
                            {contact.full_name}
                          </p>
                          <span className="text-xs text-slate-400 dark:text-zinc-500 hidden min-[380px]:inline">·</span>
                          <span className="text-xs font-medium text-slate-500 dark:text-zinc-400 hidden min-[380px]:inline">
                            {loc("Umuyobozi / Umwarimu", "Instructeur / Admin", "Admin / Instructor")}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex-wrap">
                          <span className="font-mono font-medium text-[#00A35E] dark:text-emerald-400 tabular-nums">
                            {contact.phone_number}
                          </span>
                          {contact.email && (
                            <>
                              <span aria-hidden="true" className="hidden sm:inline">·</span>
                              <span className="inline-flex items-center gap-1 truncate max-w-full sm:max-w-[240px]">
                                <Mail className="w-3 h-3 shrink-0" />
                                <span className="truncate">{contact.email}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`tel:${contact.phone_number.replace(/\s+/g, "")}`}
                        className="h-8 px-2.5 sm:px-3 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">
                          {loc("Hamagara", "Appeler", "Call")}
                        </span>
                      </a>

                      <button
                        type="button"
                        onClick={() => void handleCopy(contact.id, contact.phone_number)}
                        className="h-8 w-8 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 flex items-center justify-center text-slate-500 dark:text-zinc-300 cursor-pointer"
                        title={loc("Koporora", "Copier", "Copy")}
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {sortedAndFilteredContacts.map((contact, idx) => {
                const isCopied = copiedId === contact.id;
                return (
                  <div
                    key={contact.id}
                    className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 hover:border-[#00B86B]/45 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full font-bold text-xs flex items-center justify-center shrink-0 ${getAvatarTone(
                          contact.id,
                          idx
                        )}`}
                      >
                        {getInitials(contact.full_name)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {contact.full_name}
                        </p>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                          {loc("Umwarimu / Admin", "Instructeur / Admin", "Admin / Instructor")}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1 text-xs">
                      <p className="font-mono font-semibold text-[#00A35E] dark:text-emerald-400 tabular-nums">
                        {contact.phone_number}
                      </p>
                      {contact.email && (
                        <p className="text-slate-500 dark:text-zinc-400 truncate">
                          {contact.email}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/10">
                      <a
                        href={`tel:${contact.phone_number.replace(/\s+/g, "")}`}
                        className="flex-1 h-8 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <PhoneCall className="w-3.5 h-3.5" />
                        <span>{loc("Hamagara", "Appeler", "Call")}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopy(contact.id, contact.phone_number)}
                        className="h-8 w-8 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 flex items-center justify-center text-slate-600 dark:text-zinc-300 cursor-pointer"
                        title={loc("Koporora", "Copier", "Copy")}
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Save / Update Student Phone Number Dialog */}
      <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-[#00B86B]" />
              {myPhone
                ? loc("Vugurura nimero yawe", "Mettre à jour votre numéro", "Update Your Phone Number")
                : loc("Shyiramo nimero yawe", "Ajouter votre numéro", "Save Your Phone Number")}
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              {loc(
                "Izafasha abarimu n'ubuyobozi kukugezaho amakuru y'ingenzi.",
                "Permet aux instructeurs et à l'administration de vous joindre facilement.",
                "Helps instructors and administrators reach you easily for guidance and updates."
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveMyPhone} className="space-y-4 pt-1">
            {phoneError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-600 dark:text-rose-400">
                {phoneError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-600 dark:text-zinc-300">
                {loc("Amazina", "Nom complet", "Full name")}
              </Label>
              <Input
                value={studentName}
                readOnly
                className="h-10 rounded-xl bg-slate-50 dark:bg-white/[0.04] border-slate-200 dark:border-white/10 text-sm text-slate-700 dark:text-zinc-200"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="contacts-my-phone-input"
                className="text-xs font-semibold text-slate-600 dark:text-zinc-300"
              >
                {loc("Nimero ya Telefone", "Téléphone", "Phone Number")}
              </Label>
              <Input
                id="contacts-my-phone-input"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+250 788 123 456"
                autoFocus
                required
                className="h-11 rounded-xl bg-white dark:bg-[#0D111A] border-slate-200 dark:border-white/15 font-mono text-sm focus-visible:ring-[#00B86B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 flex items-start gap-2">
                <Bell className="w-4 h-4 text-[#00B86B] shrink-0 mt-0.5" />
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {loc(
                    "Amakuru yihuse ku masomo n'ibizamini.",
                    "Mises à jour essentielles sur vos examens.",
                    "Timely exam and lesson announcements."
                  )}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/10 flex items-start gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {loc(
                    "Kuvugana n'abarimu igihe ukeneye ubufasha.",
                    "Assistance directe avec vos instructeurs.",
                    "Direct support from your instructors."
                  )}
                </p>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSaveDialogOpen(false)}
                disabled={savingPhone}
              >
                {loc("Hagarika", "Annuler", "Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={savingPhone}
                className="bg-[#00B86B] hover:bg-[#00A35E] text-white font-semibold gap-1.5"
              >
                {savingPhone ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{loc("Birimo kubikwa...", "Enregistrement...", "Saving...")}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {myPhone
                        ? loc("Bika Impinduka", "Mettre à jour", "Save Phone Number")
                        : loc("Bika Nimero", "Enregistrer", "Save Phone Number")}
                    </span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
