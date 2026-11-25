import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MutableRefObject,
} from "react";

import type { KeelLibraryApi } from "../../shared/library-api";
import type {
  ImportCompletion,
  ImportConflictPlan,
  ImportSourceFailurePlan,
  ImageSequenceImportOffer,
  RendererLibrarySummary,
} from "../../shared/protocol/responses";
import {
  isImageSequenceImportOffer,
  isImportConflictPlan,
  isImportSourceFailurePlan,
} from "../../shared/import-outcome";
import { LibraryOperationError, toMessage, shouldSuppressClipboardPasteFeedback } from "../common/error-utils";
import {
  externalImportPayload,
  reduceInternalDragPhase,
  scheduleInternalAssetDropCleanup,
  shouldActivateExternalImportOverlay,
  shouldConsumeManagedAssetDrop,
  supportsExternalImportTransfer,
  type InternalDragPhase,
} from "./external-import-transfer";
import {
  parseManagedFolderDrag,
  supportsManagedFolderDrag,
} from "../workbench/tree/folder-drag-drop";
import {
  parseManagedAssetDrag,
  resolveDragDropMode,
  resolveManagedDropEffect,
  supportsManagedAssetDrag,
  type DragDropMode,
} from "../browse/asset-drag-drop";
import { useLocale, useT } from "../i18n";
import { importSummaryMessage } from "./import-summary";
import { currentMonthFolder } from "./current-month-folder";
import { rememberImportTag } from "./import-tag-intents";
import { loadImportConflictPreferences } from "./import-conflict-preferences";
import { resolveImportConflictPresentation } from "./import-conflict-flow";
import type { ManagedFolderSummary } from "../../shared/asset-types";
import type { FloatingBallImportRequest } from "../../shared/floating-ball";
import { floatingBallBridge } from "./floating-ball-bridge";

export type UseExternalImportHandlersParams = {
  api: KeelLibraryApi | null;
  library: RendererLibrarySummary | null;
  busy: boolean;
  /** Managed folders; the floating ball imports into `<year>/<month>` of today. */
  folders: readonly ManagedFolderSummary[];
  /** A folder the floating ball created for the current month. */
  onFolderCreated?: (folder: ManagedFolderSummary) => void;
  /**
   * Browsed tag. External files dropped or pasted in a tag view go to the
   * `<year>/<month>` folder of today and get this tag.
   */
  activeTagId?: string | null;
  autoDetectImageSequences: boolean;
  detectImageSequences: boolean;
  /** When set, external drop highlight/import is suppressed (viewer open). */
  previewBlocksDrop: boolean;
  managedImportTargetFolderIdRef: MutableRefObject<string | undefined>;
  /** After a successful import without conflicts: reveal/select imported assets. */
  onImportCompleted: (completion: ImportCompletion) => void | Promise<void>;
  setUiState: (state: "loading" | "importing" | "ready") => void;
  /** Drop/paste RPC return must clear the overlay even if a complete event was lost. */
  setImportProgress: (progress: null) => void;
  /** Overlay session is the Worker import command, not follow-up reveal. */
  runImportRpc: <T>(work: () => Promise<T>) => Promise<T>;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
  setConflicts: (plan: ImportConflictPlan | null) => void;
  setSourceFailurePlan?: (plan: ImportSourceFailurePlan | null) => void;
  setImageSequenceImportOffer: (offer: ImageSequenceImportOffer | null) => void;
  onFoldersDroppedOnFolder?: (
    targetFolderId: string,
    folderIds: readonly string[],
  ) => void;
  /** Renderer-only fallback for HTML5 drags; native drags resolve File handles. */
  getManagedAssetDragIds?: () => readonly string[] | null;
  onResolveManagedAssetDrop?: (files: File[]) => Promise<string[]>;
  onAssetsDroppedOnFolder?: (
    targetFolderId: string,
    assetIds: string[],
    mode: DragDropMode,
  ) => void;
};

/**
 * Desktop drop + clipboard paste import executors and canvas drop chrome
 *. Dialog/file-picker import stays in App.
 */
export function useExternalImportHandlers({
  api,
  library,
  busy,
  folders,
  onFolderCreated,
  activeTagId = null,
  autoDetectImageSequences,
  detectImageSequences,
  previewBlocksDrop,
  managedImportTargetFolderIdRef,
  onImportCompleted,
  setUiState,
  setImportProgress,
  runImportRpc,
  setError,
  setNotice,
  setConflicts,
  setSourceFailurePlan,
  setImageSequenceImportOffer,
  onFoldersDroppedOnFolder,
  getManagedAssetDragIds,
  onResolveManagedAssetDrop,
  onAssetsDroppedOnFolder,
}: UseExternalImportHandlersParams) {
  const t = useT();
  const { locale } = useLocale();
  const [externalDropActive, setExternalDropActive] = useState(false);
  const [folderCardDropTarget, setFolderCardDropTarget] = useState<string | null>(
    null,
  );
  const externalDragDepth = useRef(0);
  const internalDragPhase = useRef<InternalDragPhase>("idle");
  const internalDragArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const internalDragDropCleanupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInternalAssetDrag = useCallback(
    () => internalDragPhase.current !== "idle",
    [],
  );

  const dismissExternalDrop = useCallback(() => {
    externalDragDepth.current = 0;
    setExternalDropActive(false);
    setFolderCardDropTarget(null);
  }, []);

  const beginInternalAssetDrag = useCallback(() => {
    if (internalDragDropCleanupTimer.current !== null) {
      clearTimeout(internalDragDropCleanupTimer.current);
      internalDragDropCleanupTimer.current = null;
    }
    internalDragPhase.current = reduceInternalDragPhase(
      internalDragPhase.current,
      "begin",
    );
    if (internalDragArmTimer.current !== null) {
      clearTimeout(internalDragArmTimer.current);
    }
    internalDragArmTimer.current = setTimeout(() => {
      internalDragArmTimer.current = null;
      internalDragPhase.current = reduceInternalDragPhase(
        internalDragPhase.current,
        "arm",
      );
    }, 50);
  }, []);

  const finishInternalAssetDrag = useCallback(
    (event: "drop" | "dragend") => {
      const next = reduceInternalDragPhase(internalDragPhase.current, event);
      if (next === internalDragPhase.current) return;
      internalDragPhase.current = next;
      if (internalDragArmTimer.current !== null) {
        clearTimeout(internalDragArmTimer.current);
        internalDragArmTimer.current = null;
      }
      dismissExternalDrop();
    },
    [dismissExternalDrop],
  );

  useEffect(() => {
    // Trusted native drops may run a microtask checkpoint between capture and
    // bubble listeners. A microtask can therefore clear this before React's
    // delegated handler reads it; defer cleanup to the next task instead.
    const onDrop = () => {
      if (internalDragDropCleanupTimer.current !== null) {
        clearTimeout(internalDragDropCleanupTimer.current);
      }
      internalDragDropCleanupTimer.current = scheduleInternalAssetDropCleanup(
        () => {
          internalDragDropCleanupTimer.current = null;
          finishInternalAssetDrag("drop");
        },
      );
    };
    const onDragEnd = () => finishInternalAssetDrag("dragend");
    window.addEventListener("drop", onDrop, true);
    window.addEventListener("dragend", onDragEnd, true);
    return () => {
      window.removeEventListener("drop", onDrop, true);
      window.removeEventListener("dragend", onDragEnd, true);
      if (internalDragArmTimer.current !== null) {
        clearTimeout(internalDragArmTimer.current);
      }
      if (internalDragDropCleanupTimer.current !== null) {
        clearTimeout(internalDragDropCleanupTimer.current);
      }
    };
  }, [finishInternalAssetDrag]);

  useEffect(() => {
    if (!folderCardDropTarget) return;
    const clear = () => setFolderCardDropTarget(null);
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  }, [folderCardDropTarget]);

  /** `<year>/<month>` of today; missing folders are created. */
  const ensureMonthFolder = useCallback(async (): Promise<{ folder: ManagedFolderSummary; label: string }> => {
    if (!api || !library) throw new Error("NO_LIBRARY");
    const plan = currentMonthFolder(folders, new Date());
    const ensure = async (existing: ManagedFolderSummary | null, name: string, parentFolderId?: string) => {
      if (existing) return existing;
      const created = await api.createFolder({ libraryId: library.libraryId, name, ...(parentFolderId ? { parentFolderId } : {}) });
      if (!created.ok) throw new LibraryOperationError(created.error);
      onFolderCreated?.(created.value);
      return created.value;
    };
    const yearFolder = await ensure(plan.year, plan.yearName);
    return { folder: await ensure(plan.month, plan.monthName, yearFolder.folderId), label: plan.label };
  }, [api, folders, library, onFolderCreated]);

  /**
   * Target of a drop or paste without an explicit folder. In a tag view the
   * files go to this month's folder and get the browsed tag.
   */
  const resolveImportTarget = useCallback(
    async (targetFolderId: string | undefined): Promise<{ targetFolderId?: string; tagId: string | null }> => {
      if (targetFolderId !== undefined || !activeTagId) return { targetFolderId, tagId: null };
      const { folder } = await ensureMonthFolder();
      return { targetFolderId: folder.folderId, tagId: activeTagId };
    },
    [activeTagId, ensureMonthFolder],
  );

  const tagImportedAssets = useCallback(
    async (completion: ImportCompletion, tagId: string | null): Promise<void> => {
      if (!api || !library || !tagId || completion.assets.length === 0) return;
      const assigned = await api.assignTags({
        libraryId: library.libraryId,
        assetIds: completion.assets.map((asset) => asset.assetId),
        tagIds: [tagId],
      });
      if (!assigned.ok) throw new LibraryOperationError(assigned.error);
    },
    [api, library],
  );

  const applyDesktopImportResult = useCallback(
    async (
      result: Awaited<ReturnType<KeelLibraryApi["importDropped"]>>,
      tagId: string | null = null,
    ): Promise<void> => {
      if (!result.ok) {
        throw new LibraryOperationError(result.error);
      }
      if (isImportSourceFailurePlan(result.value)) {
        setSourceFailurePlan?.(result.value);
        return;
      }
      if (isImportConflictPlan(result.value)) {
        if (tagId) rememberImportTag(result.value.importId, tagId);
        setConflicts(result.value);
        return;
      }
      if (isImageSequenceImportOffer(result.value)) {
        setImageSequenceImportOffer(result.value);
        return;
      }
      await tagImportedAssets(result.value, tagId);
      setNotice(importSummaryMessage(result.value, locale));
      await onImportCompleted(result.value);
    },
    [
      locale,
      tagImportedAssets,
      onImportCompleted,
      setConflicts,
      setSourceFailurePlan,
      setImageSequenceImportOffer,
      setNotice,
    ],
  );

  const importDroppedFiles = useCallback(
    async (
      files: File[],
      targetFolderId: string | null | undefined = managedImportTargetFolderIdRef.current,
      webPayload?: { html: string; uriList: string },
    ) => {
      if (!api || !library || (files.length === 0 && !webPayload) || busy) return;
      setUiState("importing");
      setError(null);
      setNotice(null);
      try {
        const target = await resolveImportTarget(targetFolderId ?? undefined);
        const result = await runImportRpc(() => api.importDropped({
          libraryId: library.libraryId,
          targetFolderId: target.targetFolderId,
          autoDetectImageSequences,
          detectImageSequences,
          files,
          html: webPayload?.html,
          uriList: webPayload?.uriList,
        }));
        await applyDesktopImportResult(result, target.tagId);
      } catch (caught) {
        if (!shouldSuppressClipboardPasteFeedback(caught)) {
          setError(toMessage(caught, t("toast.dropImportFailed"), locale));
        }
      } finally {
        setImportProgress(null);
        setUiState("ready");
        setExternalDropActive(false);
        externalDragDepth.current = 0;
      }
    },
    [
      autoDetectImageSequences,
      detectImageSequences,
      api,
      applyDesktopImportResult,
      busy,
      library,
      locale,
      managedImportTargetFolderIdRef,
      resolveImportTarget,
      runImportRpc,
      setError,
      setImportProgress,
      setNotice,
      setUiState,
      t,
    ],
  );

  const pasteClipboardImage = useCallback(
    async (options?: {
      targetFolderId?: string;
      /** Windows clipboard images are often bitmap-only (CF_DIB) that never
          surface as an image item in the renderer's clipboardData. When Main
          reports no image it can read, this runs instead of a failure toast. */
      onNoClipboardImage?: () => void | Promise<void>;
    }) => {
      if (!api || !library || busy) return;
      setUiState("importing");
      setError(null);
      setNotice(null);
      try {
        const target = await resolveImportTarget(
          options?.targetFolderId ?? managedImportTargetFolderIdRef.current,
        );
        const result = await runImportRpc(() => api.pasteClipboardImage({
          libraryId: library.libraryId,
          targetFolderId: target.targetFolderId,
        }));
        if (!result.ok) {
          if (result.error.code === "CLIPBOARD_IMAGE_NOT_FOUND") {
            if (options?.onNoClipboardImage) {
              await options.onNoClipboardImage();
              return;
            }
            throw new LibraryOperationError(result.error);
          }
          throw new LibraryOperationError(result.error);
        }
        if (isImportSourceFailurePlan(result.value)) {
          setSourceFailurePlan?.(result.value);
        } else if (isImportConflictPlan(result.value)) {
          if (target.tagId) rememberImportTag(result.value.importId, target.tagId);
          setConflicts(result.value);
        } else if (isImageSequenceImportOffer(result.value)) {
          setImageSequenceImportOffer(result.value);
        } else {
          await tagImportedAssets(result.value, target.tagId);
          setNotice(importSummaryMessage(result.value, locale));
          await onImportCompleted(result.value);
        }
      } catch (caught) {
        if (!shouldSuppressClipboardPasteFeedback(caught)) {
          setError(toMessage(caught, t("toast.clipboardImportFailed"), locale));
        }
      } finally {
        setImportProgress(null);
        setUiState("ready");
      }
    },
    [
      api,
      busy,
      library,
      locale,
      managedImportTargetFolderIdRef,
      onImportCompleted,
      resolveImportTarget,
      tagImportedAssets,
      runImportRpc,
      setConflicts,
      setSourceFailurePlan,
      setImageSequenceImportOffer,
      setError,
      setImportProgress,
      setNotice,
      setUiState,
      t,
    ],
  );

  const handleExternalDragEnter = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (previewBlocksDrop) {
        event.preventDefault();
        setExternalDropActive(false);
        return;
      }
      if (
        !library ||
        !shouldActivateExternalImportOverlay(
          Array.from(event.dataTransfer.types),
          internalDragPhase.current !== "idle",
        )
      ) {
        return;
      }
      event.preventDefault();
      externalDragDepth.current += 1;
      setExternalDropActive(true);
    },
    [library, previewBlocksDrop],
  );

  const handleExternalDragLeave = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (internalDragPhase.current !== "idle") return;
      if (!supportsExternalImportTransfer(event.dataTransfer)) return;
      externalDragDepth.current = Math.max(0, externalDragDepth.current - 1);
      if (externalDragDepth.current === 0) setExternalDropActive(false);
    },
    [],
  );

  const handleExternalDragOver = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (previewBlocksDrop) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "none";
        setFolderCardDropTarget(null);
        return;
      }
      // resolve folder-card under pointer from the canvas
      // dragover (incl. capture). Unfocused Finder→Electron may skip a
      // stable card dragenter; canvas over + closest() still warms highlight
      // when any over event reaches the renderer.
      const card = (event.target as Element | null)?.closest?.(
        ".folder-card:not(.is-trashed-folder)",
      );
      const folderId = card?.getAttribute("data-folder-id") ?? null;
      if (supportsManagedFolderDrag(event.dataTransfer)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setFolderCardDropTarget(folderId);
        return;
      }
      if (!library || !supportsExternalImportTransfer(event.dataTransfer)) {
        return;
      }
      const internalAssetDrag = internalDragPhase.current !== "idle";
      const dropEffect = internalAssetDrag
        ? resolveManagedDropEffect("move", event.dataTransfer.effectAllowed)
        : "copy";
      if (!dropEffect) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = dropEffect;
      setFolderCardDropTarget(folderId);
    },
    [library, previewBlocksDrop],
  );

  const handleExternalDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (previewBlocksDrop) {
        event.preventDefault();
        externalDragDepth.current = 0;
        setExternalDropActive(false);
        return;
      }
      if (!supportsExternalImportTransfer(event.dataTransfer)) return;
      event.preventDefault();
      externalDragDepth.current = 0;
      setExternalDropActive(false);
      const payload = externalImportPayload(event.dataTransfer);
      const internalAssetDrag = internalDragPhase.current !== "idle";
      if (
        payload.files.length > 0 &&
        internalAssetDrag &&
        onResolveManagedAssetDrop
      ) {
        // A native drag returning to the browse canvas is not an import. Its
        // File handles identify existing managed assets, so consume it here
        // rather than opening a false duplicate-file conflict dialog.
        void onResolveManagedAssetDrop(payload.files).then((assetIds) => {
          if (
            shouldConsumeManagedAssetDrop(
              internalAssetDrag,
              payload.files.length,
              assetIds,
            )
          ) {
            return;
          }
          void importDroppedFiles(payload.files, undefined, payload);
        });
        return;
      }
      void importDroppedFiles(payload.files, undefined, payload);
    },
    [importDroppedFiles, onResolveManagedAssetDrop, previewBlocksDrop],
  );

  const handleTargetExternalDragOver = useCallback(
    (event: DragEvent<HTMLElement>) => {
      if (previewBlocksDrop) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "none";
        return;
      }
      if (!library || !supportsExternalImportTransfer(event.dataTransfer)) return;
      const internalAssetDrag = internalDragPhase.current !== "idle";
      const dropEffect = internalAssetDrag
        ? resolveManagedDropEffect("move", event.dataTransfer.effectAllowed)
        : "copy";
      if (!dropEffect) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = dropEffect;
    },
    [library, previewBlocksDrop],
  );

  const handleTargetExternalDrop = useCallback(
    (
      event: DragEvent<HTMLElement>,
      targetFolderId: string | null | undefined,
    ) => {
      if (previewBlocksDrop) {
        event.preventDefault();
        externalDragDepth.current = 0;
        setExternalDropActive(false);
        setFolderCardDropTarget(null);
        return;
      }
      if (!supportsExternalImportTransfer(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      setFolderCardDropTarget(null);
      const payload = externalImportPayload(event.dataTransfer);
      const internalAssetDrag = internalDragPhase.current !== "idle";
      if (
        payload.files.length > 0 &&
        internalAssetDrag &&
        onResolveManagedAssetDrop
      ) {
        void onResolveManagedAssetDrop(payload.files).then((assetIds) => {
          // Folder targets resolve native managed assets in their
          // dedicated drop handlers. A generic target must not re-import them.
          if (
            shouldConsumeManagedAssetDrop(
              internalAssetDrag,
              payload.files.length,
              assetIds,
            )
          ) {
            return;
          }
          void importDroppedFiles(
            payload.files,
            targetFolderId,
            payload,
          );
        });
        return;
      }
      void importDroppedFiles(
        payload.files,
        targetFolderId,
        payload,
      );
    },
    [importDroppedFiles, onResolveManagedAssetDrop, previewBlocksDrop],
  );

  const createFolderCardDropHandlers = useCallback(
    (folderId: string) => ({
      dropActive: folderCardDropTarget === folderId,
      onDragEnter: (event: DragEvent<HTMLButtonElement>) => {
        if (
          supportsExternalImportTransfer(event.dataTransfer) ||
          supportsManagedFolderDrag(event.dataTransfer) ||
          supportsManagedAssetDrag(event.dataTransfer)
        ) {
          setFolderCardDropTarget(folderId);
        }
      },
      onDragLeave: (event: DragEvent<HTMLButtonElement>) => {
        // cross-app drags often report relatedTarget=null while
        // still hovering; clearing here kills the highlight when unfocused.
        if (event.relatedTarget == null) return;
        if (event.currentTarget.contains(event.relatedTarget as Node)) {
          return;
        }
        setFolderCardDropTarget((current) =>
          current === folderId ? null : current,
        );
      },
      onDragOver: (event: DragEvent<HTMLButtonElement>) => {
        // keep target warm on dragover — unfocused windows may
        // skip a stable dragenter or only deliver over events.
        if (supportsManagedFolderDrag(event.dataTransfer)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setFolderCardDropTarget(folderId);
          return;
        }
        if (supportsManagedAssetDrag(event.dataTransfer)) {
          const mode = resolveDragDropMode({ altKey: event.altKey });
          const dropEffect = resolveManagedDropEffect(
            mode,
            event.dataTransfer.effectAllowed,
          );
          if (!dropEffect) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = dropEffect;
          setFolderCardDropTarget(folderId);
          return;
        }
        if (supportsExternalImportTransfer(event.dataTransfer)) {
          setFolderCardDropTarget(folderId);
        }
        handleTargetExternalDragOver(event);
      },
      onDrop: (event: DragEvent<HTMLButtonElement>) => {
        const assetIds =
          parseManagedAssetDrag(event.dataTransfer) ??
          (getManagedAssetDragIds
            ? [...(getManagedAssetDragIds() ?? [])]
            : null) ??
          null;
        if (assetIds && assetIds.length > 0) {
          event.preventDefault();
          setFolderCardDropTarget(null);
          onAssetsDroppedOnFolder?.(
            folderId,
            assetIds,
            resolveDragDropMode({ altKey: event.altKey }),
          );
          return;
        }
        const files = Array.from(event.dataTransfer.files);
        const internalAssetDrag = internalDragPhase.current !== "idle";
        if (
          files.length > 0 &&
          internalAssetDrag &&
          onResolveManagedAssetDrop
        ) {
          event.preventDefault();
          event.stopPropagation();
          setFolderCardDropTarget(null);
          const payload = externalImportPayload(event.dataTransfer);
          void onResolveManagedAssetDrop(files).then((resolvedIds) => {
            if (
              shouldConsumeManagedAssetDrop(
                internalAssetDrag,
                files.length,
                resolvedIds,
              )
            ) {
              onAssetsDroppedOnFolder?.(
                folderId,
                resolvedIds,
                resolveDragDropMode({ altKey: event.altKey }),
              );
              return;
            }
            void importDroppedFiles(files, folderId, payload);
          });
          return;
        }
        const draggedFolderIds = parseManagedFolderDrag(event.dataTransfer);
        if (draggedFolderIds && draggedFolderIds.length > 0) {
          event.preventDefault();
          setFolderCardDropTarget(null);
          onFoldersDroppedOnFolder?.(folderId, draggedFolderIds);
          return;
        }
        handleTargetExternalDrop(event, folderId);
      },
    }),
    [
      folderCardDropTarget,
      handleTargetExternalDragOver,
      handleTargetExternalDrop,
      importDroppedFiles,
      getManagedAssetDragIds,
      onResolveManagedAssetDrop,
      onFoldersDroppedOnFolder,
      onAssetsDroppedOnFolder,
    ],
  );

  // Floating ball: dropped files or the clipboard go to the year/month folder of today
  // through the same import flow; the outcome goes back to the ball.
  const runFloatingBallImport = useCallback(
    async (request: FloatingBallImportRequest): Promise<void> => {
      const bridge = floatingBallBridge();
      if (!bridge) return;
      const report = (status: "ok" | "attention" | "error", message: string, count?: number) =>
        bridge.report({ requestId: request.requestId, status, message, ...(count === undefined ? {} : { count }) });
      if (!api || !library) {
        report("error", t("floatingBall.noLibrary"));
        return;
      }
      if (busy) {
        report("error", t("floatingBall.busy"));
        return;
      }
      setUiState("importing");
      setError(null);
      setNotice(null);
      try {
        const { folder: target, label: targetLabel } = await ensureMonthFolder();
        const result = await runImportRpc(() => request.kind === "clipboard"
          ? api.pasteClipboardImage({ libraryId: library.libraryId, targetFolderId: target.folderId })
          : api.importFloatingBallDrop({ libraryId: library.libraryId, targetFolderId: target.folderId, requestId: request.requestId }));
        if (!result.ok) throw new LibraryOperationError(result.error);
        if (isImportSourceFailurePlan(result.value)) {
          setSourceFailurePlan?.(result.value);
          report("attention", t("floatingBall.needsDecision"));
          return;
        }
        if (isImportConflictPlan(result.value)) {
          const asks = resolveImportConflictPresentation(result.value, loadImportConflictPreferences()).phase !== null;
          setConflicts(result.value);
          // Name conflicts resolve on their own (renamed); only duplicates ask.
          if (asks) report("attention", t("floatingBall.needsDecision"));
          else report("ok", `${t("floatingBall.autoRenamed")}
${t("floatingBall.importedInto", { folder: targetLabel })}`, result.value.fileCount);
          return;
        }
        if (isImageSequenceImportOffer(result.value)) {
          setImageSequenceImportOffer(result.value);
          report("attention", t("floatingBall.needsDecision"));
          return;
        }
        const summary = importSummaryMessage(result.value, locale);
        setNotice(`${summary} ${t("floatingBall.importedInto", { folder: targetLabel })}`);
        report("ok", `${summary}
${t("floatingBall.importedInto", { folder: targetLabel })}`, result.value.assetCount ?? result.value.importedCount);
        await onImportCompleted(result.value);
      } catch (caught) {
        const message = toMessage(
          caught,
          t(request.kind === "clipboard" ? "toast.clipboardImportFailed" : "toast.dropImportFailed"),
          locale,
        );
        setError(message);
        report("error", message);
      } finally {
        setImportProgress(null);
        setUiState("ready");
      }
    },
    [api, busy, ensureMonthFolder, library, locale, onImportCompleted, runImportRpc, setConflicts, setError, setImageSequenceImportOffer, setImportProgress, setNotice, setSourceFailurePlan, setUiState, t],
  );
  const runFloatingBallImportRef = useRef(runFloatingBallImport);
  useEffect(() => {
    runFloatingBallImportRef.current = runFloatingBallImport;
  }, [runFloatingBallImport]);
  useEffect(() => floatingBallBridge()?.onRequest((request) => {
    void runFloatingBallImportRef.current(request);
  }), []);

  return {
    externalDropActive,
    setExternalDropActive,
    folderCardDropTarget,
    createFolderCardDropHandlers,
    pasteClipboardImage,
    importDroppedFiles,
    beginInternalAssetDrag,
    isInternalAssetDrag,
    handleExternalDragEnter,
    handleExternalDragLeave,
    handleExternalDragOver,
    handleExternalDrop,
    handleTargetExternalDragOver,
    handleTargetExternalDrop,
  };
}
