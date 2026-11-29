"use client";

import { useEffect, useRef, useState } from "react";

import { handle } from "@workspace/api/utils";
import {
  CancellationPolicy,
  ExperienceStatus,
} from "@workspace/shared/constants";

import { api } from "~/lib/api/client";

import type { ListingData } from "../lib/server";
import type { ListingField, ListingFields } from "@workspace/api/lib/host";

export const EMPTY_FIELDS: ListingFields = {
  titleAr: "",
  titleEn: "",
  taglineAr: "",
  taglineEn: "",
  descriptionAr: "",
  descriptionEn: "",
  category: "FOOD",
  city: "Riyadh",
  district: "",
  meetingPointAr: "",
  meetingPointEn: "",
  durationMinutes: 120,
  minGuests: 1,
  maxGuests: 8,
  priceHalalas: 0,
  includedAr: [],
  includedEn: [],
  audience: [],
  cancellationPolicy: CancellationPolicy.FLEXIBLE,
  images: [],
};

export type SaveState = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_DELAY_MS = 1200;
const AUTOSAVE_STATUSES = new Set<string>([
  ExperienceStatus.DRAFT,
  ExperienceStatus.REJECTED,
]);

/** Empty list rows are a typing state, not content. */
const clean = (fields: Partial<ListingFields>): Partial<ListingFields> => ({
  ...fields,
  ...(fields.includedAr
    ? { includedAr: fields.includedAr.map((l) => l.trim()).filter(Boolean) }
    : {}),
  ...(fields.includedEn
    ? { includedEn: fields.includedEn.map((l) => l.trim()).filter(Boolean) }
    : {}),
});

const pick = (fields: ListingFields, keys: ListingField[]) =>
  Object.fromEntries(
    keys.map((key) => [key, fields[key]]),
  ) as Partial<ListingFields>;

interface Meta {
  id: string | null;
  version: number;
  status: string;
}

/**
 * The wizard's state and its saving. A draft is created as soon as it has an
 * Arabic title, then every change is saved a moment after the host stops
 * typing — one request at a time, each carrying the version the last one
 * returned. Listings that were already sent to review are not autosaved:
 * their edit is one explicit save (it goes back to review).
 */
export const useListingDraft = (initial: ListingData | null) => {
  const [fields, setFields] = useState<ListingFields>(
    initial?.fields ?? EMPTY_FIELDS,
  );
  const [meta, setMeta] = useState<Meta>({
    id: initial?.id ?? null,
    version: initial?.version ?? 1,
    status: initial?.status ?? ExperienceStatus.DRAFT,
  });
  const [saveState, setSaveState] = useState<SaveState>("idle");

  const fieldsRef = useRef(fields);
  const metaRef = useRef(meta);
  const dirtyRef = useRef(new Set<ListingField>());
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isAutosave = AUTOSAVE_STATUSES.has(meta.status);

  const applyMeta = (next: Meta) => {
    metaRef.current = next;
    setMeta(next);
  };

  const saveOnce = async () => {
    const dirty = [...dirtyRef.current];
    const current = fieldsRef.current;
    if (dirty.length === 0) return false;

    const { id, version } = metaRef.current;
    if (!id) {
      /* The row needs an Arabic title before it can exist. */
      if (current.titleAr.trim().length < 2) return false;
      dirtyRef.current = new Set(current.images.length > 0 ? ["images"] : []);
      const { images: _images, ...rest } = current;
      const created = await handle(api.host.listings.$post)({
        json: clean(rest) as typeof rest,
      });
      applyMeta({
        id: created.id,
        version: created.version,
        status: created.status,
      });
      return true;
    }

    dirtyRef.current = new Set();
    try {
      const updated = await handle(api.host.listings[":id"].$patch)({
        param: { id },
        json: { ...clean(pick(current, dirty)), version },
      });
      applyMeta({ id, version: updated.version, status: updated.status });
    } catch (error) {
      for (const key of dirty) dirtyRef.current.add(key);
      throw error;
    }
    return true;
  };

  /** Saves everything that changed; resolves true when nothing is left unsaved. */
  const flush = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const run = queueRef.current.then(async () => {
      if (dirtyRef.current.size === 0) return true;
      setSaveState("saving");
      try {
        /* A create is followed by a save of what the create does not take. */
        while (await saveOnce());
        setSaveState(dirtyRef.current.size === 0 ? "saved" : "idle");
        return dirtyRef.current.size === 0;
      } catch {
        setSaveState("error");
        return false;
      }
    });
    queueRef.current = run.then(() => undefined);
    return run;
  };

  const update = (patch: Partial<ListingFields>) => {
    const next = { ...fieldsRef.current, ...patch };
    fieldsRef.current = next;
    setFields(next);
    for (const key of Object.keys(patch) as ListingField[]) {
      dirtyRef.current.add(key);
    }
    if (!AUTOSAVE_STATUSES.has(metaRef.current.status)) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flush(), AUTOSAVE_DELAY_MS);
  };

  /* No timers after the wizard is gone (every step change already saves). */
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  return {
    fields,
    meta,
    saveState,
    isAutosave,
    update,
    flush,
    /** The row state right now (after an awaited `flush`, not the last render's). */
    getMeta: () => metaRef.current,
    /** After a submit or an explicit save the server sends the new row state. */
    applyMeta,
  };
};

export type ListingDraft = ReturnType<typeof useListingDraft>;
