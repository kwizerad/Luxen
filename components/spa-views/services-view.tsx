"use client";

import { useEffect, useState } from "react";
import {
  Car,
  ShieldAlert,
  LayoutGrid,
  Clock,
  ArrowRight,
  Scale,
} from "lucide-react";
import { useLanguage } from "@/lib/language-context";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import {
  getCachedServicesConfig,
  isGroupExamEnabled,
} from "@/lib/feature-flags";
import { spaCache } from "@/lib/spa-cache";
import { getExamResultLanguageName } from "@/lib/exam-settings";
import { ServicesViewSkeleton } from "@/components/skeletons";

export interface ServicesViewProps {
  navigate: (view: string, params?: Record<string, string>) => void;
}

export function ServicesView({ navigate }: ServicesViewProps) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const isRw = language === "Kinyarwanda" || language === "rw";
  const isFr = language === "French" || language === "fr";
  const loc = (rw: string, fr: string, en: string) => (isRw ? rw : isFr ? fr : en);

  // Instant in-memory cache read
  const cachedData = spaCache.get<{
    serviceToggles: Record<string, boolean>;
    groupExamOn: boolean;
    pageEnabled: boolean;
    ongoingCount: number;
    ongoingExam: any;
  }>("spa_services_view");

  const [serviceToggles, setServiceToggles] = useState<Record<string, boolean> | null>(
    cachedData?.serviceToggles || null
  );
  const [, setGroupExamOn] = useState<boolean>(cachedData ? cachedData.groupExamOn : true);
  const [pageEnabled, setPageEnabled] = useState<boolean>(
    cachedData ? cachedData.pageEnabled : true
  );
  const [isLoading, setIsLoading] = useState<boolean>(!cachedData);
  const [ongoingCount, setOngoingCount] = useState<number>(cachedData?.ongoingCount || 0);
  const [ongoingExam, setOngoingExam] = useState<any | null>(cachedData?.ongoingExam || null);
  const [rawChallenges, setRawChallenges] = useState<any[]>([]);

  useEffect(() => {
    if (!user || rawChallenges.length === 0) return;
    const checkOngoing = () => {
      const now = Date.now();
      const activeList = rawChallenges.filter((c: any) => {
        if (!c?.created_at) return false;
        if (c.status === "completed" || c.status === "cancelled" || c.status === "expired")
          return false;

        const p = c.participants?.find((x: any) => x.user_id === user.id);
        const hasCompleted =
          p?.status === "completed" ||
          p?.status === "abandoned" ||
          p?.status === "rejected" ||
          p?.status === "declined" ||
          p?.status === "expired" ||
          Boolean(p?.exam_attempt_id);
        if (hasCompleted) return false;

        const isCreator = c.creator_id === user.id;
        const ageMs = now - new Date(c.created_at).getTime();

        if (c.status === "pending") {
          if (isCreator) return ageMs <= 60 * 1000;
          if (p?.status === "pending") return ageMs <= 30 * 1000;
          if (p?.status === "joined" || p?.status === "ready") return ageMs <= 60 * 1000;
          return false;
        }

        if (c.status === "active") {
          const isParticipantOrCreator =
            isCreator ||
            p?.status === "joined" ||
            p?.status === "ready" ||
            p?.status === "in_progress";
          return isParticipantOrCreator && ageMs <= 30 * 60 * 1000;
        }

        return false;
      });
      setOngoingCount(activeList.length);
      setOngoingExam(activeList.length > 0 ? activeList[0] : null);
    };
    const timer = setInterval(checkOngoing, 1000);
    return () => clearInterval(timer);
  }, [rawChallenges, user]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    Promise.all([
      getCachedServicesConfig(),
      isGroupExamEnabled(),
      user
        ? fetch("/api/exam-challenges")
            .then((r) => r.json())
            .catch(() => ({ challenges: [] }))
        : Promise.resolve({ challenges: [] }),
    ])
      .then(([config, isGroupEnabled, challengesData]) => {
        const pEnabled = config.pageEnabled ?? true;
        const sToggles = config.services || {};
        setPageEnabled(pEnabled);
        setServiceToggles(sToggles);
        setGroupExamOn(isGroupEnabled);

        const list = (challengesData as any)?.challenges || [];
        setRawChallenges(list);
        const now = Date.now();
        const activeList = list.filter((c: any) => {
          if (!user || !c?.created_at) return false;
          if (c.status === "completed" || c.status === "cancelled" || c.status === "expired")
            return false;

          const p = c.participants?.find((x: any) => x.user_id === user.id);
          const hasCompleted =
            p?.status === "completed" ||
            p?.status === "abandoned" ||
            p?.status === "rejected" ||
            p?.status === "declined" ||
            p?.status === "expired" ||
            Boolean(p?.exam_attempt_id);
          if (hasCompleted) return false;

          const isCreator = c.creator_id === user.id;
          const ageMs = now - new Date(c.created_at).getTime();

          if (c.status === "pending") {
            if (isCreator) return ageMs <= 60 * 1000;
            if (p?.status === "pending") return ageMs <= 30 * 1000;
            if (p?.status === "joined" || p?.status === "ready") return ageMs <= 60 * 1000;
            return false;
          }

          if (c.status === "active") {
            const isParticipantOrCreator =
              isCreator ||
              p?.status === "joined" ||
              p?.status === "ready" ||
              p?.status === "in_progress";
            return isParticipantOrCreator && ageMs <= 30 * 60 * 1000;
          }

          return false;
        });

        const count = activeList.length;
        const firstExam = count > 0 ? activeList[0] : null;
        setOngoingCount(count);
        setOngoingExam(firstExam);

        spaCache.set("spa_services_view", {
          serviceToggles: sToggles,
          groupExamOn: isGroupEnabled,
          pageEnabled: pEnabled,
          ongoingCount: count,
          ongoingExam: firstExam,
        });
      })
      .catch(() => {
        setServiceToggles({});
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [user]);

  const fetchServicesConfig = () => {
    getCachedServicesConfig()
      .then((config) => {
        setPageEnabled(config.pageEnabled ?? true);
        setServiceToggles(config.services || {});
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleConfigChange = () => {
      spaCache.delete("spa_services_view");
      fetchServicesConfig();
    };

    window.addEventListener("config-changed", handleConfigChange);
    window.addEventListener("system-config-updated", handleConfigChange);
    return () => {
      window.removeEventListener("config-changed", handleConfigChange);
      window.removeEventListener("system-config-updated", handleConfigChange);
    };
  }, []);

  const tr = (key: string, fallback: string) => {
    const val = t(key);
    return val && val !== key ? val : fallback;
  };

  if (isLoading && !cachedData) {
    return <ServicesViewSkeleton />;
  }

  if (!pageEnabled) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold tracking-tight text-foreground">
          {tr("services", "Services")}
        </h2>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-md">
          {tr("servicesDisabledMessage", "Serivisi zahagaritswe by'agateganyo n'ubuyobozi.")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => navigate("home")}
          className="mt-2"
        >
          {tr("backToHome", loc("Subira Ahabanza", "Retour au bureau", "Return Home"))}
        </Button>
      </div>
    );
  }

  const allServices = [
    {
      key: "live-exam",
      view: "services/live-exam",
      icon: Car,
      titleKey: "liveExamResults",
      descKey: "liveExamResultsDesc",
      titleFallback: "Kureba amanota yikizamini watsindiye",
      descFallback: loc(
        "Reba ibyavuye mu bizamini byemewe kandi ugenzure uko watsinze.",
        "Consultez vos notes officielles et votre historique de réussite.",
        "Review official driving exam scores and verified performance records."
      ),
      iconTone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
      openLabelKey: "liveExamOpen",
      openFallback: "Kanda hano",
    },
    {
      key: "traffic-assistant",
      view: "external:/traffic-assistant",
      icon: Scale,
      titleKey: "trafficAssistantTitle",
      descKey: "trafficAssistantDesc",
      titleFallback: "Ishakiro ry'Amategeko y'Umuhanda",
      descFallback:
        "Shakisha ibisubizo by'amategeko y'umuhanda mu Rwanda mu rurimi ushaka wifashishije amasomo ya Navo.",
      iconTone: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
      openLabelKey: "openTrafficAssistant",
      openFallback: "Baza Ikibazo",
    },
  ];

  const services = allServices.filter((svc) => {
    if (serviceToggles && serviceToggles[svc.key] !== undefined) {
      return serviceToggles[svc.key] === true;
    }
    if (svc.key === "live-exam") return true;
    if (svc.key === "traffic-assistant") return true;
    return false;
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col divide-y divide-border/70 dark:divide-white/10">
      {/* OS Window Toolbar Header */}
      <div className="px-4 sm:px-6 py-4 bg-muted/20 dark:bg-white/[0.02] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
              {tr("services", "Serivisi")}
            </h1>
            <span className="text-xs text-muted-foreground tabular-nums">
              · {services.length} {loc("bihari", "disponibles", "available")}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {loc(
              "Serivisi z'ubuyobozi n'ibikoresho byo gusuzuma amategeko y'umuhanda.",
              "Outils officiels et services d'assistance au code de la route.",
              "Official driving tools, result checks, and traffic law reference utilities."
            )}
          </p>
        </div>
      </div>

      {/* Ongoing Group Exam Notice Strip */}
      {ongoingCount > 0 && (
        <button
          type="button"
          onClick={() => navigate("classmates", { tab: "invitations" })}
          className="w-full px-4 sm:px-6 py-3 bg-amber-500/[0.08] hover:bg-amber-500/[0.12] transition-colors cursor-pointer flex items-center justify-between gap-3 text-left shrink-0"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-8 w-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-foreground truncate">
                  {tr("ongoingExams", "Ibizamini biri kuba")}
                </span>
                <span className="text-muted-foreground/50">·</span>
                <span className="font-mono font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                  {ongoingCount} {tr("active", "Biri gukora")}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {ongoingExam
                  ? `${getExamResultLanguageName({
                      language: (ongoingExam as any).language,
                      category_name: ongoingExam.category_name,
                    })} · `
                  : ""}
                {tr("viewOngoingOrJoin", "Kanda winjire mu kizamini cy'itsinda.")}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 shrink-0">
            <span>{tr("join", "Injira")}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Hairline OS 2-Column Utility Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {services.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-2">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <LayoutGrid className="h-5 w-5" />
            </div>
            <h3 className="font-semibold text-sm text-foreground">
              {tr("noServicesAvailable", "Nta serivisi ziriho ubu")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {tr("noServicesDesc", "Ongera ugerageze nyuma cyangwa ukomeze kwiga.")}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2">
            {services.map((service, idx) => {
              const Icon = service.icon;
              const handleServiceClick = (e: React.MouseEvent) => {
                e.stopPropagation();
                if (service.view.startsWith("external:")) {
                  window.location.href = service.view.replace("external:", "");
                } else {
                  navigate(service.view);
                }
              };

              return (
                <div
                  key={service.view}
                  onClick={handleServiceClick}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") handleServiceClick(e as any);
                  }}
                  className="px-4 sm:px-6 py-3 sm:py-3.5 hover:bg-muted/35 dark:hover:bg-white/[0.03] transition-colors cursor-pointer group flex items-start gap-4 select-none"
                >
                  <div className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${service.iconTone}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-mono text-muted-foreground tabular-nums">
                        {String(idx + 1).padStart(2, "0")}.
                      </span>
                      <h2 className="text-sm sm:text-base font-bold text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug">
                        {tr(service.titleKey, service.titleFallback)}
                      </h2>
                    </div>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-snug max-w-2xl">
                      {tr(service.descKey, service.descFallback)}
                    </p>
                    <div className="pt-1.5">
                      <Button
                        size="sm"
                        onClick={handleServiceClick}
                        className="h-8 sm:h-9 px-4 rounded-lg text-xs font-semibold gap-1.5 shrink-0 whitespace-nowrap bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <span>{tr(service.openLabelKey, service.openFallback)}</span>
                        <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
