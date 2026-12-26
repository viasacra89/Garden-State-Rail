import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileUp,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  CrewBoardMeta,
  CrewBulletinEntry,
  CrewJob,
  DIVISIONS,
  DivisionId,
  InactiveBulletinEntry,
  InactiveBulletinReason,
  InactiveCrewBoardEntry,
  InactiveTimetableEntry,
  ScheduledCrewBoardEntry,
  ScheduledTimetableEntry,
  TimetableDataset,
} from '../types/schedule';
import {
  CrewBoardSourceState,
  ImportCrewBoardResult,
  MAX_BULLETINS,
  MAX_CREWBOARD_FILES_PER_DIVISION,
  MergeBulletinOutcome,
  compareBulletinsAscending,
  isBulletinAnyJobActiveAt,
  isSameBulletinWeek,
} from '../hooks/useCrewBoardStore';
import {
  ImportTimetableResult,
  MAX_TIMETABLE_FILES_PER_DIVISION,
  TimetableSourceState,
} from '../hooks/useTimetableStore';
import { MAX_ROSTER_FILES, SaveRosterPayload } from '../hooks/useRosterStore';
import { RosterDocument } from '../types/roster';
import { isSupportedUploadFile } from '../utils/uploadFileTypes';
import {
  extractUploadedBulletinFile,
  extractUploadedCrewBoardFile,
  extractUploadedRosterFile,
  extractUploadedTimetableFile,
} from '../utils/uploadedFileExtractor';
import {
  ROSTER_RAW_ENTRY_ID,
  saveRawSourceFile,
  snapshotUploadFile,
} from '../utils/rawFileStorage';
import {
  extractBulletinNumber,
  formatBulletinLabel,
  isRevisedBulletinFilename,
  parseStrictBulletinFilename,
  resolveBulletinEffectiveFromFilename,
  validateBulletinFilename,
} from '../utils/bulletinNumber';
import {
  effectiveDateToIso,
  isoDateToUs,
  resolveEffectiveDate,
} from '../utils/effectiveDate';
import {
  CURRENT_APP_VERSION,
  VersionReloadProgress,
  VersionReloadResult,
} from '../utils/versionReload';
import { ApplyAppUpdateResult } from '../utils/appUpdateCheck';
import { useTimeFormat } from '../contexts/TimeFormatContext';
import { ThemeColorPrefs } from '../utils/themeColors';
import { ThemeColorButton } from './ThemeColorButton';

const ACCEPTED_FILE_TYPES =
  '.pdf,.doc,.docx,.rtf,application/pdf,application/x-pdf,application/msword,application/vnd.ms-word,application/x-msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/rtf,text/rtf';

const MAX_SOURCE_FILE_SIZE_MB = 20;
const MAX_SOURCE_FILE_SIZE_BYTES = MAX_SOURCE_FILE_SIZE_MB * 1024 * 1024;

function splitFilesBySizeLimit(files: File[]): { valid: File[]; oversized: File[] } {
  const valid: File[] = [];
  const oversized: File[] = [];
  for (const file of files) {
    if (file.size > MAX_SOURCE_FILE_SIZE_BYTES) {
      oversized.push(file);
    } else {
      valid.push(file);
    }
  }
  return { valid, oversized };
}

function formatOversizedFilesMessage(oversized: File[]): string {
  if (oversized.length === 1) {
    const f = oversized[0];
    const sizeMb = (f.size / (1024 * 1024)).toFixed(1);
    return `"${f.name}" (${sizeMb} MB) exceeds the ${MAX_SOURCE_FILE_SIZE_MB} MB per-file limit.`;
  }
  const names = oversized.map((f) => `"${f.name}"`).join(', ');
  return `${oversized.length} files (${names}) exceed the ${MAX_SOURCE_FILE_SIZE_MB} MB per-file limit and were skipped.`;
}

interface ImportExportViewProps {
  sources: Record<DivisionId, CrewBoardSourceState>;
  scheduledCrewBoards: Record<DivisionId, ScheduledCrewBoardEntry[]>;
  inactiveCrewBoards: Record<DivisionId, InactiveCrewBoardEntry[]>;
  timetableSources: Record<DivisionId, TimetableSourceState>;
  scheduledTimetables: Record<DivisionId, ScheduledTimetableEntry[]>;
  inactiveTimetables: Record<DivisionId, InactiveTimetableEntry[]>;
  bulletins: CrewBulletinEntry[];
  inactiveBulletins: InactiveBulletinEntry[];
  roster: RosterDocument | null;
  todayIso: string;
  onImportSourceJobs: (
    source: DivisionId,
    incoming: CrewJob[],
    mode: 'merge' | 'replace',
    newMeta?: Partial<CrewBoardMeta>,
    options?: { replaceFileId?: string; fileId?: string }
  ) => ImportCrewBoardResult;
  onImportTimetable: (
    incoming: TimetableDataset,
    mode: 'merge' | 'replace',
    division?: DivisionId,
    options?: { effectiveDate?: string; replaceFileId?: string; fileId?: string }
  ) => ImportTimetableResult;
  onMergeBulletin: (
    entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>,
    options?: { replaceBulletinId?: string }
  ) => {
    outcome: MergeBulletinOutcome;
    bulletinId?: string;
    inactiveEntry?: InactiveBulletinEntry;
  };
  onRemoveBulletin: (bulletinId: string) => void;
  onMarkBulletinFilenameIfInactive: (fileName: string) => InactiveBulletinEntry | null;
  onRemoveInactiveBulletin: (bulletinId: string) => void;
  onClearAllBulletins: () => void;
  onRemoveSourceFile: (source: DivisionId, fileId: string) => void;
  onRemoveScheduledSourceFile: (source: DivisionId, fileId: string) => void;
  onRemoveInactiveSourceFile: (source: DivisionId, fileId: string) => void;
  onRemoveTimetableFile: (source: DivisionId, fileId: string) => void;
  onRemoveScheduledTimetableFile: (source: DivisionId, fileId: string) => void;
  onRemoveInactiveTimetableFile: (source: DivisionId, fileId: string) => void;
  onSaveRoster: (payload: SaveRosterPayload) => void;
  onRemoveRoster: () => void;
  onReloadAllUploads: (
    onProgress?: (progress: VersionReloadProgress) => void
  ) => Promise<VersionReloadResult | null>;
  isReloadingAllUploads?: boolean;
  onClearAllUploads: () => void;
  themeColorPrefs: ThemeColorPrefs;
  darkMode: boolean;
  onChangeThemeColorPrefs: (next: ThemeColorPrefs) => void;
  onChangeDarkMode: (next: boolean) => void;
  colorModalOpen?: boolean;
  onColorModalOpenChange?: (next: boolean) => void;
  updateAvailable?: boolean;
  remoteVersion?: string | null;
  isCheckingUpdate?: boolean;
  isUpdatingApp?: boolean;
  onCheckAppUpdate?: () => Promise<boolean>;
  onApplyAppUpdate?: () => Promise<ApplyAppUpdateResult>;
}

export const ImportExportView: React.FC<ImportExportViewProps> = React.memo(({
  sources,
  scheduledCrewBoards,
  inactiveCrewBoards,
  timetableSources,
  scheduledTimetables,
  inactiveTimetables,
  bulletins,
  inactiveBulletins,
  roster,
  todayIso,
  onImportSourceJobs,
  onImportTimetable,
  onMergeBulletin,
  onRemoveBulletin,
  onMarkBulletinFilenameIfInactive,
  onRemoveInactiveBulletin,
  onClearAllBulletins,
  onRemoveSourceFile,
  onRemoveScheduledSourceFile,
  onRemoveInactiveSourceFile,
  onRemoveTimetableFile,
  onRemoveScheduledTimetableFile,
  onRemoveInactiveTimetableFile,
  onSaveRoster,
  onRemoveRoster,
  onReloadAllUploads,
  isReloadingAllUploads = false,
  onClearAllUploads,
  themeColorPrefs,
  darkMode,
  onChangeThemeColorPrefs,
  onChangeDarkMode,
  colorModalOpen,
  onColorModalOpenChange,
  updateAvailable = false,
  remoteVersion = null,
  isCheckingUpdate = false,
  isUpdatingApp = false,
  onCheckAppUpdate,
  onApplyAppUpdate,
}) => {
  const { timeFormat, setTimeFormat } = useTimeFormat();
  const hobokenPdfInputRef = useRef<HTMLInputElement>(null);
  const newarkPdfInputRef = useRef<HTMLInputElement>(null);
  const hobokenTimetableInputRef = useRef<HTMLInputElement>(null);
  const newarkTimetableInputRef = useRef<HTMLInputElement>(null);
  const bulletinInputRef = useRef<HTMLInputElement>(null);
  const rosterInputRef = useRef<HTMLInputElement>(null);

  const [parsingSource, setParsingSource] = useState<DivisionId | null>(null);
  const [parsingTimetableSource, setParsingTimetableSource] = useState<DivisionId | null>(null);
  const [parsingBulletin, setParsingBulletin] = useState(false);
  const [parsingRoster, setParsingRoster] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ cur: number; total: number } | null>(null);

  const [bulletinBatchLabel, setBulletinBatchLabel] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [confirmUpdateOpen, setConfirmUpdateOpen] = useState(false);
  const [isReloadingLocal, setIsReloadingLocal] = useState(false);
  const [reloadProgress, setReloadProgress] = useState<VersionReloadProgress | null>(null);
  const clearEpochRef = useRef(0);

  const handleConfirmAppUpdate = async () => {
    if (!onApplyAppUpdate || isUpdatingApp) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const result = await onApplyAppUpdate();
    setConfirmUpdateOpen(false);
    if (result.updated) return;
    if (result.reason === 'offline') {
      setErrorMessage(
        'You are currently offline. Connect to the internet to update the app version.'
      );
    } else if (result.reason === 'up-to-date') {
      setStatusMessage(`App is already up to date (Version ${CURRENT_APP_VERSION}).`);
    } else {
      setErrorMessage('Could not check for or apply an update. Please try again.');
    }
  };

  const resetFileInput = (ref: React.RefObject<HTMLInputElement | null>) => {
    if (ref.current) {
      ref.current.value = '';
    }
  };

  const resetAllFileInputs = () => {
    resetFileInput(hobokenPdfInputRef);
    resetFileInput(newarkPdfInputRef);
    resetFileInput(hobokenTimetableInputRef);
    resetFileInput(newarkTimetableInputRef);
    resetFileInput(bulletinInputRef);
    resetFileInput(rosterInputRef);
  };

  const totalLoadedCount =
    sources.hoboken.files.length +
    sources.newark.files.length +
    scheduledCrewBoards.hoboken.length +
    scheduledCrewBoards.newark.length +
    timetableSources.hoboken.files.length +
    timetableSources.newark.files.length +
    scheduledTimetables.hoboken.length +
    scheduledTimetables.newark.length +
    bulletins.length +
    (roster ? 1 : 0);

  const totalStoredFilesCount =
    totalLoadedCount +
    inactiveCrewBoards.hoboken.length +
    inactiveCrewBoards.newark.length +
    inactiveTimetables.hoboken.length +
    inactiveTimetables.newark.length +
    inactiveBulletins.length;

  React.useEffect(() => {
    if (totalStoredFilesCount === 0 && confirmDeleteKey) {
      setConfirmDeleteKey(null);
    }
  }, [totalStoredFilesCount, confirmDeleteKey]);

  const isReloading = isReloadingLocal || isReloadingAllUploads;
  const isAnyFileOpBusy =
    parsingSource !== null ||
    parsingTimetableSource !== null ||
    parsingBulletin ||
    parsingRoster ||
    isReloading;

  const handleReloadAllFiles = async () => {
    if (isAnyFileOpBusy || totalLoadedCount === 0) return;
    const reloadEpoch = clearEpochRef.current;
    setConfirmDeleteKey(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setIsReloadingLocal(true);
    setReloadProgress(null);

    try {
      const result = await onReloadAllUploads((progress) => {
        if (clearEpochRef.current === reloadEpoch) {
          setReloadProgress(progress);
        }
      });
      if (clearEpochRef.current !== reloadEpoch || !result || result.aborted) return;

      if (result.reloadedCount > 0 && result.failedCount === 0) {
        setStatusMessage(
          `Reloaded all ${result.reloadedCount} uploaded ${
            result.reloadedCount === 1 ? 'file' : 'files'
          } from local storage.`
        );
      } else if (result.reloadedCount > 0 && result.failedCount > 0) {
        setStatusMessage(
          `Reloaded ${result.reloadedCount} uploaded ${
            result.reloadedCount === 1 ? 'file' : 'files'
          } from local storage.`
        );
        setErrorMessage(
          `${result.failedCount} uploaded ${
            result.failedCount === 1 ? 'file could' : 'files could'
          } not be reloaded.`
        );
      } else if (result.failedCount > 0) {
        setErrorMessage(
          `Failed to reload ${result.failedCount} uploaded ${
            result.failedCount === 1 ? 'file' : 'files'
          }.`
        );
      } else {
        setStatusMessage('Reprocessed all loaded schedule data.');
      }
    } catch (err) {
      if (clearEpochRef.current !== reloadEpoch) return;
      setErrorMessage(
        err instanceof Error
          ? `Failed to reload uploaded files: ${err.message}`
          : 'Failed to reload uploaded files.'
      );
    } finally {
      setIsReloadingLocal(false);
      setReloadProgress(null);
    }
  };

  const formatBulletinActionSummary = (jobs: CrewJob[]) => {
    const changes = jobs.filter((j) => j.bulletinAction === 'ASSIGNMENT_CHANGE').length;
    const added = jobs.filter((j) => j.bulletinAction === 'NEW_ASSIGNMENT').length;
    const abolished = jobs.filter((j) => j.bulletinAction === 'ABOLISHED').length;
    const advertised = jobs.filter((j) => j.bulletinAction === 'ADVERTISED').length;
    const parts: string[] = [];
    if (changes > 0) {
      parts.push(`${changes} ${changes === 1 ? 'Assignment Change' : 'Assignment Changes'}`);
    }
    if (added > 0) {
      parts.push(`${added} ${added === 1 ? 'New Assignment' : 'New Assignments'}`);
    }
    if (abolished > 0) {
      parts.push(`${abolished} Abolished`);
    }
    if (advertised > 0) {
      parts.push(`${advertised} Advertised`);
    }
    if (parts.length === 0) {
      parts.push(`${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}`);
    }
    return parts.join(' · ');
  };

  const parseSingleBulletinFile = async (file: File) => {
    return extractUploadedBulletinFile(file, (cur, total) => {
      setPdfProgress({ cur, total });
    });
  };

  const handleBulletinFilesUpload = async (fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) return;

    const uploadEpoch = clearEpochRef.current;
    setConfirmDeleteKey(null);
    setErrorMessage(null);
    setStatusMessage(null);

    const supported = rawFiles.filter((f) => isSupportedUploadFile(f));
    if (supported.length === 0) {
      setErrorMessage(
        'Unsupported file format. Please choose PDF or Microsoft Word (.docx / .doc) files.'
      );
      return;
    }

    const { valid: sizeValidFiles, oversized } = splitFilesBySizeLimit(supported);
    const oversizedMsg = oversized.length > 0 ? formatOversizedFilesMessage(oversized) : null;

    const now = new Date();
    const currentYear = now.getFullYear();
    const prevYear = currentYear - 1;
    const nextYear = currentYear + 1;
    const allValidFiles: File[] = [];
    const rejectedFilenameMessages: string[] = [];
    for (const file of sizeValidFiles) {
      const check = validateBulletinFilename(file.name, now);
      if (check.valid) {
        allValidFiles.push(file);
      } else if (check.reason === 'year') {
        rejectedFilenameMessages.push(
          `"${file.name}" cannot be uploaded because its Bulletin year is out of range. The year must be the previous year (${prevYear}), current year (${currentYear}), or next year (${nextYear}).`
        );
      } else {
        rejectedFilenameMessages.push(
          `"${file.name}" is not a valid Bulletin file. Only Bulletins can be uploaded here, and filenames must start with a 2-digit week, a dash, the year (${prevYear}, ${currentYear}, or ${nextYear}), and "T" (optionally preceded by "Bulletin", e.g., "48-${String(currentYear).slice(-2)}T.pdf" or "Bulletin 48-${String(currentYear).slice(-2)}T.pdf").`
        );
      }
    }

    const initialRejectionMsg = [oversizedMsg, ...rejectedFilenameMessages]
      .filter(Boolean)
      .join(' ');

    if (allValidFiles.length === 0) {
      setErrorMessage(
        initialRejectionMsg ||
          `Only Bulletin files starting with a 2-digit week, a dash, the year (${prevYear}, ${currentYear}, or ${nextYear}), and "T" (optionally preceded by "Bulletin") can be uploaded here.`
      );
      return;
    }
    if (initialRejectionMsg) {
      setErrorMessage(initialRejectionMsg);
    }

    // Pre-sort files from lowest to highest bulletin number (with non-revised before revised for the same week),
    // and if more than MAX_BULLETINS were selected at once, retain the highest MAX_BULLETINS in ascending order.
    const preSortedFiles = [...allValidFiles].sort((a, b) => {
      const aNum =
        parseStrictBulletinFilename(a.name)?.sortNumber ?? extractBulletinNumber(a.name);
      const bNum =
        parseStrictBulletinFilename(b.name)?.sortNumber ?? extractBulletinNumber(b.name);
      if (aNum !== null && bNum !== null && aNum !== bNum) return aNum - bNum;
      if (aNum === null && bNum !== null) return -1;
      if (aNum !== null && bNum === null) return 1;
      const aRev = isRevisedBulletinFilename(a.name) ? 1 : 0;
      const bRev = isRevisedBulletinFilename(b.name) ? 1 : 0;
      if (aRev !== bRev) return aRev - bRev;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    const validFiles =
      preSortedFiles.length > MAX_BULLETINS
        ? preSortedFiles.slice(-MAX_BULLETINS)
        : preSortedFiles;

    setParsingBulletin(true);
    setPdfProgress({ cur: 0, total: 1 });

    try {
      const snapshotBatch = await Promise.all(
        validFiles.map((f) => snapshotUploadFile(f))
      );
      if (clearEpochRef.current !== uploadEpoch) return;

      const parsedItems: Array<{
        parsed: NonNullable<Awaited<ReturnType<typeof parseSingleBulletinFile>>>;
        file: File;
        bytes: ArrayBuffer;
      }> = [];
      let emptyCount = 0;
      let inactiveCount = 0;
      let singleInactiveInfo: {
        label: string;
        effectiveDisplay: string;
        reason: InactiveBulletinReason;
      } | null = null;

      for (let i = 0; i < snapshotBatch.length; i++) {
        const { file: f, bytes } = snapshotBatch[i];
        setBulletinBatchLabel(
          snapshotBatch.length > 1 ? `file ${i + 1} of ${snapshotBatch.length}` : null
        );
        const parsed = await parseSingleBulletinFile(f);
        if (clearEpochRef.current !== uploadEpoch) return;
        if (!parsed) {
          const markedInactive = onMarkBulletinFilenameIfInactive(f.name);
          if (markedInactive) {
            inactiveCount += 1;
            if (validFiles.length === 1) {
              singleInactiveInfo = {
                label: formatBulletinLabel(
                  markedInactive.bulletinNumber,
                  markedInactive.sourceFile,
                  markedInactive.bulletinCode,
                  markedInactive.isRevised
                ),
                effectiveDisplay: markedInactive.effectiveDate,
                reason: markedInactive.reason,
              };
            }
          } else {
            emptyCount += 1;
          }
          continue;
        }
        parsedItems.push({ parsed, file: f, bytes });
      }
      if (clearEpochRef.current !== uploadEpoch) return;

      // Sort parsed bulletins strictly from lowest to highest (including bulletin numbers
      // discovered inside PDF/Word document headers), with revised after non-revised for the same week.
      parsedItems.sort(({ parsed: a }, { parsed: b }) =>
        compareBulletinsAscending(
          {
            bulletinNumber: a.bulletinNumber,
            effectiveIsoDate: a.effectiveIsoDate,
            sourceFile: a.sourceFile,
            uploadedAt: '',
            isRevised: a.isRevised,
          },
          {
            bulletinNumber: b.bulletinNumber,
            effectiveIsoDate: b.effectiveIsoDate,
            sourceFile: b.sourceFile,
            uploadedAt: '',
            isRevised: b.isRevised,
          }
        )
      );

      let mergedCount = 0;
      let supersededCount = 0;
      const mergedLabels: string[] = [];
      let singleMergedSummary: {
        label: string;
        summary: string;
        inEffectNow: boolean;
        effectiveDisplay: string;
      } | null = null;
      let singleSupersededLabel: string | null = null;

      for (const { parsed, file, bytes } of parsedItems) {
        const label = formatBulletinLabel(
          parsed.bulletinNumber,
          parsed.sourceFile,
          parsed.bulletinCode,
          parsed.isRevised
        );
        const payload: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'> = {
          bulletinCode: parsed.bulletinCode,
          bulletinNumber: parsed.bulletinNumber,
          isRevised: parsed.isRevised,
          sourceFile: parsed.sourceFile,
          effectiveDate: parsed.effectiveDate,
          effectiveIsoDate: parsed.effectiveIsoDate,
          expiresDate: parsed.expiresDateIso ? isoDateToUs(parsed.expiresDateIso) : null,
          expiresIsoDate: parsed.expiresDateIso || null,
          divisionHint: parsed.divisionHint,
          jobs: parsed.jobs,
        };

        // If the same batch already includes a revised Bulletin for this exact week, skip merging the non-revised one
        const supersededInBatch =
          !parsed.isRevised &&
          parsedItems.some(
            ({ parsed: other }) =>
              other !== parsed &&
              other.isRevised &&
              isSameBulletinWeek(
                {
                  bulletinNumber: other.bulletinNumber,
                  bulletinCode: other.bulletinCode,
                  sourceFile: other.sourceFile,
                },
                {
                  bulletinNumber: parsed.bulletinNumber,
                  bulletinCode: parsed.bulletinCode,
                  sourceFile: parsed.sourceFile,
                }
              )
          );

        const mergeResult = supersededInBatch
          ? { outcome: 'superseded' as MergeBulletinOutcome }
          : onMergeBulletin(payload);

        if (mergeResult.outcome === 'expired') {
          inactiveCount += 1;
          if (validFiles.length === 1) {
            const cleanEff =
              resolveBulletinEffectiveFromFilename(parsed.sourceFile).effectiveDate ||
              (parsed.effectiveIsoDate ? isoDateToUs(parsed.effectiveIsoDate) : '') ||
              parsed.effectiveDate;
            singleInactiveInfo = {
              label,
              effectiveDisplay: cleanEff,
              reason: mergeResult.inactiveEntry?.reason || 'before_active_crew_board',
            };
          }
        } else if (mergeResult.outcome === 'superseded') {
          supersededCount += 1;
          if (validFiles.length === 1) singleSupersededLabel = label;
        } else {
          if (mergeResult.bulletinId && clearEpochRef.current === uploadEpoch) {
            await saveRawSourceFile({
              category: 'bulletin',
              entryId: mergeResult.bulletinId,
              file,
              bytes,
            });
          }
          mergedCount += 1;
          mergedLabels.push(label);
          if (validFiles.length === 1) {
            const inEffectNow = isBulletinAnyJobActiveAt({
              ...payload,
              id: '',
              uploadedAt: '',
            });
            const cleanEff =
              resolveBulletinEffectiveFromFilename(parsed.sourceFile).effectiveDate ||
              (parsed.effectiveIsoDate ? isoDateToUs(parsed.effectiveIsoDate) : '') ||
              parsed.effectiveDate;
            singleMergedSummary = {
              label,
              summary: formatBulletinActionSummary(parsed.jobs),
              inEffectNow,
              effectiveDisplay: cleanEff,
            };
          }
        }
      }

      if (validFiles.length === 1) {
        if (singleMergedSummary) {
          setStatusMessage(
            singleMergedSummary.inEffectNow
              ? `Merged ${singleMergedSummary.label} (${singleMergedSummary.summary}) into the Crew Board.`
              : singleMergedSummary.effectiveDisplay
                ? `${singleMergedSummary.label} is Effective ${singleMergedSummary.effectiveDisplay} (${singleMergedSummary.summary}).`
                : `Merged ${singleMergedSummary.label} (${singleMergedSummary.summary}) into the Crew Board.`
          );
          if (initialRejectionMsg) {
            setErrorMessage(initialRejectionMsg);
          }
        } else if (singleSupersededLabel) {
          setErrorMessage(
            [
              initialRejectionMsg,
              `${singleSupersededLabel} was not added because a Revised Bulletin for that week already supersedes it.`,
            ]
              .filter(Boolean)
              .join(' ')
          );
        } else if (singleInactiveInfo) {
          const effSuffix = singleInactiveInfo.effectiveDisplay
            ? ` (Effective ${singleInactiveInfo.effectiveDisplay})`
            : '';
          const inactiveDetail =
            singleInactiveInfo.reason === 'expired'
              ? `${singleInactiveInfo.label}${effSuffix} was marked Inactive because its expiration date has passed, and was not loaded into the database.`
              : `${singleInactiveInfo.label}${effSuffix} was marked Inactive because its effective date is less than the Active Crew Board date, and was not loaded into the database.`;
          setErrorMessage([initialRejectionMsg, inactiveDetail].filter(Boolean).join(' '));
        } else {
          setErrorMessage(
            [
              initialRejectionMsg,
              'No Assignment Change, New Assignment, or Abolished entries were found in that Bulletin file.',
            ]
              .filter(Boolean)
              .join(' ')
          );
        }
        return;
      }

      const parts: string[] = [];
      if (mergedCount > 0) {
        const orderNote =
          mergedLabels.length > 1
            ? ` (${mergedLabels[0]} → ${mergedLabels[mergedLabels.length - 1]})`
            : mergedLabels.length === 1
              ? ` (${mergedLabels[0]})`
              : '';
        parts.push(
          `Merged ${mergedCount} ${mergedCount === 1 ? 'bulletin' : 'bulletins'}${orderNote} into the Crew Board.`
        );
      }
      if (supersededCount > 0) {
        parts.push(
          `${supersededCount} non-revised ${supersededCount === 1 ? 'bulletin was' : 'bulletins were'} superseded by a Revised Bulletin for the same week.`
        );
      }
      const inactiveNotice =
        inactiveCount > 0
          ? `${inactiveCount} ${inactiveCount === 1 ? 'bulletin was' : 'bulletins were'} marked Inactive (effective date less than the Active Crew Board date) and not loaded into the database.`
          : null;
      if (emptyCount > 0) {
        parts.push(
          `${emptyCount} ${emptyCount === 1 ? 'file had' : 'files had'} no Assignment Change, New Assignment, or Abolished entries.`
        );
      }
      if (mergedCount > 0) {
        setStatusMessage(parts.join(' '));
        const warningMsg = [initialRejectionMsg, inactiveNotice].filter(Boolean).join(' ');
        if (warningMsg) {
          setErrorMessage(warningMsg);
        }
      } else {
        setErrorMessage(
          [initialRejectionMsg, ...parts, inactiveNotice].filter(Boolean).join(' ') ||
            'No valid bulletins were added.'
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Failed to parse Bulletin file: ${err.message}`
          : 'Failed to read Bulletin file.'
      );
    } finally {
      setParsingBulletin(false);
      setBulletinBatchLabel(null);
      setPdfProgress(null);
    }
  };

  const handleCrewBoardFilesUpload = async (
    source: DivisionId,
    fileList: FileList | File[]
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const uploadEpoch = clearEpochRef.current;
    setConfirmDeleteKey(null);
    setErrorMessage(null);
    setStatusMessage(null);

    const supported = files.filter((f) => isSupportedUploadFile(f));
    if (supported.length === 0) {
      setErrorMessage(
        'Unsupported file format. Please choose a PDF or Microsoft Word (.docx / .doc) file.'
      );
      return;
    }

    const { valid: validFiles, oversized } = splitFilesBySizeLimit(supported);
    const oversizedMsg = oversized.length > 0 ? formatOversizedFilesMessage(oversized) : null;
    if (validFiles.length === 0) {
      setErrorMessage(oversizedMsg);
      return;
    }
    if (oversizedMsg) {
      setErrorMessage(oversizedMsg);
    }

    setParsingSource(source);
    setPdfProgress({ cur: 0, total: 1 });
    try {
      const activeSummaries: string[] = [];
      const scheduledSummaries: string[] = [];
      const inactiveMessages: string[] = [];
      const rejectedMessages: string[] = [];
      let emptyCount = 0;

      const snapshotBatch = await Promise.all(
        validFiles.map((f) => snapshotUploadFile(f))
      );
      if (clearEpochRef.current !== uploadEpoch) return;

      const extractedBatch: Array<{
        file: File;
        bytes: ArrayBuffer;
        result: Awaited<ReturnType<typeof extractUploadedCrewBoardFile>>;
        effIso: string | null;
      }> = [];

      for (const { file, bytes } of snapshotBatch) {
        const result = await extractUploadedCrewBoardFile(file, (cur, total) => {
          setPdfProgress({ cur, total });
        });
        if (clearEpochRef.current !== uploadEpoch) return;
        if (result.jobs.length === 0) {
          emptyCount += 1;
          continue;
        }

        if (result.detectedDivision !== source) {
          if (result.detectedDivision) {
            rejectedMessages.push(
              `"${file.name}" is a ${DIVISIONS[result.detectedDivision].shortLabel} Crew Board and cannot be uploaded to the ${DIVISIONS[source].shortLabel} Crew Board. Please upload it under ${DIVISIONS[result.detectedDivision].shortLabel} Crew Board.`
            );
          } else {
            rejectedMessages.push(
              `Could not verify that "${file.name}" is a ${DIVISIONS[source].shortLabel} Crew Board. Only ${DIVISIONS[source].shortLabel} Crew Boards can be uploaded here.`
            );
          }
          continue;
        }

        const resolvedEff = result.effectiveDate
          ? resolveEffectiveDate('', result.effectiveDate) || result.effectiveDate
          : resolveEffectiveDate(file.name, '');
        const effIso = effectiveDateToIso(resolvedEff);
        extractedBatch.push({ file, bytes, result, effIso });
      }

      // Process newest <= today first so older files in the same batch are immediately marked Inactive,
      // followed by undated and ascending future Scheduled files.
      extractedBatch.sort((a, b) => {
        const aFuture = Boolean(a.effIso && a.effIso > todayIso);
        const bFuture = Boolean(b.effIso && b.effIso > todayIso);
        if (aFuture !== bFuture) return aFuture ? 1 : -1;
        if (aFuture && bFuture) {
          return (a.effIso || '').localeCompare(b.effIso || '');
        }
        if (a.effIso && !b.effIso) return -1;
        if (!a.effIso && b.effIso) return 1;
        return (b.effIso || '').localeCompare(a.effIso || '');
      });

      for (const { file, bytes, result } of extractedBatch) {
        const effectiveDisplay = result.effectiveDate;
        const importRes = onImportSourceJobs(source, result.jobs, 'merge', {
          effectiveDate: effectiveDisplay,
          division: DIVISIONS[source].label,
          sourceFile: file.name,
          totalPages: result.totalPages || 0,
        });

        if (importRes.outcome === 'inactive') {
          const effSuffix = importRes.effectiveDate
            ? ` (Effective ${importRes.effectiveDate})`
            : '';
          const activeNote = importRes.supersedingEffectiveDate
            ? ` (Active ${importRes.supersedingEffectiveDate})`
            : '';
          inactiveMessages.push(
            `"${file.name}"${effSuffix} was marked Inactive because its effective date is less than the Active ${DIVISIONS[source].shortLabel} Crew Board${activeNote}, and was not loaded into the database or schedule pool.`
          );
          continue;
        }

        if (clearEpochRef.current === uploadEpoch && importRes.id) {
          await saveRawSourceFile({
            category: importRes.outcome === 'scheduled' ? 'scheduled_crewboard' : 'crewboard',
            division: source,
            entryId: importRes.id,
            file,
            bytes,
          });
        }

        const desc = `${result.jobs.length} ${DIVISIONS[source].shortLabel} Crew Board jobs${
          effectiveDisplay ? ` (Effective ${effectiveDisplay})` : ''
        } from ${file.name}`;
        if (importRes.outcome === 'scheduled') {
          scheduledSummaries.push(desc);
        } else {
          activeSummaries.push(desc);
        }
      }

      const statusParts: string[] = [];
      if (activeSummaries.length > 0) {
        statusParts.push(`Loaded ${activeSummaries.join('; ')}.`);
      }
      if (scheduledSummaries.length > 0) {
        statusParts.push(
          `Scheduled ${scheduledSummaries.join('; ')} (not loaded into database until its effective date).`
        );
      }
      if (statusParts.length > 0) {
        setStatusMessage(statusParts.join(' '));
      }

      const errorParts = [
        oversizedMsg,
        ...rejectedMessages,
        ...inactiveMessages,
      ].filter(Boolean) as string[];
      if (
        activeSummaries.length === 0 &&
        scheduledSummaries.length === 0 &&
        inactiveMessages.length === 0 &&
        rejectedMessages.length === 0 &&
        emptyCount > 0
      ) {
        errorParts.push(
          'No crewboard job entries were recognized in that file. Verify it uses the standard Trainmen Crew Board format.'
        );
      }
      if (errorParts.length > 0) {
        setErrorMessage(errorParts.join(' '));
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? `Failed to parse file: ${err.message}` : 'Failed to read uploaded file.'
      );
    } finally {
      setParsingSource(null);
      setPdfProgress(null);
    }
  };

  const handleTimetableFilesUpload = async (
    source: DivisionId,
    fileList: FileList | File[]
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const uploadEpoch = clearEpochRef.current;
    setConfirmDeleteKey(null);
    setErrorMessage(null);
    setStatusMessage(null);

    const supported = files.filter((f) => isSupportedUploadFile(f));
    if (supported.length === 0) {
      setErrorMessage(
        'Unsupported file format. Please choose a PDF or Microsoft Word (.docx / .doc) file.'
      );
      return;
    }

    const { valid: validFiles, oversized } = splitFilesBySizeLimit(supported);
    const oversizedMsg = oversized.length > 0 ? formatOversizedFilesMessage(oversized) : null;
    if (validFiles.length === 0) {
      setErrorMessage(oversizedMsg);
      return;
    }
    if (oversizedMsg) {
      setErrorMessage(oversizedMsg);
    }

    setParsingTimetableSource(source);
    setPdfProgress({ cur: 0, total: 1 });
    try {
      const activeSummaries: string[] = [];
      const scheduledSummaries: string[] = [];
      const inactiveMessages: string[] = [];
      const rejectedMessages: string[] = [];
      let emptyCount = 0;

      const snapshotBatch = await Promise.all(
        validFiles.map((f) => snapshotUploadFile(f))
      );
      if (clearEpochRef.current !== uploadEpoch) return;

      const extractedBatch: Array<{
        file: File;
        bytes: ArrayBuffer;
        extracted: Awaited<ReturnType<typeof extractUploadedTimetableFile>>;
        effIso: string | null;
      }> = [];

      for (const { file, bytes } of snapshotBatch) {
        const extracted = await extractUploadedTimetableFile(file, (cur, total) => {
          setPdfProgress({ cur, total });
        });
        if (clearEpochRef.current !== uploadEpoch) return;
        const { dataset, detectedDivision } = extracted;
        if (dataset.trains.length === 0 && dataset.yardMoves.length === 0) {
          emptyCount += 1;
          continue;
        }

        if (detectedDivision !== source) {
          if (detectedDivision) {
            rejectedMessages.push(
              `"${file.name}" is a ${DIVISIONS[detectedDivision].shortLabel} Employee Schedule and cannot be uploaded to the ${DIVISIONS[source].shortLabel} Employee Schedule. Please upload it under ${DIVISIONS[detectedDivision].shortLabel} Employee Schedule.`
            );
          } else {
            rejectedMessages.push(
              `Could not verify that "${file.name}" is a ${DIVISIONS[source].shortLabel} Employee Schedule. Only ${DIVISIONS[source].shortLabel} Employee Schedules can be uploaded here.`
            );
          }
          continue;
        }

        const resolvedEff = extracted.effectiveDisplay
          ? resolveEffectiveDate('', extracted.effectiveDisplay) || extracted.effectiveDisplay
          : resolveEffectiveDate(file.name, '');
        const effIso = effectiveDateToIso(resolvedEff);
        extractedBatch.push({ file, bytes, extracted, effIso });
      }

      extractedBatch.sort((a, b) => {
        const aFuture = Boolean(a.effIso && a.effIso > todayIso);
        const bFuture = Boolean(b.effIso && b.effIso > todayIso);
        if (aFuture !== bFuture) return aFuture ? 1 : -1;
        if (aFuture && bFuture) {
          return (a.effIso || '').localeCompare(b.effIso || '');
        }
        if (a.effIso && !b.effIso) return -1;
        if (!a.effIso && b.effIso) return 1;
        return (b.effIso || '').localeCompare(a.effIso || '');
      });

      for (const { file, bytes, extracted } of extractedBatch) {
        const { dataset, effectiveDisplay } = extracted;
        const importRes = onImportTimetable(dataset, 'merge', source, {
          effectiveDate: effectiveDisplay,
        });

        if (importRes.outcome === 'inactive') {
          const effSuffix = importRes.effectiveDate
            ? ` (Effective ${importRes.effectiveDate})`
            : '';
          const activeNote = importRes.supersedingEffectiveDate
            ? ` (Active ${importRes.supersedingEffectiveDate})`
            : '';
          inactiveMessages.push(
            `"${file.name}"${effSuffix} was marked Inactive because its effective date is less than the Active ${DIVISIONS[source].shortLabel} Employee Schedule${activeNote}, and was not loaded into the database or schedule pool.`
          );
          continue;
        }

        if (clearEpochRef.current === uploadEpoch && importRes.id) {
          await saveRawSourceFile({
            category: importRes.outcome === 'scheduled' ? 'scheduled_timetable' : 'timetable',
            division: source,
            entryId: importRes.id,
            file,
            bytes,
          });
        }

        const desc = `${dataset.trains.length} ${DIVISIONS[source].shortLabel} trains and ${dataset.yardMoves.length} yard/fuel moves${
          effectiveDisplay ? ` (Effective ${effectiveDisplay})` : ''
        } from ${file.name}`;
        if (importRes.outcome === 'scheduled') {
          scheduledSummaries.push(desc);
        } else {
          activeSummaries.push(desc);
        }
      }

      const statusParts: string[] = [];
      if (activeSummaries.length > 0) {
        statusParts.push(`Loaded ${activeSummaries.join('; ')}.`);
      }
      if (scheduledSummaries.length > 0) {
        statusParts.push(
          `Scheduled ${scheduledSummaries.join('; ')} (not loaded into database until its effective date).`
        );
      }
      if (statusParts.length > 0) {
        setStatusMessage(statusParts.join(' '));
      }

      const errorParts = [
        oversizedMsg,
        ...rejectedMessages,
        ...inactiveMessages,
      ].filter(Boolean) as string[];
      if (
        activeSummaries.length === 0 &&
        scheduledSummaries.length === 0 &&
        inactiveMessages.length === 0 &&
        rejectedMessages.length === 0 &&
        emptyCount > 0
      ) {
        errorParts.push(
          'No train schedules were recognized in that file. Verify it uses the NJ TRANSIT Employee Schedule timetable layout.'
        );
      }
      if (errorParts.length > 0) {
        setErrorMessage(errorParts.join(' '));
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Failed to parse Employee Schedule: ${err.message}`
          : 'Failed to read Employee Schedule file.'
      );
    } finally {
      setParsingTimetableSource(null);
      setPdfProgress(null);
    }
  };

  const handleRosterFileUpload = async (fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) return;

    const uploadEpoch = clearEpochRef.current;
    setConfirmDeleteKey(null);
    setErrorMessage(null);
    setStatusMessage(null);

    if (rawFiles.length > MAX_ROSTER_FILES) {
      setErrorMessage('Only one Roster file can be uploaded at a time.');
      return;
    }

    const file = rawFiles[0];
    if (!isSupportedUploadFile(file)) {
      setErrorMessage(
        'Unsupported file format. Please choose a PDF or Microsoft Word (.docx / .doc) Roster file.'
      );
      return;
    }

    const { valid, oversized } = splitFilesBySizeLimit([file]);
    if (oversized.length > 0 || valid.length === 0) {
      setErrorMessage(formatOversizedFilesMessage(oversized));
      return;
    }

    if (!/roster/i.test(file.name)) {
      setErrorMessage(
        `"${file.name}" cannot be uploaded here. Roster files must include the word "roster" in the file name.`
      );
      return;
    }

    setParsingRoster(true);
    setPdfProgress({ cur: 0, total: 1 });
    try {
      const { file: snapshotFile, bytes } = await snapshotUploadFile(file);
      if (clearEpochRef.current !== uploadEpoch) return;
      const result = await extractUploadedRosterFile(snapshotFile, (cur, total) => {
        setPdfProgress({ cur, total });
      });

      if (clearEpochRef.current !== uploadEpoch) return;

      if (result.entries.length === 0) {
        setErrorMessage(
          `No roster entries (Rank, Name, Employee Number) were recognized in "${snapshotFile.name}". Verify it uses a standard seniority roster layout.`
        );
        return;
      }

      onSaveRoster({
        sourceFile: snapshotFile.name,
        title: result.title,
        totalPages: result.totalPages,
        entries: result.entries,
      });
      if (clearEpochRef.current === uploadEpoch) {
        await saveRawSourceFile({
          category: 'roster',
          entryId: ROSTER_RAW_ENTRY_ID,
          file: snapshotFile,
          bytes,
        });
      }

      setStatusMessage(
        `Loaded Roster (${result.entries.length.toLocaleString()} ${result.entries.length === 1 ? 'employee' : 'employees'}) from ${file.name}.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `Failed to parse Roster file: ${err.message}`
          : 'Failed to read Roster file.'
      );
    } finally {
      setParsingRoster(false);
      setPdfProgress(null);
    }
  };

  const renderStatusBadge = (
    status: 'active' | 'scheduled' | 'inactive'
  ) => {
    if (status === 'scheduled') {
      return (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Scheduled
        </span>
      );
    }
    if (status === 'active') {
      return (
        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
          Active
        </span>
      );
    }
    return (
      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Inactive
      </span>
    );
  };

  const renderCrewBoardSourceCard = (
    source: DivisionId,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const label = DIVISIONS[source].shortLabel;
    const src = sources[source];
    const scheduledList = scheduledCrewBoards[source];
    const inactiveList = inactiveCrewBoards[source];
    const isParsing = parsingSource === source;
    const fileCount = src.files.length;
    const loadedCrewBoardCount = fileCount + scheduledList.length;
    const hasListRows =
      src.files.length > 0 || scheduledList.length > 0 || inactiveList.length > 0;

    return (
      <div className="flex flex-col gap-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (parsingSource === null && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              handleCrewBoardFilesUpload(source, e.dataTransfer.files);
            }
          }}
          className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-950/60"
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleCrewBoardFilesUpload(source, e.target.files);
              }
              e.target.value = '';
            }}
          />
          <FileUp className="h-6 w-6 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            {label} Crew Board
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isParsing
              ? `Reading section ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
              : `${loadedCrewBoardCount} of 2 Crew Boards loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
          </p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={parsingSource !== null || isReloading}
              onClick={() => {
                setConfirmDeleteKey(null);
                inputRef.current?.click();
              }}
              className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isParsing
                ? 'Extracting...'
                : fileCount >= MAX_CREWBOARD_FILES_PER_DIVISION
                  ? `Add / Replace ${label} File`
                  : `Add ${label} File`}
            </button>
          </div>
        </div>

        {hasListRows && (
          <div className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {src.files.map((entry) => {
              const deleteKey = `crewboard-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'No Effective Date'}
                      </span>
                      {renderStatusBadge('active')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {entry.jobs.length} {entry.jobs.length === 1 ? 'job' : 'jobs'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveSourceFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed ${label} Crew Board (${entry.effectiveDate || entry.sourceFile}). Formatting kept intact.`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {scheduledList.map((entry) => {
              const deleteKey = `scheduled-crewboard-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={`scheduled_${entry.id}`}
                  className="flex flex-col gap-2 bg-amber-50/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-amber-950/15"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'Scheduled'}
                      </span>
                      {renderStatusBadge('scheduled')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Not loaded into database yet · {entry.jobCount}{' '}
                        {entry.jobCount === 1 ? 'job' : 'jobs'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveScheduledSourceFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed Scheduled ${label} Crew Board (${entry.effectiveDate || entry.sourceFile}).`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {inactiveList.map((entry) => {
              const deleteKey = `inactive-crewboard-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={`inactive_${entry.id}`}
                  className="flex flex-col gap-2 bg-slate-50/60 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-950/40"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'No Effective Date'}
                      </span>
                      {renderStatusBadge('inactive')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Not loaded into database
                        {entry.supersedingEffectiveDate
                          ? ` · Active ${entry.supersedingEffectiveDate}`
                          : ''}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveInactiveSourceFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed Inactive ${label} Crew Board (${entry.effectiveDate || entry.sourceFile}) from Config.`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderEmployeeScheduleSourceCard = (
    source: DivisionId,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const label = DIVISIONS[source].shortLabel;
    const src = timetableSources[source];
    const scheduledList = scheduledTimetables[source];
    const inactiveList = inactiveTimetables[source];
    const isParsing = parsingTimetableSource === source;
    const fileCount = src.files.length;
    const loadedTimetableCount = fileCount + scheduledList.length;
    const hasListRows =
      src.files.length > 0 || scheduledList.length > 0 || inactiveList.length > 0;

    return (
      <div className="flex flex-col gap-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (
              parsingTimetableSource === null &&
              e.dataTransfer.files &&
              e.dataTransfer.files.length > 0
            ) {
              handleTimetableFilesUpload(source, e.dataTransfer.files);
            }
          }}
          className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-950/60"
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_FILE_TYPES}
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleTimetableFilesUpload(source, e.target.files);
              }
              e.target.value = '';
            }}
          />
          <FileUp className="h-6 w-6 text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
            {label} Employee Schedule
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isParsing
              ? `Reading section ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
              : `${loadedTimetableCount} of 2 Employee Schedules loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
          </p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={parsingTimetableSource !== null || isReloading}
              onClick={() => {
                setConfirmDeleteKey(null);
                inputRef.current?.click();
              }}
              className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isParsing
                ? 'Extracting...'
                : fileCount >= MAX_TIMETABLE_FILES_PER_DIVISION
                  ? `Add / Replace ${label} File`
                  : `Add ${label} File`}
            </button>
          </div>
        </div>

        {hasListRows && (
          <div className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {src.files.map((entry) => {
              const deleteKey = `timetable-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'No Effective Date'}
                      </span>
                      {renderStatusBadge('active')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {entry.trains.length} {entry.trains.length === 1 ? 'train' : 'trains'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingTimetableSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveTimetableFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed ${label} Employee Schedule (${entry.effectiveDate || entry.sourceFile}). Formatting kept intact.`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {scheduledList.map((entry) => {
              const deleteKey = `scheduled-timetable-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={`scheduled_${entry.id}`}
                  className="flex flex-col gap-2 bg-amber-50/40 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-amber-950/15"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'Scheduled'}
                      </span>
                      {renderStatusBadge('scheduled')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Not loaded into database yet · {entry.trainCount}{' '}
                        {entry.trainCount === 1 ? 'train' : 'trains'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingTimetableSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveScheduledTimetableFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed Scheduled ${label} Employee Schedule (${entry.effectiveDate || entry.sourceFile}).`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {inactiveList.map((entry) => {
              const deleteKey = `inactive-timetable-${source}-${entry.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={`inactive_${entry.id}`}
                  className="flex flex-col gap-2 bg-slate-50/60 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-950/40"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {entry.effectiveDate
                          ? `Effective ${entry.effectiveDate}`
                          : 'No Effective Date'}
                      </span>
                      {renderStatusBadge('inactive')}
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Not loaded into database
                        {entry.supersedingEffectiveDate
                          ? ` · Active ${entry.supersedingEffectiveDate}`
                          : ''}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingTimetableSource !== null || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveInactiveTimetableFile(source, entry.id);
                            resetFileInput(inputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(
                              `Removed Inactive ${label} Employee Schedule (${entry.effectiveDate || entry.sourceFile}) from Config.`
                            );
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSingleBulletinCard = () => {
    const totalBulletinCount = bulletins.length + inactiveBulletins.length;

    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (!parsingBulletin && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleBulletinFilesUpload(e.dataTransfer.files);
          }
        }}
        className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-950/60"
      >
        <input
          ref={bulletinInputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_TYPES}
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              handleBulletinFilesUpload(e.target.files);
            }
            e.target.value = '';
          }}
        />
        <FileUp className="h-6 w-6 text-slate-400" />
        <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
          Bulletin
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {parsingBulletin
            ? `Reading ${bulletinBatchLabel ? `${bulletinBatchLabel} · ` : ''}section ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
            : `${bulletins.length} of ${MAX_BULLETINS} Bulletins loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
        </p>
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={parsingBulletin || isReloading}
            onClick={() => {
              setConfirmDeleteKey(null);
              bulletinInputRef.current?.click();
            }}
            className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {parsingBulletin
              ? 'Extracting...'
              : bulletins.length >= MAX_BULLETINS
                ? 'Replace Bulletin File'
                : 'Add Bulletin Files'}
          </button>

          {confirmDeleteKey !== 'delete-all-bulletins' ? (
            <button
              type="button"
              disabled={totalBulletinCount === 0 || parsingBulletin || isReloading}
              onClick={() => setConfirmDeleteKey('delete-all-bulletins')}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Bulletin Files
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 dark:border-red-900 dark:bg-red-950/40">
              <span className="text-xs font-medium text-red-700 dark:text-red-300">
                Delete all {totalBulletinCount} bulletin{' '}
                {totalBulletinCount === 1 ? 'file' : 'files'}?
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearAllBulletins();
                  resetFileInput(bulletinInputRef);
                  setConfirmDeleteKey(null);
                  setErrorMessage(null);
                  setStatusMessage(
                    `Deleted all ${totalBulletinCount} Bulletin ${totalBulletinCount === 1 ? 'file' : 'files'} from the Crew Board.`
                  );
                }}
                className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteKey(null)}
                className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Config Controls: Update (far left) + Time Format & Theme (right) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {confirmUpdateOpen ? (
            <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 dark:border-amber-800 dark:bg-amber-950/60">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-amber-900 dark:text-amber-200">
                <span className="whitespace-nowrap">
                  <span className="font-medium text-amber-800/80 dark:text-amber-300/80">
                    Your Version:{' '}
                  </span>
                  <span className="font-mono font-semibold">v{CURRENT_APP_VERSION}</span>
                </span>
                <span aria-hidden="true" className="text-amber-400 dark:text-amber-700">
                  •
                </span>
                <span className="whitespace-nowrap">
                  <span className="font-medium text-amber-800/80 dark:text-amber-300/80">
                    Latest Version:{' '}
                  </span>
                  <span className="font-mono font-semibold">
                    {remoteVersion
                      ? `v${remoteVersion}`
                      : isCheckingUpdate
                        ? 'Checking...'
                        : typeof navigator !== 'undefined' && navigator.onLine === false
                          ? 'Offline'
                          : 'Unavailable'}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isUpdatingApp}
                  onClick={() => void handleConfirmAppUpdate()}
                  className="inline-flex h-7 items-center gap-1.5 rounded bg-amber-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isUpdatingApp ? 'animate-spin' : ''}`} />
                  {isUpdatingApp ? 'Updating...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  disabled={isUpdatingApp}
                  onClick={() => setConfirmUpdateOpen(false)}
                  className="inline-flex h-7 items-center rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={isUpdatingApp}
              onClick={() => {
                setErrorMessage(null);
                setStatusMessage(null);
                setConfirmUpdateOpen(true);
                void onCheckAppUpdate?.();
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 ${
                updateAvailable
                  ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isUpdatingApp ? 'animate-spin' : ''}`} />
              <span>Update</span>
              {updateAvailable && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400"
                />
              )}
            </button>
          )}
          <a
            href="https://utulocal60.com/daily-docs/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>utulocal60</span>
            <ExternalLink className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
          </a>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Time Format
            </span>
            <div
              role="group"
              aria-label="Time display format"
              className="inline-flex h-9 items-center rounded-md border border-slate-300 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <button
                type="button"
                aria-pressed={timeFormat === '12h'}
                onClick={() => setTimeFormat('12h')}
                className={`h-full rounded px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  timeFormat === '12h'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                12 hr
              </button>
              <button
                type="button"
                aria-pressed={timeFormat === '24h'}
                onClick={() => setTimeFormat('24h')}
                className={`h-full rounded px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  timeFormat === '24h'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                24 hr
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Theme
            </span>
            <ThemeColorButton
              prefs={themeColorPrefs}
              darkMode={darkMode}
              onChangePrefs={onChangeThemeColorPrefs}
              onChangeDarkMode={onChangeDarkMode}
              open={colorModalOpen}
              onOpenChange={onColorModalOpenChange}
            />
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {errorMessage}
        </div>
      )}

      {/* Active Crew Board Sources (Hoboken + Newark -> One Pooled Resource, Active File Only) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Crew Board
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderCrewBoardSourceCard('hoboken', hobokenPdfInputRef)}
          {renderCrewBoardSourceCard('newark', newarkPdfInputRef)}
        </div>
      </section>

      {/* Active Employee Schedule Sources (Hoboken + Newark -> One Pooled Resource, Active File Only) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Employee Schedule
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderEmployeeScheduleSourceCard('hoboken', hobokenTimetableInputRef)}
          {renderEmployeeScheduleSourceCard('newark', newarkTimetableInputRef)}
        </div>
      </section>

      {/* Bulletin Source (Single Source Merging into Crew Board by A-BT Bulletin Number) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Bulletin{' '}
          <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
            (Ensure all relevant Bulletins are uploaded)
          </span>
        </h3>

        <div className="mt-4">{renderSingleBulletinCard()}</div>

        {(bulletins.length > 0 || inactiveBulletins.length > 0) && (
          <div className="mt-4 divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {(() => {
              const highestActiveId =
                bulletins.find((entry) => isBulletinAnyJobActiveAt(entry))?.id || null;
              return bulletins.map((b, idx) => {
                const label = formatBulletinLabel(
                  b.bulletinNumber,
                  b.sourceFile,
                  b.bulletinCode,
                  b.isRevised
                );
                const effective =
                  resolveBulletinEffectiveFromFilename(b.sourceFile).effectiveDate ||
                  (b.effectiveIsoDate ? isoDateToUs(b.effectiveIsoDate) : '') ||
                  b.effectiveDate ||
                  '';
                const inEffectNow = isBulletinAnyJobActiveAt(b);
                const isHighestActive = b.id === highestActiveId;
                const deleteKey = `bulletin-item-${b.id}`;
                const isConfirming = confirmDeleteKey === deleteKey;
                const nextActiveFallback = bulletins
                  .slice(idx + 1)
                  .find((entry) => isBulletinAnyJobActiveAt(entry));

                return (
                  <div
                    key={b.id}
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                          {label}
                          {effective ? ` is Effective ${effective}` : ''}
                        </span>
                        {isHighestActive ? (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            Highest Active
                          </span>
                        ) : inEffectNow ? (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            Active
                          </span>
                        ) : (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Scheduled
                          </span>
                        )}
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {formatBulletinActionSummary(b.jobs)}
                          {b.expiresDate ? ` · Expires ${b.expiresDate}` : ''}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                        {b.sourceFile}
                      </p>
                    </div>

                    <div className="shrink-0">
                      {!isConfirming ? (
                        <button
                          type="button"
                          disabled={parsingBulletin || isReloading}
                          onClick={() => setConfirmDeleteKey(deleteKey)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                          <button
                            type="button"
                            onClick={() => {
                              onRemoveBulletin(b.id);
                              resetFileInput(bulletinInputRef);
                              setConfirmDeleteKey(null);
                              setErrorMessage(null);
                              if (isHighestActive && nextActiveFallback) {
                                const nextLabel = formatBulletinLabel(
                                  nextActiveFallback.bulletinNumber,
                                  nextActiveFallback.sourceFile,
                                  nextActiveFallback.bulletinCode,
                                  nextActiveFallback.isRevised
                                );
                                setStatusMessage(
                                  `Removed ${label}. ${nextLabel} is now merged into the Crew Board.`
                                );
                              } else {
                                setStatusMessage(`Removed ${label} from the Crew Board.`);
                              }
                            }}
                            className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                          >
                            Confirm Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              });
            })()}
            {inactiveBulletins.map((b) => {
              const label = formatBulletinLabel(
                b.bulletinNumber,
                b.sourceFile,
                b.bulletinCode,
                b.isRevised
              );
              const effective =
                resolveBulletinEffectiveFromFilename(b.sourceFile).effectiveDate ||
                (b.effectiveIsoDate ? isoDateToUs(b.effectiveIsoDate) : '') ||
                b.effectiveDate ||
                '';
              const deleteKey = `inactive-bulletin-item-${b.id}`;
              const isConfirming = confirmDeleteKey === deleteKey;

              return (
                <div
                  key={`inactive_${b.id}`}
                  className="flex flex-col gap-2 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-slate-950/40"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-600 dark:text-slate-300">
                        {label}
                        {effective ? ` is Effective ${effective}` : ''}
                      </span>
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Inactive
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Not loaded into database
                        {b.supersedingCrewBoardDate
                          ? ` · Active Crew Board ${b.supersedingCrewBoardDate}`
                          : b.expiresDate
                            ? ` · Expired ${b.expiresDate}`
                            : ''}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                      {b.sourceFile}
                    </p>
                  </div>

                  <div className="shrink-0">
                    {!isConfirming ? (
                      <button
                        type="button"
                        disabled={parsingBulletin || isReloading}
                        onClick={() => setConfirmDeleteKey(deleteKey)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveInactiveBulletin(b.id);
                            resetFileInput(bulletinInputRef);
                            setConfirmDeleteKey(null);
                            setErrorMessage(null);
                            setStatusMessage(`Removed Inactive ${label} from Config.`);
                          }}
                          className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                        >
                          Confirm Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Roster Source (Single File, Stored Separately) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Roster
        </h3>

        <div className="mt-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (!parsingRoster && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleRosterFileUpload(e.dataTransfer.files);
              }
            }}
            className="flex flex-col items-center justify-center rounded-md border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-950/60"
          >
            <input
              ref={rosterInputRef}
              type="file"
              accept={ACCEPTED_FILE_TYPES}
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleRosterFileUpload(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <FileUp className="h-6 w-6 text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
              Roster
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {parsingRoster
                ? `Reading page ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
                : `${roster ? 1 : 0} of ${MAX_ROSTER_FILES} Roster loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB`}
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={parsingRoster || isReloading}
                onClick={() => {
                  setConfirmDeleteKey(null);
                  rosterInputRef.current?.click();
                }}
                className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {parsingRoster
                  ? 'Extracting...'
                  : roster
                    ? 'Replace Roster File'
                    : 'Add Roster File'}
              </button>
            </div>
          </div>
        </div>

        {roster && (
          <div className="mt-4 rounded-md border border-slate-200 dark:border-slate-800">
            <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                    {roster.title || 'Seniority Roster'}
                  </span>
                  <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                    Active
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {roster.entries.length.toLocaleString()}{' '}
                    {roster.entries.length === 1 ? 'employee' : 'employees'}
                  </span>
                </div>
                <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                  {roster.sourceFile}
                </p>
              </div>

              <div className="shrink-0">
                {confirmDeleteKey !== 'roster-item' ? (
                  <button
                    type="button"
                    disabled={parsingRoster || isReloading}
                    onClick={() => setConfirmDeleteKey('roster-item')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2 py-1 dark:border-red-900 dark:bg-red-950/40">
                    <button
                      type="button"
                      onClick={() => {
                        onRemoveRoster();
                        resetFileInput(rosterInputRef);
                        setConfirmDeleteKey(null);
                        setErrorMessage(null);
                        setStatusMessage('Removed Roster file and cleared all stored Roster data.');
                      }}
                      className="rounded bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
                    >
                      Confirm Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(null)}
                      className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Reload All Upload Files */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Reload All Upload Files
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isReloading
                ? reloadProgress
                  ? `Reloading file ${reloadProgress.current} of ${reloadProgress.total} (${reloadProgress.fileName})...`
                  : 'Reloading uploaded files from local storage...'
                : totalLoadedCount > 0
                  ? `Re-read and reprocess all ${totalLoadedCount} loaded ${totalLoadedCount === 1 ? 'file' : 'files'} (Crew Boards, Employee Schedules, Bulletins, and Roster) from local storage.`
                  : 'No uploaded files are currently stored locally.'}
            </p>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              disabled={totalLoadedCount === 0 || isAnyFileOpBusy}
              onClick={handleReloadAllFiles}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-blue-300 bg-white px-3.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50 disabled:pointer-events-none disabled:opacity-45 dark:border-blue-900/70 dark:bg-slate-900 dark:text-blue-400 dark:hover:bg-blue-950/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isReloading ? 'animate-spin' : ''}`} />
              {isReloading ? 'Reloading...' : 'Reload All Files'}
            </button>
          </div>
        </div>
      </section>

      {/* Delete All Uploaded Files */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Delete All Uploaded Files
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {totalStoredFilesCount > 0
                ? `Remove all ${totalStoredFilesCount} loaded ${totalStoredFilesCount === 1 ? 'file' : 'files'} (Crew Boards, Employee Schedules, Bulletins, and Roster) from local storage.`
                : 'No uploaded files are currently stored locally.'}
            </p>
          </div>

          <div className="shrink-0">
            {confirmDeleteKey !== 'delete-all-uploads' ? (
              <button
                type="button"
                disabled={totalStoredFilesCount === 0 || isAnyFileOpBusy}
                onClick={() => setConfirmDeleteKey('delete-all-uploads')}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All Files
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 dark:border-red-900 dark:bg-red-950/40">
                <span className="text-xs font-medium text-red-700 dark:text-red-300">
                  Delete all {totalStoredFilesCount} {totalStoredFilesCount === 1 ? 'file' : 'files'}?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearEpochRef.current += 1;
                    onClearAllUploads();
                    resetAllFileInputs();
                    setConfirmDeleteKey(null);
                    setErrorMessage(null);
                    setStatusMessage(
                      'Deleted all uploaded Crew Board, Employee Schedule, Bulletin, and Roster files.'
                    );
                  }}
                  className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                >
                  Confirm Delete All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteKey(null)}
                  className="px-1.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
});
