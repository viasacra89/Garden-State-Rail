import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  Trash2,
} from 'lucide-react';
import {
  CrewBoardMeta,
  CrewBulletinEntry,
  CrewJob,
  DIVISIONS,
  DivisionId,
  TimetableDataset,
} from '../types/schedule';
import {
  CrewBoardSourceState,
  MAX_BULLETINS,
  MAX_CREWBOARD_FILES_PER_DIVISION,
  MergeBulletinOutcome,
  compareBulletinsAscending,
  isBulletinAnyJobActiveAt,
  isSameBulletinWeek,
} from '../hooks/useCrewBoardStore';
import {
  MAX_TIMETABLE_FILES_PER_DIVISION,
  TimetableSourceState,
} from '../hooks/useTimetableStore';
import { MAX_ROSTER_FILES, SaveRosterPayload } from '../hooks/useRosterStore';
import { RosterDocument } from '../types/roster';
import { isSupportedUploadFile, isWordFile } from '../utils/uploadFileTypes';
import {
  computeTwoSundaysAfterDate,
  extractBulletinExpirationIso,
  extractBulletinNumber,
  formatBulletinLabel,
  isRevisedBulletinFilename,
  parseBulletinCode,
  parseStrictBulletinFilename,
  validateBulletinFilename,
} from '../utils/bulletinNumber';
import {
  effectiveDateToIso,
  isoDateToUs,
  resolveEffectiveDate,
} from '../utils/effectiveDate';
import { detectCrewBoardDivision } from '../utils/crewboardParser';
import { detectTimetableDivision } from '../utils/timetableParser';

const ACCEPTED_FILE_TYPES =
  '.pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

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
  timetableSources: Record<DivisionId, TimetableSourceState>;
  bulletins: CrewBulletinEntry[];
  roster: RosterDocument | null;
  todayIso: string;
  onImportSourceJobs: (
    source: DivisionId,
    incoming: CrewJob[],
    mode: 'merge' | 'replace',
    newMeta?: Partial<CrewBoardMeta>,
    options?: { replaceFileId?: string }
  ) => void;
  onImportTimetable: (
    incoming: TimetableDataset,
    mode: 'merge' | 'replace',
    division?: DivisionId,
    options?: { effectiveDate?: string; replaceFileId?: string }
  ) => void;
  onMergeBulletin: (
    entry: Omit<CrewBulletinEntry, 'id' | 'uploadedAt'>,
    options?: { replaceBulletinId?: string }
  ) => MergeBulletinOutcome;
  onRemoveBulletin: (bulletinId: string) => void;
  onRemoveSourceFile: (source: DivisionId, fileId: string) => void;
  onRemoveTimetableFile: (source: DivisionId, fileId: string) => void;
  onSaveRoster: (payload: SaveRosterPayload) => void;
  onRemoveRoster: () => void;
  onClearAllUploads: () => void;
}

export const ImportExportView: React.FC<ImportExportViewProps> = React.memo(({
  sources,
  timetableSources,
  bulletins,
  roster,
  todayIso,
  onImportSourceJobs,
  onImportTimetable,
  onMergeBulletin,
  onRemoveBulletin,
  onRemoveSourceFile,
  onRemoveTimetableFile,
  onSaveRoster,
  onRemoveRoster,
  onClearAllUploads,
}) => {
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
  const clearEpochRef = useRef(0);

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
    timetableSources.hoboken.files.length +
    timetableSources.newark.files.length +
    bulletins.length +
    (roster ? 1 : 0);

  React.useEffect(() => {
    if (totalLoadedCount === 0 && confirmDeleteKey) {
      setConfirmDeleteKey(null);
    }
  }, [totalLoadedCount, confirmDeleteKey]);

  const formatBulletinActionSummary = (jobs: CrewJob[]) => {
    const changes = jobs.filter((j) => j.bulletinAction === 'ASSIGNMENT_CHANGE').length;
    const added = jobs.filter((j) => j.bulletinAction === 'NEW_ASSIGNMENT').length;
    const parts: string[] = [];
    if (changes > 0) {
      parts.push(`${changes} ${changes === 1 ? 'Assignment Change' : 'Assignment Changes'}`);
    }
    if (added > 0) {
      parts.push(`${added} ${added === 1 ? 'New Assignment' : 'New Assignments'}`);
    }
    if (parts.length === 0) {
      parts.push(`${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}`);
    }
    return parts.join(' · ');
  };

  const parseSingleBulletinFile = async (file: File) => {
    const result = isWordFile(file)
      ? await (await import('../utils/wordBrowserExtractor')).extractBulletinFromWordFile(
          file,
          (cur, total) => {
            setPdfProgress({ cur, total });
          }
        )
      : await (await import('../utils/pdfBrowserExtractor')).extractBulletinFromPdfFile(
          file,
          (cur, total) => {
            setPdfProgress({ cur, total });
          }
        );

    if (result.jobs.length === 0) {
      return null;
    }

    const docHints = [
      ...(result.documentHints || []),
      result.division || '',
      ...result.jobs.flatMap((j) => j.notes || []),
    ].filter(Boolean);
    const parsedABT =
      parseStrictBulletinFilename(file.name) || parseBulletinCode(file.name, docHints);
    const fallbackNum = parsedABT ? null : extractBulletinNumber(file.name, docHints);
    const expiresDateIso = extractBulletinExpirationIso(file.name, docHints) || '';

    let effectiveDate = '';
    let effectiveIsoDate: string | null = null;
    if (parsedABT) {
      effectiveDate = parsedABT.effectiveDisplay;
      effectiveIsoDate = parsedABT.effectiveIsoDate;
    } else {
      const rawDate = resolveEffectiveDate(file.name, result.effectiveDate);
      const twoSun = rawDate ? computeTwoSundaysAfterDate(rawDate) : null;
      if (twoSun) {
        effectiveDate = twoSun.effectiveDisplay;
        effectiveIsoDate = twoSun.effectiveIsoDate;
      } else {
        effectiveDate = rawDate;
        effectiveIsoDate = effectiveDateToIso(rawDate);
      }
    }

    const divUpper = (result.division || '').toUpperCase();
    const fileUpper = file.name.toUpperCase();
    const divisionHint: DivisionId | null =
      divUpper.includes('NEWARK') || /\b(NWK|NEWARK)\b/.test(fileUpper)
        ? 'newark'
        : divUpper.includes('HOBOKEN') || /\b(HOB|HOBOKEN)\b/.test(fileUpper)
          ? 'hoboken'
          : null;

    // Keep each entry's effective date from its Assignment Change / New Assignment line;
    // only fall back to the Bulletin-level date when no date appeared on that line.
    const jobsWithEffectiveDate = result.jobs.map((j) => {
      const jobIso = j.effectiveIsoDate || effectiveDateToIso(j.effectiveDate) || effectiveIsoDate;
      const jobEff = j.effectiveDate || (jobIso ? isoDateToUs(jobIso) : '') || effectiveDate;
      return {
        ...j,
        effectiveDate: jobEff,
        effectiveIsoDate: jobIso,
      };
    });

    return {
      sourceFile: file.name,
      bulletinCode: parsedABT ? parsedABT.code : null,
      bulletinNumber: parsedABT ? parsedABT.sortNumber : fallbackNum,
      isRevised: isRevisedBulletinFilename(file.name),
      bulletinCodeInput: parsedABT
        ? parsedABT.code
        : fallbackNum !== null
          ? String(fallbackNum)
          : '',
      effectiveDate,
      effectiveIsoDate,
      expiresDateIso,
      divisionHint,
      jobs: jobsWithEffectiveDate,
      assignmentChangeCount: result.assignmentChangeCount,
      newAssignmentCount: result.newAssignmentCount,
      skippedCount: result.skippedCount,
      totalPages: result.totalPages,
    };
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
      const parsedItems: Array<NonNullable<Awaited<ReturnType<typeof parseSingleBulletinFile>>>> =
        [];
      let emptyCount = 0;

      for (let i = 0; i < validFiles.length; i++) {
        const f = validFiles[i];
        setBulletinBatchLabel(
          validFiles.length > 1 ? `file ${i + 1} of ${validFiles.length}` : null
        );
        const parsed = await parseSingleBulletinFile(f);
        if (clearEpochRef.current !== uploadEpoch) return;
        if (!parsed) {
          emptyCount += 1;
          continue;
        }
        parsedItems.push(parsed);
      }
      if (clearEpochRef.current !== uploadEpoch) return;

      // Sort parsed bulletins strictly from lowest to highest (including bulletin numbers
      // discovered inside PDF/Word document headers), with revised after non-revised for the same week.
      parsedItems.sort((a, b) =>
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
      let expiredCount = 0;
      let supersededCount = 0;
      const mergedLabels: string[] = [];
      let singleMergedSummary: {
        label: string;
        summary: string;
        inEffectNow: boolean;
        effectiveDisplay: string;
      } | null = null;
      let singleExpiredLabel: string | null = null;
      let singleSupersededLabel: string | null = null;

      for (const parsed of parsedItems) {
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
            (other) =>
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

        const outcome: MergeBulletinOutcome = supersededInBatch
          ? 'superseded'
          : onMergeBulletin(payload);

        if (outcome === 'expired') {
          expiredCount += 1;
          if (validFiles.length === 1) singleExpiredLabel = label;
        } else if (outcome === 'superseded') {
          supersededCount += 1;
          if (validFiles.length === 1) singleSupersededLabel = label;
        } else {
          mergedCount += 1;
          mergedLabels.push(label);
          if (validFiles.length === 1) {
            const inEffectNow = isBulletinAnyJobActiveAt({
              ...payload,
              id: '',
              uploadedAt: '',
            });
            const earliestJobEff = parsed.jobs.map((j) => j.effectiveDate).filter(Boolean)[0];
            singleMergedSummary = {
              label,
              summary: formatBulletinActionSummary(parsed.jobs),
              inEffectNow,
              effectiveDisplay: earliestJobEff || parsed.effectiveDate,
            };
          }
        }
      }

      if (validFiles.length === 1) {
        if (singleMergedSummary) {
          setStatusMessage(
            singleMergedSummary.inEffectNow
              ? `Merged ${singleMergedSummary.label} (${singleMergedSummary.summary}) into the Crew Board.`
              : `Merged ${singleMergedSummary.label} (${singleMergedSummary.summary}) — takes effect ${singleMergedSummary.effectiveDisplay}.`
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
        } else if (singleExpiredLabel) {
          setErrorMessage(
            [
              initialRejectionMsg,
              `${singleExpiredLabel} was not added because its effective date is no longer in effect.`,
            ]
              .filter(Boolean)
              .join(' ')
          );
        } else {
          setErrorMessage(
            [
              initialRejectionMsg,
              'No Assignment Change or New Assignment entries were found in that Bulletin file.',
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
      if (expiredCount > 0) {
        parts.push(
          `${expiredCount} ${expiredCount === 1 ? 'bulletin was' : 'bulletins were'} removed because the effective date is no longer in effect.`
        );
      }
      if (emptyCount > 0) {
        parts.push(
          `${emptyCount} ${emptyCount === 1 ? 'file had' : 'files had'} no Assignment Change or New Assignment entries.`
        );
      }
      if (mergedCount > 0) {
        setStatusMessage(parts.join(' '));
        if (initialRejectionMsg) {
          setErrorMessage(initialRejectionMsg);
        }
      } else {
        setErrorMessage(
          [initialRejectionMsg, parts.join(' ') || 'No valid bulletins were added.']
            .filter(Boolean)
            .join(' ')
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
    const files = Array.from(fileList).slice(0, MAX_CREWBOARD_FILES_PER_DIVISION);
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
      const savedSummaries: string[] = [];
      const rejectedMessages: string[] = [];
      let emptyCount = 0;

      for (const file of validFiles) {
        const result = isWordFile(file)
          ? await (await import('../utils/wordBrowserExtractor')).extractCrewBoardFromWordFile(
              file,
              (cur, total) => {
                setPdfProgress({ cur, total });
              }
            )
          : await (await import('../utils/pdfBrowserExtractor')).extractCrewBoardFromPdfFile(
              file,
              (cur, total) => {
                setPdfProgress({ cur, total });
              }
            );
        if (clearEpochRef.current !== uploadEpoch) return;
        if (result.jobs.length === 0) {
          emptyCount += 1;
          continue;
        }

        const detectedDivision = detectCrewBoardDivision({
          parsedDivision: result.division,
          jobs: result.jobs,
          fileName: file.name,
        });
        if (detectedDivision !== source) {
          if (detectedDivision) {
            rejectedMessages.push(
              `"${file.name}" is a ${DIVISIONS[detectedDivision].shortLabel} Crew Board and cannot be uploaded to the ${DIVISIONS[source].shortLabel} Crew Board. Please upload it under ${DIVISIONS[detectedDivision].shortLabel} Crew Board.`
            );
          } else {
            rejectedMessages.push(
              `Could not verify that "${file.name}" is a ${DIVISIONS[source].shortLabel} Crew Board. Only ${DIVISIONS[source].shortLabel} Crew Boards can be uploaded here.`
            );
          }
          continue;
        }

        const rawEff = resolveEffectiveDate(file.name, result.effectiveDate);
        const effIso = effectiveDateToIso(rawEff);
        const effectiveDisplay = effIso ? isoDateToUs(effIso) : rawEff;

        onImportSourceJobs(source, result.jobs, 'merge', {
          effectiveDate: effectiveDisplay,
          division: DIVISIONS[source].label,
          sourceFile: file.name,
          totalPages: result.totalPages || 0,
        });

        savedSummaries.push(
          `${result.jobs.length} ${DIVISIONS[source].shortLabel} Crew Board jobs${
            effectiveDisplay ? ` (Effective ${effectiveDisplay})` : ''
          } from ${file.name}`
        );
      }

      if (savedSummaries.length > 0) {
        setStatusMessage(`Loaded ${savedSummaries.join('; ')}.`);
      }

      const errorParts = [oversizedMsg, ...rejectedMessages].filter(Boolean) as string[];
      if (savedSummaries.length === 0 && rejectedMessages.length === 0 && emptyCount > 0) {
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
    const files = Array.from(fileList).slice(0, MAX_TIMETABLE_FILES_PER_DIVISION);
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
      const savedSummaries: string[] = [];
      const rejectedMessages: string[] = [];
      let emptyCount = 0;

      for (const file of validFiles) {
        const result = isWordFile(file)
          ? await (await import('../utils/wordBrowserExtractor')).extractEmployeeScheduleFromWordFile(
              file,
              (cur, total) => {
                setPdfProgress({ cur, total });
              }
            )
          : await (await import('../utils/pdfBrowserExtractor')).extractEmployeeScheduleFromPdfFile(
              file,
              (cur, total) => {
                setPdfProgress({ cur, total });
              }
            );
        if (clearEpochRef.current !== uploadEpoch) return;
        if (result.trains.length === 0 && result.yardMoves.length === 0) {
          emptyCount += 1;
          continue;
        }

        const detectedDivision = detectTimetableDivision({
          dataset: result,
          fileName: file.name,
        });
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

        const rawEff = resolveEffectiveDate(file.name, result.meta.effectiveDate);
        const effIso = effectiveDateToIso(rawEff);
        const effectiveDisplay = effIso ? isoDateToUs(effIso) : rawEff;

        const dataset: TimetableDataset = {
          ...result,
          meta: {
            ...result.meta,
            effectiveDate: effectiveDisplay || result.meta.effectiveDate,
            sourceFile: file.name,
          },
        };

        onImportTimetable(dataset, 'merge', source, {
          effectiveDate: effectiveDisplay || result.meta.effectiveDate,
        });

        savedSummaries.push(
          `${dataset.trains.length} ${DIVISIONS[source].shortLabel} trains and ${dataset.yardMoves.length} yard/fuel moves${
            effectiveDisplay ? ` (Effective ${effectiveDisplay})` : ''
          } from ${file.name}`
        );
      }

      if (savedSummaries.length > 0) {
        setStatusMessage(`Loaded ${savedSummaries.join('; ')}.`);
      }

      const errorParts = [oversizedMsg, ...rejectedMessages].filter(Boolean) as string[];
      if (savedSummaries.length === 0 && rejectedMessages.length === 0 && emptyCount > 0) {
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
      const result = isWordFile(file)
        ? await (await import('../utils/wordBrowserExtractor')).extractRosterFromWordFile(
            file,
            (cur, total) => {
              setPdfProgress({ cur, total });
            }
          )
        : await (await import('../utils/pdfBrowserExtractor')).extractRosterFromPdfFile(
            file,
            (cur, total) => {
              setPdfProgress({ cur, total });
            }
          );

      if (clearEpochRef.current !== uploadEpoch) return;

      if (result.entries.length === 0) {
        setErrorMessage(
          `No roster entries (Rank, Name, Employee Number) were recognized in "${file.name}". Verify it uses a standard seniority roster layout.`
        );
        return;
      }

      onSaveRoster({
        sourceFile: file.name,
        title: result.title,
        totalPages: result.totalPages,
        entries: result.entries,
      });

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
    effectiveIsoDate: string | null,
    isActiveFile: boolean
  ) => {
    if (effectiveIsoDate && effectiveIsoDate > todayIso) {
      return (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Scheduled
        </span>
      );
    }
    if (isActiveFile) {
      return (
        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
          Active
        </span>
      );
    }
    return (
      <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
        Previous
      </span>
    );
  };

  const renderCrewBoardSourceCard = (
    source: DivisionId,
    inputRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const label = DIVISIONS[source].shortLabel;
    const src = sources[source];
    const isParsing = parsingSource === source;
    const fileCount = src.files.length;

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
            {label} Crew Board (PDF / Word)
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isParsing
              ? `Reading section ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
              : `${fileCount} of ${MAX_CREWBOARD_FILES_PER_DIVISION} files loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
          </p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={parsingSource !== null}
              onClick={() => {
                setConfirmDeleteKey(null);
                inputRef.current?.click();
              }}
              className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isParsing
                ? 'Extracting...'
                : fileCount >= MAX_CREWBOARD_FILES_PER_DIVISION
                  ? `Replace ${label} File`
                  : `Add ${label} File`}
            </button>
          </div>
        </div>

        {src.files.length > 0 && (
          <div className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {src.files.map((entry) => {
              const isActive = entry.id === src.activeFileId;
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
                      {renderStatusBadge(entry.effectiveIsoDate, isActive)}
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
                        disabled={parsingSource !== null}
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
    const isParsing = parsingTimetableSource === source;
    const fileCount = src.files.length;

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
            {label} Employee Schedule (PDF / Word)
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {isParsing
              ? `Reading section ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
              : `${fileCount} of ${MAX_TIMETABLE_FILES_PER_DIVISION} files loaded · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
          </p>
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={parsingTimetableSource !== null}
              onClick={() => {
                setConfirmDeleteKey(null);
                inputRef.current?.click();
              }}
              className="h-9 rounded-md bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isParsing
                ? 'Extracting...'
                : fileCount >= MAX_TIMETABLE_FILES_PER_DIVISION
                  ? `Replace ${label} File`
                  : `Add ${label} File`}
            </button>
          </div>
        </div>

        {src.files.length > 0 && (
          <div className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {src.files.map((entry) => {
              const isActive = entry.id === src.activeFileId;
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
                      {renderStatusBadge(entry.effectiveIsoDate, isActive)}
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
                        disabled={parsingTimetableSource !== null}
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
          </div>
        )}
      </div>
    );
  };

  const renderSingleBulletinCard = () => {
    const activeList = bulletins.filter((b) => isBulletinAnyJobActiveAt(b));
    const highestActive = activeList[0] || bulletins[0] || null;
    const highestLabel = highestActive
      ? formatBulletinLabel(
          highestActive.bulletinNumber,
          highestActive.sourceFile,
          highestActive.bulletinCode,
          highestActive.isRevised
        )
      : '';
    const highestEffective =
      highestActive?.effectiveDate ||
      highestActive?.jobs.map((j) => j.effectiveDate).find(Boolean) ||
      '';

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
            : highestActive
              ? `${bulletins.length} of ${MAX_BULLETINS} bulletins loaded · ${activeList.length > 0 ? 'Active' : 'Scheduled'}: ${highestLabel}${highestEffective ? ` · Effective ${highestEffective}` : ''} · Format: WW-YYT or Bulletin WW-YYT · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`
              : `0 of ${MAX_BULLETINS} bulletins loaded · Format: WW-YYT or Bulletin WW-YYT · Max ${MAX_SOURCE_FILE_SIZE_MB} MB each`}
        </p>
        <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={parsingBulletin}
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
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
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

      {/* Pooled Crew Board Sources (Hoboken + Newark -> One Pooled Resource, 2 Files per Division) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Crew Board Sources (PDF / Word)
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderCrewBoardSourceCard('hoboken', hobokenPdfInputRef)}
          {renderCrewBoardSourceCard('newark', newarkPdfInputRef)}
        </div>
      </section>

      {/* Pooled Employee Schedule Sources (Hoboken + Newark -> One Pooled Resource, 2 Files per Division) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Employee Schedule Sources (PDF / Word)
        </h3>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {renderEmployeeScheduleSourceCard('hoboken', hobokenTimetableInputRef)}
          {renderEmployeeScheduleSourceCard('newark', newarkTimetableInputRef)}
        </div>
      </section>

      {/* Bulletin Source (Single Source Merging into Crew Board by A-BT Bulletin Number) */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-semibold text-slate-900 dark:text-white">
          Bulletin
        </h3>

        <div className="mt-4">{renderSingleBulletinCard()}</div>

        {bulletins.length > 0 && (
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
                const jobEffDates = Array.from(
                  new Set(b.jobs.map((j) => j.effectiveDate).filter(Boolean))
                );
                const effective =
                  jobEffDates.length > 0
                    ? jobEffDates.join(', ')
                    : b.effectiveDate || resolveEffectiveDate(b.sourceFile, '');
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
                        </span>
                        {isHighestActive ? (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            Highest Active
                          </span>
                        ) : !inEffectNow ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Scheduled
                          </span>
                        ) : null}
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {formatBulletinActionSummary(b.jobs)}
                          {effective ? ` · Effective ${effective}` : ''}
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
                          disabled={parsingBulletin}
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
              Roster (PDF / Word)
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {parsingRoster
                ? `Reading page ${pdfProgress?.cur || 0} of ${pdfProgress?.total || 0}...`
                : `${roster ? 1 : 0} of ${MAX_ROSTER_FILES} file loaded · Filename must include "roster" · Max ${MAX_SOURCE_FILE_SIZE_MB} MB`}
            </p>
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={parsingRoster}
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
                    disabled={parsingRoster}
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

      {/* Delete All Uploaded Files */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Delete All Uploaded Files
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {totalLoadedCount > 0
                ? `Remove all ${totalLoadedCount} loaded ${totalLoadedCount === 1 ? 'file' : 'files'} (Crew Boards, Employee Schedules, Bulletins, and Roster) from local storage.`
                : 'No uploaded files are currently stored locally.'}
            </p>
          </div>

          <div className="shrink-0">
            {confirmDeleteKey !== 'delete-all-uploads' ? (
              <button
                type="button"
                disabled={
                  totalLoadedCount === 0 ||
                  parsingSource !== null ||
                  parsingTimetableSource !== null ||
                  parsingBulletin ||
                  parsingRoster
                }
                onClick={() => setConfirmDeleteKey('delete-all-uploads')}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-45 dark:border-red-900/70 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All Files
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-1.5 dark:border-red-900 dark:bg-red-950/40">
                <span className="text-xs font-medium text-red-700 dark:text-red-300">
                  Delete all {totalLoadedCount} {totalLoadedCount === 1 ? 'file' : 'files'}?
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
