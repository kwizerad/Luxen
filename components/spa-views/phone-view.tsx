"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Copy,
  Delete,
  Edit3,
  Grid3X3,
  LayoutGrid,
  List,
  Loader2,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Phone,
  PhoneCall,
  Plus,
  Search,
  ShieldCheck,
  User,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

type ContactsTab = "contacts" | "dialer" | "my_number";
type SortOrder = "az" | "za";
type ViewMode = "list" | "grid";

const DIAL_KEYS = [
  { digit: "1", letters: "∞" },
  { digit: "2", letters: "ABC" },
  { digit: "3", letters: "DEF" },
  { digit: "4", letters: "GHI" },
  { digit: "5", letters: "JKL" },
  { digit: "6", letters: "MNO" },
  { digit: "7", letters: "PQRS" },
  { digit: "8", letters: "TUV" },
  { digit: "9", letters: "WXYZ" },
  { digit: "*", letters: "" },
  { digit: "0", letters: "+" },
  { digit: "#", letters: "" },
] as const;

const T9_MAP: Record<string, string> = {
  "2": "abc",
  "3": "def",
  "4": "ghi",
  "5": "jkl",
  "6": "mno",
  "7": "pqrs",
  "8": "tuv",
  "9": "wxyz",
};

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

function nameToT9(name: string): string {
  return name
    .toLowerCase()
    .split("")
    .map((ch) => {
      for (const [digit, letters] of Object.entries(T9_MAP)) {
        if (letters.includes(ch)) return digit;
      }
      return "";
    })
    .join("");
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

  // Inline Add / Update My Phone state (screen 4 from reference)
  const [phoneInput, setPhoneInput] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [savingPhone, setSavingPhone] = useState(false);

  const [contacts, setContacts] = useState<DirectoryContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("az");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ContactsTab>("contacts");
  const [dialedNumber, setDialedNumber] = useState("");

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
        .select("phone_number")
        .eq("id", user.id)
        .maybeSingle();
      if (data?.phone_number?.trim()) {
        const clean = data.phone_number.trim();
        setMyPhone(clean);
        setPhoneInput(clean);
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

  const loadDirectory = useCallback(async () => {
    setLoadingContacts(true);
    try {
      const res = await authFetch("/api/contacts/directory", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.ok && Array.isArray(json?.contacts)) {
        setContacts(json.contacts);
      }
    } catch (err) {
      console.error("Failed to fetch directory contacts:", err);
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  useEffect(() => {
    void loadMyPhone();
    void loadDirectory();

    const handlePhoneUpdated = (e: Event) => {
      const next = (e as CustomEvent<{ phoneNumber?: string }>)?.detail?.phoneNumber;
      if (next) {
        setMyPhone(next);
        setPhoneInput(next);
      }
    };
    window.addEventListener("navo-phone-updated", handlePhoneUpdated);
    return () => window.removeEventListener("navo-phone-updated", handlePhoneUpdated);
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

  const keypadMatches = useMemo(() => {
    const clean = dialedNumber.replace(/[^0-9]/g, "");
    if (!clean) return [];
    return contacts
      .filter((c) => {
        const numClean = c.phone_number.replace(/[^0-9]/g, "");
        return numClean.includes(clean) || nameToT9(c.full_name).includes(clean);
      })
      .slice(0, 4);
  }, [contacts, dialedNumber]);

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

  const handleOpenMyNumberForm = () => {
    setPhoneError(null);
    setPhoneInput(myPhone || "");
    setActiveTab("my_number");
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
      setActiveTab("contacts");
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

  const handleTapKey = (digit: string) => {
    setDialedNumber((prev) => (prev.length >= 18 ? prev : prev + digit));
  };

  const handleBackspace = () => {
    setDialedNumber((prev) => prev.slice(0, -1));
  };

  const handlePopulateDialer = (phoneNum: string) => {
    setDialedNumber(phoneNum);
    setActiveTab("dialer");
  };

  const cleanDialHref = dialedNumber.replace(/[^+\d*#]/g, "");

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F7FB] dark:bg-[#0D111A] text-slate-900 dark:text-zinc-100">
      {/* 1. Reference Header Bar (WhiteUI.Store clean top bar — NO device frame) */}
      <div className="px-4 sm:px-6 py-3.5 bg-white dark:bg-[#131823] border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0">
        {activeTab === "my_number" ? (
          <button
            type="button"
            onClick={() => setActiveTab("contacts")}
            aria-label={loc("Subira inyuma", "Retour", "Back to Contacts")}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#1A202E] hover:bg-slate-50 dark:hover:bg-white/10 text-slate-700 dark:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleOpenMyNumberForm}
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
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-white/12 bg-white dark:bg-[#1A202E] hover:border-[#00B86B]/60 hover:text-[#00B86B] text-slate-600 dark:text-zinc-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
        )}

        <div className="text-center min-w-0">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
            {activeTab === "my_number"
              ? myPhone
                ? loc("Vugurura Nimero", "Mon Numéro", "My Phone Number")
                : loc("Shyiramo Nimero", "Ajouter Mon Numéro", "Add My Number")
              : activeTab === "dialer"
              ? loc("Imibare", "Clavier", "Dialer")
              : loc("Contact", "Contact", "Contact")}
          </h1>
        </div>

        <button
          type="button"
          onClick={handleOpenMyNumberForm}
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

      {/* 2. Main Content Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {activeTab === "contacts" && (
          <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-4 space-y-4">
            {/* Sort + Search + List/Grid View Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <button
                  type="button"
                  onClick={() => setSortOrder((s) => (s === "az" ? "za" : "az"))}
                  className="h-9 px-3 rounded-lg bg-white dark:bg-[#131823] border border-slate-200/90 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-[#00B86B]/50 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <span className="text-slate-400 dark:text-zinc-500 font-medium">
                    {loc("Shungura", "Trier", "Sort")}:
                  </span>
                  <span>{sortOrder === "az" ? "A–Z" : "Z–A"}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                <div className="relative flex-1 max-w-sm">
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
              </div>

              {/* List vs Grid View Switcher */}
              <div className="inline-flex items-center rounded-lg bg-white dark:bg-[#131823] border border-slate-200/90 dark:border-white/10 p-0.5 shrink-0">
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

            {/* My Own Phone Strip */}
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
                    <span className="rounded-md bg-slate-100 dark:bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-zinc-300">
                      {loc("Nimero yawe", "Mon Numéro", "My Number")}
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
                  onClick={handleOpenMyNumberForm}
                  className="h-8 px-3.5 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold gap-1.5"
                >
                  {myPhone ? <Edit3 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>
                    {myPhone
                      ? loc("Vugurura", "Modifier", "Edit Number")
                      : loc("Shyiramo Nimero", "Ajouter", "Add Number")}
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
                {loc("abantu", "contacts", sortedAndFilteredContacts.length === 1 ? "contact" : "contacts")}
              </span>
            </div>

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
                    onClick={handleOpenMyNumberForm}
                    className="rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{loc("Shyiramo Nimero Yawe", "Ajouter Mon Numéro", "Add My Phone")}</span>
                  </Button>
                )}
              </div>
            ) : viewMode === "list" ? (
              /* List Rows */
              <div className="space-y-2">
                {sortedAndFilteredContacts.map((contact, idx) => {
                  const isCopied = copiedId === contact.id;
                  return (
                    <div
                      key={contact.id}
                      className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 hover:border-[#00B86B]/45 rounded-xl px-4 py-3 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        {/* Avatar + subtle green online corner indicator */}
                        <div className="relative shrink-0">
                          <div
                            className={`w-10 h-10 rounded-full font-bold text-xs flex items-center justify-center ${getAvatarTone(
                              contact.id,
                              idx
                            )}`}
                          >
                            {getInitials(contact.full_name)}
                          </div>
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131823]"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {contact.full_name}
                            </p>
                            <span className="rounded-md bg-slate-100 dark:bg-white/[0.08] px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-300">
                              {loc("Umuyobozi / Umwarimu", "Instructeur / Admin", "Admin / Instructor")}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex-wrap">
                            <span className="font-mono font-medium text-[#00A35E] dark:text-emerald-400 tabular-nums">
                              {contact.phone_number}
                            </span>
                            {contact.email && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                                  <Mail className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{contact.email}</span>
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Quick Actions + "..." Menu */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={`tel:${contact.phone_number.replace(/\s+/g, "")}`}
                          className="h-8 px-3 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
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

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="More options"
                              className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 z-[150]">
                            <DropdownMenuItem
                              onClick={() => handlePopulateDialer(contact.phone_number)}
                              className="text-xs gap-2 cursor-pointer"
                            >
                              <Grid3X3 className="w-3.5 h-3.5" />
                              <span>{loc("Andika mu mibare", "Ouvrir au clavier", "Open in Dialer")}</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => void handleCopy(contact.id, contact.phone_number)}
                              className="text-xs gap-2 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{loc("Koporora nimero", "Copier le numéro", "Copy Number")}</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Reference Toolbar Grid View Mode */
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {sortedAndFilteredContacts.map((contact, idx) => {
                  const isCopied = copiedId === contact.id;
                  return (
                    <div
                      key={contact.id}
                      className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 hover:border-[#00B86B]/45 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative shrink-0">
                            <div
                              className={`w-10 h-10 rounded-full font-bold text-xs flex items-center justify-center ${getAvatarTone(
                                contact.id,
                                idx
                              )}`}
                            >
                              {getInitials(contact.full_name)}
                            </div>
                            <span
                              aria-hidden="true"
                              className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#131823]"
                            />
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

                      <div className="flex items-center gap-2 pt-1 border-t border-slate-100 dark:border-white/10">
                        <a
                          href={`tel:${contact.phone_number.replace(/\s+/g, "")}`}
                          className="flex-1 h-8 rounded-lg bg-[#00B86B] hover:bg-[#00A35E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <PhoneCall className="w-3.5 h-3.5" />
                          <span>{loc("Hamagara", "Appeler", "Call")}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handlePopulateDialer(contact.phone_number)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 text-xs font-medium text-slate-600 dark:text-zinc-300 cursor-pointer"
                          title={loc("Andika", "Clavier", "Dial")}
                        >
                          <Grid3X3 className="w-3.5 h-3.5" />
                        </button>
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
        )}

        {/* Reference Screen 4: Clean "Add / Update My Phone" Form (No modal required, clean full workspace) */}
        {activeTab === "my_number" && (
          <div className="max-w-lg mx-auto w-full px-4 sm:px-6 py-6 space-y-5">
            <div className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
              {/* Top Avatar + Title */}
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="w-16 h-16 rounded-full bg-[#00B86B]/12 border border-[#00B86B]/25 text-[#00A35E] dark:text-emerald-400 flex items-center justify-center">
                  <Phone className="w-7 h-7" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {myPhone
                      ? loc("Vugurura nimero yawe", "Mettre à jour votre numéro", "Update Your Phone Number")
                      : loc("Shyiramo nimero yawe", "Ajouter votre numéro", "Add Your Phone Number")}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {loc(
                      "Izafasha abarimu n'ubuyobozi kukugezaho amakuru y'ingenzi.",
                      "Permet aux instructeurs et à l'administration de vous joindre facilement.",
                      "Helps instructors and administrators reach you easily for guidance."
                    )}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveMyPhone} className="space-y-4">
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
                    {loc("Nimero ya Telefone", "Téléphone", "Phone")}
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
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

                <Button
                  type="submit"
                  disabled={savingPhone}
                  className="w-full h-11 rounded-xl bg-[#00B86B] hover:bg-[#00A35E] text-white font-semibold text-sm gap-2"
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
                          : loc("Bika Nimero", "Enregistrer", "Add Phone Number")}
                      </span>
                    </>
                  )}
                </Button>
              </form>
            </div>
          </div>
        )}

        {/* Clean Web-Native Dialer View (NO fake phone frame inside panel) */}
        {activeTab === "dialer" && (
          <div className="max-w-md mx-auto w-full px-4 sm:px-6 py-5 space-y-4">
            <div className="bg-white dark:bg-[#131823] border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 space-y-4">
              {/* Live T9 / Digit Matches */}
              {keypadMatches.length > 0 && (
                <div className="rounded-xl border border-slate-200/80 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 overflow-hidden">
                  {keypadMatches.map((m, idx) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDialedNumber(m.phone_number)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/5 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${getAvatarTone(
                            m.id,
                            idx
                          )}`}
                        >
                          {getInitials(m.full_name)}
                        </span>
                        <span className="text-xs font-semibold truncate">{m.full_name}</span>
                      </div>
                      <span className="text-xs font-mono text-[#00A35E] dark:text-emerald-400 tabular-nums shrink-0">
                        {m.phone_number}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Number Readout */}
              <div className="min-h-[54px] rounded-xl bg-slate-50 dark:bg-[#0D111A] border border-slate-200/70 dark:border-white/10 px-4 flex items-center justify-between gap-2">
                <input
                  type="tel"
                  value={dialedNumber}
                  onChange={(e) => setDialedNumber(e.target.value)}
                  placeholder="+250 ..."
                  className="w-full bg-transparent text-xl font-mono font-semibold text-center text-slate-900 dark:text-white outline-none tabular-nums"
                />
                {dialedNumber && (
                  <button
                    type="button"
                    onClick={handleBackspace}
                    aria-label="Backspace"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                  >
                    <Delete className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Clean 3x4 Keypad */}
              <div className="grid grid-cols-3 gap-2.5">
                {DIAL_KEYS.map((item) => (
                  <button
                    key={item.digit}
                    type="button"
                    onClick={() => handleTapKey(item.digit)}
                    className="h-14 rounded-xl bg-slate-50 dark:bg-[#19202E] hover:bg-slate-100 dark:hover:bg-[#222B3D] active:scale-95 border border-slate-200/80 dark:border-white/10 flex flex-col items-center justify-center transition-all cursor-pointer"
                  >
                    <span className="text-lg font-semibold leading-none text-slate-900 dark:text-white tabular-nums">
                      {item.digit}
                    </span>
                    {item.letters && (
                      <span className="text-[9px] font-semibold tracking-widest text-slate-400 dark:text-zinc-500 mt-1">
                        {item.letters}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Call & Copy Row */}
              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    dialedNumber
                      ? void handleCopy("dialpad", dialedNumber)
                      : setDialedNumber("+250")
                  }
                  className="h-11 px-4 rounded-xl text-xs font-semibold gap-1.5"
                >
                  {dialedNumber ? (
                    copiedId === "dialpad" ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )
                  ) : null}
                  <span>{dialedNumber ? loc("Koporora", "Copier", "Copy") : "+250"}</span>
                </Button>

                {cleanDialHref ? (
                  <a
                    href={`tel:${cleanDialHref}`}
                    className="flex-1 h-11 rounded-xl bg-[#00B86B] hover:bg-[#00A35E] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <PhoneCall className="w-4 h-4" />
                    <span>{loc("Hamagara", "Appeler", "Call Number")}</span>
                  </a>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setActiveTab("contacts")}
                    className="flex-1 h-11 rounded-xl bg-[#00B86B] hover:bg-[#00A35E] text-white text-sm font-semibold gap-2"
                  >
                    <Users className="w-4 h-4" />
                    <span>{loc("Reba Nimero", "Voir Contacts", "Browse Contacts")}</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Bottom Navigation Bar (Unified Navo Emerald Primary Accent) */}
      <div className="px-4 sm:px-6 py-2 bg-white dark:bg-[#131823] border-t border-slate-200/80 dark:border-white/10 shrink-0">
        <div className="max-w-xl mx-auto flex items-center justify-around gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("contacts")}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === "contacts"
                ? "text-[#00A35E] dark:text-emerald-400 font-semibold"
                : "text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{loc("Nimero", "Contacts", "Contacts")}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("dialer")}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === "dialer"
                ? "text-[#00A35E] dark:text-emerald-400 font-semibold"
                : "text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white"
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
            <span>{loc("Imibare", "Clavier", "Dialer")}</span>
          </button>

          {/* Center Navo Emerald "+" Action Button */}
          <button
            type="button"
            onClick={handleOpenMyNumberForm}
            aria-label={loc("Shyiramo Nimero", "Ajouter Mon Numéro", "Add My Number")}
            className="w-11 h-10 rounded-xl bg-[#00B86B] hover:bg-[#00A35E] active:scale-95 text-white flex items-center justify-center shadow-md shadow-[#00B86B]/25 transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSortOrder((s) => (s === "az" ? "za" : "az"));
              setActiveTab("contacts");
            }}
            className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowUpDown className="w-4 h-4" />
            <span>{sortOrder === "az" ? "A–Z" : "Z–A"}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenMyNumberForm}
            className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
              activeTab === "my_number"
                ? "text-[#00A35E] dark:text-emerald-400 font-semibold"
                : "text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white"
            }`}
          >
            <User className="w-4 h-4" />
            <span>{loc("Iyange", "Mon N°", "My Number")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
