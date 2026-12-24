"use client";

export const dynamic = "force-dynamic";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useBrandingConfig } from "@/lib/branding-config";
import { useLanguage } from "@/lib/language-context";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FileText, Plus, BookOpen, CheckCircle, Image as ImageIcon, X, Edit, Trash2, Loader2, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Settings, Eye, EyeOff, AlertTriangle, Trophy, Users, Globe, Lock, ArrowUpDown, ArrowLeft, ArrowRight, Database, Flag, Check, Route } from "lucide-react";
import { Watermark } from "@/components/watermark";
import { RotaCategoriesManager } from "@/components/admin/rota-categories-manager";
import { toast } from "sonner";
import type { ExamCategory, ExamQuestion, ExamQuestionSortingMode } from "@/lib/database.types";
import { authFetch } from "@/lib/e2e-crypto";
import type { ExamQuestionReport } from "@/lib/navo-features";
import { ImageUpload } from "@/components/image-upload";
import { createClient } from "@/lib/supabase/client";
import {
  getExamCategories,
  createExamCategory,
  updateExamCategory,
  deleteExamCategory,
  toggleCategoryPublishStatus,
  saveExamCategoryOrder,
  createExamQuestion,
  updateExamQuestion,
  deleteExamQuestion,
  getExamSettings,
  updateExamSettings,
  getExamAttempts,
  getExamSavingConfig,
  updateExamSavingConfig,
} from "@/lib/supabase/queries";
import { isAdmin, isPrimaryAdmin as checkIsPrimaryAdmin, canAddQuestions, canViewQuestions, canManageExamSettings } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/auth-utils";
import { DEFAULT_EXAM_SETTINGS } from "@/lib/exam-settings";
import { DEFAULT_ADMIN_EMAIL } from "@/lib/server-config";

const ADMIN_EMAIL = DEFAULT_ADMIN_EMAIL;

let cachedExamCategories: ExamCategory[] | null = null;
let cachedCategoryQuestionCounts: Record<string, number> | null = null;

function ExamManagementPageContent() {
  const { config } = useBrandingConfig();
  const { t } = useLanguage();
  const [categories, setCategories] = useState<ExamCategory[]>(cachedExamCategories || []);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [questionsError, setQuestionsError] = useState<string | null>(null);
  const [categoryQuestionCounts, setCategoryQuestionCounts] = useState<Record<string, number>>(cachedCategoryQuestionCounts || {});
  const [loading, setLoading] = useState(!cachedExamCategories);
  const [hasPermission, setHasPermission] = useState(Boolean(cachedExamCategories));
  const [canAddQuestionPermission, setCanAddQuestionPermission] = useState(false);
  const [canViewQuestionsTab, setCanViewQuestionsTab] = useState(false);
  const [canManageSettings, setCanManageSettings] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const isPrimaryAdmin = checkIsPrimaryAdmin(currentUser) || currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
  
  // Server-side search, filter, sort, and pagination state
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterByImage, setFilterByImage] = useState<"all" | "with" | "without">("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalQuestions, setTotalQuestions] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const questionsRequestIdRef = useRef(0);

  // Sorting state
  type SortField = 'question' | 'correct_answer' | 'created_at';
  type SortDirection = 'asc' | 'desc';
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  
  // Exam results state
  const [showResultsModal, setShowResultsModal] = useState(false);
  const [examAttempts, setExamAttempts] = useState<any[]>([]);
  const [loadingResults, setLoadingResults] = useState(false);
  const [selectedAttempt, setSelectedAttempt] = useState<any>(null);
  
  // Category form state
  const [categoryName, setCategoryName] = useState("");
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ExamCategory | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);
  const [showEditCategoryModal, setShowEditCategoryModal] = useState(false);
  const [editCategoryName, setEditCategoryName] = useState("");
  const [savingCategoryOrder, setSavingCategoryOrder] = useState(false);
  
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get("return");
  const editQuestionId = searchParams.get("edit");
  
  // Question form state
  const [questionForm, setQuestionForm] = useState({
    question: "",
    question_image: "",
    option_a: "",
    option_a_image: "",
    option_b: "",
    option_b_image: "",
    option_c: "",
    option_c_image: "",
    option_d: "",
    option_d_image: "",
    correct_answer: "A" as "A" | "B" | "C" | "D",
    explanation: "",
  });
  const [creatingQuestion, setCreatingQuestion] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null);
  const [deletingQuestion, setDeletingQuestion] = useState<string | null>(null);
  const [showQuestionModal, setShowQuestionModal] = useState(false);
  const [showQuestionImage, setShowQuestionImage] = useState(false);
  const [showOptionImages, setShowOptionImages] = useState<{[key: string]: boolean}>({
    A: false, B: false, C: false, D: false
  });

  // Exam settings modal
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<ExamCategory | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    alwaysAvailable: true,
    available_from: "" as string,
    available_to: "" as string,
    question_count: DEFAULT_EXAM_SETTINGS.question_count,
    duration_minutes: DEFAULT_EXAM_SETTINGS.duration_minutes,
    passing_percentage: DEFAULT_EXAM_SETTINGS.passing_percentage,
    sorting_mode: DEFAULT_EXAM_SETTINGS.sorting_mode as ExamQuestionSortingMode,
  });

  // Exam Saving & Persistence configuration modal
  const [showSavingModal, setShowSavingModal] = useState(false);
  const [saveIndividualExams, setSaveIndividualExams] = useState(true);
  const [saveGroupExams, setSaveGroupExams] = useState(true);
  const [loadingSavingConfig, setLoadingSavingConfig] = useState(false);
  const [savingPersistence, setSavingPersistence] = useState(false);

  // Student-reported exam questions queue
  const [questionReports, setQuestionReports] = useState<ExamQuestionReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [showReportsQueue, setShowReportsQueue] = useState(false);

  const openSavingModal = async () => {
    setShowSavingModal(true);
    setLoadingSavingConfig(true);
    try {
      const config = await getExamSavingConfig();
      setSaveIndividualExams(config.saveIndividualExams);
      setSaveGroupExams(config.saveGroupExams);
    } catch (e: any) {
      toast.error("Failed to load exam saving config: " + e.message);
    } finally {
      setLoadingSavingConfig(false);
    }
  };

  const handleSavePersistenceConfig = async () => {
    setSavingPersistence(true);
    try {
      await updateExamSavingConfig({
        saveIndividualExams,
        saveGroupExams,
      });
      toast.success(t("examPersistenceSettingsSaved") || "Exam saving settings saved successfully");
      setShowSavingModal(false);
    } catch (e: any) {
      toast.error((t("failedToSaveSettings") || "Failed to save settings: ") + e.message);
    } finally {
      setSavingPersistence(false);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    
    const checkPermissions = async () => {
      const user = await getCurrentUser();
      
      if (!user || !isAdmin(user)) {
        router.push("/Admin");
        return;
      }

      setCurrentUser(user);

      const canAdd = canAddQuestions(user);
      const canView = canViewQuestions(user);
      const canManage = canManageExamSettings(user);
      const hasExamAccess = canAdd || canView || canManage;

      if (!hasExamAccess) {
        router.push("/Admin");
        return;
      }

      setHasPermission(hasExamAccess);
      setCanAddQuestionPermission(canAdd);
      setCanViewQuestionsTab(canView);
      setCanManageSettings(canManage);
      loadCategories();
      void loadQuestionReports();
      // Check if editing a question from query params
      if (editQuestionId) {
        loadQuestionForEdit(editQuestionId);
      }
    };

    checkPermissions();
  }, [editQuestionId, router]);

  const loadQuestionReports = async () => {
    setLoadingReports(true);
    try {
      const res = await authFetch("/api/exam-question-reports");
      const data = await res.json();
      if (res.ok && Array.isArray(data.reports)) {
        setQuestionReports(data.reports);
        if (data.reports.some((r: ExamQuestionReport) => r.status === "open")) {
          setShowReportsQueue(true);
        }
      }
    } catch {
      // ignore report fetch failure
    } finally {
      setLoadingReports(false);
    }
  };

  const handleUpdateReportStatus = async (
    reportId: string,
    status: "resolved" | "dismissed"
  ) => {
    try {
      const res = await authFetch("/api/exam-question-reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reportId, status }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.reports)) {
        setQuestionReports(data.reports);
        toast.success(status === "resolved" ? "Report marked resolved" : "Report dismissed");
      }
    } catch {
      toast.error("Failed to update report");
    }
  };

  const loadCategories = async () => {
    try {
      const data = await getExamCategories();
      if (data.categories) {
        cachedExamCategories = data.categories;
        setCategories(data.categories);
        if (data.question_counts) {
          cachedCategoryQuestionCounts = data.question_counts;
          setCategoryQuestionCounts(data.question_counts);
        }
      }
    } catch (error: any) {
      toast.error(t("failedToLoadCategories") + ": " + error.message);
    } finally {
      setLoading(false);
    }
  };

  const loadQuestionsPage = useCallback(
    async (
      categoryId: string,
      pageNum: number,
      size: number,
      searchText: string,
      imageMode: "all" | "with" | "without",
      sortBy: SortField,
      sortDir: SortDirection
    ) => {
      const reqId = ++questionsRequestIdRef.current;
      setLoadingQuestions(true);
      setQuestionsError(null);
      try {
        const qs = new URLSearchParams({
          category_id: categoryId,
          page: String(pageNum),
          page_size: String(size),
          image_filter: imageMode,
          sort_field: sortBy,
          sort_direction: sortDir,
        });
        if (searchText.trim()) {
          qs.set("search", searchText.trim());
        }

        const res = await authFetch(`/api/admin/exam-questions?${qs.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (reqId !== questionsRequestIdRef.current) return;

        if (!res.ok) {
          throw new Error(data?.error || "Failed to load questions from database");
        }

        const list = Array.isArray(data.questions) ? (data.questions as ExamQuestion[]) : [];
        const serverTotal = typeof data.total === "number" ? data.total : list.length;
        const serverTotalPages = typeof data.totalPages === "number" ? Math.max(1, data.totalPages) : 1;
        const serverPage = typeof data.page === "number" ? data.page : pageNum;

        setQuestions(list);
        setTotalQuestions(serverTotal);
        setTotalPages(serverTotalPages);
        if (serverPage !== pageNum) {
          setCurrentPage(serverPage);
        }

        if (typeof data.categoryTotal === "number") {
          setCategoryQuestionCounts((prev) => ({
            ...prev,
            [categoryId]: data.categoryTotal,
          }));
        }
      } catch (error: any) {
        if (reqId !== questionsRequestIdRef.current) return;
        const msg = error?.message || "Failed to load questions from database";
        setQuestionsError(msg);
        toast.error(t("failedToLoadQuestions") + ": " + msg);
        setQuestions([]);
        setTotalQuestions(0);
        setTotalPages(1);
      } finally {
        if (reqId === questionsRequestIdRef.current) {
          setLoadingQuestions(false);
        }
      }
    },
    [t]
  );

  // Debounce search input before requesting paginated server results
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(trimmed);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearch]);

  // Fetch current question bank page from server whenever category, page, filter, or sort changes
  useEffect(() => {
    if (!activeCategory) return;
    void loadQuestionsPage(
      activeCategory,
      currentPage,
      pageSize,
      debouncedSearch,
      filterByImage,
      sortField,
      sortDirection
    );
  }, [
    activeCategory,
    currentPage,
    pageSize,
    debouncedSearch,
    filterByImage,
    sortField,
    sortDirection,
    loadQuestionsPage,
  ]);

  const paginationItems = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    const items: Array<number | "ellipsis-left" | "ellipsis-right"> = [1];
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    if (start > 2) items.push("ellipsis-left");
    for (let p = start; p <= end; p++) {
      items.push(p);
    }
    if (end < totalPages - 1) items.push("ellipsis-right");
    items.push(totalPages);
    return items;
  }, [currentPage, totalPages]);

  const toLocalInputValue = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openSettingsForCategory = async (category: ExamCategory) => {
    setSettingsCategory(category);
    setShowSettingsModal(true);
    setLoadingSettings(true);
    try {
      const data = await getExamSettings(category.id);
      if (data?.settings) {
        const s = data.settings;
        const always = !s.available_from && !s.available_to;
        setSettingsForm({
          alwaysAvailable: always,
          available_from: s.available_from ? toLocalInputValue(s.available_from) : "",
          available_to: s.available_to ? toLocalInputValue(s.available_to) : "",
          question_count: s.question_count ?? DEFAULT_EXAM_SETTINGS.question_count,
          duration_minutes: s.duration_minutes ?? DEFAULT_EXAM_SETTINGS.duration_minutes,
          passing_percentage: s.passing_percentage ?? DEFAULT_EXAM_SETTINGS.passing_percentage,
          sorting_mode: (s.sorting_mode ?? DEFAULT_EXAM_SETTINGS.sorting_mode) as ExamQuestionSortingMode,
        });
      }
    } catch (error: any) {
      toast.error(t("failedToLoadExamSettings") + ": " + error.message);
    } finally {
      setLoadingSettings(false);
    }
  };

  const saveExamSettings = async () => {
    if (!settingsCategory) return;
    const safeQuestionCount = Math.min(200, Math.max(1, Math.floor(Number(settingsForm.question_count) || DEFAULT_EXAM_SETTINGS.question_count)));
    const safeDurationMinutes = Math.min(300, Math.max(1, Math.floor(Number(settingsForm.duration_minutes) || DEFAULT_EXAM_SETTINGS.duration_minutes)));
    const safePassingPercentage = Math.min(100, Math.max(1, Math.floor(Number(settingsForm.passing_percentage) || DEFAULT_EXAM_SETTINGS.passing_percentage)));

    if (!settingsForm.alwaysAvailable && settingsForm.available_from && settingsForm.available_to) {
      if (new Date(settingsForm.available_from) >= new Date(settingsForm.available_to)) {
        toast.error(t("invalidAvailabilityWindow") || "'Available From' must be earlier than 'Available To'");
        return;
      }
    }

    setSavingSettings(true);
    try {
      const payload = {
        question_count: safeQuestionCount,
        duration_minutes: safeDurationMinutes,
        passing_percentage: safePassingPercentage,
        sorting_mode: settingsForm.sorting_mode,
        available_from: settingsForm.alwaysAvailable || !settingsForm.available_from ? null : new Date(settingsForm.available_from).toISOString(),
        available_to: settingsForm.alwaysAvailable || !settingsForm.available_to ? null : new Date(settingsForm.available_to).toISOString(),
      };
      await updateExamSettings(settingsCategory.id, payload);
      setCategories((prev) => {
        const next = prev.map((c) =>
          c.id === settingsCategory.id
            ? {
                ...c,
                duration_minutes: payload.duration_minutes,
                question_count: payload.question_count,
              }
            : c
        );
        cachedExamCategories = next;
        return next;
      });
      toast.success(t("examSettingsSaved"));
      setShowSettingsModal(false);
    } catch (error: any) {
      toast.error(t("failedToSaveSettings") + ": " + error.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryName.trim()) {
      toast.error(t("categoryNameRequired"));
      return;
    }

    setCreatingCategory(true);
    try {
      const data = await createExamCategory(categoryName);
      toast.success(t("categoryCreatedSuccess"));
      setCategories((prev) => {
        const next = [data.category, ...prev];
        cachedExamCategories = next;
        return next;
      });
      setCategoryName("");
    } catch (error: any) {
      toast.error(t("failedToCreateCategory") + ": " + error.message);
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleEditCategory = (category: ExamCategory) => {
    setEditingCategory(category);
    setEditCategoryName(category.name);
    setShowEditCategoryModal(true);
  };

  const handleUpdateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory || !editCategoryName.trim()) {
      toast.error(t("categoryNameRequired"));
      return;
    }

    setCreatingCategory(true);
    try {
      const data = await updateExamCategory(editingCategory.id, editCategoryName);
      toast.success(t("categoryUpdatedSuccess"));
      setCategories((prev) => {
        const next = prev.map((c) => (c.id === editingCategory.id ? data.category : c));
        cachedExamCategories = next;
        return next;
      });
      setShowEditCategoryModal(false);
      setEditingCategory(null);
      setEditCategoryName("");
    } catch (error: any) {
      toast.error(t("failedToUpdateCategory") + ": " + error.message);
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!confirm(t("confirmDeleteCategory"))) return;

    setDeletingCategory(categoryId);
    try {
      await deleteExamCategory(categoryId);
      toast.success(t("categoryDeletedSuccess"));
      setCategories((prev) => {
        const next = prev.filter((c) => c.id !== categoryId);
        cachedExamCategories = next;
        return next;
      });
      if (activeCategory === categoryId) {
        setActiveCategory(null);
        setQuestions([]);
        setTotalQuestions(0);
        setTotalPages(1);
        setCurrentPage(1);
      }
    } catch (error: any) {
      toast.error(t("failedToDeleteCategory") + ": " + error.message);
    } finally {
      setDeletingCategory(null);
    }
  };

  const handleMoveExamCategory = async (
    index: number,
    direction: -1 | 1,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= categories.length || savingCategoryOrder) return;
    const prev = [...categories];
    const next = [...categories];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setCategories(next);
    cachedExamCategories = next;
    setSavingCategoryOrder(true);
    try {
      await saveExamCategoryOrder(next.map((c) => c.id));
      toast.success("Exam category order updated");
    } catch (error: any) {
      setCategories(prev);
      cachedExamCategories = prev;
      toast.error(error?.message || "Failed to save category arrangement");
    } finally {
      setSavingCategoryOrder(false);
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCategory) {
      toast.error(t("pleaseSelectCategoryFirst"));
      return;
    }

    setCreatingQuestion(true);
    try {
      await createExamQuestion({
        ...questionForm,
        category_id: activeCategory,
      });
      toast.success(t("questionAddedSuccess"));
      // Update category question count and reload paginated view
      setCategoryQuestionCounts(prev => ({
        ...prev,
        [activeCategory]: (prev[activeCategory] || 0) + 1
      }));
      if (currentPage === 1) {
        void loadQuestionsPage(
          activeCategory,
          1,
          pageSize,
          debouncedSearch,
          filterByImage,
          sortField,
          sortDirection
        );
      } else {
        setCurrentPage(1);
      }
      // Reset form but keep modal open for simultaneous inserts
      setQuestionForm({
        question: "",
        question_image: "",
        option_a: "",
        option_a_image: "",
        option_b: "",
        option_b_image: "",
        option_c: "",
        option_c_image: "",
        option_d: "",
        option_d_image: "",
        correct_answer: "A",
        explanation: "",
      });
      setShowQuestionImage(false);
      setShowOptionImages({ A: false, B: false, C: false, D: false });
    } catch (error: any) {
      toast.error(t("failedToAddQuestion") + ": " + error.message);
    } finally {
      setCreatingQuestion(false);
    }
  };

  const selectCategory = (categoryId: string) => {
    if (activeCategory === categoryId) {
      if (currentPage === 1) {
        void loadQuestionsPage(
          categoryId,
          1,
          pageSize,
          debouncedSearch,
          filterByImage,
          sortField,
          sortDirection
        );
      } else {
        setCurrentPage(1);
      }
      return;
    }
    setActiveCategory(categoryId);
    setCurrentPage(1);
    setSearchQuery("");
    setDebouncedSearch("");
    setFilterByImage("all");
  };

  const openAddQuestionModal = (categoryId: string) => {
    if (activeCategory !== categoryId) {
      setActiveCategory(categoryId);
      setCurrentPage(1);
    }
    closeQuestionModal();
    setTimeout(() => {
      openQuestionModal();
    }, 100);
  };

  const openQuestionModal = () => {
    setShowQuestionModal(true);
  };

  const closeQuestionModal = () => {
    setShowQuestionModal(false);
    setEditingQuestion(null);
    setQuestionForm({
      question: "",
      question_image: "",
      option_a: "",
      option_a_image: "",
      option_b: "",
      option_b_image: "",
      option_c: "",
      option_c_image: "",
      option_d: "",
      option_d_image: "",
      correct_answer: "A",
      explanation: "",
    });
    setShowQuestionImage(false);
    setShowOptionImages({ A: false, B: false, C: false, D: false });
  };

  const handleEditQuestion = (q: ExamQuestion) => {
    setEditingQuestion(q.id);
    setQuestionForm({
      question: q.question || "",
      question_image: q.question_image || "",
      option_a: q.option_a || "",
      option_a_image: q.option_a_image || "",
      option_b: q.option_b || "",
      option_b_image: q.option_b_image || "",
      option_c: q.option_c || "",
      option_c_image: q.option_c_image || "",
      option_d: q.option_d || "",
      option_d_image: q.option_d_image || "",
      correct_answer: q.correct_answer,
      explanation: q.explanation || "",
    });
    // Set image visibility based on existing data
    setShowQuestionImage(!!q.question_image);
    setShowOptionImages({
      A: !!q.option_a_image,
      B: !!q.option_b_image,
      C: !!q.option_c_image,
      D: !!q.option_d_image,
    });
    setShowQuestionModal(true);
  };

  const handleUpdateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;

    setCreatingQuestion(true);
    try {
      const editedId = editingQuestion;
      const data = await updateExamQuestion(editedId, {
        ...questionForm,
      });
      toast.success(t("questionUpdatedSuccess"));
      setQuestions(questions.map(q => q.id === editedId ? data.question : q));
      if (activeCategory) {
        void loadQuestionsPage(
          activeCategory,
          currentPage,
          pageSize,
          debouncedSearch,
          filterByImage,
          sortField,
          sortDirection
        );
      }
      // Auto-resolve any open student reports targeting this question
      if (questionReports.some((r) => r.question_id === editedId && r.status === "open")) {
        authFetch("/api/exam-question-reports", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question_id: editedId, status: "resolved" }),
        })
          .then((r) => r.json())
          .then((resData) => {
            if (Array.isArray(resData?.reports)) {
              setQuestionReports(resData.reports);
            }
          })
          .catch(() => {});
      }
      closeQuestionModal();
      // If came from questions page, go back
      if (returnTo === "questions") {
        router.push("/Admin/questions");
      }
    } catch (error: any) {
      toast.error(t("failedToUpdateQuestion") + ": " + error.message);
    } finally {
      setCreatingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!confirm(t("confirmDeleteQuestion"))) return;

    setDeletingQuestion(questionId);
    try {
      await deleteExamQuestion(questionId);
      toast.success(t("questionDeletedSuccess"));
      // Update category question count
      if (activeCategory) {
        setCategoryQuestionCounts(prev => ({
          ...prev,
          [activeCategory]: Math.max(0, (prev[activeCategory] || 0) - 1)
        }));
        const nextPage = questions.length <= 1 && currentPage > 1 ? currentPage - 1 : currentPage;
        if (nextPage !== currentPage) {
          setCurrentPage(nextPage);
        } else {
          void loadQuestionsPage(
            activeCategory,
            nextPage,
            pageSize,
            debouncedSearch,
            filterByImage,
            sortField,
            sortDirection
          );
        }
      }
    } catch (error: any) {
      toast.error(t("failedToDeleteQuestion") + ": " + error.message);
    } finally {
      setDeletingQuestion(null);
    }
  };

  const handleCancelEdit = () => {
    closeQuestionModal();
    // If came from questions page, go back
    if (returnTo === "questions") {
      router.push("/Admin/questions");
    }
  };

  const loadQuestionForEdit = async (questionId: string) => {
    try {
      const res = await authFetch(
        `/api/admin/exam-questions?question_id=${encodeURIComponent(questionId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      const q = data?.question as ExamQuestion | undefined;
      if (res.ok && q) {
        setEditingQuestion(q.id);
        setActiveCategory(q.category_id);
        setCurrentPage(1);
        setQuestionForm({
          question: q.question || "",
          question_image: q.question_image || "",
          option_a: q.option_a || "",
          option_a_image: q.option_a_image || "",
          option_b: q.option_b || "",
          option_b_image: q.option_b_image || "",
          option_c: q.option_c || "",
          option_c_image: q.option_c_image || "",
          option_d: q.option_d || "",
          option_d_image: q.option_d_image || "",
          correct_answer: q.correct_answer,
          explanation: q.explanation || "",
        });
        // Set image visibility based on existing data
        setShowQuestionImage(!!q.question_image);
        setShowOptionImages({
          A: !!q.option_a_image,
          B: !!q.option_b_image,
          C: !!q.option_c_image,
          D: !!q.option_d_image,
        });
        // Open modal after a short delay
        setTimeout(() => {
          setShowQuestionModal(true);
        }, 100);
      } else {
        toast.error(data?.error || t("failedToLoadQuestionForEdit"));
      }
    } catch (error: any) {
      toast.error(t("failedToLoadQuestionForEdit") + ": " + error.message);
    }
  };

  const loadExamResults = async () => {
    setLoadingResults(true);
    try {
      const data = await getExamAttempts();
      if (data.attempts) {
        setExamAttempts(data.attempts);
      }
    } catch (error: any) {
      toast.error(t("failedToLoadExamResults") + ": " + error.message);
    } finally {
      setLoadingResults(false);
    }
  };

  const openResultsModal = () => {
    loadExamResults();
    setShowResultsModal(true);
  };

  const viewAttemptDetails = (attempt: any) => {
    setSelectedAttempt(attempt);
  };

  const togglePublishCategory = async (category: ExamCategory, e: React.MouseEvent) => {
    e.stopPropagation();

    const newStatus = !category.is_published;

    try {
      await toggleCategoryPublishStatus(category.id, newStatus);
      toast.success(newStatus ? t("categoryPublished").replace("{name}", category.name) : t("categoryUnpublished").replace("{name}", category.name));
      // Update local state & cache
      setCategories((prev) => {
        const next = prev.map((c) =>
          c.id === category.id ? { ...c, is_published: newStatus } : c
        );
        cachedExamCategories = next;
        return next;
      });
    } catch (error: any) {
      toast.error(t("failedToUpdatePublishStatus") + ": " + error.message);
    }
  };

  const cardHoverClass = "hover:shadow-[0_0_var(--glow-intensity)_hsl(var(--primary)/0.3)] hover:-translate-y-1 hover:border-[var(--hover-border-color)] transition-all duration-300";

  if (loading) {
    return null;
  }

  if (!hasPermission) {
    return (
      <>
        <div className="flex items-center justify-center min-h-screen">
          <Card>
            <CardContent className="flex items-start gap-4 p-6">
              <AlertTriangle className="h-6 w-6 text-destructive mt-0.5" />
              <div>
                <h3 className="font-semibold text-destructive">{t("accessDenied")}</h3>
                <p className="text-destructive/80 mt-1">
                  {t("examManagementNoPermission")}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="space-y-6 max-w-[1600px] mx-auto px-2 sm:px-4 pb-24 relative">
        <Watermark />
        {/* Executive Header */}
        <div className="admin-card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-[var(--admin-border)]">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/25 flex items-center justify-center shrink-0">
              <FileText className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--admin-text)] brand-protected">
                  {t("examManagement")}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/20">
                  Exams SPA
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[var(--admin-muted)] mt-0.5">
                {t("examManagementDescription")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/Admin/scenario-puzzles">
                <Route className="h-4 w-4 text-emerald-500" />
                <span>Scenario Puzzles</span>
              </Link>
            </Button>
            <Button
              type="button"
              variant={showReportsQueue ? "default" : "outline"}
              size="sm"
              onClick={() => setShowReportsQueue((prev) => !prev)}
            >
              <Flag className="h-4 w-4 text-rose-400" />
              <span>
                Reported Questions (
                {questionReports.filter((r) => r.status === "open").length})
              </span>
            </Button>
            {(isPrimaryAdmin || canManageSettings) && (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/Admin/settings?tab=exam">
                    <Settings className="h-4 w-4" />
                    {t("guestFreeExamsQuota") || "Guest Quota & Exam Settings"}
                  </Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={openSavingModal}
                >
                  <Database className="h-4 w-4" />
                  {t("examSavingControls") || "Exam Saving Controls"}
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant={showCategoryForm ? "outline" : "default"}
              onClick={() => setShowCategoryForm(!showCategoryForm)}
            >
              {showCategoryForm ? (
                <>
                  <X className="h-4 w-4" />
                  {t("cancel")}
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  {t("addCategory")}
                </>
              )}
            </Button>
          </div>
        </div>

      <div className="space-y-6">
        {/* Reported Questions Queue */}
        {showReportsQueue && (
          <div className="admin-card p-5 sm:p-6 border border-[var(--admin-border)] space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-rose-500/15 text-rose-400 border border-rose-500/25 flex items-center justify-center shrink-0">
                  <Flag className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[var(--admin-text)]">
                    Student Reported Questions
                  </h2>
                  <p className="text-xs text-[var(--admin-muted)]">
                    Review flagged questions from students and edit them directly.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadQuestionReports()}
                disabled={loadingReports}
              >
                {loadingReports ? <Loader2 className="h-4 w-4 animate-spin" /> : "Refresh"}
              </Button>
            </div>

            {loadingReports ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
              </div>
            ) : questionReports.length === 0 ? (
              <p className="text-xs text-[var(--admin-muted)] py-4 text-center">
                No reported questions yet.
              </p>
            ) : (
              <div className="space-y-3 max-h-[380px] overflow-y-auto">
                {questionReports.map((report) => (
                  <div
                    key={report.id}
                    className="p-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-input-bg)] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-bold ${
                            report.status === "open"
                              ? "text-rose-400"
                              : report.status === "resolved"
                              ? "text-emerald-400"
                              : "text-[var(--admin-muted)]"
                          }`}
                        >
                          {report.status.toUpperCase()}
                        </span>
                        <span className="text-[var(--admin-muted)]">·</span>
                        <span className="font-semibold text-[var(--admin-text)]">
                          {report.reporter_name}
                        </span>
                        <span className="text-[var(--admin-muted)]">·</span>
                        <span className="text-[var(--admin-muted)]">{report.exam_language}</span>
                        <span className="text-[var(--admin-muted)]">·</span>
                        <span className="text-[var(--admin-muted)]">
                          {new Date(report.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[var(--admin-text)] break-words">
                        {report.description}
                      </p>
                      {report.question_text && (
                        <p className="text-xs text-[var(--admin-muted)] line-clamp-2">
                          Question: {report.question_text}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void loadQuestionForEdit(report.question_id)}
                      >
                        <Edit className="h-3.5 w-3.5" />
                        <span>Edit Question</span>
                      </Button>
                      {report.status === "open" && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleUpdateReportStatus(report.id, "resolved")}
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Resolve</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleUpdateReportStatus(report.id, "dismissed")}
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Dismiss</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* Create Category Form */}
        {showCategoryForm && currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase() && (
          <div className="admin-card p-6 border border-[var(--admin-border)]">
            <div className="flex items-center gap-2.5 mb-4">
              <BookOpen className="h-5 w-5 text-indigo-400" />
              <div>
                <h3 className="text-base font-bold text-[var(--admin-text)]">{t("createNewCategory")}</h3>
                <p className="text-xs text-[var(--admin-muted)]">{t("addNewExamCategory")}</p>
              </div>
            </div>
            <form onSubmit={handleCreateCategory} className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="categoryName" className="text-xs font-bold uppercase tracking-wider text-[var(--admin-muted)]">
                  {t("categoryName")}
                </Label>
                <Input
                  id="categoryName"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder={t("categoryNamePlaceholder")}
                  required
                  className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
                />
              </div>
              <Button type="submit" disabled={creatingCategory}>
                {creatingCategory ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("creating")}
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    {t("createCategory")}
                  </>
                )}
              </Button>
            </form>
          </div>
        )}

        {/* Edit Category Modal */}
        <Dialog open={showEditCategoryModal} onOpenChange={setShowEditCategoryModal}>
          <DialogContent className="sm:max-w-[425px] max-w-[95vw] w-full">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Edit className="h-5 w-5 text-primary" />
                {t("editCategory")}
              </DialogTitle>
              <DialogDescription>
                {t("editCategoryDescription")}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleUpdateCategory} className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="editCategoryName">{t("categoryName")}</Label>
                <Input
                  id="editCategoryName"
                  value={editCategoryName}
                  onChange={(e) => setEditCategoryName(e.target.value)}
                  placeholder={t("categoryNamePlaceholder")}
                  required
                />
              </div>
              <div className="flex gap-2 pt-2">
                <Button type="submit" disabled={creatingCategory} className="flex-1">
                  {creatingCategory ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {t("updating")}
                    </>
                  ) : (
                    <>
                      <Edit className="h-4 w-4" />
                      {t("updateCategory")}
                    </>
                  )}
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowEditCategoryModal(false)}>
                  {t("cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* Rota Traffic Categories (Create & Arrange) */}
        <RotaCategoriesManager
          canManage={isPrimaryAdmin || canManageSettings}
          onSyncExamCategories={loadCategories}
        />

        {/* Categories List */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((category, categoryIndex) => {
            const isPrimaryAdmin = currentUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
            
            return (
              <div
                key={category.id}
                className={`admin-card p-5 cursor-pointer transition-all border ${
                  activeCategory === category.id
                    ? "border-indigo-500 ring-1 ring-indigo-500/50 bg-indigo-500/[0.04]"
                    : "border-[var(--admin-border)] hover:border-indigo-500/40"
                }`}
                onClick={() => selectCategory(category.id)}
              >
                <div className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <h3 className="text-base font-bold text-[var(--admin-text)] flex items-center gap-2">
                        <FileText className="h-4 w-4 text-indigo-400 flex-shrink-0" />
                        <span className="truncate">{category.name}</span>
                      </h3>
                      <div className="flex items-center gap-2 mt-1.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            category.is_published
                              ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                              : "bg-zinc-500/15 text-zinc-400 border-zinc-500/30"
                          }`}
                        >
                          {category.is_published ? (
                            <><Globe className="h-3 w-3 mr-1" /> {t("published")}</>
                          ) : (
                            <><Lock className="h-3 w-3 mr-1" /> {t("draft")}</>
                          )}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {/* Arrange Order */}
                      {(isPrimaryAdmin || canManageSettings) && categories.length > 1 && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={categoryIndex === 0 || savingCategoryOrder}
                            onClick={(e) => handleMoveExamCategory(categoryIndex, -1, e)}
                            className="h-8 w-8 text-[var(--admin-muted)]"
                            title="Move earlier"
                            aria-label="Move category earlier"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={categoryIndex === categories.length - 1 || savingCategoryOrder}
                            onClick={(e) => handleMoveExamCategory(categoryIndex, 1, e)}
                            className="h-8 w-8 text-[var(--admin-muted)]"
                            title="Move later"
                            aria-label="Move category later"
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      )}
                      {/* Publish Toggle */}
                      {(isPrimaryAdmin || canManageSettings) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={(e) => togglePublishCategory(category, e)}
                          className={`h-8 w-8 ${category.is_published ? "text-emerald-400 hover:text-emerald-300" : "text-[var(--admin-muted)]"}`}
                          title={category.is_published ? t("unpublishCategory") : t("publishCategory")}
                          aria-label={category.is_published ? t("unpublishCategory") : t("publishCategory")}
                        >
                          {category.is_published ? (
                            <Globe className="h-4 w-4" />
                          ) : (
                            <Lock className="h-4 w-4" />
                          )}
                        </Button>
                      )}
                      {isPrimaryAdmin && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={t("actions") || "Actions"}
                            >
                              <ChevronDown className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleEditCategory(category); }}>
                              <Edit className="h-4 w-4 mr-2" />
                              {t("edit")}
                            </DropdownMenuItem>
                            <DropdownMenuItem 
                              onClick={(e) => { e.stopPropagation(); handleDeleteCategory(category.id); }}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              {t("delete")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-[var(--admin-muted)] flex items-center justify-between mt-3 pt-3 border-t border-[var(--admin-border)]">
                    <span>{t("created")}: {new Date(category.created_at).toLocaleDateString()}</span>
                    <span className="flex items-center gap-1 font-bold text-[var(--admin-text)]">
                      <FileText className="h-3 w-3 text-indigo-400" />
                      {categoryQuestionCounts[category.id] || 0} {t("questions")}
                    </span>
                  </div>
                </div>
                {(canAddQuestionPermission || canManageSettings) && (
                  <div className="pt-2">
                    <div className={`grid gap-2 ${canAddQuestionPermission && canManageSettings ? "grid-cols-2" : "grid-cols-1"}`}>
                      {canAddQuestionPermission && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAddQuestionModal(category.id);
                          }}
                        >
                          <Plus className="h-4 w-4" />
                          {t("addQuestions")}
                        </Button>
                      )}
                      {canManageSettings && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSettingsForCategory(category);
                          }}
                        >
                          <Settings className="h-4 w-4" />
                          {t("settings")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Questions List for Selected Category */}
        {activeCategory && (
          <div className="admin-card p-6 border border-[var(--admin-border)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-[var(--admin-text)] flex items-center gap-2">
                  <BookOpen className="h-5 w-5 text-indigo-400" />
                  {t("questions")} - {categories.find(c => c.id === activeCategory)?.name}
                </h3>
                <p className="text-xs text-[var(--admin-muted)] mt-0.5 tabular-nums">
                  {totalQuestions} {totalQuestions !== 1 ? t("questionsFoundPlural") : t("questionFoundSingular")}
                  {totalQuestions > 0 && ` · ${t("page") || "Page"} ${currentPage} ${t("of") || "of"} ${totalPages}`}
                </p>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto">
                <span className="text-xs text-[var(--admin-muted)] whitespace-nowrap">
                  Per page
                </span>
                <Select
                  value={String(pageSize)}
                  onValueChange={(v) => {
                    setPageSize(Number(v));
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-[84px] h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="20">20</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-4">
              {/* Search, Filter, and Sort Controls */}
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <Input
                    placeholder={t("searchQuestionsPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <Select
                  value={filterByImage}
                  onValueChange={(v: "all" | "with" | "without") => {
                    setFilterByImage(v);
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[150px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("allQuestions")}</SelectItem>
                    <SelectItem value="with">{t("withImages")}</SelectItem>
                    <SelectItem value="without">{t("withoutImages")}</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={`${sortField}-${sortDirection}`}
                  onValueChange={(v: string) => {
                    const [field, direction] = v.split('-') as [SortField, SortDirection];
                    setSortField(field);
                    setSortDirection(direction);
                    setCurrentPage(1);
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[180px]">
                    <ArrowUpDown className="h-4 w-4 mr-2" />
                    <SelectValue placeholder={t("sortBy")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="created_at-desc">{t("newestFirst")}</SelectItem>
                    <SelectItem value="created_at-asc">{t("oldestFirst")}</SelectItem>
                    <SelectItem value="question-asc">{t("questionAZ")}</SelectItem>
                    <SelectItem value="question-desc">{t("questionZA")}</SelectItem>
                    <SelectItem value="correct_answer-asc">{t("answerAD")}</SelectItem>
                    <SelectItem value="correct_answer-desc">{t("answerDA")}</SelectItem>
                  </SelectContent>
                </Select>
                <Button type="button" onClick={() => openAddQuestionModal(activeCategory)}>
                  <Plus className="h-4 w-4" />
                  {t("addQuestion")}
                </Button>
              </div>

              {/* Questions Grid */}
              {loadingQuestions ? (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  <p className="text-xs">{t("loadingQuestions") || "Loading questions..."}</p>
                </div>
              ) : questionsError ? (
                <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-destructive">
                    {t("failedToLoadQuestions") || "Failed to load questions"}
                  </p>
                  <p className="text-xs text-muted-foreground break-words">
                    {questionsError}
                  </p>
                  {activeCategory && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void loadQuestionsPage(
                          activeCategory,
                          currentPage,
                          pageSize,
                          debouncedSearch,
                          filterByImage,
                          sortField,
                          sortDirection
                        )
                      }
                    >
                      {t("retry") || "Retry"}
                    </Button>
                  )}
                </div>
              ) : questions.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  {debouncedSearch || filterByImage !== "all" ? t("noQuestionsMatchFilters") : t("noQuestionsInCategory")}
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {questions.map((question) => (
                      <div
                        key={question.id}
                        className="p-4 border rounded-lg hover:border-primary/50 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-2">
                              <Badge variant="outline" className="text-xs">{t("correct")}: {question.correct_answer}</Badge>
                              {(question.question_image || question.option_a_image || question.option_b_image ||
                                question.option_c_image || question.option_d_image) && (
                                <Badge variant="secondary" className="flex items-center gap-1 text-xs">
                                  <ImageIcon className="h-3 w-3" />
                                  {t("hasImages")}
                                </Badge>
                              )}
                            </div>
                            {question.question && (
                              <p className="text-sm mb-2 break-words">{question.question}</p>
                            )}
                            <div className="text-xs text-muted-foreground grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>A: {question.option_a || t("imageOnly")}</div>
                              <div>B: {question.option_b || t("imageOnly")}</div>
                              <div>C: {question.option_c || t("imageOnly")}</div>
                              <div>D: {question.option_d || t("imageOnly")}</div>
                            </div>
                          </div>
                          <div className="flex gap-2 sm:self-start">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleEditQuestion(question)}
                              disabled={deletingQuestion === question.id}
                              title={t("edit")}
                              aria-label={t("edit")}
                            >
                              <Edit className="h-4 w-4" />
                              <span>{t("edit")}</span>
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={() => handleDeleteQuestion(question.id)}
                              disabled={deletingQuestion === question.id}
                              title={t("delete")}
                              aria-label={t("delete")}
                            >
                              {deletingQuestion === question.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <>
                                  <Trash2 className="h-4 w-4" />
                                  <span>{t("delete")}</span>
                                </>
                              )}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Server-side Pagination Bar */}
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-[var(--admin-border)]">
                    <p className="text-xs text-[var(--admin-muted)] tabular-nums">
                      {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, totalQuestions)} {t("of") || "of"} {totalQuestions}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage <= 1 || loadingQuestions}
                        onClick={() => setCurrentPage(1)}
                        aria-label="First page"
                        className="h-8 px-2"
                      >
                        <ChevronsLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage <= 1 || loadingQuestions}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        aria-label={t("previous") || "Previous"}
                        className="h-8 px-2.5"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span className="hidden sm:inline">{t("previous") || "Previous"}</span>
                      </Button>

                      <div className="hidden sm:flex items-center gap-1">
                        {paginationItems.map((item) =>
                          typeof item === "number" ? (
                            <Button
                              key={item}
                              type="button"
                              variant={item === currentPage ? "default" : "outline"}
                              size="sm"
                              disabled={loadingQuestions}
                              onClick={() => setCurrentPage(item)}
                              className="h-8 min-w-[32px] px-2 tabular-nums"
                            >
                              {item}
                            </Button>
                          ) : (
                            <span
                              key={item}
                              className="px-1.5 text-xs text-[var(--admin-muted)] select-none"
                            >
                              …
                            </span>
                          )
                        )}
                      </div>

                      <span className="sm:hidden px-2 text-xs font-medium text-[var(--admin-text)] tabular-nums">
                        {currentPage} / {totalPages}
                      </span>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage >= totalPages || loadingQuestions}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        aria-label={t("next") || "Next"}
                        className="h-8 px-2.5"
                      >
                        <span className="hidden sm:inline">{t("next") || "Next"}</span>
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={currentPage >= totalPages || loadingQuestions}
                        onClick={() => setCurrentPage(totalPages)}
                        aria-label="Last page"
                        className="h-8 px-2"
                      >
                        <ChevronsRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Exam Settings Modal */}
        <Dialog open={showSettingsModal} onOpenChange={setShowSettingsModal}>
          <DialogContent className="sm:max-w-lg max-w-[95vw] w-full max-h-[90vh] overflow-y-auto bg-white dark:bg-[#121218] border border-zinc-200 dark:border-zinc-800 shadow-xl rounded-2xl p-5 sm:p-6 text-foreground">
            <DialogHeader className="mb-2">
              <DialogTitle className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Settings className="h-5 w-5 text-indigo-500" />
                <span>{t("examSettings")}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500 dark:text-zinc-400">
                {settingsCategory ? `${t("category")}: ${settingsCategory.name}` : t("configureExamRules")}
              </DialogDescription>
            </DialogHeader>

            {loadingSettings ? (
              <div className="text-center py-8 text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
                <span>{t("loading") || "Loading..."}</span>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Card 1: Availability Schedule */}
                <div className="bg-zinc-50 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">{t("alwaysAvailable")}</div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">{t("alwaysAvailableDescription")}</div>
                    </div>
                    <Switch
                      checked={settingsForm.alwaysAvailable}
                      onCheckedChange={(v) => setSettingsForm((p) => ({ ...p, alwaysAvailable: v }))}
                    />
                  </div>

                  {!settingsForm.alwaysAvailable && (
                    <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                      <div className="grid gap-1.5">
                        <Label htmlFor="available_from" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                          {t("availableFrom")}
                        </Label>
                        <Input
                          id="available_from"
                          type="datetime-local"
                          value={settingsForm.available_from}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, available_from: e.target.value }))}
                          className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="available_to" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                          {t("availableTo")}
                        </Label>
                        <Input
                          id="available_to"
                          type="datetime-local"
                          value={settingsForm.available_to}
                          onChange={(e) => setSettingsForm((p) => ({ ...p, available_to: e.target.value }))}
                          className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Card 2: Question Count, Timing, Passing Score */}
                <div className="bg-zinc-50 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs">
                  <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-3">
                    {t("examParameters") || "Exam Parameters"}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="question_count" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        {t("questionsNumber")}
                      </Label>
                      <Input
                        id="question_count"
                        type="number"
                        min={1}
                        max={200}
                        value={settingsForm.question_count}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, question_count: Number(e.target.value) }))}
                        className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-700 font-mono text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="duration_minutes" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        {t("timeMinutes")}
                      </Label>
                      <Input
                        id="duration_minutes"
                        type="number"
                        min={1}
                        max={300}
                        value={settingsForm.duration_minutes}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, duration_minutes: Number(e.target.value) }))}
                        className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-700 font-mono text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="passing_percentage" className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                        {t("passingPercentage") || "Pass Score (%)"}
                      </Label>
                      <Input
                        id="passing_percentage"
                        type="number"
                        min={1}
                        max={100}
                        value={settingsForm.passing_percentage}
                        onChange={(e) => setSettingsForm((p) => ({ ...p, passing_percentage: Math.min(100, Math.max(1, Number(e.target.value) || 60)) }))}
                        className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-700 font-mono text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Card 3: Question Sorting Mode */}
                <div className="bg-zinc-50 dark:bg-zinc-900/90 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      {t("questionSorting")}
                    </Label>
                    <span className="text-[11px] font-mono font-bold text-indigo-500">
                      {settingsForm.sorting_mode}
                    </span>
                  </div>
                  <Select
                    value={settingsForm.sorting_mode}
                    onValueChange={(v) => setSettingsForm((p) => ({ ...p, sorting_mode: v as ExamQuestionSortingMode }))}
                  >
                    <SelectTrigger className="w-full bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs">
                      <SelectValue placeholder={t("selectMode")} />
                    </SelectTrigger>
                    <SelectContent className="z-[99999] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-xl text-zinc-900 dark:text-zinc-100">
                      <SelectItem value="RANDOM">{t("sortingMode.random")}</SelectItem>
                      <SelectItem value="TEXT_ONLY">{t("sortingMode.textOnly")}</SelectItem>
                      <SelectItem value="WITH_PICTURE">{t("sortingMode.withPicture")}</SelectItem>
                      <SelectItem value="MIXED_50">{t("sortingMode.mixed50")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-normal pt-0.5">
                    {settingsForm.sorting_mode === "TEXT_ONLY"
                      ? "• Generates exam using text-only questions (no sign images)."
                      : settingsForm.sorting_mode === "WITH_PICTURE"
                      ? "• Generates exam exclusively with road sign / visual picture questions."
                      : settingsForm.sorting_mode === "MIXED_50"
                      ? "• Balanced 50% road signs & 50% traffic rule text questions."
                      : "• Random selection across all questions in the bank."}
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowSettingsModal(false)}>
                    {t("cancel")}
                  </Button>
                  <Button type="button" onClick={saveExamSettings} disabled={savingSettings}>
                    {savingSettings ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t("saving")}
                      </>
                    ) : (
                      t("save")
                    )}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Exam Saving & History Persistence Configuration Modal */}
        <Dialog open={showSavingModal} onOpenChange={setShowSavingModal}>
          <DialogContent className="sm:max-w-lg max-w-[95vw] w-full">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Database className="h-5 w-5 text-primary" />
                {t("examSavingPersistence") || "Exam Saving Controls"}
              </DialogTitle>
              <DialogDescription>
                Configure whether completed individual exams and group exams are saved in the user&apos;s browser storage and Exam History (never written to the database).
              </DialogDescription>
            </DialogHeader>

            {loadingSavingConfig ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="space-y-5 pt-2">
                {/* Individual Exams Toggle */}
                <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-primary" />
                      <Label htmlFor="admin-save-indiv" className="font-semibold cursor-pointer">
                        {t("saveIndividualExams") || "Save Individual Exams"}
                      </Label>
                    </div>
                    <Switch
                      id="admin-save-indiv"
                      checked={saveIndividualExams}
                      onCheckedChange={async (checked) => {
                        const prev = saveIndividualExams;
                        setSaveIndividualExams(checked);
                        try {
                          await updateExamSavingConfig({ saveIndividualExams: checked });
                          toast.success("Individual exam saving setting updated");
                        } catch (e: any) {
                          setSaveIndividualExams(prev);
                          toast.error((t("failedToSaveSettings") || "Failed to save setting: ") + e.message);
                        }
                      }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {saveIndividualExams
                      ? "Active: Individual exam attempts, answers, and scores are saved to the user's browser storage."
                      : "Disabled: Individual exams run in practice mode and are NOT saved to browser history."}
                  </p>
                </div>

                {/* Group Exams Toggle */}
                <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-primary" />
                      <Label htmlFor="admin-save-group" className="font-semibold cursor-pointer">
                        {t("saveGroupExams") || "Save Group Exams & Results"}
                      </Label>
                    </div>
                    <Switch
                      id="admin-save-group"
                      checked={saveGroupExams}
                      onCheckedChange={async (checked) => {
                        const prev = saveGroupExams;
                        setSaveGroupExams(checked);
                        try {
                          await updateExamSavingConfig({ saveGroupExams: checked });
                          toast.success("Group exam saving setting updated");
                        } catch (e: any) {
                          setSaveGroupExams(prev);
                          toast.error((t("failedToSaveSettings") || "Failed to save setting: ") + e.message);
                        }
                      }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {saveGroupExams
                      ? "Active: Group exam attempts and review answers are saved in the user's browser storage."
                      : "Disabled: Group exam sessions are temporary and not saved to browser history."}
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowSavingModal(false)}>
                    {t("cancel") || "Cancel"}
                  </Button>
                  <Button type="button" onClick={handleSavePersistenceConfig} disabled={savingPersistence}>
                    {savingPersistence ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t("saving") || "Saving..."}
                      </>
                    ) : (
                      t("saveSettings") || "Save Settings"
                    )}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {categories.length === 0 && !loading && (
          <div className="text-center py-12">
            <BookOpen className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <p className="text-muted-foreground">
              {t("noCategoriesYet")}
            </p>
          </div>
        )}
      </div>

      {/* Add/Edit Question Modal */}
      <Dialog open={showQuestionModal} onOpenChange={setShowQuestionModal}>
        <DialogContent className="sm:max-w-4xl max-w-[98vw] w-full max-h-[95vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editingQuestion ? (
                <>
                  <Edit className="h-5 w-5 text-primary" />
                  {t("editQuestion")}
                </>
              ) : (
                <>
                  <Plus className="h-5 w-5 text-primary" />
                  {t("addNewQuestion")}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {t("category")}: {categories.find(c => c.id === activeCategory)?.name}
              {editingQuestion && ` (${t("editingMode")})`}
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={editingQuestion ? handleUpdateQuestion : handleCreateQuestion} className="space-y-6 mt-4">
            {/* Question */}
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="question">{t("questionText")}</Label>
                <Textarea
                  id="question"
                  value={questionForm.question}
                  onChange={(e) => setQuestionForm({ ...questionForm, question: e.target.value })}
                  placeholder={t("questionTextPlaceholder")}
                  rows={3}
                  required
                />
              </div>
              
              {/* Question Image Toggle */}
              <div className="flex items-center justify-between p-3 bg-secondary rounded-lg">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                  <Label className="text-sm font-normal cursor-pointer" htmlFor="question-image-toggle">
                    {t("addQuestionImage")}
                  </Label>
                </div>
                <Switch
                  id="question-image-toggle"
                  checked={showQuestionImage}
                  onCheckedChange={setShowQuestionImage}
                />
              </div>
              
              {showQuestionImage && (
                <div className="grid gap-2 animate-in fade-in slide-in-from-top-2">
                  <Label>{t("questionImageOptional")}</Label>
                  <ImageUpload
                    value={questionForm.question_image}
                    onChange={(url) => setQuestionForm({ ...questionForm, question_image: url || "" })}
                    folder="exam-questions"
                  />
                </div>
              )}
            </div>

            {/* Options - 2 per row */}
            <div className="space-y-4">
              <Label className="text-base font-semibold">{t("options")}</Label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* {t("optionA")} */}
                <div className="grid gap-3 p-4 bg-secondary rounded-lg border border-border">
                  <Label className="flex items-center gap-2 text-primary font-semibold">
                    <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-sm flex items-center justify-center">A</span>
                    {t("optionA")}
                  </Label>
                  <Input
                    value={questionForm.option_a}
                    onChange={(e) => setQuestionForm({ ...questionForm, option_a: e.target.value })}
                    placeholder={t("optionAPlaceholder")}
                    required
                  />
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground cursor-pointer" htmlFor="option-a-image-toggle">
                      {t("addImage")}
                    </Label>
                    <Switch
                      id="option-a-image-toggle"
                      checked={showOptionImages.A}
                      onCheckedChange={(checked) => setShowOptionImages({ ...showOptionImages, A: checked })}
                    />
                  </div>
                  {showOptionImages.A && (
                    <div className="animate-in fade-in slide-in-from-top-2">
                      <ImageUpload
                        value={questionForm.option_a_image}
                        onChange={(url) => setQuestionForm({ ...questionForm, option_a_image: url || "" })}
                        folder="exam-options"
                      />
                    </div>
                  )}
                </div>

                {/* {t("optionB")} */}
                <div className="grid gap-3 p-4 bg-secondary rounded-lg border border-border">
                  <Label className="flex items-center gap-2 text-primary font-semibold">
                    <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-sm flex items-center justify-center">B</span>
                    {t("optionB")}
                  </Label>
                  <Input
                    value={questionForm.option_b}
                    onChange={(e) => setQuestionForm({ ...questionForm, option_b: e.target.value })}
                    placeholder={t("optionBPlaceholder")}
                    required
                  />
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground cursor-pointer" htmlFor="option-b-image-toggle">
                      {t("addImage")}
                    </Label>
                    <Switch
                      id="option-b-image-toggle"
                      checked={showOptionImages.B}
                      onCheckedChange={(checked) => setShowOptionImages({ ...showOptionImages, B: checked })}
                    />
                  </div>
                  {showOptionImages.B && (
                    <div className="animate-in fade-in slide-in-from-top-2">
                      <ImageUpload
                        value={questionForm.option_b_image}
                        onChange={(url) => setQuestionForm({ ...questionForm, option_b_image: url || "" })}
                        folder="exam-options"
                      />
                    </div>
                  )}
                </div>

                {/* {t("optionC")} */}
                <div className="grid gap-3 p-4 bg-secondary rounded-lg border border-border">
                  <Label className="flex items-center gap-2 text-primary font-semibold">
                    <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-sm flex items-center justify-center">C</span>
                    {t("optionC")}
                  </Label>
                  <Input
                    value={questionForm.option_c}
                    onChange={(e) => setQuestionForm({ ...questionForm, option_c: e.target.value })}
                    placeholder={t("optionCPlaceholder")}
                    required
                  />
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground cursor-pointer" htmlFor="option-c-image-toggle">
                      {t("addImage")}
                    </Label>
                    <Switch
                      id="option-c-image-toggle"
                      checked={showOptionImages.C}
                      onCheckedChange={(checked) => setShowOptionImages({ ...showOptionImages, C: checked })}
                    />
                  </div>
                  {showOptionImages.C && (
                    <div className="animate-in fade-in slide-in-from-top-2">
                      <ImageUpload
                        value={questionForm.option_c_image}
                        onChange={(url) => setQuestionForm({ ...questionForm, option_c_image: url || "" })}
                        folder="exam-options"
                      />
                    </div>
                  )}
                </div>

                {/* {t("optionD")} */}
                <div className="grid gap-3 p-4 bg-secondary rounded-lg border border-border">
                  <Label className="flex items-center gap-2 text-primary font-semibold">
                    <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-sm flex items-center justify-center">D</span>
                    {t("optionD")}
                  </Label>
                  <Input
                    value={questionForm.option_d}
                    onChange={(e) => setQuestionForm({ ...questionForm, option_d: e.target.value })}
                    placeholder={t("optionDPlaceholder")}
                    required
                  />
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground cursor-pointer" htmlFor="option-d-image-toggle">
                      {t("addImage")}
                    </Label>
                    <Switch
                      id="option-d-image-toggle"
                      checked={showOptionImages.D}
                      onCheckedChange={(checked) => setShowOptionImages({ ...showOptionImages, D: checked })}
                    />
                  </div>
                  {showOptionImages.D && (
                    <div className="animate-in fade-in slide-in-from-top-2">
                      <ImageUpload
                        value={questionForm.option_d_image}
                        onChange={(url) => setQuestionForm({ ...questionForm, option_d_image: url || "" })}
                        folder="exam-options"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Correct Answer & Explanation Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="grid gap-2">
                <Label htmlFor="correct-answer">{t("correctAnswer")}</Label>
                <Select
                  value={questionForm.correct_answer}
                  onValueChange={(value: "A" | "B" | "C" | "D") =>
                    setQuestionForm({ ...questionForm, correct_answer: value })
                  }
                >
                  <SelectTrigger id="correct-answer">
                    <SelectValue placeholder={t("selectCorrectAnswer")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A">{t("optionA")}</SelectItem>
                    <SelectItem value="B">{t("optionB")}</SelectItem>
                    <SelectItem value="C">{t("optionC")}</SelectItem>
                    <SelectItem value="D">{t("optionD")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <div className="grid gap-2">
                <Label htmlFor="explanation">{t("explanationOptional")}</Label>
                <Textarea
                  id="explanation"
                  value={questionForm.explanation}
                  onChange={(e) => setQuestionForm({ ...questionForm, explanation: e.target.value })}
                  placeholder={t("explanationPlaceholder")}
                  rows={2}
                />
              </div>
            </div>

            <div className="flex gap-2 pt-4 border-t">
              <Button type="submit" disabled={creatingQuestion} className="flex-1">
                {creatingQuestion ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {editingQuestion ? t("updating") : t("adding")}
                  </>
                ) : (
                  <>
                    {editingQuestion ? (
                      <>
                        <Edit className="h-4 w-4" />
                        {t("updateQuestion")}
                      </>
                    ) : (
                      <>
                        <Plus className="h-4 w-4" />
                        {t("addQuestion")}
                      </>
                    )}
                  </>
                )}
              </Button>
              <Button type="button" variant="outline" onClick={handleCancelEdit}>
                {t("cancel")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Exam Results Modal */}
      <Dialog open={showResultsModal} onOpenChange={setShowResultsModal}>
        <DialogContent className="sm:max-w-6xl max-w-[98vw] w-full max-h-[95vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-primary" />
              {t("examResults")}
            </DialogTitle>
            <DialogDescription>
              {t("examResultsDescription")}
            </DialogDescription>
          </DialogHeader>

          {loadingResults ? (
            <div className="text-center py-8 text-muted-foreground">{t("loading") || "Loading..."}</div>
          ) : selectedAttempt ? (
            <div className="space-y-4">
              <Button type="button" variant="outline" onClick={() => setSelectedAttempt(null)}>
                {t("backToAllResults")}
              </Button>
              
              <Card className="navo-card-brand">
                <CardHeader>
                  <CardTitle>{selectedAttempt.category_name}</CardTitle>
                  <CardDescription>
                    {t("userId")}: {selectedAttempt.user_id} · {t("completed")}: {new Date(selectedAttempt.completed_at).toLocaleString()}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="text-center p-3 bg-secondary rounded-lg">
                      <div className="text-2xl font-bold text-primary">{selectedAttempt.score_percentage}%</div>
                      <div className="text-xs text-muted-foreground">{t("score")}</div>
                    </div>
                    <div className="text-center p-3 bg-secondary rounded-lg">
                      <div className="text-2xl font-bold text-green-600">{selectedAttempt.correct_answers}</div>
                      <div className="text-xs text-muted-foreground">{t("correct")}</div>
                    </div>
                    <div className="text-center p-3 bg-secondary rounded-lg">
                      <div className="text-2xl font-bold text-red-600">{selectedAttempt.total_questions - selectedAttempt.correct_answers}</div>
                      <div className="text-xs text-muted-foreground">{t("incorrect")}</div>
                    </div>
                    <div className="text-center p-3 bg-secondary rounded-lg">
                      <div className="text-2xl font-bold">{Math.floor(selectedAttempt.duration_seconds / 60)}:{String(selectedAttempt.duration_seconds % 60).padStart(2, "0")}</div>
                      <div className="text-xs text-muted-foreground">{t("time")}</div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-semibold">{t("answerBreakdown")}</h4>
                    {selectedAttempt.answers.map((answer: any, idx: number) => (
                      <div key={answer.question_id} className="p-3 border rounded-lg">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge variant={answer.is_correct ? "default" : "destructive"}>
                            {answer.is_correct ? t("correct") : t("incorrect")}
                          </Badge>
                          <span className="text-sm text-muted-foreground">{t("question")} {idx + 1}</span>
                        </div>
                        <div className="text-sm">
                          <span className="text-muted-foreground">{t("selected")}: </span>
                          <span className={answer.is_correct ? "text-green-600 font-medium" : "text-red-600 font-medium"}>
                            {answer.selected_answer || t("notAnswered")}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="space-y-4">
              {examAttempts.length === 0 ? (
                <div className="text-center py-12">
                  <Trophy className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">{t("noExamResultsYet")}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {examAttempts.map((attempt) => (
                    <Card key={attempt.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => viewAttemptDetails(attempt)}>
                      <CardContent className="pt-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold truncate">{attempt.category_name}</div>
                            <div className="text-sm text-muted-foreground">
                              {new Date(attempt.completed_at).toLocaleDateString()} · {t("user")}: {attempt.user_id.slice(0, 8)}...
                            </div>
                          </div>
                          <div className="flex items-center gap-3 sm:gap-4">
                            <div className="text-right">
                              <div className={`text-lg font-bold ${attempt.score_percentage >= 80 ? 'text-green-600' : attempt.score_percentage >= 60 ? 'text-yellow-600' : 'text-red-600'}`}>
                                {attempt.score_percentage}%
                              </div>
                              <div className="text-xs text-muted-foreground">
                                {attempt.correct_answers}/{attempt.total_questions} {t("correct")}
                              </div>
                            </div>
                            <ChevronDown className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      </div>
    </>
  );
}

export default function ExamManagementPage() {
  return (
    <Suspense fallback={null}>
      <ExamManagementPageContent />
    </Suspense>
  );
}
