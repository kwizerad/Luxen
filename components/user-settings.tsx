"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Loader2, Moon, Sun, User, Upload, X, RefreshCw, MoreVertical, Eye, ChevronDown, Shield, Smartphone, Download, Search, Phone, HardDriveDownload, Trash2, CheckCircle2 } from "lucide-react";
import { useTheme } from "next-themes";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { useLanguage } from "@/lib/language-context";
import { UserDevicesList } from "@/components/user-devices-list";
import { VerifyIdModal } from "@/components/verify-id-modal";
import { StudentPhoneModal } from "@/components/student-phone-modal";
import { compressImageFile } from "@/lib/image-compression";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import {
  getOfflineStudyManifest,
  clearOfflineStudyPack,
  type OfflineStudyLanguagePack,
} from "@/lib/offline-study";
import { getIsOfflineNow } from "@/lib/offline-status";
import {
  OFFLINE_MIN_VIEWED_QUESTIONS,
  clearOfflineViewedVault,
  syncOfflineVaultInBackground,
  useOfflineVault,
} from "@/lib/offline-vault";

type TextSize = "sm" | "md" | "lg";
type Language = "English" | "Kinyarwanda" | "French";
type LanguageCode = "en" | "rw" | "fr";

interface UserSettingsProps {
  user: any;
  onUserUpdate?: (user: any) => void;
  showUsernameChange?: boolean;
  showPasswordChange?: boolean;
  /**
   * "admin" hides student-only settings (course language, linked devices, classmates visibility).
   */
  mode?: "admin" | "user";
}

export default function UserSettings({
  user,
  onUserUpdate,
  showUsernameChange = false,
  showPasswordChange = false,
  mode = "user",
}: UserSettingsProps) {
  const isAdminMode = mode === "admin";
  const { theme, setTheme } = useTheme();
  const { t, language: contextLanguage, setLanguage: setContextLanguage, availableLanguages } = useLanguage();
  const [textSize, setTextSize] = useState<TextSize>("md");
  const [language, setLanguage] = useState<LanguageCode>(
    contextLanguage === "English" ? "en" : contextLanguage === "French" ? "fr" : "rw"
  );
  const cardHoverClass = "transition-all duration-200 shadow-none border-border/40";

  // Profile state
  const [firstName, setFirstName] = useState(user?.user_metadata?.first_name || "");
  const [lastName, setLastName] = useState(user?.user_metadata?.last_name || "");
  const [username, setUsername] = useState(user?.user_metadata?.username || "");
  const [gender, setGender] = useState(user?.user_metadata?.gender || "");
  const [nationality, setNationality] = useState(user?.user_metadata?.nationality || "");
  const [birthdate, setBirthdate] = useState(user?.user_metadata?.birthdate || "");
  const [nationalId, setNationalId] = useState(user?.user_metadata?.national_id || user?.national_id || "");
  const [phoneNumber, setPhoneNumber] = useState(
    user?.phone_number || user?.user_metadata?.phone_number || ""
  );
  const [avatarUrl, setAvatarUrl] = useState(
    user?.avatar_url ||
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.google_avatar_url ||
    user?.user_metadata?.picture ||
    ""
  );
  const [googleAvatarUrl, setGoogleAvatarUrl] = useState(user?.user_metadata?.google_avatar_url || "");
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Dialog state
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [showUploadDialog, setShowUploadDialog] = useState(false);
  const [showViewDialog, setShowViewDialog] = useState(false);
  const [showEditProfileDialog, setShowEditProfileDialog] = useState(false);
  const [showDevicesDialog, setShowDevicesDialog] = useState(false);
  const [showVerifyIdModal, setShowVerifyIdModal] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);

  // Password state
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [updating, setUpdating] = useState(false);

  // Card collapse state
  const [profileSettingsOpen, setProfileSettingsOpen] = useState(false);
  const [appearanceLanguageOpen, setAppearanceLanguageOpen] = useState(false);
  const [offlineAppOpen, setOfflineAppOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // PWA & Offline Study state
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePwaInstall();
  const [offlinePacks, setOfflinePacks] = useState<OfflineStudyLanguagePack[]>([]);
  const [clearingPackLang, setClearingPackLang] = useState<string | null>(null);
  const { summary: vaultSummary } = useOfflineVault(!isAdminMode ? user?.id : null);
  const [syncingVault, setSyncingVault] = useState(false);
  const [clearingVault, setClearingVault] = useState(false);

  // Classmates visibility state
  const [isPublicProfile, setIsPublicProfile] = useState<boolean>(true);
  const [updatingVisibility, setUpdatingVisibility] = useState(false);

  // Load user preferences from metadata
  useEffect(() => {
    if (user) {
      const bestAvatar =
        user.avatar_url ||
        user.user_metadata?.avatar_url ||
        user.user_metadata?.google_avatar_url ||
        user.user_metadata?.picture ||
        "";
      if (bestAvatar) setAvatarUrl(bestAvatar);
      if (user.user_metadata?.google_avatar_url) setGoogleAvatarUrl(user.user_metadata.google_avatar_url);
      if (user.user_metadata?.first_name) setFirstName(user.user_metadata.first_name);
      if (user.user_metadata?.last_name) setLastName(user.user_metadata.last_name);
      if (user.user_metadata?.username) setUsername(user.user_metadata.username);
      if (user.user_metadata?.gender) setGender(user.user_metadata.gender);
      if (user.user_metadata?.nationality) setNationality(user.user_metadata.nationality);
      if (user.user_metadata?.birthdate) setBirthdate(user.user_metadata.birthdate);
      const metaPhone = user.phone_number || user.user_metadata?.phone_number || "";
      if (metaPhone) {
        setPhoneNumber(metaPhone);
      } else if (user.id) {
        const supabase = createClient();
        supabase
          .from("user_profiles")
          .select("phone_number")
          .eq("id", user.id)
          .maybeSingle()
          .then(({ data }) => {
            if (data?.phone_number) setPhoneNumber(data.phone_number);
          });
      }
    }

    const handlePhoneUpdated = (e: Event) => {
      const nextPhone = (e as CustomEvent<{ phoneNumber?: string }>)?.detail?.phoneNumber;
      if (nextPhone) setPhoneNumber(nextPhone);
    };
    window.addEventListener("navo-phone-updated", handlePhoneUpdated);
    return () => {
      window.removeEventListener("navo-phone-updated", handlePhoneUpdated);
    };
  }, [user]);

  useEffect(() => {

    if (user?.user_metadata) {
      const metadata = user.user_metadata;

      // Load theme preference
      if (!localStorage.getItem("navo-theme") && (metadata.theme === "light" || metadata.theme === "dark")) {
        setTheme(metadata.theme);
      }
      
      // Load text size preference
      const localTextSize = localStorage.getItem("navo-text-size") as TextSize | null;
      if (localTextSize && (localTextSize === "sm" || localTextSize === "md" || localTextSize === "lg")) {
        setTextSize(localTextSize);
        applyTextSize(localTextSize);
      } else if (metadata.text_size) {
        setTextSize(metadata.text_size);
        applyTextSize(metadata.text_size);
      }
    }
    const activeLangCode: LanguageCode =
      contextLanguage === "English"
        ? "en"
        : contextLanguage === "French"
        ? "fr"
        : "rw";
    setLanguage(activeLangCode);
  }, [user, contextLanguage, setTheme]);

  useEffect(() => {
    if (isAdminMode || !user?.id) return;
    let active = true;
    const supabase = createClient();
    supabase
      .from("user_profiles")
      .select("is_public")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (active && typeof data?.is_public === "boolean") {
          setIsPublicProfile(data.is_public);
        }
      });
    return () => {
      active = false;
    };
  }, [isAdminMode, user?.id]);

  useEffect(() => {
    if (isAdminMode) return;
    let active = true;
    const loadManifest = () => {
      getOfflineStudyManifest().then((manifest) => {
        if (active) {
          setOfflinePacks(Object.values(manifest.packs || {}));
        }
      });
    };
    loadManifest();
    window.addEventListener("navo-offline-updated", loadManifest);
    return () => {
      active = false;
      window.removeEventListener("navo-offline-updated", loadManifest);
    };
  }, [isAdminMode, offlineAppOpen]);

  const applyTextSize = (size: TextSize) => {
    const root = document.documentElement;
    root.dataset.textSize = size;
    try {
      localStorage.setItem("navo-text-size", size);
      const scaleMap: Record<TextSize, string> = { sm: "0.875", md: "1", lg: "1.125" };
      localStorage.setItem("user_text_size", scaleMap[size] || "1");
    } catch {}
    switch (size) {
      case "sm":
        root.style.fontSize = "14px";
        break;
      case "md":
        root.style.fontSize = "16px";
        break;
      case "lg":
        root.style.fontSize = "18px";
        break;
    }
  };

  const saveUserPreferences = async (preferences: any) => {
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        data: preferences
      });

      if (error) throw error;

      if (onUserUpdate) {
        const { data: { user: updatedUser } } = await supabase.auth.getUser();
        if (updatedUser) onUserUpdate(updatedUser);
      }
    } catch (error: any) {
      toast.error(`${t("userSettings.failedToSavePreferences")}: ${error.message}`);
    }
  };

  const [searchQuery, setSearchQuery] = useState("");

  const textSizes = [
    { value: "sm", label: t("small") },
    { value: "md", label: t("medium") },
    { value: "lg", label: t("large") },
  ];

  const allLanguages = [
    { value: "en", label: "English", fullValue: "English" },
    { value: "rw", label: "Kinyarwanda", fullValue: "Kinyarwanda" },
    { value: "fr", label: "Français", fullValue: "French" },
  ];
  const languages = allLanguages.filter((l) =>
    availableLanguages.some((al) => al.value === l.fullValue)
  );

  const handleTextSizeChange = async (size: TextSize) => {
    setTextSize(size);
    applyTextSize(size);
    
    // Save to user metadata
    await saveUserPreferences({ text_size: size });
  };

  const handleLanguageChange = async (newLanguage: LanguageCode) => {
    setLanguage(newLanguage);

    // Convert language code to full name for context
    const languageMap: Record<LanguageCode, Language> = {
      en: "English",
      rw: "Kinyarwanda",
      fr: "French",
    };
    setContextLanguage(languageMap[newLanguage]);

    // Save to user metadata
    await saveUserPreferences({ language: newLanguage, language_user_selected: true });
  };

  const handleThemeChange = async (newTheme: string) => {
    setTheme(newTheme);
    
    // Save to user metadata
    await saveUserPreferences({ theme: newTheme });
  };

  const handleCardToggle = (cardName: string) => {
    const cardStates = {
      profileSettingsOpen: setProfileSettingsOpen,
      privacyOpen: setPrivacyOpen,
      securityOpen: setSecurityOpen,
      changePasswordOpen: setChangePasswordOpen,
      appearanceLanguageOpen: setAppearanceLanguageOpen,
      offlineAppOpen: setOfflineAppOpen,
    };

    // Close all cards first
    Object.entries(cardStates).forEach(([key, setter]) => {
      if (key !== cardName) {
        setter(false);
      }
    });

    // Toggle the clicked card
    cardStates[cardName as keyof typeof cardStates]((prev: boolean) => !prev);
  };

  const getDisplayName = () => {
    if (firstName && lastName) return `${firstName} ${lastName}`;
    if (firstName) return firstName;
    if (lastName) return lastName;
    return user?.email?.split("@")[0] || t("user");
  };

  const getInitials = () => {
    const name = getDisplayName();
    return name
      .split(" ")
      .map((n: string) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const displayAvatarUrl = avatarUrl || googleAvatarUrl;

  const handleAvatarUpload = async (url: string) => {
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        data: { avatar_url: url },
      });

      if (error) throw error;

      setAvatarUrl(url);
      toast.success(t("userSettings.profilePictureUpdated"));

      if (onUserUpdate) {
        const { data: { user: updatedUser } } = await supabase.auth.getUser();
        if (updatedUser) onUserUpdate(updatedUser);
      }
    } catch (error: any) {
      toast.error(error.message || t("userSettings.failedToUpdateProfilePicture"));
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        data: { avatar_url: null },
      });

      if (error) throw error;

      setAvatarUrl("");
      setShowRemoveDialog(false);
      toast.success(t("userSettings.profilePictureRemoved"));

      if (onUserUpdate) {
        const { data: { user: updatedUser } } = await supabase.auth.getUser();
        if (updatedUser) onUserUpdate(updatedUser);
      }
    } catch (error: any) {
      toast.error(error.message || t("userSettings.failedToRemoveProfilePicture"));
    }
  };

  const handleRestoreGoogleAvatar = async () => {
    if (googleAvatarUrl) {
      await handleAvatarUpload(googleAvatarUrl);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (newPassword !== confirmPassword) {
      toast.error(t("passwordsDoNotMatch"));
      return;
    }

    if (newPassword.length < 6) {
      toast.error(t("passwordMinLength"));
      return;
    }

    setUpdating(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) throw error;

      toast.success(t("userSettings.passwordUpdated"));
      setNewPassword("");
      setConfirmPassword("");
    } catch (error: any) {
      toast.error(error.message || t("userSettings.failedToUpdatePassword"));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Summary Card */}
      <Card className={`${cardHoverClass} bg-primary/5`}>
        <CardContent className="p-6">
          <div className="flex items-center gap-6">
            <Avatar className="h-20 w-20 border-4 border-primary/30">
              {displayAvatarUrl && <AvatarImage src={displayAvatarUrl} alt={getDisplayName()} />}
              <AvatarFallback className="text-2xl font-semibold">{getInitials()}</AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <h2 className="text-2xl font-bold">{getDisplayName()}</h2>
              <p className="text-muted-foreground">{user?.email}</p>
              <div className="flex items-center gap-2 mt-2">
                <Badge variant="outline" className="text-xs">
                  {user?.user_metadata?.role || t("user")}
                </Badge>
                <Badge variant="secondary" className="text-xs">
                  {user?.created_at ? `${t("joined")} ${new Date(user.created_at).toLocaleDateString()}` : t("userSettings.member")}
                </Badge>
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {displayAvatarUrl && (
                  <DropdownMenuItem onClick={() => setShowViewDialog(true)}>
                    <Eye className="mr-2 h-4 w-4" />
                    {t("userSettings.viewProfile")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => setShowUploadDialog(true)}>
                  <Upload className="mr-2 h-4 w-4" />
                  {t("userSettings.changePhoto")}
                </DropdownMenuItem>
                {googleAvatarUrl && avatarUrl !== googleAvatarUrl && (
                  <DropdownMenuItem onClick={handleRestoreGoogleAvatar}>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    {t("userSettings.restoreGoogle")}
                  </DropdownMenuItem>
                )}
                {avatarUrl && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setShowRemoveDialog(true)} className="text-red-600">
                      <X className="mr-2 h-4 w-4" />
                      {t("removePhoto")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardContent>
      </Card>

      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={t("userSettings.searchPlaceholder")}
          className="pl-10 pr-9"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            aria-label={t("clear") || "Clear search"}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Settings Grid */}
      {(() => {
        const q = searchQuery.trim().toLowerCase();
        const matches = (...terms: Array<string | undefined>) =>
          !q || terms.some((term) => term && term.toLowerCase().includes(q));

        const showProfileCard = matches(
          t("userSettings.account"),
          t("userSettings.profileSettings"),
          t("userSettings.manageProfileInformation"),
          t("nationalId"),
          t("userSettings.editProfile"),
          t("profilePicture"),
          "profile",
          "avatar",
          "name",
          "national id",
          "username",
          "phone",
          "number",
          "contact"
        );
        const showPrivacyCard = matches(
          t("userSettings.account"),
          t("userSettings.privacyData"),
          t("userSettings.privacyDataDescription"),
          t("classmatesVisibility"),
          t("userSettings.downloadData"),
          "privacy",
          "data",
          "export",
          "download",
          "visibility",
          "classmates"
        );
        const showSecurityCard =
          !isAdminMode &&
          matches(
            t("security"),
            t("userSettings.securitySettings"),
            t("userSettings.loginHistorySessions"),
            t("linkedDevices"),
            t("manageLinkedDevices"),
            "security",
            "devices",
            "sessions"
          );
        const showPasswordCard =
          showPasswordChange &&
          matches(
            t("security"),
            t("changePassword"),
            t("userSettings.updateYourPassword"),
            "password",
            "security",
            "credentials"
          );
        const showAppearanceCard = matches(
          t("preferences"),
          t("userSettings.appearanceLanguage"),
          t("userSettings.appearanceLanguageDescription"),
          t("theme"),
          t("textSize"),
          t("language"),
          "theme",
          "dark",
          "light",
          "text size",
          "font",
          "language",
          "preferences"
        );
        const showOfflineAppCard =
          !isAdminMode &&
          matches(
            "offline",
            "pwa",
            "install",
            "app",
            "mobile",
            "cache",
            "storage",
            "download",
            "road signs"
          );

        const hasAccountMatches = showProfileCard || showPrivacyCard;
        const hasSecurityMatches = showSecurityCard || showPasswordCard;
        const hasPreferencesMatches = showAppearanceCard || showOfflineAppCard;
        const hasAnyMatches = hasAccountMatches || hasSecurityMatches || hasPreferencesMatches;

        if (!hasAnyMatches) {
          return (
            <div className="rounded-xl border border-dashed border-border p-8 text-center space-y-3">
              <Search className="h-8 w-8 text-muted-foreground/50 mx-auto" />
              <div className="space-y-1">
                <p className="text-sm font-semibold">{t("noResults") || "No matching settings found"}</p>
                <p className="text-xs text-muted-foreground">
                  {t("tryDifferentSearch") || "Try another keyword or clear your search filter."}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                {t("clearSearch") || "Clear Search"}
              </Button>
            </div>
          );
        }

        return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        
        {/* Account Section */}
        {hasAccountMatches && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold flex items-center gap-2 text-blue-600">
            <User className="h-5 w-5" />
            {t("userSettings.account")}
          </h3>
          
          {/* Profile Settings */}
          {showProfileCard && (
          <Card 
            className={`${cardHoverClass} hover:border-blue-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle('profileSettingsOpen')}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t("userSettings.profileSettings")}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle('profileSettingsOpen');
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${profileSettingsOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">{t("userSettings.manageProfileInformation")}</CardDescription>
            </CardHeader>
            {profileSettingsOpen && (
            <CardContent className="pt-0 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300 overflow-hidden transition-all duration-300 ease-in-out max-h-[500px] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm">{t("profilePicture")}</span>
                  <Badge variant={avatarUrl ? "default" : "secondary"} className="text-xs">
                    {avatarUrl ? t("userSettings.set") : t("userSettings.notSet")}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">{t("userSettings.personalInfo")}</span>
                  <Badge variant={firstName || lastName ? "default" : "secondary"} className="text-xs">
                    {firstName || lastName ? t("completed") : t("userSettings.incomplete")}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">{t("nationalId") || "National ID"}</span>
                  {nationalId ? (
                    <Badge variant="default" className="text-xs bg-emerald-600 hover:bg-emerald-600 text-white font-mono">
                      {nationalId}
                    </Badge>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5 rounded-lg border-primary/40 text-primary hover:bg-primary/10"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowVerifyIdModal(true);
                      }}
                    >
                      + {t("verifyNationalId") || "Verify ID"}
                    </Button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("phoneNumber") || "Phone Number"}
                  </span>
                  {phoneNumber ? (
                    <div className="flex items-center gap-1.5">
                      <Badge variant="default" className="text-xs font-mono tabular-nums">
                        {phoneNumber}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs px-2 rounded-lg"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowPhoneModal(true);
                        }}
                      >
                        {t("update") || "Update"}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2.5 rounded-lg border-primary/40 text-primary hover:bg-primary/10"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowPhoneModal(true);
                      }}
                    >
                      + {t("addPhoneNumber") || "Add Phone"}
                    </Button>
                  )}
                </div>
                {showUsernameChange && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm">{t("userSettings.username")}</span>
                    <Badge variant={username ? "default" : "secondary"} className="text-xs">
                      {username ? t("userSettings.set") : t("userSettings.notSet")}
                    </Badge>
                  </div>
                )}
              </div>
              <Button variant="outline" size="sm" className="w-full" onClick={() => setShowEditProfileDialog(true)}>
                {t("userSettings.editProfile")}
              </Button>
            </CardContent>
            )}
          </Card>
          )}

          {/* Privacy & Data */}
          {showPrivacyCard && (
          <Card 
            className={`${cardHoverClass} hover:border-blue-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle('privacyOpen')}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t("userSettings.privacyData")}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle('privacyOpen');
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${privacyOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">{t("userSettings.privacyDataDescription")}</CardDescription>
            </CardHeader>
            {privacyOpen && (
            <CardContent className="pt-0 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300 overflow-hidden transition-all duration-300 ease-in-out max-h-[500px] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              {!isAdminMode && (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-sm font-medium">{t("classmatesVisibility")}</span>
                  <p className="text-xs text-muted-foreground mt-0.5">{t("classmatesVisibilityDesc")}</p>
                </div>
                <Button
                  variant={isPublicProfile ? "default" : "outline"}
                  size="sm"
                  disabled={updatingVisibility}
                  onClick={async () => {
                    setUpdatingVisibility(true);
                    try {
                      const newValue = !isPublicProfile;
                      const res = await fetch("/api/classmate-requests/visibility", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ is_public: newValue }),
                      });
                      if (!res.ok) {
                        const data = await res.json();
                        throw new Error(data.error || "Failed");
                      }
                      setIsPublicProfile(newValue);
                      toast.success(t("visibilityUpdated"));
                    } catch (error: any) {
                      toast.error(`${t("failedToUpdateVisibility")}: ${error.message}`);
                    } finally {
                      setUpdatingVisibility(false);
                    }
                  }}
                >
                  {updatingVisibility ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : isPublicProfile ? (
                    t("on") || "Public"
                  ) : (
                    t("off") || "Hidden"
                  )}
                </Button>
              </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm">{t("userSettings.downloadData")}</span>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={async () => {
                    try {
                      const supabase = createClient();
                      const { data: { user: currentUser } } = await supabase.auth.getUser();
                      
                      if (!currentUser) {
                        toast.error(t("userSettings.userNotFound"));
                        return;
                      }

                      // Create a JSON file with user data
                      const userData = {
                        profile: currentUser.user_metadata,
                        email: currentUser.email,
                        created_at: currentUser.created_at,
                        updated_at: currentUser.updated_at,
                      };

                      const blob = new Blob([JSON.stringify(userData, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `user-data-${Date.now()}.json`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                      
                      toast.success(t("userSettings.dataExported"));
                    } catch (error: any) {
                      toast.error(`${t("userSettings.failedToExportData")}: ${error.message}`);
                    }
                  }}
                >
                  <Download className="h-3 w-3 mr-1" />
                  {t("download")}
                </Button>
              </div>
              <div className="p-3 bg-secondary/50 rounded-lg">
                <p className="text-xs text-muted-foreground">
                  {t("userSettings.dataRetention")}
                </p>
              </div>
            </CardContent>
            )}
          </Card>
          )}
        </div>
        )}

        {/* Security Section */}
        {hasSecurityMatches && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold flex items-center gap-2 text-red-600">
            <Shield className="h-5 w-5" />
            {t("security") || "Security"}
          </h3>
          
          {/* Security Settings */}
          {showSecurityCard && (
          <Card 
            className={`${cardHoverClass} hover:border-red-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle('securityOpen')}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t("userSettings.securitySettings")}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle('securityOpen');
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${securityOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">{t("userSettings.loginHistorySessions")}</CardDescription>
            </CardHeader>
            {securityOpen && (
            <CardContent className="pt-0 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300 overflow-hidden transition-all duration-300 ease-in-out max-h-[500px] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <span className="text-sm">{t("linkedDevices") || "Linked Devices"}</span>
                <Badge variant="outline" className="text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20">
                  {t("active") || "Active"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {t("userDevicesTransparencyDesc") || "View all devices, browsers, and IP addresses linked to your account."}
              </p>
              <Button 
                variant="outline" 
                size="sm" 
                className="w-full"
                onClick={() => setShowDevicesDialog(true)}
              >
                <Smartphone className="h-3.5 w-3.5 mr-1.5" />
                {t("manageLinkedDevices") || "Manage Linked Devices"}
              </Button>
            </CardContent>
            )}
          </Card>
          )}

          {/* Change Password */}
          {showPasswordCard && (
          <Card 
            className={`${cardHoverClass} hover:border-red-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle('changePasswordOpen')}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t("changePassword")}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle('changePasswordOpen');
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${changePasswordOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">{t("userSettings.updateYourPassword")}</CardDescription>
            </CardHeader>
            {changePasswordOpen && (
            <CardContent className="pt-0 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300 overflow-hidden transition-all duration-300 ease-in-out max-h-[500px] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <form onSubmit={handleUpdatePassword} className="space-y-3">
                <div className="grid gap-2">
                  <Label htmlFor="newPassword" className="text-sm">{t("newPassword")}</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t("userSettings.enterNewPassword")}
                    required
                    className="h-9"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="confirmPassword" className="text-sm">{t("confirmNewPassword")}</Label>
                  <Input
                    id="confirmPassword"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t("userSettings.confirmPasswordPlaceholder")}
                    required
                    className="h-9"
                  />
                </div>
                <Button type="submit" disabled={updating} className="w-full" size="sm">
                  {updating ? t("updating") : t("userSettings.updatePassword")}
                </Button>
              </form>
            </CardContent>
            )}
          </Card>
          )}
        </div>
        )}

        {/* Preferences Section */}
        {hasPreferencesMatches && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold flex items-center gap-2 text-purple-600">
            <Moon className="h-5 w-5" />
            {t("preferences") || "Preferences"}
          </h3>
          
          {/* Appearance & Language */}
          {showAppearanceCard && (
          <Card 
            className={`${cardHoverClass} hover:border-purple-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle('appearanceLanguageOpen')}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{t("userSettings.appearanceLanguage")}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle('appearanceLanguageOpen');
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${appearanceLanguageOpen ? 'rotate-180' : ''}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">{t("userSettings.appearanceLanguageDescription")}</CardDescription>
            </CardHeader>
            {appearanceLanguageOpen && (
            <CardContent className="pt-0 space-y-3 animate-in fade-in slide-in-from-top-2 duration-300 overflow-hidden transition-all duration-300 ease-in-out max-h-[500px] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="space-y-2">
                <Label className="text-xs">{t("theme")}</Label>
                <div className="flex gap-2 flex-wrap">
                  {[
                    { value: "light", icon: Sun, label: t("light") },
                    { value: "dark", icon: Moon, label: t("dark") },
                  ].map(({ value, icon: Icon, label }) => (
                    <Button
                      key={value}
                      variant={theme === value ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleThemeChange(value)}
                      className="min-w-[80px]"
                    >
                      <Icon className="h-3 w-3 mr-1" />
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label className="text-xs">{t("textSize")}</Label>
                <div className="flex gap-2 flex-wrap">
                  {textSizes.map(({ value, label }) => (
                    <Button
                      key={value}
                      variant={textSize === value ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleTextSizeChange(value as TextSize)}
                      className="min-w-[80px]"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              {!isAdminMode && (
              <div className="space-y-2">
                <Label className="text-xs">{t("language")}</Label>
                <div className="flex gap-2 flex-wrap">
                  {languages.map(({ value, label }) => (
                    <Button
                      key={value}
                      variant={language === value ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleLanguageChange(value as any)}
                      className="min-w-[80px]"
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              )}
            </CardContent>
            )}
          </Card>
          )}

          {/* Offline Study & App Install */}
          {showOfflineAppCard && (
          <Card
            className={`${cardHoverClass} hover:border-purple-500/50 cursor-pointer transition-all duration-300 ease-in-out`}
            onClick={() => handleCardToggle("offlineAppOpen")}
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <HardDriveDownload className="h-4 w-4 text-emerald-500" />
                  <span>
                    {language === "rw"
                      ? "Offline & Porogaramu"
                      : language === "fr"
                      ? "Hors ligne & Application"
                      : "Offline Study & App"}
                  </span>
                </CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCardToggle("offlineAppOpen");
                  }}
                >
                  <ChevronDown className={`h-4 w-4 transition-transform ${offlineAppOpen ? "rotate-180" : ""}`} />
                </Button>
              </div>
              <CardDescription className="text-xs">
                {language === "rw"
                  ? "Shyira Navo kuri telefoni cyangwa ucunge amasomo ya offline"
                  : language === "fr"
                  ? "Installez l'application ou gérez les cours hors ligne"
                  : "Install Navo on your device or manage offline course packs"}
              </CardDescription>
            </CardHeader>
            {offlineAppOpen && (
              <CardContent
                className="pt-0 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300 max-h-[500px] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {language === "rw"
                        ? "Imiterere ya Porogaramu"
                        : language === "fr"
                        ? "Statut de l'application"
                        : "App Installation"}
                    </span>
                    {isInstalled && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          {language === "rw"
                            ? "Yashyizwemo"
                            : language === "fr"
                            ? "Installée"
                            : "Installed"}
                        </span>
                      </span>
                    )}
                  </div>

                  {!isInstalled && isInstallable && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void promptInstall()}
                      className="w-full min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
                    >
                      <Download className="h-4 w-4" />
                      {t("installApp") !== "installApp" ? t("installApp") : "Install Navo App"}
                    </Button>
                  )}

                  {!isInstalled && !isInstallable && isIOS && (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {t("pwa.iosInstallDescription")}
                    </p>
                  )}

                  {!isInstalled && !isInstallable && !isIOS && (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {language === "rw"
                        ? "Koresha menyu ya mushakisha (Install / Add to Home Screen) kugira ngo ushyire Navo kuri telefoni cyangwa mudasobwa."
                        : language === "fr"
                        ? "Utilisez le menu de votre navigateur (Installer l'application / Ajouter à l'écran d'accueil)."
                        : "Use your browser menu (Install App / Add to Home Screen) to add Navo to your device."}
                    </p>
                  )}
                </div>

                {/* Offline Viewed Vault Status & Controls */}
                {user?.id && (
                  <div className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {language === "rw"
                          ? "Ububiko bw'Ibyo Wabonye (Offline)"
                          : language === "fr"
                          ? "Coffre Hors Ligne (Déjà Consulté)"
                          : "Offline Viewed Vault"}
                      </span>
                      <span
                        className={`text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded border ${
                          vaultSummary.isQuestionsUnlocked
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {vaultSummary.viewedQuestionsCount}/{OFFLINE_MIN_VIEWED_QUESTIONS}
                      </span>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          vaultSummary.isQuestionsUnlocked ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (vaultSummary.viewedQuestionsCount / OFFLINE_MIN_VIEWED_QUESTIONS) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>

                    <p className="text-[11px] text-muted-foreground leading-relaxed tabular-nums">
                      {language === "rw"
                        ? `${vaultSummary.viewedLessonsCount} amasomo · ${vaultSummary.viewedRoadSignsCount} ibyapa · ${vaultSummary.viewedQuestionsCount} ibibazo (${vaultSummary.isQuestionsUnlocked ? "Ibibazo birafunguye offline" : `Hasigaye ${vaultSummary.remainingQuestionsToUnlock}`})`
                        : language === "fr"
                        ? `${vaultSummary.viewedLessonsCount} leçons · ${vaultSummary.viewedRoadSignsCount} panneaux · ${vaultSummary.viewedQuestionsCount} questions (${vaultSummary.isQuestionsUnlocked ? "Questions débloquées hors ligne" : `${vaultSummary.remainingQuestionsToUnlock} restantes`})`
                        : `${vaultSummary.viewedLessonsCount} lessons · ${vaultSummary.viewedRoadSignsCount} road signs · ${vaultSummary.viewedQuestionsCount} questions (${vaultSummary.isQuestionsUnlocked ? "Questions unlocked offline" : `${vaultSummary.remainingQuestionsToUnlock} more needed`})`}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={syncingVault}
                        onClick={async () => {
                          if (getIsOfflineNow()) {
                            toast.info(
                              language === "rw"
                                ? "Gusuzuma bishya bisaba interineti."
                                : language === "fr"
                                ? "La synchronisation nécessite Internet."
                                : "Connect to the internet to sync offline cache."
                            );
                            return;
                          }
                          setSyncingVault(true);
                          try {
                            await syncOfflineVaultInBackground(user.id, contextLanguage, { force: true });
                            toast.success(
                              language === "rw"
                                ? "Ububiko bwa offline buvuguruwe."
                                : language === "fr"
                                ? "Cache hors ligne synchronisé."
                                : "Offline viewed vault synced."
                            );
                          } finally {
                            setSyncingVault(false);
                          }
                        }}
                        className="min-h-[36px] text-xs gap-1.5"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${syncingVault ? "animate-spin" : ""}`} />
                        <span>
                          {language === "rw"
                            ? "Vugurura Cache"
                            : language === "fr"
                            ? "Synchroniser"
                            : "Sync Offline Cache"}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={clearingVault}
                        onClick={async () => {
                          setClearingVault(true);
                          try {
                            await clearOfflineViewedVault(user.id);
                            toast.success(
                              language === "rw"
                                ? "Ububiko bw'ibibazo n'amasomo byasibwe."
                                : language === "fr"
                                ? "Coffre hors ligne vidé."
                                : "Offline viewed vault cleared."
                            );
                          } finally {
                            setClearingVault(false);
                          }
                        }}
                        className="min-h-[36px] text-xs gap-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      >
                        {clearingVault ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {language === "rw"
                            ? "Siba Ububiko"
                            : language === "fr"
                            ? "Vider le coffre"
                            : "Clear Vault"}
                        </span>
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">
                      {language === "rw"
                        ? "Amasomo yabitswe Offline"
                        : language === "fr"
                        ? "Cours enregistrés hors ligne"
                        : "Saved Offline Courses"}
                    </Label>
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                      {offlinePacks.length}
                    </span>
                  </div>

                  {offlinePacks.length === 0 ? (
                    <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border p-3">
                      {language === "rw"
                        ? "Nta masomo arabikwa kuri telefoni. Amasomo abikwa mu buryo bwikora iyo ufunguye Isomo (Courses)."
                        : language === "fr"
                        ? "Aucun cours hors ligne pour le moment. Les cours sont enregistrés automatiquement lorsque vous les ouvrez."
                        : "No offline courses saved yet. Courses are automatically saved for offline study as you open them."}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {offlinePacks.map((pack) => (
                        <div
                          key={pack.language}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate">
                              {pack.courseTitle} · {pack.language}
                            </p>
                            <p className="text-[11px] text-muted-foreground tabular-nums">
                              {pack.lessonsCount} {language === "fr" ? "leçons" : language === "rw" ? "amasomo" : "lessons"} · {pack.imagesCached}{" "}
                              {language === "fr" ? "images" : language === "rw" ? "amafoto" : "images"}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={clearingPackLang === pack.language}
                            className="min-h-[38px] px-2.5 shrink-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                            onClick={async () => {
                              setClearingPackLang(pack.language);
                              try {
                                await clearOfflineStudyPack(pack.language);
                                const next = await getOfflineStudyManifest();
                                setOfflinePacks(Object.values(next.packs || {}));
                                toast.success(
                                  language === "rw"
                                    ? "Ibikoresho bya offline byasibwe."
                                    : language === "fr"
                                    ? "Pack hors ligne supprimé."
                                    : "Offline pack removed."
                                );
                              } finally {
                                setClearingPackLang(null);
                              }
                            }}
                          >
                            {clearingPackLang === pack.language ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            )}
          </Card>
          )}
        </div>
        )}

      </div>
        );
      })()}

      {/* Dialogs */}
      {/* Remove Profile Picture Confirmation Dialog */}
      <AlertDialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("userSettings.removeProfilePicture")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("userSettings.removeProfilePictureDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemoveAvatar}>{t("remove")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Upload Profile Picture Dialog */}
      <Dialog open={showUploadDialog} onOpenChange={setShowUploadDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("userSettings.changeProfilePicture")}</DialogTitle>
            <DialogDescription>
              {t("userSettings.uploadProfilePictureDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) {
                  if (!file.type.startsWith("image/")) {
                    toast.error(t("imageUpload.selectImageFile"));
                    return;
                  }
                  if (file.size > 10 * 1024 * 1024) {
                    toast.error(t("imageUpload.fileSizeLimit"));
                    return;
                  }
                  
                  setUploadingAvatar(true);
                  try {
                    const compressedAvatar = await compressImageFile(file, {
                      maxDimension: 512,
                      quality: 0.80,
                      minBytesToCompress: 10 * 1024,
                    });
                    const supabase = createClient();
                    const fileExt = compressedAvatar.name.split('.').pop() || 'webp';
                    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
                    const filePath = `profile-pictures/${fileName}`;

                    const { error: uploadError } = await supabase.storage
                      .from('avatars')
                      .upload(filePath, compressedAvatar, {
                        contentType: compressedAvatar.type || file.type,
                        cacheControl: "31536000",
                      });

                    if (uploadError) throw uploadError;

                    const { data: { publicUrl } } = supabase.storage
                      .from('avatars')
                      .getPublicUrl(filePath);

                    await handleAvatarUpload(publicUrl);
                    setShowUploadDialog(false);
                  } catch (error: any) {
                    toast.error(`${t("userSettings.failedToUploadImage")}: ${error.message}`);
                  } finally {
                    setUploadingAvatar(false);
                  }
                }
              }}
              disabled={uploadingAvatar}
              className="w-full"
            />
            {uploadingAvatar && (
              <div className="flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* View Profile Picture Dialog */}
      <Dialog open={showViewDialog} onOpenChange={setShowViewDialog}>
        <DialogContent className="sm:max-w-2xl max-w-[94vw] w-full p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>{t("profilePicture")}</DialogTitle>
          </DialogHeader>
          <div className="w-full max-w-[540px] mx-auto aspect-square max-h-[72vh] rounded-xl bg-black/5 dark:bg-black/40 border border-border/50 flex items-center justify-center overflow-hidden p-2">
            {displayAvatarUrl && (
              <img
                src={displayAvatarUrl}
                alt={t("userSettings.profile")}
                className="w-full h-full object-contain rounded-lg"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Linked Devices & Security Dialog */}
      <Dialog open={showDevicesDialog} onOpenChange={setShowDevicesDialog}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-primary" />
              {t("linkedDevices") || "Linked Devices & Account Transparency"}
            </DialogTitle>
            <DialogDescription>
              {t("manageLinkedDevicesDesc") || "Review the browsers, device types, and IP addresses linked to your profile."}
            </DialogDescription>
          </DialogHeader>
          <div className="pt-2">
            <UserDevicesList showCardWrapper={false} />
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Profile Dialog */}
      <Dialog open={showEditProfileDialog} onOpenChange={setShowEditProfileDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("userSettings.editProfile")}</DialogTitle>
            <DialogDescription>
              {t("userSettings.updatePersonalInformation")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={async (e) => {
            e.preventDefault();
            setUpdatingProfile(true);
            
            try {
              const supabase = createClient();
              const updateData: any = {
                first_name: firstName.trim(),
                last_name: lastName.trim(),
                full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
                gender: gender,
                nationality: nationality,
                birthdate: birthdate,
              };
              
              if (showUsernameChange && username) {
                updateData.username = username.trim();
              }
              
              const { data, error } = await supabase.auth.updateUser({
                data: updateData,
              });
              
              if (error) throw error;

              if (data?.user?.id) {
                try {
                  await supabase.from("user_profiles").upsert(
                    {
                      id: data.user.id,
                      first_name: firstName.trim(),
                      last_name: lastName.trim(),
                      full_name: `${firstName.trim()} ${lastName.trim()}`.trim(),
                      gender: gender || null,
                      nationality: nationality || null,
                      birthdate: birthdate || null,
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: "id" }
                  );
                } catch {
                  // Gracefully ignore DB table sync error
                }
              }
              
              toast.success(t("userSettings.profileUpdated"));
              
              if (onUserUpdate && data?.user) {
                onUserUpdate(data.user);
              }
              setShowEditProfileDialog(false);
            } catch (error: any) {
              toast.error(error.message || t("userSettings.failedToUpdateProfile"));
            } finally {
              setUpdatingProfile(false);
            }
          }} className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="firstName">{t("firstName")}</Label>
              <Input
                id="firstName"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder={t("userSettings.enterFirstName")}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="lastName">{t("lastName")}</Label>
              <Input
                id="lastName"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={t("userSettings.enterLastName")}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="gender">{t("gender")}</Label>
              <select
                id="gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              >
                <option value="">{t("selectGender")}</option>
                <option value="male">{t("male")}</option>
                <option value="female">{t("female")}</option>
                <option value="other">{t("userSettings.other")}</option>
                <option value="prefer-not-to-say">{t("userSettings.preferNotToSay")}</option>
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="nationality">{t("nationality")}</Label>
              <Input
                id="nationality"
                type="text"
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                placeholder={t("userSettings.enterNationality")}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="birthdate">{t("dateOfBirth")}</Label>
              <Input
                id="birthdate"
                type="date"
                value={birthdate}
                onChange={(e) => setBirthdate(e.target.value)}
              />
            </div>
            {showUsernameChange && (
              <div className="grid gap-2">
                <Label htmlFor="username">{t("userSettings.username")}</Label>
                <Input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t("userSettings.enterUsername")}
                  required
                />
              </div>
            )}
            <div className="rounded-xl border border-border/70 bg-muted/40 p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-primary" />
                  {t("phoneNumber") || "Phone Number"}
                </p>
                <p className="text-[11px] text-muted-foreground truncate tabular-nums">
                  {phoneNumber || (t("userSettings.notSet") || "Not set")}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowEditProfileDialog(false);
                  setShowPhoneModal(true);
                }}
              >
                {phoneNumber ? (t("update") || "Update") : (t("addPhoneNumber") || "Add Phone")}
              </Button>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowEditProfileDialog(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={updatingProfile}>
                {updatingProfile ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {t("updating")}
                  </>
                ) : (
                  t("userSettings.saveChanges")
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ID Verification Modal */}
      <VerifyIdModal
        open={showVerifyIdModal}
        onOpenChange={setShowVerifyIdModal}
        initialNationalId={nationalId}
        onSuccess={(citizen) => {
          setNationalId(citizen.nationalId);
          if (citizen.firstName) setFirstName(citizen.firstName);
          if (citizen.lastName) setLastName(citizen.lastName);
          if (citizen.photoUrl) setAvatarUrl(citizen.photoUrl);
          if (citizen.dateOfBirth) setBirthdate(citizen.dateOfBirth);
          if (onUserUpdate && user) {
            onUserUpdate({
              ...user,
              user_metadata: {
                ...user.user_metadata,
                national_id: citizen.nationalId,
                first_name: citizen.firstName || user.user_metadata?.first_name,
                last_name: citizen.lastName || user.user_metadata?.last_name,
                full_name: citizen.fullName || user.user_metadata?.full_name,
                avatar_url:
                  citizen.photoUrl && !citizen.photoUrl.startsWith("data:")
                    ? citizen.photoUrl
                    : user.user_metadata?.avatar_url,
                birthdate: citizen.dateOfBirth || user.user_metadata?.birthdate,
              },
            });
          }
        }}
      />

      {/* Student Phone Number Modal (always shows pre-entry notice first) */}
      <StudentPhoneModal
        open={showPhoneModal}
        onOpenChange={setShowPhoneModal}
        initialPhone={phoneNumber}
        onSaved={(savedPhone) => {
          setPhoneNumber(savedPhone);
          if (onUserUpdate && user) {
            onUserUpdate({
              ...user,
              phone_number: savedPhone,
              user_metadata: {
                ...user.user_metadata,
                phone_number: savedPhone,
              },
            });
          }
        }}
      />
    </div>
  );
}
