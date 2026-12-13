"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Edit,
  Loader2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { authFetch } from "@/lib/e2e-crypto";
import type {
  AdminContactRecord,
  StudentPhoneContactRecord,
} from "@/app/api/admin/contacts/route";

type ActiveTab = "directory" | "students";

function csvEscape(value: string | null | undefined): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export function AdminContactsView() {
  const [contacts, setContacts] = useState<AdminContactRecord[]>([]);
  const [studentContacts, setStudentContacts] = useState<StudentPhoneContactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("directory");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add / Edit form modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<AdminContactRecord | null>(null);
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<AdminContactRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadContacts = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await authFetch("/api/admin/contacts", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load contacts");
      }
      setContacts(Array.isArray(json?.contacts) ? json.contacts : []);
      setStudentContacts(Array.isArray(json?.studentContacts) ? json.studentContacts : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load contacts");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadContacts(false);
  }, [loadContacts]);

  const openAddModal = () => {
    setEditingContact(null);
    setFullName("");
    setPhoneNumber("");
    setEmail("");
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (contact: AdminContactRecord) => {
    setEditingContact(contact);
    setFullName(contact.full_name);
    setPhoneNumber(contact.phone_number);
    setEmail(contact.email || "");
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phoneNumber.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setFormError("Full Names is required.");
      return;
    }
    const digits = trimmedPhone.replace(/\D/g, "");
    if (!trimmedPhone || digits.length < 7 || !/^[+\d\s().-]+$/.test(trimmedPhone)) {
      setFormError("Please enter a valid Phone number (at least 7 digits).");
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError("Please enter a valid Email address or leave it empty.");
      return;
    }

    setSaving(true);
    try {
      const method = editingContact ? "PATCH" : "POST";
      const payload = editingContact
        ? {
            id: editingContact.id,
            full_name: trimmedName,
            phone_number: trimmedPhone,
            email: trimmedEmail,
          }
        : {
            full_name: trimmedName,
            phone_number: trimmedPhone,
            email: trimmedEmail,
          };

      const res = await authFetch("/api/admin/contacts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to save contact");
      }

      if (Array.isArray(json?.contacts)) {
        setContacts(json.contacts);
      } else {
        await loadContacts(false);
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-contacts-updated"));
      }

      toast.success(editingContact ? "Contact updated" : "Contact added");
      setFormOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save contact";
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await authFetch(
        `/api/admin/contacts?id=${encodeURIComponent(deleteTarget.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error || "Failed to delete contact");
      }
      if (Array.isArray(json?.contacts)) {
        setContacts(json.contacts);
      } else {
        setContacts((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("navo-contacts-updated"));
      }
      toast.success("Contact deleted");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete contact");
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyPhone = async (id: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(id);
      toast.success("Phone number copied");
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      toast.error("Could not copy phone number");
    }
  };

  const filteredDirectory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone_number.toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q)
    );
  }, [contacts, searchQuery]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentContacts;
    return studentContacts.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone_number.toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q) ||
        (c.username || "").toLowerCase().includes(q)
    );
  }, [studentContacts, searchQuery]);

  const handleExportCsv = () => {
    const isDirectory = activeTab === "directory";
    const headers = isDirectory
      ? ["Full Names", "Phone Number", "Email", "Updated At"]
      : ["Full Names", "Username", "Phone Number", "Email", "Role"];
    const rows = isDirectory
      ? filteredDirectory.map((c) => [
          csvEscape(c.full_name),
          csvEscape(c.phone_number),
          csvEscape(c.email || ""),
          csvEscape(c.updated_at),
        ])
      : filteredStudents.map((s) => [
          csvEscape(s.full_name),
          csvEscape(s.username || ""),
          csvEscape(s.phone_number),
          csvEscape(s.email || ""),
          csvEscape(s.role),
        ]);

    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `navo_${isDirectory ? "contacts_directory" : "student_phones"}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Contacts exported to CSV");
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="admin-card p-4 sm:p-5 border border-[var(--admin-border)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
            <Phone className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[var(--admin-text)]">
              Contact
            </h1>
            <p className="text-xs text-[var(--admin-muted)] mt-0.5 leading-relaxed">
              Manage platform contacts, instructor phone directory, and view student-submitted phone numbers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadContacts(true)}
            disabled={refreshing}
            className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          >
            <RefreshCw className={`h-4 w-4 mr-1.5 sm:mr-2 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={
              activeTab === "directory"
                ? filteredDirectory.length === 0
                : filteredStudents.length === 0
            }
            className="rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          >
            <Download className="h-4 w-4 mr-1.5 sm:mr-2" />
            Export CSV
          </Button>
          <Button
            size="sm"
            onClick={openAddModal}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            Add Contact
          </Button>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="admin-card p-3.5 sm:p-4 border border-[var(--admin-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)] self-start max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab("directory")}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "directory"
                ? "bg-[var(--admin-accent)] text-white shadow-xs"
                : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
            }`}
          >
            <Phone className="h-3.5 w-3.5 shrink-0" />
            <span>Admin Contacts</span>
            <span className="tabular-nums opacity-80">({contacts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("students")}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "students"
                ? "bg-[var(--admin-accent)] text-white shadow-xs"
                : "text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            <span>Student Numbers</span>
            <span className="tabular-nums opacity-80">({studentContacts.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--admin-muted)]" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, phone, or email..."
            className="pl-9 rounded-xl bg-[var(--admin-input-bg)] border-[var(--admin-border)] text-[var(--admin-text)]"
          />
        </div>
      </div>

      {/* Contacts Table */}
      <div className="admin-card border border-[var(--admin-border)] overflow-hidden">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-[var(--admin-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            <p className="text-xs font-medium">Loading contacts...</p>
          </div>
        ) : activeTab === "directory" ? (
          filteredDirectory.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-[var(--admin-input-bg)] border border-[var(--admin-border)] flex items-center justify-center mx-auto text-[var(--admin-muted)]">
                <Phone className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[var(--admin-text)]">
                  {contacts.length === 0 ? "No contacts added yet" : "No matching contacts"}
                </p>
                <p className="text-xs text-[var(--admin-muted)]">
                  {contacts.length === 0
                    ? "Add instructors, teachers, or key support contacts with their Full Names and Phone number."
                    : "Try adjusting your search filter."}
                </p>
              </div>
              {contacts.length === 0 && (
                <Button size="sm" onClick={openAddModal} className="rounded-xl">
                  <Plus className="h-4 w-4 mr-1.5" />
                  Add First Contact
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden divide-y divide-[var(--admin-border)]">
                {filteredDirectory.map((c) => (
                  <div key={c.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--admin-text)] truncate">
                          {c.full_name}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5 font-mono text-xs text-emerald-500 tabular-nums">
                          <a href={`tel:${c.phone_number}`} className="hover:underline truncate">
                            {c.phone_number}
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(c.id, c.phone_number)}
                            className="p-1 rounded-md text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
                            title="Copy phone number"
                          >
                            {copiedId === c.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(c)}
                          className="h-7 px-2 text-[11px] rounded-lg bg-[var(--admin-input-bg)] border-[var(--admin-border)]"
                        >
                          <Edit className="h-3 w-3 mr-1" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteTarget(c)}
                          className="h-7 px-2 text-[11px] rounded-lg border-rose-500/30 text-rose-500 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                    {c.email && (
                      <a
                        href={`mailto:${c.email}`}
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--admin-muted)] hover:text-indigo-400 truncate max-w-full"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{c.email}</span>
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--admin-border)] bg-[var(--admin-input-bg)]/60 text-[11px] font-bold uppercase tracking-wider text-[var(--admin-muted)]">
                      <th className="py-3 px-4">Full Names</th>
                      <th className="py-3 px-4">Phone Number</th>
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Updated</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--admin-border)] text-xs">
                    {filteredDirectory.map((c) => (
                      <tr
                        key={c.id}
                        className="hover:bg-[var(--admin-hover-bg)]/50 transition-colors"
                      >
                        <td className="py-3 px-4 font-semibold text-[var(--admin-text)]">
                          {c.full_name}
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-2 font-mono tabular-nums text-[var(--admin-text)]">
                            <a
                              href={`tel:${c.phone_number}`}
                              className="hover:text-indigo-400 transition-colors"
                            >
                              {c.phone_number}
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(c.id, c.phone_number)}
                              className="p-1 rounded-md text-[var(--admin-muted)] hover:text-[var(--admin-text)] hover:bg-[var(--admin-input-bg)]"
                              title="Copy phone number"
                            >
                              {copiedId === c.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[var(--admin-muted)]">
                          {c.email ? (
                            <a
                              href={`mailto:${c.email}`}
                              className="inline-flex items-center gap-1.5 hover:text-indigo-400 transition-colors"
                            >
                              <Mail className="h-3.5 w-3.5" />
                              {c.email}
                            </a>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[var(--admin-muted)] tabular-nums whitespace-nowrap">
                          {c.updated_at ? new Date(c.updated_at).toLocaleDateString() : "—"}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditModal(c)}
                              className="h-7 px-2.5 text-[11px] rounded-lg bg-[var(--admin-input-bg)] border-[var(--admin-border)]"
                            >
                              <Edit className="h-3 w-3 mr-1" />
                              Edit
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setDeleteTarget(c)}
                              className="h-7 px-2 text-[11px] rounded-lg border-rose-500/30 text-rose-500 hover:bg-rose-500/10"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : filteredStudents.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[var(--admin-text)]">
              {studentContacts.length === 0
                ? "No student phone numbers saved yet"
                : "No matching student contacts"}
            </p>
            <p className="text-xs text-[var(--admin-muted)]">
              Students who add their phone number from their dashboard or settings will automatically appear here.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Student Cards (< md) */}
            <div className="md:hidden divide-y divide-[var(--admin-border)]">
              {filteredStudents.map((s) => (
                <div key={s.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--admin-text)] truncate">
                        {s.full_name}
                      </p>
                      {s.username && (
                        <p className="text-[11px] text-[var(--admin-muted)] truncate">@{s.username}</p>
                      )}
                    </div>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--admin-input-bg)] border border-[var(--admin-border)] text-[var(--admin-text)] shrink-0">
                      {s.role}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-xs text-emerald-500 tabular-nums">
                    <a href={`tel:${s.phone_number}`} className="hover:underline truncate">
                      {s.phone_number}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyPhone(s.id, s.phone_number)}
                      className="p-1 rounded-md text-[var(--admin-muted)] hover:text-[var(--admin-text)]"
                      title="Copy phone number"
                    >
                      {copiedId === s.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  {s.email && (
                    <a
                      href={`mailto:${s.email}`}
                      className="inline-flex items-center gap-1.5 text-xs text-[var(--admin-muted)] hover:text-indigo-400 truncate max-w-full"
                    >
                      <Mail className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{s.email}</span>
                    </a>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Student Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--admin-border)] bg-[var(--admin-input-bg)]/60 text-[11px] font-bold uppercase tracking-wider text-[var(--admin-muted)]">
                    <th className="py-3 px-4">Full Names</th>
                    <th className="py-3 px-4">Phone Number</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--admin-border)] text-xs">
                  {filteredStudents.map((s) => (
                    <tr
                      key={s.id}
                      className="hover:bg-[var(--admin-hover-bg)]/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--admin-text)]">{s.full_name}</div>
                        {s.username && (
                          <div className="text-[11px] text-[var(--admin-muted)]">@{s.username}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="inline-flex items-center gap-2 font-mono tabular-nums text-[var(--admin-text)]">
                          <a
                            href={`tel:${s.phone_number}`}
                            className="hover:text-indigo-400 transition-colors"
                          >
                            {s.phone_number}
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyPhone(s.id, s.phone_number)}
                            className="p-1 rounded-md text-[var(--admin-muted)] hover:text-[var(--admin-text)] hover:bg-[var(--admin-input-bg)]"
                            title="Copy phone number"
                          >
                            {copiedId === s.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[var(--admin-muted)]">
                        {s.email ? (
                          <a
                            href={`mailto:${s.email}`}
                            className="inline-flex items-center gap-1.5 hover:text-indigo-400 transition-colors"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            {s.email}
                          </a>
                        ) : (
                          <span>—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--admin-input-bg)] border border-[var(--admin-border)] text-[var(--admin-text)]">
                          {s.role}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[var(--admin-muted)] tabular-nums whitespace-nowrap">
                        {s.updated_at ? new Date(s.updated_at).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Contact Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-emerald-500" />
              {editingContact ? "Edit Contact" : "Add New Contact"}
            </DialogTitle>
            <DialogDescription>
              Full Names and Phone number are required. Email is optional.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 pt-1">
            {formError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-medium text-rose-500">
                {formError}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="contact-full-names" className="text-xs font-semibold">
                Full Names <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="contact-full-names"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Jean Claude Habimana"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-phone" className="text-xs font-semibold">
                Phone Number <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="contact-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="e.g. +250 788 123 456"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-email" className="text-xs font-semibold">
                Email <span className="text-muted-foreground font-normal">(Optional)</span>
              </Label>
              <Input
                id="contact-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. instructor@example.com"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : editingContact ? (
                  "Save Changes"
                ) : (
                  "Save Contact"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contact</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-semibold text-foreground">{deleteTarget?.full_name}</span> (
              {deleteTarget?.phone_number}) from the Contacts directory?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-rose-600 hover:bg-rose-500 text-white"
            >
              {deleting ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
