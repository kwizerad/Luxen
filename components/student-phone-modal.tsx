"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Phone,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/lib/language-context";
import { createClient } from "@/lib/supabase/client";
import { authFetch } from "@/lib/e2e-crypto";

interface StudentPhoneModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPhone?: string | null;
  onSaved?: (phoneNumber: string) => void;
  onSkip?: (permanent: boolean) => void;
}

export function StudentPhoneModal({
  open,
  onOpenChange,
  initialPhone,
  onSaved,
  onSkip,
}: StudentPhoneModalProps) {
  const { language } = useLanguage();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";

  const [step, setStep] = useState<"notice" | "form">("notice");
  const [phone, setPhone] = useState(initialPhone || "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      // Always show the informational notice step before allowing entry/update
      setStep("notice");
      setPhone(initialPhone || "");
      setError(null);
    }
  }, [open, initialPhone]);

  const copy = useMemoCopy(isRw, isFr, Boolean(initialPhone));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = phone.trim();
    const digits = trimmed.replace(/\D/g, "");
    if (!trimmed || digits.length < 7 || !/^[+\d\s().-]+$/.test(trimmed)) {
      setError(copy.invalidPhone);
      return;
    }

    setSaving(true);
    try {
      const res = await authFetch("/api/profile/phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone_number: trimmed }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || copy.saveFailed);
      }

      const savedPhone = json?.phone_number || trimmed;

      try {
        const supabase = createClient();
        await supabase.auth.refreshSession();
      } catch {
        // Ignore refreshSession failure
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("navo-phone-updated", {
            detail: { phoneNumber: savedPhone },
          })
        );
      }

      toast.success(copy.savedSuccess);
      onSaved?.(savedPhone);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {step === "notice" ? (
          <>
            <DialogHeader>
              <div className="w-11 h-11 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mb-2">
                <Phone className="h-5 w-5" />
              </div>
              <DialogTitle className="text-lg">{copy.noticeTitle}</DialogTitle>
              <DialogDescription className="text-sm leading-relaxed pt-1">
                {copy.noticeBody}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2.5 py-2">
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-muted/50 border border-border/60">
                <Bell className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {copy.benefitInfo}
                </p>
              </div>
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-muted/50 border border-border/60">
                <MessageSquare className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {copy.benefitTeachers}
                </p>
              </div>
            </div>

            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2">
              <div className="flex items-center gap-2 justify-end sm:justify-start">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onSkip?.(false);
                    onOpenChange(false);
                  }}
                >
                  {onSkip ? copy.skipNow : copy.cancel}
                </Button>
                {onSkip && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      onSkip(true);
                      onOpenChange(false);
                    }}
                  >
                    {copy.dontAskAgain}
                  </Button>
                )}
              </div>
              <Button type="button" onClick={() => setStep("form")} className="gap-1.5">
                <span>{copy.continueBtn}</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-primary" />
                {copy.formTitle}
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed">
                {copy.formSubtitle}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSave} className="space-y-4 pt-1">
              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-500">
                  {error}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="student-phone-input" className="text-xs font-semibold">
                  {copy.phoneLabel}
                </Label>
                <Input
                  id="student-phone-input"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+250 788 123 456"
                  autoFocus
                  required
                />
              </div>

              <DialogFooter className="gap-2 sm:gap-0 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStep("notice")}
                  disabled={saving}
                  className="gap-1.5"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{copy.back}</span>
                </Button>
                <Button type="submit" disabled={saving} className="gap-1.5">
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{copy.saving}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{copy.saveBtn}</span>
                    </>
                  )}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function useMemoCopy(isRw: boolean, isFr: boolean, hasExisting: boolean) {
  if (isRw) {
    return {
      noticeTitle: hasExisting
        ? "Kuvugurura Nimero ya Telefone"
        : "Kuki usabwa gutanga nimero ya telefone?",
      noticeBody:
        "Mbere yo gushyiraho nimero yawe ya telefone, turakumenyesha ko izagufasha kubona amakuru y'ingenzi mu buryo bworoshye kandi ikagufasha kuvugana n'abarimu cyangwa abigisha bawe.",
      benefitInfo:
        "Kubona amakuru y'ingenzi yihuse ku masomo, ibizamini, n'amatangazo y'ingenzi.",
      benefitTeachers:
        "Kugira uburyo bworoshye bwo kuvugana n'abarimu cyangwa abigisha igihe ukeneye ubufasha.",
      cancel: "Hagarika",
      skipNow: "Simbuka ubu",
      dontAskAgain: "Ntuzongere kubaza",
      continueBtn: "Komeza ushyiremo nimero",
      formTitle: hasExisting ? "Vugurura nimero ya telefone" : "Shyiramo nimero ya telefone",
      formSubtitle:
        "Andika nimero yawe ya telefone ikora kugira ngo ubashe kubona amakuru no kuvugana n'abarimu.",
      phoneLabel: "Nimero ya Telefone",
      back: "Subira inyuma",
      saveBtn: "Bika Nimero",
      saving: "Birimo kubikwa...",
      invalidPhone: "Shyiramo nimero ya telefone nyayo (nibura imibare 7).",
      saveFailed: "Ntibikunze kubika nimero ya telefone.",
      savedSuccess: "Nimero ya telefone yabitswe neza!",
    };
  }

  if (isFr) {
    return {
      noticeTitle: hasExisting
        ? "Mettre à jour votre numéro de téléphone"
        : "Pourquoi ajouter votre numéro de téléphone ?",
      noticeBody:
        "Avant de saisir votre numéro de téléphone, veuillez noter qu'il vous aidera à recevoir facilement les informations importantes et à entrer en contact avec des instructeurs ou enseignants.",
      benefitInfo:
        "Recevez plus facilement les mises à jour essentielles concernant vos cours et examens.",
      benefitTeachers:
        "Restez directement en contact avec vos instructeurs ou enseignants lorsque vous avez besoin d'aide.",
      cancel: "Annuler",
      skipNow: "Plus tard",
      dontAskAgain: "Ne plus demander",
      continueBtn: "Continuer",
      formTitle: hasExisting ? "Modifier le numéro de téléphone" : "Ajouter un numéro de téléphone",
      formSubtitle:
        "Entrez un numéro de téléphone joignable pour recevoir les informations et communiquer avec vos instructeurs.",
      phoneLabel: "Numéro de téléphone",
      back: "Retour",
      saveBtn: "Enregistrer",
      saving: "Enregistrement...",
      invalidPhone: "Veuillez saisir un numéro de téléphone valide (au moins 7 chiffres).",
      saveFailed: "Échec de l'enregistrement du numéro de téléphone.",
      savedSuccess: "Numéro de téléphone enregistré avec succès !",
    };
  }

  return {
    noticeTitle: hasExisting
      ? "Update Your Phone Number"
      : "Why Add Your Phone Number?",
    noticeBody:
      "Before adding your phone number, please note that it will help you receive important information easily and get in touch with instructors or teachers whenever you need guidance.",
    benefitInfo:
      "Get timely updates and important study or exam information without missing announcements.",
    benefitTeachers:
      "Make it easier for instructors and teachers to reach you and stay in touch for support.",
    cancel: "Not Now",
    skipNow: "Skip for now",
    dontAskAgain: "Don't ask again",
    continueBtn: "Continue to Add Number",
    formTitle: hasExisting ? "Update Phone Number" : "Enter Your Phone Number",
    formSubtitle:
      "Provide a reachable phone number so instructors and teachers can connect with you.",
    phoneLabel: "Phone Number",
    back: "Back",
    saveBtn: "Save Phone Number",
    saving: "Saving...",
    invalidPhone: "Please enter a valid phone number with at least 7 digits.",
    saveFailed: "Failed to save phone number.",
    savedSuccess: "Phone number saved successfully!",
  };
}
