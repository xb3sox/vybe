"use client";

/**
 * Mission Control — the project meta layer (status, dimensions, blockers,
 * release gates, activity) mounted at the SPA root as a floating pill widget
 * plus a side panel (Task 3-b, round 18).
 *
 * Data flow: one fetch on mount + one refetch per panel open; no background
 * polling. Read-only over GET /api/mission-control (relative URL).
 * Visuals: theme tokens only (C-L5), border/ring elevation — no shadow-*,
 * no drop-shadow (C-L6), lucide icons only (C-X5), no decorative animation —
 * transitions are limited to color/opacity/box-shadow state feedback, and the
 * Radix Sheet owns the dialog focus trap (C-ACC1).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  CircleAlert,
  History,
  ListChecks,
  ListTree,
  RefreshCw,
  ShieldAlert,
  Target,
} from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useVybe } from "@/lib/store";
import { cn } from "@/lib/utils";

import {
  fetchMissionControl,
  hasFreshEvidence,
  recordFreshness,
  type Blocker,
  type Computed,
  type Freshness,
  type HistoryEntry,
  type Milestone,
  type MilestoneTask,
  type MissionControlPayload,
  type ProjectArea,
  type ReleaseGate,
  type State,
  type VerificationRecord,
} from "./client";
import {
  APPROVAL_UI,
  CRITICALITY_UI,
  DIMENSION_BARS,
  FRESHNESS_UI,
  GATE_UI,
  OVERALL_UI,
  TASK_UI,
  milestoneDisplay,
} from "./status";

type RecordsById = ReadonlyMap<string, VerificationRecord>;

// ------------------------------------------------------------------ widget ----

export function MissionControl() {
  const [data, setData] = useState<MissionControlPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  // R20 view-aware mobile offset: the pill must clear whichever fixed bar sits
  // below it. Experience views have the taller sticky booking bar (bottom 3.5rem
  // + safe inset; measured 65px tall on device, top edge ~121px above the
  // viewport bottom), so the pill lifts above it there — 8rem (128px) is the
  // nearest clean spacing token that leaves a real gap (7px) where the audited
  // 7rem draft still intersected the bar box by 9px. Every other view keeps the
  // R18-verified bottom-20 contract (24px tab-bar clearance). sm:bottom-16
  // keeps the pill clear of the footer status line at page bottom on desktop
  // (status text top sits ~56px above the viewport bottom; 64px offset gives an
  // 8px gap where the audited sm:bottom-6/8 fully covered it).
  const viewName = useVybe((s) => s.view.name);
  const pillOffset =
    viewName === "experience"
      ? "bottom-[calc(8rem+env(safe-area-inset-bottom,0px))] sm:bottom-16"
      : "bottom-20 sm:bottom-16";
  // collapsible sections: Roadmap expands by default; Critical blockers expand
  // when any OPEN blocker blocks production. Defaults apply on first load.
  const [openSections, setOpenSections] = useState<string[]>([]);
  const sectionDefaultsApplied = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchMissionControl();
      setData(next);
      if (!sectionDefaultsApplied.current) {
        sectionDefaultsApplied.current = true;
        const blocking = next.computed.blockersRanked.some((b) => b.blocksProduction);
        setOpenSections(blocking ? ["roadmap", "blockers"] : ["roadmap"]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Mission Control unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  // fetch once on mount; every panel open refetches (no background polling)
  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (next) void load();
    },
    [load]
  );

  const retry = useCallback(() => {
    void load();
  }, [load]);

  return (
    <div className={cn("fixed right-4 z-50 sm:right-6", pillOffset)}>
      {error && !data ? (
        // error state: the pill itself is not a dialog trigger; retry is the action
        <div className="flex h-12 max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-border bg-card/95 px-3 backdrop-blur-sm">
          <CircleAlert className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            Mission Control unavailable
          </span>
          <Button variant="outline" size="sm" className="h-11 shrink-0 rounded-full px-4" onClick={retry}>
            <RefreshCw className="size-3.5" aria-hidden />
            Retry
          </Button>
        </div>
      ) : (
        <Sheet open={open} onOpenChange={handleOpenChange}>
          <SheetTrigger asChild>
            <button
              type="button"
              aria-label="Open Mission Control panel"
              aria-haspopup="dialog"
              className="flex h-12 max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border border-border bg-card/95 py-2 pl-3.5 pr-2.5 text-left backdrop-blur-sm transition-[background-color,border-color,box-shadow] hover:border-ring/50 hover:ring-2 hover:ring-ring/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <WidgetContent data={data} loading={loading} />
            </button>
          </SheetTrigger>
          <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
            <PanelContent
              data={data}
              error={error}
              loading={loading}
              openSections={openSections}
              onOpenSectionsChange={setOpenSections}
              onRetry={retry}
            />
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** pill body: VYBE + status chip + delivery/verification % + blocking count + activity */
function WidgetContent({ data, loading }: { data: MissionControlPayload | null; loading: boolean }) {
  if (!data) {
    // loading skeleton inside the pill area (error case never reaches here)
    return loading ? (
      <>
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-9" />
        <Skeleton className="h-4 w-9" />
        <Skeleton className="h-4 w-28" />
      </>
    ) : null;
  }
  const { state, computed } = data;
  const overall = OVERALL_UI[state.overall.status];
  const deliveryPct = Math.round(computed.dimensions.delivery.ratio * 100);
  const verificationPct = Math.round(computed.dimensions.verification.ratio * 100);
  const blocking = computed.blockersRanked.filter((b) => b.blocksProduction).length;
  return (
    <>
      <span className="shrink-0 font-display text-sm font-bold tracking-tight text-foreground">
        VYBE
      </span>
      <span
        className={cn(
          "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none",
          overall.chip
        )}
      >
        {overall.short}
      </span>
      <span className="flex shrink-0 items-baseline gap-0.5" title="Delivery">
        <span className="sr-only">Delivery</span>
        <span aria-hidden className="text-[10px] uppercase text-muted-foreground">D</span>
        <span className="text-xs font-semibold tabular-nums text-foreground">{deliveryPct}%</span>
      </span>
      <span className="flex shrink-0 items-baseline gap-0.5" title="Verification">
        <span className="sr-only">Verification</span>
        <span aria-hidden className="text-[10px] uppercase text-muted-foreground">V</span>
        <span className="text-xs font-semibold tabular-nums text-foreground">{verificationPct}%</span>
      </span>
      {blocking > 0 && (
        <span
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-destructive"
          title={`${blocking} open production-blocking blockers`}
        >
          <ShieldAlert className="size-3" aria-hidden />
          <span className="tabular-nums">{blocking}</span>
          <span className="sr-only">open production-blocking blockers</span>
        </span>
      )}
      <span className="min-w-0 max-w-[9rem] truncate text-xs text-muted-foreground sm:max-w-[14rem]">
        {state.activity.text}
      </span>
    </>
  );
}

// ------------------------------------------------------------------- panel ----

function PanelContent({
  data,
  error,
  loading,
  openSections,
  onOpenSectionsChange,
  onRetry,
}: {
  data: MissionControlPayload | null;
  error: string | null;
  loading: boolean;
  openSections: string[];
  onOpenSectionsChange: (next: string[]) => void;
  onRetry: () => void;
}) {
  return (
    <>
      <SheetHeader className="gap-2 border-b border-border p-4 pr-14">
        <div className="flex items-center gap-2">
          <SheetTitle className="font-display text-lg font-bold tracking-tight text-foreground">
            VYBE
          </SheetTitle>
          {data ? <OverallChip status={data.state.overall.status} /> : null}
        </div>
        <SheetDescription className="text-xs text-muted-foreground">
          {data ? data.state.product.tagline : "Project delivery and readiness meta layer"}
        </SheetDescription>
        {data ? (
          <HeadVerdict state={data.state} computed={data.computed} />
        ) : loading ? (
          <div className="space-y-2 pt-1">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-44" />
            <Skeleton className="h-3 w-32" />
          </div>
        ) : null}
      </SheetHeader>
      <div className="vybe-scroll min-h-0 flex-1 overflow-y-auto p-4">
        {!data && loading ? <PanelSkeleton /> : null}
        {!data && !loading ? <PanelError error={error} onRetry={onRetry} /> : null}
        {data ? (
          <div className="space-y-5">
            {error ? <StaleNotice onRetry={onRetry} /> : null}
            <DimensionSection computed={data.computed} />
            <NextActionCard computed={data.computed} />
            <Separator />
            <SectionAccordion
              state={data.state}
              computed={data.computed}
              openSections={openSections}
              onOpenSectionsChange={onOpenSectionsChange}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}

function OverallChip({ status }: { status: State["overall"]["status"] }) {
  const overall = OVERALL_UI[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide leading-none",
        overall.chip
      )}
    >
      {overall.label}
    </span>
  );
}

function HeadVerdict({ state, computed }: { state: State; computed: Computed }) {
  const approval = APPROVAL_UI[state.overall.humanReleaseApproval];
  const unmet = computed.readiness.unmetGateIds.length;
  return (
    <div className="space-y-1.5">
      <p className="font-mono text-[11px] text-muted-foreground">HEAD {computed.head}</p>
      <div className="flex flex-wrap items-center gap-2">
        {computed.readiness.ready ? (
          <p className="text-sm font-semibold text-success">PRODUCTION READY</p>
        ) : (
          <p className="text-sm font-semibold text-destructive">
            NOT READY — {unmet} unmet mandatory {unmet === 1 ? "gate" : "gates"}
          </p>
        )}
        <Badge variant="outline" className={approval.chip}>
          {approval.label}
        </Badge>
      </div>
    </div>
  );
}

function StaleNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-lg border border-warning/50 bg-warning/10 px-2.5 py-2 text-xs text-warning"
    >
      <CircleAlert className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">Refresh failed — showing the last loaded state.</span>
      <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function PanelError({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <CircleAlert className="size-4 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">Mission Control unavailable</p>
      </div>
      <p className="text-xs text-muted-foreground">
        {error ?? "The project meta layer could not be loaded."}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="size-3.5" aria-hidden />
        Retry
      </Button>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading Mission Control">
      <div className="space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-0.5 w-full" />
          </div>
        ))}
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}

// ----------------------------------------------------------- panel sections ---

/** the four dimensions: label, thin 2px custom bar (width = ratio), passed/total */
function DimensionSection({ computed }: { computed: Computed }) {
  const d = computed.dimensions;
  const rows: Array<{ key: keyof typeof DIMENSION_BARS; label: string; dim: { passed: number; total: number; ratio: number } }> = [
    { key: "delivery", label: "Delivery", dim: d.delivery },
    { key: "verification", label: "Verification", dim: d.verification },
    { key: "productionReadiness", label: "Production readiness", dim: d.productionReadiness },
    { key: "evidenceConfidence", label: "Evidence confidence", dim: d.evidenceConfidence },
  ];
  return (
    <section aria-label="Delivery dimensions" className="space-y-3">
      {rows.map(({ key, label, dim }) => (
        <DimensionRow
          key={key}
          label={label}
          bar={DIMENSION_BARS[key]}
          passed={dim.passed}
          total={dim.total}
          ratio={dim.ratio}
        />
      ))}
    </section>
  );
}

function DimensionRow({
  label,
  bar,
  passed,
  total,
  ratio,
}: {
  label: string;
  bar: string;
  passed: number;
  total: number;
  ratio: number;
}) {
  const pct = Math.round(ratio * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {passed}/{total}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${label} progress`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={passed}
        aria-valuetext={`${passed} of ${total}`}
        className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className={cn("h-full rounded-full", bar)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** next best action — the most prominent card after the header */
function NextActionCard({ computed }: { computed: Computed }) {
  const na = computed.nextAction;
  return (
    <section
      aria-label="Next best action"
      className="rounded-xl border border-primary/30 bg-accent/70 p-3"
    >
      <div className="flex items-center gap-1.5">
        <Target className="size-3.5 text-accent-foreground" aria-hidden />
        <h3 className="text-[10px] font-bold uppercase tracking-widest text-accent-foreground">
          Next best action
        </h3>
      </div>
      <p className="mt-2 text-sm font-semibold leading-snug text-foreground">{na.text}</p>
      <div className="mt-2 flex items-center gap-2">
        {na.ref ? (
          <Badge
            variant="outline"
            className="shrink-0 border-primary/40 bg-background/60 font-mono text-[10px] text-foreground"
          >
            {na.ref}
          </Badge>
        ) : null}
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={na.reason}>
          {na.reason}
        </p>
      </div>
    </section>
  );
}

/** collapsible sections: Roadmap, Critical blockers, Release gates, Recent activity */
function SectionAccordion({
  state,
  computed,
  openSections,
  onOpenSectionsChange,
}: {
  state: State;
  computed: Computed;
  openSections: string[];
  onOpenSectionsChange: (next: string[]) => void;
}) {
  const recordsById = useMemo(
    () => new Map(state.verification.map((r) => [r.id, r])),
    [state.verification]
  );
  const gatePass = state.releaseGates.filter((g) => g.status === "PASS").length;
  const blocking = computed.blockersRanked.some((b) => b.blocksProduction);
  return (
    <Accordion
      type="multiple"
      value={openSections}
      onValueChange={(value) => onOpenSectionsChange(value)}
    >
      <AccordionItem value="roadmap">
        <SectionTrigger icon={ListTree} label="Roadmap" meta={`${state.areas.length} areas`} />
        <AccordionContent className="pt-0">
          <AreaAccordion state={state} computed={computed} recordsById={recordsById} />
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="blockers">
        <SectionTrigger
          icon={ShieldAlert}
          label="Critical blockers"
          meta={
            <Badge
              variant="outline"
              className={
                blocking
                  ? "border-destructive/50 bg-destructive/10 text-destructive"
                  : "border-border bg-muted/50 text-muted-foreground"
              }
            >
              {computed.blockersRanked.length} open
            </Badge>
          }
        />
        <AccordionContent className="pt-0">
          <div className="space-y-2">
            {computed.blockersRanked.map((b) => (
              <BlockerCard key={b.id} blocker={b} />
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="gates">
        <SectionTrigger
          icon={ListChecks}
          label="Release gates"
          meta={`${gatePass}/${state.releaseGates.length} pass`}
        />
        <AccordionContent className="pt-0">
          <div className="divide-y divide-border/60">
            {state.releaseGates.map((g) => (
              <GateRow key={g.id} gate={g} />
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="activity">
        <SectionTrigger icon={History} label="Recent activity" meta="last 10" />
        <AccordionContent className="pt-0">
          <div className="divide-y divide-border/60">
            {state.history.slice(-10).reverse().map((h) => (
              <ActivityRow key={h.id} entry={h} />
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function SectionTrigger({
  icon: Icon,
  label,
  meta,
}: {
  icon: typeof ListTree;
  label: string;
  meta: ReactNode;
}) {
  return (
    <AccordionTrigger className="items-center gap-2 py-3.5">
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-sm font-semibold text-foreground">{label}</span>
        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{meta}</span>
      </span>
    </AccordionTrigger>
  );
}

// ------------------------------------------------------------- roadmap -------
// 11 areas as accordion items; milestone rows are per-row disclosure buttons.

function AreaAccordion({
  state,
  computed,
  recordsById,
}: {
  state: State;
  computed: Computed;
  recordsById: RecordsById;
}) {
  return (
    <Accordion type="multiple">
      {state.areas.map((area, index) => (
        <AreaItem
          key={area.id}
          area={area}
          index={index}
          milestones={state.milestones.filter((m) => m.areaId === area.id).sort((a, b) => a.order - b.order)}
          computed={computed}
          recordsById={recordsById}
        />
      ))}
    </Accordion>
  );
}

function AreaItem({
  area,
  index,
  milestones,
  computed,
  recordsById,
}: {
  area: ProjectArea;
  index: number;
  milestones: Milestone[];
  computed: Computed;
  recordsById: RecordsById;
}) {
  const denom = milestones.filter((m) => m.status !== "NOT_APPLICABLE").length;
  const verified = milestones.filter((m) => m.status === "VERIFIED").length;
  const allVerified = denom > 0 && verified === denom;
  return (
    <AccordionItem value={area.id} className="border-border/60 last:border-b-0">
      <AccordionTrigger className="items-center gap-2 py-3">
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs font-medium text-foreground">
            {index + 1}. {area.title}
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-none",
              allVerified
                ? "border-success/30 bg-success/10 text-success"
                : "border-border bg-muted/50 text-muted-foreground"
            )}
          >
            {verified}/{denom} verified
          </span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="pt-0">
        <div className="space-y-2">
          {milestones.map((m) => (
            <MilestoneRow key={m.id} milestone={m} computed={computed} recordsById={recordsById} />
          ))}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}

/** one expandable milestone row (button with aria-expanded + touch target >= 44px) */
function MilestoneRow({
  milestone,
  computed,
  recordsById,
}: {
  milestone: Milestone;
  computed: Computed;
  recordsById: RecordsById;
}) {
  const [expanded, setExpanded] = useState(false);
  const fresh = hasFreshEvidence(recordsById, milestone.evidence, computed.head);
  const ui = milestoneDisplay(milestone.status, fresh);
  const detailsId = `mc-ms-${milestone.id}`;
  return (
    <div className="rounded-lg border border-border/70 bg-background/40">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailsId}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
      >
        <span className={cn("size-2 shrink-0 rounded-full", ui.dot)} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
          <span className="mr-1 font-mono text-[10px] text-muted-foreground">{milestone.id}</span>
          {milestone.title}
        </span>
        <span className={cn("shrink-0 text-[10px] font-semibold uppercase tracking-wide", ui.text)}>
          {ui.label}
        </span>
        <span className="shrink-0 rounded border border-border bg-muted/60 px-1 py-0.5 text-[10px] text-muted-foreground">
          {milestone.owner}
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-200",
            expanded && "rotate-180"
          )}
          aria-hidden
        />
      </button>
      {expanded ? (
        <div id={detailsId} className="space-y-2.5 border-t border-border/60 px-3 py-2.5">
          <Detail label="Objective">{milestone.objective}</Detail>
          {milestone.acceptanceCriteria.length > 0 ? (
            <Detail label="Acceptance criteria">
              <ul className="list-disc space-y-0.5 pl-4">
                {milestone.acceptanceCriteria.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </Detail>
          ) : null}
          {milestone.tasks.length > 0 ? (
            <Detail label="Tasks">
              <ul className="space-y-1">
                {milestone.tasks.map((t) => (
                  <TaskLine key={t.id} task={t} />
                ))}
              </ul>
            </Detail>
          ) : null}
          {milestone.dependencies.length > 0 ? (
            <Detail label="Dependencies">
              <div className="flex flex-wrap gap-1">
                {milestone.dependencies.map((d) => (
                  <IdChip key={d} id={d} />
                ))}
              </div>
            </Detail>
          ) : null}
          {milestone.evidence.length > 0 ? (
            <Detail label="Evidence">
              <div className="space-y-1">
                {milestone.evidence.map((id) => (
                  <EvidenceLine key={id} id={id} record={recordsById.get(id)} head={computed.head} />
                ))}
              </div>
            </Detail>
          ) : null}
          {milestone.remainingWork ? <Detail label="Remaining work">{milestone.remainingWork}</Detail> : null}
        </div>
      ) : null}
    </div>
  );
}

function TaskLine({ task }: { task: MilestoneTask }) {
  const ui = TASK_UI[task.status];
  const Icon = ui.icon;
  return (
    <li className="flex items-center gap-1.5 text-xs">
      <Icon className={cn("size-3.5 shrink-0", ui.text)} aria-hidden />
      <span className="min-w-0 flex-1 text-foreground">{task.title}</span>
      <span className={cn("shrink-0 text-[10px] font-semibold uppercase tracking-wide", ui.text)}>
        {ui.label}
      </span>
    </li>
  );
}

function EvidenceLine({
  id,
  record,
  head,
}: {
  id: string;
  record: VerificationRecord | undefined;
  head: string;
}) {
  // freshness is derived client-side from record.commit vs computed.head +
  // the 14-day window (see client.ts); a missing record reads as STALE —
  // evidence never renders as fresh/passed when it cannot be proven
  const fresh: Freshness = record ? recordFreshness(record, head) : "STALE";
  const fUi = FRESHNESS_UI[fresh];
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="shrink-0 font-mono text-[10px] text-foreground">{id}</span>
      <span
        className={cn(
          "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none",
          fUi.chip
        )}
      >
        {fUi.label}
      </span>
      {record ? (
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={record.checkedWhat}>
          {record.checkedWhat}
        </span>
      ) : null}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
      <div className="mt-1 text-xs leading-relaxed text-foreground">{children}</div>
    </div>
  );
}

function IdChip({ id }: { id: string }) {
  return (
    <span className="rounded border border-border bg-muted/60 px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
      {id}
    </span>
  );
}

// ------------------------------------------------------------- blockers ------

function BlockerCard({ blocker }: { blocker: Blocker }) {
  const crit = CRITICALITY_UI[blocker.criticality];
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[10px] text-muted-foreground">{blocker.id}</span>
        <Badge variant="outline" className={crit.chip}>
          {blocker.criticality}
        </Badge>
        {blocker.blocksProduction ? (
          <Badge variant="outline" className="border-destructive/50 bg-destructive/10 text-destructive">
            blocks production
          </Badge>
        ) : null}
        <span className="ml-auto shrink-0 rounded border border-border bg-muted/60 px-1 py-0.5 text-[10px] text-muted-foreground">
          {blocker.owner}
        </span>
      </div>
      <p className="mt-1.5 text-sm font-medium leading-snug text-foreground">{blocker.title}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Impact: </span>
        {blocker.businessImpact}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Fix: </span>
        {blocker.recommendedResolution}
      </p>
      <p className="mt-1.5 truncate text-[11px] text-muted-foreground/70" title={blocker.source}>
        Source: {blocker.source}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- gates ------

function GateRow({ gate }: { gate: ReleaseGate }) {
  const ui = GATE_UI[gate.status];
  return (
    <div className="flex items-start gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium text-foreground">
          <span className="mr-1 font-mono text-[10px] text-muted-foreground">{gate.id}</span>
          {gate.title}
          {gate.mandatory ? (
            <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              mandatory
            </span>
          ) : null}
        </p>
        <p className="truncate text-[11px] text-muted-foreground" title={gate.evidence}>
          {gate.evidence}
        </p>
      </div>
      <span
        className={cn(
          "mt-0.5 shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none",
          ui.chip
        )}
      >
        {ui.label}
      </span>
    </div>
  );
}

// -------------------------------------------------------------- activity -----

function ActivityRow({ entry }: { entry: HistoryEntry }) {
  return (
    <div className="flex items-start gap-2 py-1.5 text-xs">
      <span className="shrink-0 tabular-nums text-muted-foreground">{formatTs(entry.ts)}</span>
      <span className="shrink-0 rounded border border-border bg-muted/60 px-1 py-0.5 font-mono text-[10px] uppercase leading-none text-muted-foreground">
        {entry.type}
      </span>
      <span className="min-w-0 flex-1 text-muted-foreground">
        <span className="font-medium text-foreground">{entry.actor}</span>
        {entry.note ? ` — ${entry.note}` : ""}
      </span>
    </div>
  );
}

/** short-form timestamp: "Nov 15, 21:42" (en-US is pinned — render is client-only anyway) */
function formatTs(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
