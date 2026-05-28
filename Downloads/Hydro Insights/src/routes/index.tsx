import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  listDocuments,
  getFileBlob,
  getPages,
  deleteDocument,
  toggleFavorite,
  addHistory,
  getHistory,
  saveSearch,
  listSaved,
  deleteSaved,
  type StoredDocument,
  type PageText,
} from "@/lib/storage";
import { EXTRACTORS, extract, searchPages, type ExtractorKey, type SearchHit, type ExtractionHit } from "@/lib/extractors";
import { exportCSV, exportXLSX, printRows } from "@/lib/export";
import { PdfUploader } from "@/components/pdf-uploader";
import { PdfViewer } from "@/components/pdf-viewer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  Search,
  FileText,
  Star,
  Trash2,
  Moon,
  Sun,
  Download,
  FileSpreadsheet,
  Printer,
  History,
  Bookmark,
  Zap,
  Filter,
  X,
  Database,
  Menu,
  PanelRight,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Engineering Document Search Portal" },
      {
        name: "description",
        content:
          "Upload, search and extract data from engineering PDFs — work orders, CRQs, site IDs and more.",
      },
      { property: "og:title", content: "Engineering Document Search Portal" },
      {
        property: "og:description",
        content: "Find information inside engineering PDFs in seconds.",
      },
    ],
  }),
  component: Portal,
});

function formatSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function formatDate(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

type Tab = "search" | "extract";

export interface GlobalDocResult {
  doc: StoredDocument;
  hits: SearchHit[];
}

function Portal() {
  const [docs, setDocs] = useState<StoredDocument[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [pages, setPages] = useState<PageText[]>([]);
  const [page, setPage] = useState(1);
  const [pendingJumpPage, setPendingJumpPage] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [tab, setTab] = useState<Tab>("search");
  const [extraction, setExtraction] = useState<{ key: ExtractorKey | "custom"; label: string; hits: ExtractionHit[] } | null>(null);
  const [customKw, setCustomKw] = useState("");
  const [dark, setDark] = useState(false);
  const [history, setHistory] = useState<{ query: string; ts: number }[]>([]);
  const [saved, setSaved] = useState<{ name: string; query: string; ts: number }[]>([]);
  const [filterName, setFilterName] = useState("");
  const [filterFav, setFilterFav] = useState(false);
  const [filterDateFrom, setFilterDateFrom] = useState("");
  const [globalResults, setGlobalResults] = useState<GlobalDocResult[] | null>(null);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [mobileLeftOpen, setMobileLeftOpen] = useState(false);
  const [mobileRightOpen, setMobileRightOpen] = useState(false);

  const refreshDocs = useCallback(async () => setDocs(await listDocuments()), []);
  const refreshMeta = useCallback(async () => {
    setHistory(await getHistory());
    setSaved(await listSaved());
  }, []);

  useEffect(() => {
    refreshDocs();
    refreshMeta();
  }, [refreshDocs, refreshMeta]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    (async () => {
      const [b, p] = await Promise.all([getFileBlob(activeId), getPages(activeId)]);
      if (cancelled) return;
      setBlob(b);
      setPages(p);
      setExtraction(null);
      setPage(pendingJumpPage ?? 1);
      setPendingJumpPage(null);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const activeDoc = docs.find((d) => d.id === activeId) || null;

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (filterName && !d.name.toLowerCase().includes(filterName.toLowerCase())) return false;
      if (filterFav && !d.favorite) return false;
      if (filterDateFrom) {
        const t = new Date(filterDateFrom).getTime();
        if (d.uploadedAt < t) return false;
      }
      return true;
    });
  }, [docs, filterName, filterFav, filterDateFrom]);

  const searchHits: SearchHit[] = useMemo(
    () => (activeQuery ? searchPages(pages, activeQuery) : []),
    [pages, activeQuery],
  );

  const runGlobalSearch = useCallback(async (q: string, scope: StoredDocument[]) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setGlobalResults(null);
      return;
    }
    setGlobalSearching(true);
    try {
      const results = await Promise.all(
        scope.map(async (d) => {
          const pgs = await getPages(d.id);
          return { doc: d, hits: searchPages(pgs, trimmed) };
        }),
      );
      setGlobalResults(
        results.filter((r) => r.hits.length > 0).sort((a, b) => b.hits.length - a.hits.length),
      );
    } finally {
      setGlobalSearching(false);
    }
  }, []);

  const onSearch = async (q: string) => {
    setQuery(q);
    setActiveQuery(q);
    setTab("search");
    const trimmed = q.trim();
    if (trimmed) {
      await addHistory(trimmed);
      refreshMeta();
    }
    await runGlobalSearch(q, filteredDocs);
  };

  const openHit = (docId: string, p: number) => {
    setPendingJumpPage(p);
    setActiveId(docId);
  };

  const backToResults = () => {
    setActiveId(null);
    setBlob(null);
    setPages([]);
  };

  const runExtractor = (key: ExtractorKey) => {
    const e = EXTRACTORS[key];
    const hits = extract(pages, e.pattern);
    setExtraction({ key, label: e.label, hits });
    setTab("extract");
  };

  const runCustom = () => {
    if (!customKw.trim()) return;
    const escaped = customKw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hits = extract(pages, new RegExp(`\\b${escaped}\\w*\\b`, "gi"));
    setExtraction({ key: "custom", label: `Custom: "${customKw}"`, hits });
    setTab("extract");
  };

  const exportRows = () => {
    if (tab === "search") {
      return searchHits.map((h) => ({
        Document: activeDoc?.name ?? "",
        Page: h.page,
        Match: activeQuery,
        Context: h.context,
      }));
    }
    return (extraction?.hits ?? []).map((h) => ({
      Document: activeDoc?.name ?? "",
      Type: extraction?.label ?? "",
      Value: h.value,
      Page: h.page,
      Context: h.context,
    }));
  };

  const reportTitle = tab === "search" ? `Search: "${activeQuery}"` : extraction?.label ?? "Extraction";

  const sidebarProps = {
    docs: filteredDocs,
    allDocs: docs,
    activeId,
    onSelect: (id: string) => {
      setActiveId(id);
      setMobileLeftOpen(false);
    },
    onUploaded: async (d: StoredDocument) => {
      await refreshDocs();
      setActiveId(d.id);
      setMobileLeftOpen(false);
    },
    onDelete: async (id: string) => {
      await deleteDocument(id);
      if (activeId === id) {
        setActiveId(null);
        setBlob(null);
        setPages([]);
      }
      refreshDocs();
    },
    onFav: async (id: string) => {
      await toggleFavorite(id);
      refreshDocs();
    },
    onExtract: runExtractor,
    extractDisabled: !activeId,
    customKw,
    setCustomKw,
    onCustom: runCustom,
    filterName,
    setFilterName,
    filterFav,
    setFilterFav,
    filterDateFrom,
    setFilterDateFrom,
  };

  const rightPanelProps = {
    tab,
    setTab,
    activeDoc,
    query: activeQuery,
    searchHits,
    onJump: (p: number) => {
      setPage(p);
      setMobileRightOpen(false);
    },
    extraction,
    onSaveSearch: async () => {
      if (!activeQuery.trim()) return;
      const name = prompt("Save search as:", activeQuery);
      if (name) {
        await saveSearch(name, activeQuery);
        refreshMeta();
      }
    },
    onExportCSV: () => exportCSV(exportRows(), `${reportTitle}.csv`),
    onExportXLSX: () => exportXLSX(exportRows(), `${reportTitle}.xlsx`),
    onPrint: () => printRows(reportTitle, exportRows()),
  };

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <Header
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onSearch={onSearch}
        query={query}
        setQuery={setQuery}
        onOpenLeft={() => setMobileLeftOpen(true)}
        onOpenRight={() => setMobileRightOpen(true)}
      />

      {/* Desktop: 3-column layout */}
      <div className="hidden lg:flex flex-1 overflow-hidden">
        <LeftSidebar {...sidebarProps} />
        <MainArea
          activeDoc={activeDoc}
          globalResults={globalResults}
          globalSearching={globalSearching}
          activeQuery={activeQuery}
          backToResults={backToResults}
          blob={blob}
          page={page}
          onPageChange={setPage}
          docs={docs}
          onSelect={setActiveId}
          onUploaded={async (d: StoredDocument) => {
            await refreshDocs();
            setActiveId(d.id);
          }}
          onSearch={onSearch}
          history={history}
          saved={saved}
          onDeleteSaved={async (n: string) => {
            await deleteSaved(n);
            refreshMeta();
          }}
          openHit={openHit}
        />
        <RightPanel {...rightPanelProps} />
      </div>

      {/* Mobile / Tablet: stacked with bottom action bar */}
      <div className="flex flex-1 flex-col overflow-hidden lg:hidden">
        <MainArea
          activeDoc={activeDoc}
          globalResults={globalResults}
          globalSearching={globalSearching}
          activeQuery={activeQuery}
          backToResults={backToResults}
          blob={blob}
          page={page}
          onPageChange={setPage}
          docs={docs}
          onSelect={setActiveId}
          onUploaded={async (d: StoredDocument) => {
            await refreshDocs();
            setActiveId(d.id);
          }}
          onSearch={onSearch}
          history={history}
          saved={saved}
          onDeleteSaved={async (n: string) => {
            await deleteSaved(n);
            refreshMeta();
          }}
          openHit={openHit}
        />

        {/* Mobile bottom action bar */}
        <div className="flex items-center justify-between border-t bg-card px-4 py-2">
          <Sheet open={mobileLeftOpen} onOpenChange={setMobileLeftOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5">
                <Menu className="size-4" />
                <span className="hidden sm:inline">Documents</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-80 p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>Documents &amp; Tools</SheetTitle>
              </SheetHeader>
              <LeftSidebar {...sidebarProps} />
            </SheetContent>
          </Sheet>

          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {activeDoc ? (
              <span className="truncate max-w-[140px] sm:max-w-xs">{activeDoc.name}</span>
            ) : (
              <span>{docs.length} doc{docs.length === 1 ? "" : "s"}</span>
            )}
          </div>

          <Sheet open={mobileRightOpen} onOpenChange={setMobileRightOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5">
                <PanelRight className="size-4" />
                <span className="hidden sm:inline">Results</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-80 p-0">
              <SheetHeader className="sr-only">
                <SheetTitle>Search &amp; Extraction Results</SheetTitle>
              </SheetHeader>
              <RightPanel {...rightPanelProps} />
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </div>
  );
}

/* -------- MainArea (shared between desktop & mobile) -------- */
function MainArea({
  activeDoc,
  globalResults,
  globalSearching,
  activeQuery,
  backToResults,
  blob,
  page,
  onPageChange,
  docs,
  onSelect,
  onUploaded,
  onSearch,
  history,
  saved,
  onDeleteSaved,
  openHit,
}: {
  activeDoc: StoredDocument | null;
  globalResults: GlobalDocResult[] | null;
  globalSearching: boolean;
  activeQuery: string;
  backToResults: () => void;
  blob: Blob | null;
  page: number;
  onPageChange: (p: number) => void;
  docs: StoredDocument[];
  onSelect: (id: string) => void;
  onUploaded: (d: StoredDocument) => void;
  onSearch: (q: string) => void;
  history: { query: string; ts: number }[];
  saved: { name: string; query: string; ts: number }[];
  onDeleteSaved: (name: string) => void;
  openHit: (docId: string, page: number) => void;
}) {
  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      {activeDoc ? (
        <>
          {globalResults && globalResults.length > 0 && (
            <div className="flex items-center gap-2 border-b bg-card/60 px-3 py-1.5 text-xs">
              <Button size="sm" variant="ghost" className="h-7" onClick={backToResults}>
                ← Back to results for "{activeQuery}"
              </Button>
              <span className="text-muted-foreground">
                {globalResults.length} document{globalResults.length === 1 ? "" : "s"} matched
              </span>
            </div>
          )}
          <PdfViewer blob={blob} page={page} onPageChange={onPageChange} searchTerm={activeQuery} />
        </>
      ) : (
        <Dashboard
          docs={docs}
          onSelect={onSelect}
          onUploaded={onUploaded}
          onSearch={onSearch}
          history={history}
          saved={saved}
          onDeleteSaved={onDeleteSaved}
          query={activeQuery}
          globalResults={globalResults}
          globalSearching={globalSearching}
          onOpenHit={openHit}
        />
      )}
    </main>
  );
}

/* -------- Header -------- */
function Header({
  dark,
  onToggleDark,
  onSearch,
  query,
  setQuery,
  onOpenLeft,
  onOpenRight,
}: {
  dark: boolean;
  onToggleDark: () => void;
  onSearch: (q: string) => void;
  query: string;
  setQuery: (s: string) => void;
  onOpenLeft: () => void;
  onOpenRight: () => void;
}) {
  return (
    <header className="flex h-14 items-center gap-3 border-b bg-card px-3 shadow-[var(--shadow-soft)] sm:gap-4 sm:px-4">
      {/* Mobile menu toggles */}
      <div className="flex items-center gap-1 lg:hidden">
        <Button variant="ghost" size="icon" onClick={onOpenLeft} aria-label="Open documents" className="min-h-11 min-w-11">
          <Menu className="size-5" />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <div
          className="grid size-8 place-items-center rounded-md text-primary-foreground shrink-0"
          style={{ background: "var(--gradient-brand)" }}
        >
          <Zap className="size-4" />
        </div>
        <div className="leading-tight hidden sm:block">
          <div className="text-sm font-bold tracking-tight">Engineering Document Portal</div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Internal Search &amp; Extraction</div>
        </div>
      </div>
      <form
        className="ml-0 sm:ml-4 flex max-w-2xl flex-1 items-center"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch(query);
        }}
      >
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search words, IDs, work orders, CRQs…"
            className="h-9 pl-9"
          />
        </div>
      </form>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <Button variant="ghost" size="icon" onClick={onToggleDark} aria-label="Toggle theme" className="min-h-11 min-w-11">
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>

        {/* Mobile right panel toggle */}
        <Button variant="ghost" size="icon" onClick={onOpenRight} aria-label="Open results" className="min-h-11 min-w-11 lg:hidden">
          <PanelRight className="size-5" />
        </Button>

        <div className="hidden sm:flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1">
          <div className="grid size-6 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            U
          </div>
          <div className="text-xs leading-tight">
            <div className="font-medium">Field Engineer</div>
            <div className="text-muted-foreground">Internal · Read/Write</div>
          </div>
        </div>
      </div>
    </header>
  );
}

/* -------- Left Sidebar -------- */
function LeftSidebar(props: {
  docs: StoredDocument[];
  allDocs: StoredDocument[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onUploaded: (d: StoredDocument) => void;
  onDelete: (id: string) => void;
  onFav: (id: string) => void;
  onExtract: (k: ExtractorKey) => void;
  extractDisabled: boolean;
  customKw: string;
  setCustomKw: (s: string) => void;
  onCustom: () => void;
  filterName: string;
  setFilterName: (s: string) => void;
  filterFav: boolean;
  setFilterFav: (b: boolean) => void;
  filterDateFrom: string;
  setFilterDateFrom: (s: string) => void;
}) {
  return (
    <aside className="scroll-thin flex w-full lg:w-72 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-sidebar p-3 text-sidebar-foreground">
      <Section title="Upload">
        <PdfUploader compact onUploaded={props.onUploaded} />
      </Section>

      <Section title="Recent Documents" badge={String(props.allDocs.length)}>
        <div className="flex flex-col gap-1">
          {props.docs.length === 0 ? (
            <p className="px-1 text-xs text-muted-foreground">No documents match.</p>
          ) : (
            props.docs.slice(0, 12).map((d) => (
              <button
                key={d.id}
                onClick={() => props.onSelect(d.id)}
                className={`group flex items-start gap-2 rounded-md border px-2 py-2.5 text-left text-xs transition-colors ${
                  props.activeId === d.id ? "border-primary bg-primary/10" : "border-transparent hover:bg-sidebar-accent"
                }`}
              >
                <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{d.name}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {d.pageCount} pages · {formatSize(d.size)} · {formatDate(d.uploadedAt)}
                  </div>
                </div>
                <span className="flex shrink-0 items-center gap-1 opacity-0 group-hover:opacity-100">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onFav(d.id);
                    }}
                    className="rounded p-1.5 hover:bg-background min-h-8 min-w-8 flex items-center justify-center"
                    aria-label="Favorite"
                  >
                    <Star className={`size-3.5 ${d.favorite ? "fill-warning text-warning" : ""}`} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      props.onDelete(d.id);
                    }}
                    className="rounded p-1.5 text-destructive hover:bg-background min-h-8 min-w-8 flex items-center justify-center"
                    aria-label="Delete"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </span>
                {d.favorite && props.activeId !== d.id && (
                  <Star className="size-3.5 fill-warning text-warning opacity-100 group-hover:hidden" />
                )}
              </button>
            ))
          )}
        </div>
      </Section>

      <Section title="Search Filters" icon={<Filter className="size-3.5" />}>
        <div className="space-y-2">
          <Input
            placeholder="Document name"
            value={props.filterName}
            onChange={(e) => props.setFilterName(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            type="date"
            value={props.filterDateFrom}
            onChange={(e) => props.setFilterDateFrom(e.target.value)}
            className="h-8 text-xs"
          />
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={props.filterFav}
              onChange={(e) => props.setFilterFav(e.target.checked)}
              className="accent-primary"
            />
            Favorites only
          </label>
          {(props.filterName || props.filterFav || props.filterDateFrom) && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-full"
              onClick={() => {
                props.setFilterName("");
                props.setFilterFav(false);
                props.setFilterDateFrom("");
              }}
            >
              <X className="size-3" /> Clear
            </Button>
          )}
        </div>
      </Section>

      <Section title="Extraction Tools" icon={<Database className="size-3.5" />}>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(EXTRACTORS) as ExtractorKey[]).map((k) => (
            <button
              key={k}
              disabled={props.extractDisabled}
              onClick={() => props.onExtract(k)}
              className="rounded-md border bg-card px-2 py-2.5 text-left text-[11px] font-medium transition-colors hover:border-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50 min-h-10"
              title={EXTRACTORS[k].description}
            >
              {EXTRACTORS[k].label}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1">
          <Input
            placeholder="Custom keyword"
            value={props.customKw}
            onChange={(e) => props.setCustomKw(e.target.value)}
            className="h-9 text-xs"
            disabled={props.extractDisabled}
          />
          <Button size="sm" onClick={props.onCustom} disabled={props.extractDisabled} className="h-9">
            Go
          </Button>
        </div>
      </Section>
    </aside>
  );
}

function Section({
  title,
  children,
  badge,
  icon,
}: {
  title: string;
  children: React.ReactNode;
  badge?: string;
  icon?: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between px-1">
        <h3 className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {icon}
          {title}
        </h3>
        {badge && (
          <span className="rounded-full bg-muted px-1.5 text-[10px] font-medium text-muted-foreground">{badge}</span>
        )}
      </div>
      {children}
    </section>
  );
}

/* -------- Dashboard (when no doc selected) -------- */
function Dashboard({
  docs,
  onSelect,
  onUploaded,
  onSearch,
  history,
  saved,
  onDeleteSaved,
  query,
  globalResults,
  globalSearching,
  onOpenHit,
}: {
  docs: StoredDocument[];
  onSelect: (id: string) => void;
  onUploaded: (d: StoredDocument) => void;
  onSearch: (q: string) => void;
  history: { query: string; ts: number }[];
  saved: { name: string; query: string; ts: number }[];
  onDeleteSaved: (name: string) => void;
  query: string;
  globalResults: GlobalDocResult[] | null;
  globalSearching: boolean;
  onOpenHit: (docId: string, page: number) => void;
}) {
  const showResults = !!query.trim() && (globalResults !== null || globalSearching);

  return (
    <div className="scroll-thin flex-1 overflow-y-auto" style={{ background: "var(--gradient-surface)" }}>
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
        {showResults ? (
          <GlobalResults
            query={query}
            results={globalResults ?? []}
            searching={globalSearching}
            onOpenHit={onOpenHit}
          />
        ) : (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Search engineering documents in seconds</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Type any word, ID or phrase in the search bar above — we'll scan every PDF and tell you which ones contain
              it, on which pages.
            </p>
          </motion.div>
        )}

        <PdfUploader onUploaded={onUploaded} />


        <div className="grid gap-6 md:grid-cols-2">
          <Card title="Recent Documents" icon={<FileText className="size-4" />}>
            {docs.length === 0 ? (
              <Empty text="No documents yet. Upload your first PDF above." />
            ) : (
              <ul className="divide-y">
                {docs.slice(0, 6).map((d) => (
                  <li key={d.id}>
                    <button
                      onClick={() => onSelect(d.id)}
                      className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/40"
                    >
                      <FileText className="size-4 text-primary" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{d.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {d.pageCount} pages · {formatSize(d.size)} · {formatDate(d.uploadedAt)}
                        </div>
                      </div>
                      {d.favorite && <Star className="size-3.5 fill-warning text-warning" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Recent Searches" icon={<History className="size-4" />}>
            {history.length === 0 ? (
              <Empty text="Your search history will appear here." />
            ) : (
              <div className="flex flex-wrap gap-2">
                {history.slice(0, 12).map((h, i) => (
                  <button
                    key={i}
                    onClick={() => onSearch(h.query)}
                    className="rounded-full border bg-card px-3 py-2 text-xs transition-colors hover:border-primary hover:bg-primary/5 min-h-9"
                  >
                    {h.query}
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card title="Saved Searches" icon={<Bookmark className="size-4" />}>
            {saved.length === 0 ? (
              <Empty text="Save a search from the results panel to keep it here." />
            ) : (
              <ul className="space-y-1.5">
                {saved.map((s) => (
                  <li key={s.name} className="flex items-center gap-2">
                    <button
                      onClick={() => onSearch(s.query)}
                      className="flex-1 truncate rounded-md border px-2.5 py-2.5 text-left text-xs hover:bg-muted/50 min-h-10"
                    >
                      <span className="font-medium">{s.name}</span>
                      <span className="ml-2 text-muted-foreground">{s.query}</span>
                    </button>
                    <button onClick={() => onDeleteSaved(s.name)} className="text-muted-foreground hover:text-destructive min-h-10 min-w-10 flex items-center justify-center rounded-md hover:bg-muted/50" aria-label="Delete saved search">
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Quick Extract" icon={<Zap className="size-4" />}>
            <p className="text-sm text-muted-foreground">
              Open a document, then use the <span className="font-medium text-foreground">Extraction Tools</span> in the left
              sidebar to pull work orders, CRQs, site IDs, dates and more — instantly across every page.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-[var(--shadow-soft)]">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </div>
  );
}
function Empty({ text }: { text: string }) {
  return <p className="py-4 text-center text-xs text-muted-foreground">{text}</p>;
}

function GlobalResults({
  query,
  results,
  searching,
  onOpenHit,
}: {
  query: string;
  results: GlobalDocResult[];
  searching: boolean;
  onOpenHit: (docId: string, page: number) => void;
}) {
  const totalHits = results.reduce((s, r) => s + r.hits.length, 0);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Results for <span className="text-primary">"{query}"</span>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {searching
            ? "Scanning all documents…"
            : results.length === 0
              ? "No documents contain this term."
              : `Found ${totalHits} match${totalHits === 1 ? "" : "es"} across ${results.length} document${results.length === 1 ? "" : "s"}.`}
        </p>
      </div>

      {!searching && results.length > 0 && (
        <ul className="space-y-3">
          {results.map(({ doc, hits }) => (
            <li
              key={doc.id}
              className="rounded-xl border bg-card p-4 shadow-[var(--shadow-soft)] transition-colors hover:border-primary"
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  onClick={() => onOpenHit(doc.id, hits[0].page)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <FileText className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{doc.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {doc.pageCount} pages · {formatSize(doc.size)} · {formatDate(doc.uploadedAt)}
                    </div>
                  </div>
                </button>
                <Badge className="shrink-0">
                  {hits.length} match{hits.length === 1 ? "" : "es"}
                </Badge>
              </div>
              <ul className="mt-3 space-y-1.5">
                {hits.slice(0, 3).map((h, i) => (
                  <li key={i}>
                    <button
                      onClick={() => onOpenHit(doc.id, h.page)}
                      className="block w-full rounded-md border bg-background/60 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-primary hover:bg-primary/5"
                    >
                      <span className="mr-2 font-semibold text-primary">Page {h.page}</span>
                      <span className="text-muted-foreground">{highlight(h.context, query)}</span>
                    </button>
                  </li>
                ))}
                {hits.length > 3 && (
                  <li className="px-1 text-[11px] text-muted-foreground">
                    + {hits.length - 3} more match{hits.length - 3 === 1 ? "" : "es"} in this document
                  </li>
                )}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}

/* -------- Right Panel -------- */
function RightPanel({
  tab,
  setTab,
  activeDoc,
  query,
  searchHits,
  onJump,
  extraction,
  onSaveSearch,
  onExportCSV,
  onExportXLSX,
  onPrint,
}: {
  tab: Tab;
  setTab: (t: Tab) => void;
  activeDoc: StoredDocument | null;
  query: string;
  searchHits: SearchHit[];
  onJump: (p: number) => void;
  extraction: { key: ExtractorKey | "custom"; label: string; hits: ExtractionHit[] } | null;
  onSaveSearch: () => void;
  onExportCSV: () => void;
  onExportXLSX: () => void;
  onPrint: () => void;
}) {
  const hasData = tab === "search" ? searchHits.length > 0 : (extraction?.hits.length ?? 0) > 0;

  return (
    <aside className="flex w-full lg:w-80 shrink-0 flex-col border-l bg-sidebar text-sidebar-foreground">
      {activeDoc && (
        <div className="border-b p-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Document</div>
          <div className="mt-1 truncate text-sm font-semibold" title={activeDoc.name}>
            {activeDoc.name}
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge variant="secondary" className="text-[10px]">
              {activeDoc.pageCount} pages
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              {formatSize(activeDoc.size)}
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              {formatDate(activeDoc.uploadedAt)}
            </Badge>
          </div>
        </div>
      )}

      <div className="flex border-b">
        <TabBtn active={tab === "search"} onClick={() => setTab("search")}>
          <Search className="size-3.5" /> Search
          {searchHits.length > 0 && <span className="ml-1 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{searchHits.length}</span>}
        </TabBtn>
        <TabBtn active={tab === "extract"} onClick={() => setTab("extract")}>
          <Database className="size-3.5" /> Extracted
          {extraction && <span className="ml-1 rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{extraction.hits.length}</span>}
        </TabBtn>
      </div>

      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <Button size="sm" variant="ghost" className="h-7 flex-1 justify-start" disabled={!hasData} onClick={onExportXLSX}>
          <FileSpreadsheet className="size-3.5" /> XLSX
        </Button>
        <Button size="sm" variant="ghost" className="h-7 flex-1 justify-start" disabled={!hasData} onClick={onExportCSV}>
          <Download className="size-3.5" /> CSV
        </Button>
        <Button size="sm" variant="ghost" className="h-7 flex-1 justify-start" disabled={!hasData} onClick={onPrint}>
          <Printer className="size-3.5" /> Print
        </Button>
      </div>

      <div className="scroll-thin flex-1 overflow-y-auto p-2">
        <AnimatePresence mode="wait">
          {tab === "search" ? (
            <motion.div key="s" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {!activeDoc ? (
                <Empty text="Open a document to search inside it." />
              ) : !query.trim() ? (
                <Empty text="Use the global search bar to find anything in this PDF." />
              ) : searchHits.length === 0 ? (
                <Empty text={`No matches for "${query}".`} />
              ) : (
                <>
                  <div className="px-1 pb-2 text-[11px] text-muted-foreground">
                    {searchHits.length} matches across {new Set(searchHits.map((h) => h.page)).size} pages
                    <Button variant="link" size="sm" className="ml-2 h-auto p-0 text-[11px]" onClick={onSaveSearch}>
                      Save search
                    </Button>
                  </div>
                  <ul className="space-y-1.5">
                    {searchHits.map((h, i) => (
                      <li key={i}>
                        <button
                          onClick={() => onJump(h.page)}
                          className="w-full rounded-md border bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary hover:bg-primary/5"
                        >
                          <div className="mb-1 flex items-center justify-between">
                            <span className="font-semibold text-primary">Page {h.page}</span>
                            <span className="text-[10px] text-muted-foreground">#{i + 1}</span>
                          </div>
                          <p className="leading-snug text-muted-foreground">
                            {highlight(h.context, query)}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </motion.div>
          ) : (
            <motion.div key="e" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {!extraction ? (
                <Empty text="Run an extraction from the left sidebar to see results here." />
              ) : extraction.hits.length === 0 ? (
                <Empty text={`No ${extraction.label.toLowerCase()} found.`} />
              ) : (
                <>
                  <div className="px-1 pb-2 text-[11px] text-muted-foreground">
                    {extraction.hits.length} {extraction.label.toLowerCase()} found
                  </div>
                  <ul className="space-y-1.5">
                    {extraction.hits.map((h, i) => (
                      <li key={i}>
                        <button
                          onClick={() => onJump(h.page)}
                          className="w-full rounded-md border bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary hover:bg-primary/5"
                        >
                          <div className="mb-0.5 flex items-center justify-between gap-2">
                            <span className="truncate font-mono font-semibold text-primary">{h.value}</span>
                            <span className="shrink-0 text-[10px] text-muted-foreground">p.{h.page}</span>
                          </div>
                          <p className="line-clamp-2 leading-snug text-muted-foreground">{h.context}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-2 text-xs font-medium transition-colors ${
        active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function highlight(text: string, q: string) {
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded-sm bg-highlight px-0.5 text-foreground">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}
