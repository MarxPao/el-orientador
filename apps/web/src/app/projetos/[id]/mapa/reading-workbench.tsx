"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import {
  api,
  attachDocumentPdf,
  BookMap,
  BookMapPart,
  DocumentGuide,
  EnrichedClaim,
  Evidence,
  getDocumentBookMap,
  runTabularReview,
  Section,
  TabularReviewResult,
  TextAnalysisWorkspace,
  TextCompareResult,
  uploadDocumentPdf,
} from "@/lib/api";
import { AlertBanner, Button, CheckIcon, LockIcon } from "@/components/ui";

type ReadingWorkbenchProps = {
  projectId: string;
  textAnalysis: TextAnalysisWorkspace | null;
  sections: Section[];
  onWorkspaceUpdated: (updated: TextAnalysisWorkspace, reloadMap?: boolean) => void;
  onPreviewPdf: (ev: Evidence) => void;
};

type DocFilter = "all" | "with_pdf" | "with_passages";
type RoleFilter = "all" | "definicao_conceitual" | "evidencia_empirica" | "metodo_recorte" | "limite_contraponto";

const ROLE_LABELS_SHORT: { code: RoleFilter; label: string }[] = [
  { code: "all", label: "Todos" },
  { code: "definicao_conceitual", label: "Definição" },
  { code: "evidencia_empirica", label: "Evidência" },
  { code: "metodo_recorte", label: "Método" },
  { code: "limite_contraponto", label: "Ressalva" },
];

const RELATION_OPTIONS: {
  key: "complementaridade" | "corroboracao" | "contraponto" | "lacuna";
  label: string;
}[] = [
  { key: "complementaridade", label: "Complementaridade" },
  { key: "corroboracao", label: "Corroboração" },
  { key: "contraponto", label: "Contraponto" },
  { key: "lacuna", label: "Lacuna" },
];

const DEFAULT_MATRIX_QUESTIONS = [
  "Qual é o problema de pesquisa ou objetivo central?",
  "Qual metodologia ou abordagem foi utilizada?",
  "Qual é a amostra, corpus ou objeto analisado?",
  "Quais são os principais resultados ou argumentos?",
  "Quais limitações ou lacunas o texto reconhece?",
];

const TAB_TRANSITION =
  "transition-[border-color,background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]";

function roleBadgeClass(roleCode: string): string {
  if (roleCode === "evidencia_empirica") return "bg-done text-paper";
  if (roleCode === "limite_contraponto") return "bg-orange text-ink";
  if (roleCode === "metodo_recorte") return "bg-surface-muted text-ink border border-[var(--border)]";
  return "bg-purple text-paper";
}

function certaintyLabel(certainty?: string | null): string | null {
  if (certainty === "demonstra") return "Demonstra";
  if (certainty === "sugere") return "Sugere";
  if (certainty === "especula") return "Especula";
  return null;
}

function sameText(a?: string | null, b?: string | null): boolean {
  const na = (a ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const nb = (b ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return !na || na === nb;
}

function makeEvidencePayload(p: EnrichedClaim): Evidence {
  return {
    side: "source",
    concept: p.concepts[0]?.label ?? "Conceito",
    statement: p.statement,
    document_id: p.document_id,
    document_title: p.document_title,
    page: p.page_no,
    quote: p.quote,
    context_before: "",
    context_after: "",
    has_pdf: true,
  };
}

export function ReadingWorkbench({
  projectId,
  textAnalysis,
  sections,
  onWorkspaceUpdated,
  onPreviewPdf,
}: ReadingWorkbenchProps) {
  const guides = useMemo(() => textAnalysis?.document_guides ?? [], [textAnalysis]);
  const enrichedClaims = useMemo(() => textAnalysis?.enriched_claims ?? [], [textAnalysis]);

  const [activeTab, setActiveTab] = useState<"dissect" | "compare" | "matrix">("dissect");
  const [selectedDocId, setSelectedDocId] = useState<string>("");
  const [docFilter, setDocFilter] = useState<DocFilter>("all");
  const [docSearch, setDocSearch] = useState<string>("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");

  const [showUploadStrip, setShowUploadStrip] = useState<boolean>(false);
  const [uploadTitle, setUploadTitle] = useState<string>("");
  const [uploadFileName, setUploadFileName] = useState<string>("");
  const [uploadingNewPdf, setUploadingNewPdf] = useState<boolean>(false);

  const [dissectingId, setDissectingId] = useState<string | null>(null);
  const [attachingDocId, setAttachingDocId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [notebookOpen, setNotebookOpen] = useState<boolean>(true);
  const [studyNotes, setStudyNotes] = useState<Record<string, string>>({});

  // Confronto A x B state
  const [claimAId, setClaimAId] = useState<string>("");
  const [claimBId, setClaimBId] = useState<string>("");
  const [relationType, setRelationType] = useState<
    "complementaridade" | "corroboracao" | "contraponto" | "lacuna"
  >("complementaridade");
  const [studentAnalysis, setStudentAnalysis] = useState<string>("");
  const [comparingBusy, setComparingBusy] = useState<boolean>(false);
  const [compareResult, setCompareResult] = useState<TextCompareResult | null>(null);
  const [targetSectionId, setTargetSectionId] = useState<string>("");
  const [insertingBusy, setInsertingBusy] = useState<boolean>(false);
  const [insertedSectionId, setInsertedSectionId] = useState<string | null>(null);

  // Mapa de capítulos do livro + Revisão Tabular verificada
  const [bookMaps, setBookMaps] = useState<Record<string, BookMap>>({});
  const [chapterFilter, setChapterFilter] = useState<BookMapPart | null>(null);
  const [reviewQuestions, setReviewQuestions] = useState<string[]>(DEFAULT_MATRIX_QUESTIONS);
  const [newQuestionInput, setNewQuestionInput] = useState<string>("");
  const [matrixResult, setMatrixResult] = useState<TabularReviewResult | null>(null);
  const [matrixBusy, setMatrixBusy] = useState<boolean>(false);

  // Sync default selectedDocId when guides load
  useEffect(() => {
    if (guides.length === 0) return;
    if (!selectedDocId || !guides.some((g) => g.document_id === selectedDocId)) {
      const preferred =
        guides.find((g) => g.claims_count > 0) ??
        guides.find((g) => g.has_pdf) ??
        guides[0];
      setSelectedDocId(preferred.document_id);
    }
  }, [guides, selectedDocId]);

  // Sync default claim A / B when enrichedClaims load
  useEffect(() => {
    if (enrichedClaims.length === 0) return;
    if (!claimAId || !enrichedClaims.some((c) => c.id === claimAId)) {
      setClaimAId(enrichedClaims[0].id);
    }
    if (!claimBId || !enrichedClaims.some((c) => c.id === claimBId)) {
      setClaimBId((enrichedClaims[1] ?? enrichedClaims[0]).id);
    }
  }, [enrichedClaims, claimAId, claimBId]);

  // Sync default section for insertion
  useEffect(() => {
    if (sections.length > 0 && (!targetSectionId || !sections.some((s) => s.id === targetSectionId))) {
      setTargetSectionId(sections[0].id);
    }
  }, [sections, targetSectionId]);

  const activeDoc = useMemo<DocumentGuide | null>(() => {
    if (guides.length === 0) return null;
    return guides.find((g) => g.document_id === selectedDocId) ?? guides[0];
  }, [guides, selectedDocId]);

  // Load BookMap lazily for active PDF document
  useEffect(() => {
    if (!activeDoc) return;
    if (!(activeDoc.has_pdf ?? activeDoc.claims_count > 0) || bookMaps[activeDoc.document_id]) return;
    let cancelled = false;
    getDocumentBookMap(projectId, activeDoc.document_id)
      .then((bm) => {
        if (!cancelled) {
          setBookMaps((prev) => ({ ...prev, [activeDoc.document_id]: bm }));
        }
      })
      .catch(() => {
        // Ignore book map load failure cleanly
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, activeDoc, bookMaps]);

  // Reset role & chapter filter & load persisted notebook notes whenever activeDoc changes
  useEffect(() => {
    setRoleFilter("all");
    setChapterFilter(null);
    if (!activeDoc) return;
    setNotebookOpen(activeDoc.passages.length > 0);
    try {
      const raw = window.localStorage.getItem(
        `orientador:study_notes:${projectId}:${activeDoc.document_id}`
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setStudyNotes(parsed as Record<string, string>);
          return;
        }
      }
    } catch {
      // Ignore storage read failure
    }
    setStudyNotes({});
  }, [projectId, activeDoc]);

  function updateStudyNote(idx: number, value: string) {
    if (!activeDoc) return;
    const key = String(idx);
    const next = { ...studyNotes, [key]: value };
    setStudyNotes(next);
    try {
      window.localStorage.setItem(
        `orientador:study_notes:${projectId}:${activeDoc.document_id}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota failure
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      setLocalError("Não foi possível copiar para a área de transferência.");
    }
  }

  async function handleNewPdfUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fileInput = form.elements.namedItem("workbench_pdf_file") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!file) {
      setLocalError("Escolha um arquivo PDF antes de enviar.");
      return;
    }
    setUploadingNewPdf(true);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const uploaded = await uploadDocumentPdf(projectId, file, uploadTitle);
      setSelectedDocId(uploaded.id);
      const updated = await api<TextAnalysisWorkspace>(
        `/projects/${projectId}/documents/${uploaded.id}/dissect`,
        { method: "POST" }
      );
      onWorkspaceUpdated(updated, true);
      setSelectedDocId(uploaded.id);
      setActiveTab("dissect");
      setShowUploadStrip(false);
      setUploadTitle("");
      setUploadFileName("");
      form.reset();
      setLocalNotice(`PDF “${uploaded.title}” dissecado com trechos literais verificados.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Erro ao enviar e dissecar o PDF.");
    } finally {
      setUploadingNewPdf(false);
    }
  }

  async function handleDissectDoc(docId: string, force = false) {
    setDissectingId(docId);
    setLocalError(null);
    setLocalNotice(null);
    try {
      const qs = force ? "?force=true" : "";
      const updated = await api<TextAnalysisWorkspace>(
        `/projects/${projectId}/documents/${docId}/dissect${qs}`,
        { method: "POST" }
      );
      onWorkspaceUpdated(updated, true);
      const updatedGuide = updated.document_guides.find((g) => g.document_id === docId);
      setLocalNotice(
        updatedGuide && updatedGuide.claims_count > 0
          ? `${updatedGuide.claims_count} trecho(s) verificado(s) e elaborados para “${updatedGuide.title}”.`
          : "Documento atualizado."
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Não foi possível extrair os trechos deste PDF.");
    } finally {
      setDissectingId(null);
    }
  }

  async function handleAttachPdfToDoc(docId: string, file: File | undefined) {
    if (!file) return;
    setAttachingDocId(docId);
    setLocalError(null);
    setLocalNotice(null);
    try {
      await attachDocumentPdf(projectId, docId, file);
      const updated = await api<TextAnalysisWorkspace>(
        `/projects/${projectId}/documents/${docId}/dissect`,
        { method: "POST" }
      );
      onWorkspaceUpdated(updated, true);
      const updatedGuide = updated.document_guides.find((g) => g.document_id === docId);
      setLocalNotice(
        updatedGuide && updatedGuide.claims_count > 0
          ? `PDF anexado e dissecado: ${updatedGuide.claims_count} trecho(s) extraído(s).`
          : "PDF anexado à referência."
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Não foi possível anexar e ler este PDF.");
    } finally {
      setAttachingDocId(null);
    }
  }

  async function runCompare(insertIntoSection: boolean) {
    if (!claimAId || !claimBId) {
      setLocalError("Selecione dois trechos verificados para comparar.");
      return;
    }
    if (insertIntoSection && !targetSectionId) {
      setLocalError("Selecione uma seção do manuscrito para inserir a síntese.");
      return;
    }
    if (insertIntoSection) {
      setInsertingBusy(true);
    } else {
      setComparingBusy(true);
    }
    setLocalError(null);
    setLocalNotice(null);
    setInsertedSectionId(null);
    try {
      const res = await api<TextCompareResult>(`/projects/${projectId}/text-analysis/compare`, {
        method: "POST",
        body: {
          claim_a_id: claimAId,
          claim_b_id: claimBId,
          relation_type: relationType,
          student_analysis: studentAnalysis.trim() || undefined,
          section_id: insertIntoSection ? targetSectionId : sections[0]?.id,
          intensity: 60,
          insert_into_section: insertIntoSection,
        },
      });
      setCompareResult(res);
      if (insertIntoSection && targetSectionId) {
        setInsertedSectionId(targetSectionId);
        const secName = sections.find((s) => s.id === targetSectionId)?.title ?? "seção selecionada";
        setLocalNotice(`Esqueleto dialético inserido no final de “${secName}”.`);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Não foi possível gerar o confronto.");
    } finally {
      setComparingBusy(false);
      setInsertingBusy(false);
    }
  }

  const pdfCount = useMemo(
    () => guides.filter((g) => g.has_pdf ?? g.claims_count > 0).length,
    [guides]
  );

  const filteredGuides = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return guides.filter((g) => {
      const hasPdf = g.has_pdf ?? g.claims_count > 0;
      if (docFilter === "with_pdf" && !hasPdf) return false;
      if (docFilter === "with_passages" && g.claims_count === 0) return false;
      if (q) {
        const hay = `${g.title} ${g.authors.join(" ")} ${g.year ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [guides, docFilter, docSearch]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of activeDoc?.passages ?? []) {
      counts[p.role_code] = (counts[p.role_code] ?? 0) + 1;
    }
    return counts;
  }, [activeDoc]);

  const activeBookMap = activeDoc ? bookMaps[activeDoc.document_id] ?? null : null;

  const visiblePassages = useMemo(() => {
    if (!activeDoc) return [];
    return activeDoc.passages.filter((p) => {
      if (roleFilter !== "all" && p.role_code !== roleFilter) return false;
      if (chapterFilter && (p.page_no < chapterFilter.start_page || p.page_no > chapterFilter.end_page)) {
        return false;
      }
      return true;
    });
  }, [activeDoc, roleFilter, chapterFilter]);

  async function handleRunMatrix() {
    setMatrixBusy(true);
    setLocalError(null);
    try {
      const res = await runTabularReview(projectId, { questions: reviewQuestions });
      setMatrixResult(res);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Erro ao gerar matriz de revisão tabular.");
    } finally {
      setMatrixBusy(false);
    }
  }

  function handleExportMatrixCsv() {
    if (!matrixResult?.csv) return;
    const blob = new Blob([matrixResult.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "matriz_revisao_verificada.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function handleAddQuestion(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newQuestionInput.trim();
    if (!cleaned || reviewQuestions.length >= 8) return;
    if (!reviewQuestions.includes(cleaned)) {
      setReviewQuestions((prev) => [...prev, cleaned]);
    }
    setNewQuestionInput("");
  }

  const claimA = useMemo(
    () => enrichedClaims.find((c) => c.id === claimAId) ?? null,
    [enrichedClaims, claimAId]
  );
  const claimB = useMemo(
    () => enrichedClaims.find((c) => c.id === claimBId) ?? null,
    [enrichedClaims, claimBId]
  );

  const editorCompareHref = useMemo(() => {
    const params = new URLSearchParams({ tab: "analysis" });
    if (activeTab === "compare" && claimAId && claimBId) {
      params.set("sub", "compare");
      params.set("claimA", claimAId);
      params.set("claimB", claimBId);
    } else if (activeDoc) {
      params.set("sub", "dissect");
      params.set("doc", activeDoc.document_id);
    }
    return `/projetos/${projectId}/editor?${params.toString()}`;
  }, [projectId, activeTab, claimAId, claimBId, activeDoc]);

  const activeDocHasPdf = activeDoc ? (activeDoc.has_pdf ?? activeDoc.claims_count > 0) : false;
  const uploadOpen = showUploadStrip || guides.length === 0;

  return (
    <section
      aria-label="Bancada de leitura e confronto"
      className="sheet-elevated rounded-[16px] overflow-hidden"
    >
      {/* Cabeçalho da Bancada */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-5 bg-surface">
        <div className="min-w-0">
          <h2 className="font-editorial font-semibold text-[22px] leading-snug text-ink">
            Bancada de leitura e confronto
          </h2>
          <p className="mt-0.5 text-[14px] text-locked">
            Disseque trechos literais verificados dos seus PDFs e confronte autores antes de redigir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {guides.length > 0 && (
            <span className="text-[13px] text-locked tabular-nums">
              {pdfCount} de {guides.length} com PDF · {enrichedClaims.length} trechos verificados
            </span>
          )}
          {guides.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowUploadStrip((v) => !v)}
              className="whitespace-nowrap"
            >
              {showUploadStrip ? "Fechar envio" : "+ Enviar novo PDF"}
            </Button>
          )}
        </div>
      </div>

      {/* Faixa colapsável de envio de PDF */}
      {uploadOpen && (
        <form
          onSubmit={handleNewPdfUpload}
          className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-surface-muted px-6 py-4"
        >
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              aria-label="Título do artigo (opcional)"
              placeholder="Título do artigo (opcional)"
              className="h-[44px] min-w-[200px] flex-1 max-w-[340px] rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[14px] text-ink focus:bg-surface focus:border-purple outline-none transition-[border-color,background-color] duration-150"
            />
            <label
              className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--border)] bg-paper px-3.5 text-[14px] text-ink hover:border-purple/60 ${TAB_TRANSITION}`}
            >
              <span className="font-semibold text-purple whitespace-nowrap">Escolher PDF</span>
              <span className="max-w-[190px] truncate text-locked text-[13px]">
                {uploadFileName || "nenhum arquivo"}
              </span>
              <input
                type="file"
                name="workbench_pdf_file"
                accept="application/pdf"
                aria-label="Escolher arquivo PDF para dissecção"
                className="sr-only"
                onChange={(e) => setUploadFileName(e.target.files?.[0]?.name ?? "")}
              />
            </label>
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={uploadingNewPdf}
            className="whitespace-nowrap"
          >
            {uploadingNewPdf ? "Dissecando PDF…" : "Enviar e dissecar"}
          </Button>
        </form>
      )}

      {/* Barra de abas e feedback */}
      {guides.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-paper/45 px-6 py-3">
          <div
            role="tablist"
            aria-label="Modos da bancada de leitura"
            className="inline-flex flex-wrap rounded-[10px] border border-[var(--border)] bg-surface-muted p-[3px] text-[14px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "dissect"}
              onClick={() => setActiveTab("dissect")}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-[7px] px-4 font-medium cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION} ${
                activeTab === "dissect"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-locked hover:text-ink"
              }`}
            >
              <span>Leitura e dissecação</span>
              <span className="rounded-full bg-paper px-2 py-0.5 text-[12px] text-locked tabular-nums">
                {guides.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "compare"}
              onClick={() => setActiveTab("compare")}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-[7px] px-4 font-medium cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION} ${
                activeTab === "compare"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-locked hover:text-ink"
              }`}
            >
              <span>Confronto A × B</span>
              <span className="rounded-full bg-paper px-2 py-0.5 text-[12px] text-locked tabular-nums">
                {enrichedClaims.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "matrix"}
              onClick={() => setActiveTab("matrix")}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-[7px] px-4 font-medium cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION} ${
                activeTab === "matrix"
                  ? "bg-surface text-ink shadow-xs"
                  : "text-locked hover:text-ink"
              }`}
            >
              <span>Matriz tabular</span>
              {matrixResult && (
                <span className="rounded-full bg-paper px-2 py-0.5 text-[12px] text-done tabular-nums">
                  {matrixResult.summary.verified_count}/{matrixResult.summary.total_cells}
                </span>
              )}
            </button>
          </div>

          <Link
            href={editorCompareHref}
            className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-purple hover:underline underline-offset-2 whitespace-nowrap"
          >
            Abrir Costureiro no Editor →
          </Link>
        </div>
      )}

      {(localError || localNotice) && (
        <div className="border-b border-[var(--border-subtle)] px-6 py-3 bg-surface space-y-2">
          {localError && <AlertBanner variant="error">{localError}</AlertBanner>}
          {localNotice && <AlertBanner variant="notice">{localNotice}</AlertBanner>}
        </div>
      )}

      {textAnalysis === null && (
        <div className="px-6 py-6 text-[14px] text-locked">
          Carregando fontes da bancada de leitura…
        </div>
      )}

      {/* ABA 1: Split Reading Desk (Leitura e dissecação) */}
      {guides.length > 0 && activeTab === "dissect" && activeDoc && (
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          {/* Trilho Esquerdo (4 cols): Lista filtrável de fontes */}
          <aside
            aria-label="Fontes da biblioteca"
            className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] bg-surface-muted flex flex-col"
          >
            <div className="border-b border-[var(--border-subtle)] px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar fontes">
                {(
                  [
                    { key: "all", label: `Todas (${guides.length})` },
                    { key: "with_pdf", label: `Com PDF (${pdfCount})` },
                    {
                      key: "with_passages",
                      label: `Com trechos (${guides.filter((g) => g.claims_count > 0).length})`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setDocFilter(item.key)}
                    className={`min-h-[34px] rounded-[7px] px-2.5 text-[12px] font-medium cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION} ${
                      docFilter === item.key
                        ? "bg-purple text-paper"
                        : "border border-[var(--border-subtle)] bg-paper text-locked hover:text-ink"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {guides.length > 5 && (
                <input
                  type="search"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  aria-label="Buscar fonte por título ou autor"
                  placeholder="Filtrar fontes…"
                  className="w-full h-[38px] rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 text-[13px] text-ink focus:bg-surface focus:border-purple outline-none"
                />
              )}
            </div>

            <div className="max-h-[640px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {filteredGuides.length === 0 ? (
                <p className="px-4 py-6 text-[13px] text-locked">
                  Nenhuma fonte corresponde ao filtro selecionado.
                </p>
              ) : (
                filteredGuides.map((dg) => {
                  const isSelected = dg.document_id === activeDoc.document_id;
                  const dgHasPdf = dg.has_pdf ?? dg.claims_count > 0;
                  return (
                    <button
                      key={dg.document_id}
                      type="button"
                      onClick={() => setSelectedDocId(dg.document_id)}
                      className={`w-full px-4 py-3.5 text-left cursor-pointer ${TAB_TRANSITION} ${
                        isSelected
                          ? "bg-surface ring-1 ring-inset ring-purple/35"
                          : "hover:bg-paper/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`text-[14px] leading-snug line-clamp-2 ${
                            isSelected ? "font-semibold text-ink" : "font-medium text-ink"
                          }`}
                        >
                          {dg.title}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                        <span className="truncate text-locked max-w-[160px]">
                          {dg.authors[0] ? dg.authors[0] : "Referência"}
                          {dg.year ? ` · ${dg.year}` : ""}
                        </span>
                        {dg.claims_count > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-[6px] bg-done/15 px-2 py-0.5 font-semibold text-done whitespace-nowrap">
                            <CheckIcon className="h-3 w-3" />
                            {dg.claims_count} {dg.claims_count === 1 ? "trecho" : "trechos"}
                          </span>
                        ) : dgHasPdf ? (
                          <span className="rounded-[6px] bg-skipped-bg px-2 py-0.5 font-semibold text-purple whitespace-nowrap">
                            PDF pronto
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border-subtle)] bg-paper px-2 py-0.5 font-medium text-locked whitespace-nowrap">
                            <LockIcon className="h-3 w-3" />
                            Sem PDF
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Folha de Leitura Direita (8 cols) */}
          <div className="lg:col-span-8 bg-surface flex flex-col">
            {/* Cabeçalho do Artigo Ativo */}
            <div className="border-b border-[var(--border-subtle)] px-6 py-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="font-editorial font-semibold text-[21px] leading-snug text-ink">
                    {activeDoc.title}
                  </h3>
                  <p className="text-[13px] text-locked tabular-nums">
                    {activeDoc.authors.length > 0 ? activeDoc.authors.join(", ") : "Autores não informados"}
                    {activeDoc.year ? ` · ${activeDoc.year}` : ""}
                    {activeDoc.doi && (
                      <>
                        {" · "}
                        <a
                          href={`https://doi.org/${activeDoc.doi}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-purple hover:underline underline-offset-2"
                        >
                          DOI: {activeDoc.doi}
                        </a>
                      </>
                    )}
                  </p>
                </div>

                {activeDoc.claims_count > 0 ? (
                  <span className="rounded-[6px] bg-done px-2.5 py-1 text-[12px] font-semibold text-paper tabular-nums whitespace-nowrap">
                    {activeDoc.claims_count} trechos verificados
                  </span>
                ) : activeDocHasPdf ? (
                  <span className="rounded-[6px] bg-skipped-bg px-2.5 py-1 text-[12px] font-semibold text-purple whitespace-nowrap">
                    PDF pronto para extrair
                  </span>
                ) : (
                  <span className="rounded-[6px] border border-[var(--border)] bg-paper px-2.5 py-1 text-[12px] font-medium text-locked whitespace-nowrap">
                    Apenas metadados
                  </span>
                )}
              </div>

              {/* Ações contextuais da fonte */}
              <div className="flex flex-wrap items-center gap-2.5">
                {activeDocHasPdf && activeDoc.claims_count === 0 && (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={dissectingId === activeDoc.document_id}
                    onClick={() => void handleDissectDoc(activeDoc.document_id)}
                    className="whitespace-nowrap"
                  >
                    {dissectingId === activeDoc.document_id
                      ? "Extraindo trechos…"
                      : "Extrair trechos verificados"}
                  </Button>
                )}

                {!activeDocHasPdf && (
                  <label
                    className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[10px] border border-purple bg-superficie px-4 text-[14px] font-semibold text-purple hover:bg-purple/5 active:scale-[0.98] whitespace-nowrap ${TAB_TRANSITION}`}
                  >
                    <span>
                      {attachingDocId === activeDoc.document_id
                        ? "Anexando e lendo PDF…"
                        : "Anexar PDF a esta referência"}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf"
                      disabled={attachingDocId === activeDoc.document_id}
                      aria-label={`Anexar PDF para ${activeDoc.title}`}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        void handleAttachPdfToDoc(activeDoc.document_id, file);
                      }}
                    />
                  </label>
                )}

                {activeDocHasPdf && activeDoc.passages.length > 0 && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => onPreviewPdf(makeEvidencePayload(activeDoc.passages[0]))}
                      className="whitespace-nowrap"
                    >
                      Abrir PDF na página {activeDoc.passages[0].page_no}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setClaimAId(activeDoc.passages[0].id);
                        setActiveTab("compare");
                      }}
                      className="whitespace-nowrap"
                    >
                      Confrontar este texto →
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={dissectingId === activeDoc.document_id}
                      onClick={() => void handleDissectDoc(activeDoc.document_id, true)}
                      className="whitespace-nowrap"
                    >
                      {dissectingId === activeDoc.document_id
                        ? "Reanalisando com IA…"
                        : "Reanalisar com IA"}
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Corpo quando não há trechos extraídos ainda (sem vazio branco) */}
            {activeDoc.passages.length === 0 ? (
              <div className="px-6 py-10 bg-paper/20 flex-1 flex flex-col justify-center">
                <div className="max-w-[54ch] space-y-3">
                  <p className="font-editorial text-[18px] text-ink">
                    {activeDocHasPdf
                      ? "PDF armazenado, ainda sem passagens dissecadas."
                      : "Esta referência ainda não possui um PDF anexado."}
                  </p>
                  <p className="text-[14px] leading-relaxed text-locked">
                    {activeDocHasPdf
                      ? "A extração localiza sentenças verificáveis diretamente nas páginas do PDF e classifica cada uma pelo papel científico (definição, evidência, método ou ressalva) sem inventar citações."
                      : "Referências importadas via citação ou DOI guardam os dados bibliográficos, mas a dissecação literal e o confronto A × B dependem do texto completo em PDF."}
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-3">
                    {activeDocHasPdf ? (
                      <Button
                        type="button"
                        variant="primary"
                        disabled={dissectingId === activeDoc.document_id}
                        onClick={() => void handleDissectDoc(activeDoc.document_id)}
                        className="whitespace-nowrap"
                      >
                        {dissectingId === activeDoc.document_id
                          ? "Extraindo trechos…"
                          : "Extrair trechos verificados agora"}
                      </Button>
                    ) : (
                      <label
                        className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[10px] bg-purple px-5 text-[14px] font-semibold text-paper hover:bg-purple/90 active:scale-[0.98] whitespace-nowrap ${TAB_TRANSITION}`}
                      >
                        <span>
                          {attachingDocId === activeDoc.document_id
                            ? "Anexando e lendo PDF…"
                            : "Selecionar PDF desta fonte"}
                        </span>
                        <input
                          type="file"
                          accept="application/pdf"
                          disabled={attachingDocId === activeDoc.document_id}
                          aria-label={`Selecionar arquivo PDF para ${activeDoc.title}`}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            void handleAttachPdfToDoc(activeDoc.document_id, file);
                          }}
                        />
                      </label>
                    )}
                    <Link
                      href={`/projetos/${projectId}/referencias`}
                      className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-purple hover:underline underline-offset-2 whitespace-nowrap"
                    >
                      Gerenciar na biblioteca →
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {activeDoc.analysis_mode === "mechanical" && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-orange/15 px-6 py-3">
                    <p className="text-[13px] text-ink">
                      Estes trechos vieram apenas de recorte mecânico inicial (sem leitura conceitual por IA).
                    </p>
                    {activeDocHasPdf && (
                      <Button
                        type="button"
                        variant="primary"
                        disabled={dissectingId === activeDoc.document_id}
                        onClick={() => void handleDissectDoc(activeDoc.document_id, true)}
                        className="whitespace-nowrap"
                      >
                        {dissectingId === activeDoc.document_id
                          ? "Lendo com IA…"
                          : "Reanalisar com IA agora"}
                      </Button>
                    )}
                  </div>
                )}

                {(activeDoc.summary_overview || activeDoc.analysis_mode === "ai") && (
                  <div className="border-b border-[var(--border-subtle)] bg-paper/30 px-6 py-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-editorial font-semibold text-[17px] text-ink">
                        Síntese analítica da obra
                      </h4>
                      <span className="rounded-[6px] bg-skipped-bg px-2.5 py-0.5 text-[11px] font-semibold text-purple">
                        {activeDoc.ai_model
                          ? `Leitura por IA (${activeDoc.ai_model}) · confira nas citações abaixo`
                          : "Síntese por IA · confira nas citações abaixo"}
                      </span>
                    </div>

                    <p className="text-[14px] font-semibold leading-relaxed text-ink max-w-[68ch]">
                      {activeDoc.core_thesis}
                    </p>

                    {activeDoc.summary_overview &&
                      !sameText(activeDoc.summary_overview, activeDoc.core_thesis) && (
                        <p className="text-[14px] leading-relaxed text-locked max-w-[68ch]">
                          {activeDoc.summary_overview}
                        </p>
                      )}

                    {activeDoc.key_axes && activeDoc.key_axes.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {activeDoc.key_axes.map((axis) => (
                          <span
                            key={axis}
                            className="rounded-[6px] border border-[var(--border)] bg-surface px-2.5 py-0.5 text-[12px] font-medium text-ink"
                          >
                            {axis}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Conexões com outros PDFs da biblioteca (quando existentes) */}
                {activeDoc.shared_bridges.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-done/8 px-6 py-2.5 text-[13px]">
                    <span className="font-semibold text-done">Pontes na biblioteca:</span>
                    {activeDoc.shared_bridges.map((br, i) => (
                      <button
                        key={`${br.concept_id}-${br.other_document_id}-${i}`}
                        type="button"
                        onClick={() => setSelectedDocId(br.other_document_id)}
                        className="inline-flex items-center gap-1 rounded-[6px] border border-done/30 bg-surface px-2.5 py-1 text-[12px] font-medium text-ink hover:border-done cursor-pointer"
                      >
                        <span>{br.concept_label}</span>
                        <span className="text-locked">→ {br.other_document_title}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Mapa de capítulos / blocos do documento */}
                {activeBookMap && activeBookMap.parts.length >= 2 && (
                  <div className="border-b border-[var(--border-subtle)] bg-paper/50 px-6 py-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-locked">
                        {activeBookMap.has_chapters ? "Mapa de capítulos / seções" : "Navegação por blocos de página"} ({activeBookMap.total_pages} pp.)
                      </span>
                      {chapterFilter && (
                        <button
                          type="button"
                          onClick={() => setChapterFilter(null)}
                          className="text-[12px] font-semibold text-purple hover:underline cursor-pointer"
                        >
                          Limpar recorte (ver todas as páginas)
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeBookMap.parts.map((part) => {
                        const selected = chapterFilter?.index === part.index;
                        return (
                          <div key={part.index} className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setChapterFilter(selected ? null : part)}
                              className={`min-h-[32px] rounded-[7px] px-2.5 text-[12px] font-medium cursor-pointer whitespace-nowrap tabular-nums ${TAB_TRANSITION} ${
                                selected
                                  ? "bg-purple text-paper"
                                  : "border border-[var(--border-subtle)] bg-surface text-ink hover:border-purple/50"
                              }`}
                              title={part.excerpt_preview || part.title}
                            >
                              {part.title} · pp. {part.start_page}–{part.end_page}
                            </button>
                            {selected && (
                              <button
                                type="button"
                                onClick={() =>
                                  onPreviewPdf({
                                    side: "source",
                                    concept: part.label,
                                    statement: part.title,
                                    document_id: activeDoc.document_id,
                                    document_title: activeDoc.title,
                                    page: part.start_page,
                                    quote: part.excerpt_preview || "",
                                    context_before: "",
                                    context_after: "",
                                    has_pdf: true,
                                  })
                                }
                                className="min-h-[32px] rounded-[7px] border border-purple/40 bg-paper px-2 text-[11px] font-semibold text-purple hover:bg-purple/5 cursor-pointer"
                              >
                                Abrir p. {part.start_page}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Filtro por papel científico */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-paper/35 px-6 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar passagens por papel científico">
                    {ROLE_LABELS_SHORT.map((role) => {
                      const count =
                        role.code === "all"
                          ? activeDoc.passages.length
                          : roleCounts[role.code] ?? 0;
                      if (role.code !== "all" && count === 0) return null;
                      return (
                        <button
                          key={role.code}
                          type="button"
                          onClick={() => setRoleFilter(role.code)}
                          className={`min-h-[34px] rounded-[7px] px-3 text-[12px] font-medium cursor-pointer whitespace-nowrap tabular-nums active:scale-[0.98] ${TAB_TRANSITION} ${
                            roleFilter === role.code
                              ? "bg-purple text-paper"
                              : "border border-[var(--border-subtle)] bg-surface text-locked hover:text-ink"
                          }`}
                        >
                          {role.label} ({count})
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Lista plana e escaneável de passagens verificadas */}
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {visiblePassages.map((p) => {
                    const citeText = `“${p.quote}” ${p.citation_ref}`;
                    const isCopied = copiedKey === `quote-${p.id}`;
                    const hasElaboratedStatement = !sameText(p.statement, p.quote);
                    const certLabel = certaintyLabel(p.certainty);
                    const scopeParts = [
                      p.scope?.method ? `Método: ${p.scope.method}` : null,
                      p.scope?.context ? `Contexto: ${p.scope.context}` : null,
                      p.scope?.population ? `Amostra: ${p.scope.population}` : null,
                    ].filter((v): v is string => Boolean(v));

                    return (
                      <li key={p.id} className="px-6 py-5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-[6px] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${roleBadgeClass(
                                p.role_code
                              )}`}
                            >
                              {p.role_label}
                            </span>
                            {certLabel && (
                              <span className="rounded-[6px] border border-[var(--border)] bg-paper px-2 py-0.5 text-[11px] font-medium text-locked">
                                {certLabel}
                              </span>
                            )}
                            {p.concepts.length > 0 && (
                              <span className="text-[13px] font-semibold text-ink">
                                {p.concepts.map((c) => c.label).join(", ")}
                              </span>
                            )}
                          </div>
                          <span className="text-[13px] font-semibold text-purple tabular-nums">
                            {p.citation_ref}
                          </span>
                        </div>

                        {hasElaboratedStatement && (
                          <p className="text-[15px] font-semibold leading-snug text-ink max-w-[68ch]">
                            {p.statement}
                          </p>
                        )}

                        <blockquote className="font-serif-academic text-[16px] leading-[1.6] text-ink max-w-[68ch]">
                          <mark className="mark-orange">{p.quote}</mark>
                        </blockquote>

                        {scopeParts.length > 0 && (
                          <p className="text-[12px] text-locked">
                            {scopeParts.join(" · ")}
                          </p>
                        )}

                        <p className="text-[13px] text-locked leading-relaxed">
                          <span className="font-semibold text-ink">Como ler e usar:</span>{" "}
                          {p.reading_tip}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onPreviewPdf(makeEvidencePayload(p))}
                            className={`inline-flex min-h-[38px] items-center rounded-[8px] border border-[var(--border-subtle)] bg-surface-muted px-3 text-[13px] font-medium text-ink hover:border-purple/50 hover:text-purple cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION}`}
                          >
                            Ver no PDF (p. {p.page_no})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClaimAId(p.id);
                              setActiveTab("compare");
                            }}
                            className={`inline-flex min-h-[38px] items-center rounded-[8px] border border-purple/40 bg-paper/60 px-3 text-[13px] font-medium text-purple hover:bg-skipped-bg cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION}`}
                          >
                            Usar no Confronto A
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClaimBId(p.id);
                              setActiveTab("compare");
                            }}
                            className={`inline-flex min-h-[38px] items-center rounded-[8px] border border-purple/40 bg-paper/60 px-3 text-[13px] font-medium text-purple hover:bg-skipped-bg cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION}`}
                          >
                            Usar no Confronto B
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyText(`quote-${p.id}`, citeText)}
                            className={`inline-flex min-h-[38px] items-center rounded-[8px] px-3 text-[13px] font-medium text-locked hover:text-ink hover:bg-paper cursor-pointer whitespace-nowrap ${TAB_TRANSITION}`}
                          >
                            {isCopied ? "Copiado" : "Copiar citação"}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {/* Caderno de leitura crítica (persistido localmente por documento) */}
            <div className="border-t border-[var(--border-subtle)] bg-surface-muted px-6 py-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={notebookOpen}
                  onClick={() => setNotebookOpen((v) => !v)}
                  className="inline-flex items-center gap-2 text-left cursor-pointer"
                >
                  <h4 className="font-editorial font-semibold text-[17px] text-ink">
                    Caderno de leitura crítica ({activeDoc.study_questions.length} perguntas)
                  </h4>
                  <span className="text-[12px] font-medium text-purple">
                    {notebookOpen ? "Ocultar" : "Expandir"}
                  </span>
                </button>

                <div className="flex items-center gap-3">
                  <span className="text-[12px] text-locked">Salvo localmente</span>
                  <button
                    type="button"
                    onClick={() => {
                      const md = [
                        `# Fichamento: ${activeDoc.title}`,
                        "",
                        ...activeDoc.study_questions.map(
                          (q, i) => `**${q}**\n${studyNotes[String(i)]?.trim() || "(sem anotação)"}`
                        ),
                      ].join("\n\n");
                      void copyText(`notebook-${activeDoc.document_id}`, md);
                    }}
                    className="inline-flex min-h-[36px] items-center rounded-[8px] border border-[var(--border)] bg-paper px-3 text-[12px] font-medium text-ink hover:border-purple/50 cursor-pointer whitespace-nowrap"
                  >
                    {copiedKey === `notebook-${activeDoc.document_id}`
                      ? "Fichamento copiado"
                      : "Copiar fichamento"}
                  </button>
                </div>
              </div>

              {notebookOpen && (
                <div className="space-y-3.5">
                  {activeDoc.study_questions.map((q, idx) => (
                    <label key={idx} className="block space-y-1.5">
                      <span className="block text-[13px] font-medium text-ink leading-snug">
                        {q}
                      </span>
                      <textarea
                        rows={2}
                        value={studyNotes[String(idx)] ?? ""}
                        onChange={(e) => updateStudyNote(idx, e.target.value)}
                        placeholder="Anote sua resposta crítica com suas palavras…"
                        className="w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3 py-2 text-[14px] text-ink focus:bg-surface focus:border-purple outline-none transition-[border-color,background-color] duration-150"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: Confronto Dialético Lado a Lado (Trecho A × Trecho B) */}
      {guides.length > 0 && activeTab === "compare" && (
        <div className="bg-surface">
          {enrichedClaims.length < 2 ? (
            <div className="px-6 py-10 max-w-[56ch] space-y-3">
              <h3 className="font-editorial font-semibold text-[20px] text-ink">
                São necessários pelo menos 2 trechos literais verificados
              </h3>
              <p className="text-[14px] leading-relaxed text-locked">
                Disseque ao menos um artigo com PDF na aba Leitura e dissecação para selecionar dois trechos (Trecho A e Trecho B) e confrontá-los aqui.
              </p>
              <Button type="button" variant="primary" onClick={() => setActiveTab("dissect")}>
                Ir para Leitura e extrair trechos →
              </Button>
            </div>
          ) : (
            <div>
              {/* Seleção e visualização A × B */}
              <div className="p-6 border-b border-[var(--border-subtle)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14px] text-locked">
                    Escolha dois trechos literais verificados para cruzar argumentos sem fazer fichamento isolado.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const prevA = claimAId;
                      setClaimAId(claimBId);
                      setClaimBId(prevA);
                      setCompareResult(null);
                    }}
                    className={`inline-flex min-h-[38px] items-center rounded-[8px] border border-[var(--border)] bg-surface-muted px-3 text-[13px] font-medium text-ink hover:border-purple/50 cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION}`}
                  >
                    Trocar A ↔ B
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Lado A */}
                  <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted p-4 space-y-3">
                    <label className="block space-y-1.5">
                      <span className="block text-[13px] font-semibold text-ink">
                        Trecho A (Tese ou primeira evidência)
                      </span>
                      <select
                        aria-label="Selecionar Trecho A"
                        value={claimAId}
                        onChange={(e) => {
                          setClaimAId(e.target.value);
                          setCompareResult(null);
                        }}
                        className="w-full h-[42px] rounded-[10px] border border-[var(--border-subtle)] bg-surface px-3 text-[13px] text-ink focus:border-purple outline-none"
                      >
                        {enrichedClaims.map((ec) => {
                          const preview = !sameText(ec.statement, ec.quote) ? ec.statement : ec.quote;
                          return (
                            <option key={ec.id} value={ec.id}>
                              {ec.citation_ref} · {ec.role_label} — {preview.slice(0, 62)}…
                            </option>
                          );
                        })}
                      </select>
                    </label>

                    {claimA && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold uppercase ${roleBadgeClass(
                              claimA.role_code
                            )}`}
                          >
                            {claimA.role_label}
                          </span>
                          <span className="text-[12px] font-semibold text-purple tabular-nums">
                            {claimA.citation_ref}
                          </span>
                        </div>
                        {!sameText(claimA.statement, claimA.quote) && (
                          <p className="text-[14px] font-semibold leading-snug text-ink">
                            {claimA.statement}
                          </p>
                        )}
                        <blockquote className="font-serif-academic text-[15px] leading-relaxed text-ink">
                          <mark className="mark-orange">“{claimA.quote}”</mark>
                        </blockquote>
                        <button
                          type="button"
                          onClick={() => onPreviewPdf(makeEvidencePayload(claimA))}
                          className="text-[12px] font-medium text-purple hover:underline underline-offset-2 cursor-pointer"
                        >
                          Ver no PDF (p. {claimA.page_no})
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Lado B */}
                  <div className="rounded-[12px] border border-[var(--border-subtle)] bg-surface-muted p-4 space-y-3">
                    <label className="block space-y-1.5">
                      <span className="block text-[13px] font-semibold text-ink">
                        Trecho B (Contraponto ou segunda evidência)
                      </span>
                      <select
                        aria-label="Selecionar Trecho B"
                        value={claimBId}
                        onChange={(e) => {
                          setClaimBId(e.target.value);
                          setCompareResult(null);
                        }}
                        className="w-full h-[42px] rounded-[10px] border border-[var(--border-subtle)] bg-surface px-3 text-[13px] text-ink focus:border-purple outline-none"
                      >
                        {enrichedClaims.map((ec) => {
                          const preview = !sameText(ec.statement, ec.quote) ? ec.statement : ec.quote;
                          return (
                            <option key={ec.id} value={ec.id}>
                              {ec.citation_ref} · {ec.role_label} — {preview.slice(0, 62)}…
                            </option>
                          );
                        })}
                      </select>
                    </label>

                    {claimB && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`rounded-[6px] px-2 py-0.5 text-[11px] font-semibold uppercase ${roleBadgeClass(
                              claimB.role_code
                            )}`}
                          >
                            {claimB.role_label}
                          </span>
                          <span className="text-[12px] font-semibold text-purple tabular-nums">
                            {claimB.citation_ref}
                          </span>
                        </div>
                        {!sameText(claimB.statement, claimB.quote) && (
                          <p className="text-[14px] font-semibold leading-snug text-ink">
                            {claimB.statement}
                          </p>
                        )}
                        <blockquote className="font-serif-academic text-[15px] leading-relaxed text-ink">
                          <mark className="mark-orange">“{claimB.quote}”</mark>
                        </blockquote>
                        <button
                          type="button"
                          onClick={() => onPreviewPdf(makeEvidencePayload(claimB))}
                          className="text-[12px] font-medium text-purple hover:underline underline-offset-2 cursor-pointer"
                        >
                          Ver no PDF (p. {claimB.page_no})
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Controles Analíticos */}
              <div className="px-6 py-5 bg-surface-muted/60 border-b border-[var(--border-subtle)] space-y-4">
                <div className="space-y-2">
                  <span className="block text-[13px] font-semibold text-ink">
                    Relação lógica entre A e B
                  </span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de relação entre trechos">
                    {RELATION_OPTIONS.map((rel) => (
                      <button
                        key={rel.key}
                        type="button"
                        onClick={() => setRelationType(rel.key)}
                        className={`min-h-[38px] rounded-[8px] px-3.5 text-[13px] font-medium cursor-pointer whitespace-nowrap active:scale-[0.98] ${TAB_TRANSITION} ${
                          relationType === rel.key
                            ? "bg-purple text-paper"
                            : "border border-[var(--border)] bg-surface text-ink hover:border-purple/50"
                        }`}
                      >
                        {rel.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1.5">
                  <span className="block text-[13px] font-semibold text-ink">
                    Sua leitura crítica (opcional)
                  </span>
                  <textarea
                    rows={2}
                    value={studentAnalysis}
                    onChange={(e) => setStudentAnalysis(e.target.value)}
                    placeholder="Explique em 1 ou 2 frases como esses dois trechos se conectam ao seu problema de pesquisa…"
                    className="w-full rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-input)] px-3.5 py-2.5 text-[14px] text-ink focus:bg-surface focus:border-purple outline-none transition-[border-color,background-color] duration-150"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={comparingBusy || !claimAId || !claimBId}
                    onClick={() => void runCompare(false)}
                    className="whitespace-nowrap"
                  >
                    {comparingBusy ? "Analisando confronto…" : "Analisar confronto"}
                  </Button>

                  <Link
                    href={editorCompareHref}
                    className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-purple hover:underline underline-offset-2 whitespace-nowrap"
                  >
                    Refinar no Costureiro do Editor →
                  </Link>
                </div>
              </div>

              {/* Resultado da Análise Dialética */}
              {compareResult && (
                <div className="px-6 py-6 space-y-5 bg-surface">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/45 p-4 space-y-1.5">
                      <span className="block text-[12px] font-semibold text-done">
                        Ponto de convergência
                      </span>
                      <p className="text-[14px] leading-relaxed text-ink">
                        {compareResult.comparison_matrix.convergence}
                      </p>
                      {compareResult.comparison_matrix.shared_terms.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {compareResult.comparison_matrix.shared_terms.map((term) => (
                            <span
                              key={term}
                              className="rounded-[6px] border border-[var(--border-subtle)] bg-surface px-2 py-0.5 text-[11px] font-medium text-locked"
                            >
                              {term}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/45 p-4 space-y-1.5">
                      <span className="block text-[12px] font-semibold text-purple">
                        Contraste de papel e recorte
                      </span>
                      <p className="text-[14px] leading-relaxed text-ink">
                        {compareResult.comparison_matrix.difference}
                      </p>
                      <p className="text-[13px] font-medium text-purple pt-1">
                        {compareResult.comparison_matrix.guiding_question}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-[12px] border border-[var(--border)] bg-surface-muted p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink">
                        Esqueleto comparativo com suas fontes
                      </span>
                      <span className="rounded-[6px] bg-skipped-bg px-2.5 py-0.5 text-[11px] font-semibold text-purple">
                        {compareResult.relation_label}
                      </span>
                    </div>

                    {compareResult.notice && (
                      <AlertBanner variant="notice">{compareResult.notice}</AlertBanner>
                    )}

                    <p className="font-serif-academic text-[16px] leading-[1.65] text-ink max-w-[70ch]">
                      {compareResult.synthesis_text}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void copyText("compare-synthesis", compareResult.synthesis_text)}
                          className="whitespace-nowrap"
                        >
                          {copiedKey === "compare-synthesis" ? "Copiado" : "Copiar síntese"}
                        </Button>

                        {sections.length > 0 && (
                          <>
                            <select
                              aria-label="Selecionar seção para inserir síntese"
                              value={targetSectionId}
                              onChange={(e) => setTargetSectionId(e.target.value)}
                              className="h-[44px] rounded-[10px] border border-[var(--border)] bg-surface px-3 text-[13px] text-ink focus:border-purple outline-none"
                            >
                              {sections.map((sec) => (
                                <option key={sec.id} value={sec.id}>
                                  {sec.title}
                                </option>
                              ))}
                            </select>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={insertingBusy}
                              onClick={() => void runCompare(true)}
                              className="whitespace-nowrap"
                            >
                              {insertingBusy ? "Inserindo…" : "Inserir na seção"}
                            </Button>
                          </>
                        )}
                      </div>

                      {insertedSectionId && (
                        <Link
                          href={`/projetos/${projectId}/editor?section=${insertedSectionId}`}
                          className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-purple hover:underline underline-offset-2 whitespace-nowrap"
                        >
                          Abrir seção no Editor →
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ABA 3: Matriz de Revisão Tabular com Pin-Cite Verificado */}
      {guides.length > 0 && activeTab === "matrix" && (
        <div className="p-6 space-y-5 bg-surface">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-[65ch] space-y-1">
              <h3 className="font-editorial font-semibold text-[20px] text-ink">
                Matriz sistemática de revisão com Pin-Cite verificável
              </h3>
              <p className="text-[14px] text-locked leading-relaxed">
                Faz as mesmas perguntas para todos os PDFs do projeto. Uma célula só fica verde quando a citação literal existe na página indicada.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {matrixResult && (
                <Button type="button" variant="secondary" onClick={handleExportMatrixCsv}>
                  Exportar CSV
                </Button>
              )}
              <Button type="button" variant="primary" disabled={matrixBusy} onClick={() => void handleRunMatrix()}>
                {matrixBusy ? "Analisando fontes…" : "Executar matriz verificada"}
              </Button>
            </div>
          </div>

          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-paper/45 p-4 space-y-3">
            <div className="text-[12px] font-bold uppercase tracking-wider text-locked">
              Perguntas da revisão ({reviewQuestions.length}/8)
            </div>
            <div className="flex flex-wrap gap-2">
              {reviewQuestions.map((q, idx) => (
                <span
                  key={`${q}-${idx}`}
                  className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-surface px-3 py-1.5 text-[13px] text-ink"
                >
                  <span>{idx + 1}. {q}</span>
                  {reviewQuestions.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remover pergunta ${idx + 1}`}
                      onClick={() => setReviewQuestions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-locked hover:text-ink font-bold cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
            {reviewQuestions.length < 8 && (
              <form onSubmit={handleAddQuestion} className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newQuestionInput}
                  onChange={(e) => setNewQuestionInput(e.target.value)}
                  aria-label="Adicionar pergunta personalizada na matriz"
                  placeholder="Adicionar pergunta personalizada (ex.: Qual instrumento de coleta?)"
                  className="h-[40px] min-w-[260px] flex-1 rounded-[9px] border border-[var(--border-subtle)] bg-surface px-3 text-[13px] text-ink focus:border-purple outline-none"
                />
                <Button type="submit" variant="secondary" disabled={!newQuestionInput.trim()}>
                  + Pergunta
                </Button>
              </form>
            )}
          </div>

          {matrixResult && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-[13px] text-locked tabular-nums">
                <span className="font-semibold text-done">
                  {matrixResult.summary.verified_count} verificadas por citação literal
                </span>
                {matrixResult.summary.unverified_count > 0 && (
                  <span className="font-semibold text-[#9A4205]">
                    · {matrixResult.summary.unverified_count} sem confirmação literal
                  </span>
                )}
                <span>· {matrixResult.summary.not_found_count} não constam</span>
                <span>· Motor: {matrixResult.summary.model}</span>
              </div>

              {matrixResult.rows.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-[var(--border)] p-6 text-[14px] text-locked">
                  Nenhum documento com texto extraído encontrado neste projeto ainda. Envie ou disseque um PDF na aba ao lado.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-[12px] border border-[var(--border-subtle)]">
                  <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
                    <thead className="bg-paper border-b border-[var(--border-subtle)] text-[12px] font-bold uppercase tracking-wider text-locked">
                      <tr>
                        <th className="sticky left-0 z-10 bg-paper p-3.5 min-w-[220px] border-r border-[var(--border-subtle)]">
                          Fonte bibliográfica
                        </th>
                        {matrixResult.questions.map((q, qi) => (
                          <th key={qi} className="p-3.5 min-w-[230px]">
                            {qi + 1}. {q}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] bg-surface">
                      {matrixResult.rows.map((row) => (
                        <tr key={row.document_id} className="align-top">
                          <td className="sticky left-0 z-10 bg-paper/95 p-3.5 border-r border-[var(--border-subtle)] space-y-1">
                            <div className="font-semibold text-ink leading-snug">{row.title}</div>
                            <div className="text-[12px] text-locked">
                              {row.authors.length > 0 ? row.authors.join(", ") : "Autoria n/d"}
                              {row.year ? ` (${row.year})` : ""}
                            </div>
                          </td>
                          {row.cells.map((cell, ci) => (
                            <td key={ci} className="p-3.5 space-y-2">
                              {cell.status === "verified" ? (
                                <>
                                  <div className="inline-flex items-center gap-1.5 rounded-[6px] bg-done/15 px-2 py-0.5 text-[11px] font-bold text-done tabular-nums">
                                    <span>Verificado · p. {cell.page}</span>
                                  </div>
                                  <p className="text-ink leading-relaxed">{cell.answer}</p>
                                  {cell.quote && (
                                    <div className="space-y-1 border-l-2 border-done/40 pl-2.5 text-[12px] text-locked">
                                      <p className="italic line-clamp-3">&ldquo;{cell.quote}&rdquo;</p>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onPreviewPdf({
                                            side: "source",
                                            concept: cell.question,
                                            statement: cell.answer,
                                            document_id: row.document_id,
                                            document_title: row.title,
                                            page: cell.page ?? 1,
                                            quote: cell.quote,
                                            context_before: "",
                                            context_after: "",
                                            has_pdf: row.has_pdf,
                                          })
                                        }
                                        className="text-[12px] font-semibold text-purple hover:underline cursor-pointer"
                                      >
                                        Conferir no PDF (p. {cell.page}) →
                                      </button>
                                    </div>
                                  )}
                                </>
                              ) : cell.status === "unverified" ? (
                                <>
                                  <div className="inline-flex items-center rounded-[6px] bg-orange/20 px-2 py-0.5 text-[11px] font-bold text-ink">
                                    Sem confirmação literal
                                  </div>
                                  <p className="text-ink leading-relaxed">{cell.answer}</p>
                                  {cell.reason && (
                                    <p className="text-[11px] text-locked">{cell.reason}</p>
                                  )}
                                </>
                              ) : (
                                <span className="text-locked italic">Não consta no texto</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
