import {
  DivisionId,
  TimetableDataset,
  TrainDirection,
  TrainLineGroup,
  TrainSchedule,
  TrainServiceType,
  TrainStop,
  YardFuelMove,
} from '../types/schedule';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width?: number;
}

export interface PdfPageItems {
  pageNumber: number;
  items: PdfTextItem[];
}

export const STOP_PREFIX_LEGEND: { code: string; label: string; description: string }[] = [
  { code: 'S', label: 'Regular Stop', description: 'Stop to receive and discharge passengers.' },
  {
    code: 'S*',
    label: 'Regular Stop (Early)',
    description: 'Stop to receive and discharge passengers. May leave up to 3 minutes ahead of schedule.',
  },
  {
    code: 'L',
    label: 'Leave Early / Protect',
    description: 'Stop to receive and discharge passengers. May leave up to 3 minutes ahead of schedule. Connections must be protected.',
  },
  {
    code: 'LV',
    label: 'Exact Crew Departure',
    description:
      'Stop to receive and discharge passengers. Departs at the exact time listed (public timetable shows 1 minute earlier; crews must use this time).',
  },
  { code: 'A', label: 'Arrival', description: 'Arrival time at station or terminal.' },
  {
    code: 'D',
    label: 'Discharge Only',
    description: 'Stop to discharge passengers only. May leave ahead of schedule.',
  },
  { code: 'R', label: 'Receive Only', description: 'Stop to receive passengers only.' },
  {
    code: 'R*',
    label: 'Receive Only (Early)',
    description: 'Stop to receive passengers only. May leave up to 3 minutes ahead of schedule.',
  },
  {
    code: 'E',
    label: 'Employee Stop',
    description: 'Employee stop (yard / crew boarding). May leave ahead of schedule.',
  },
  {
    code: 'EA',
    label: 'Employee Arrival',
    description: 'Employee stop / yard arrival time.',
  },
  {
    code: 'H',
    label: 'Hold for Connection',
    description: 'Hold for connection unless otherwise authorized by dispatcher.',
  },
  {
    code: 'M',
    label: 'Monmouth Park',
    description: 'Stop to receive and discharge passengers at Monmouth Park.',
  },
  {
    code: 'X',
    label: 'Equipment Move',
    description: 'Prefix on train number indicating train does not carry passengers.',
  },
  {
    code: 'A',
    label: 'Amtrak Train',
    description: 'Prefix on train number indicating an AMTRAK train (informational).',
  },
  {
    code: 'S (Train)',
    label: 'SEPTA Train',
    description: 'Prefix on train number indicating a SEPTA train (informational).',
  },
];

export const OPERATIONS_CONTACTS: {
  group: string;
  entries: { title: string; primary: string; alternate?: string }[];
}[] = [
  {
    group: 'NJ TRANSIT Hoboken & Newark Divisions',
    entries: [
      { title: 'Chief Dispatcher', primary: '201-246-2780 / 2781 / 2782', alternate: '1-800-742-2928' },
      { title: 'NC Dispatcher (NEC / NJCL)', primary: '201-246-2783 / 2784', alternate: '1-800-742-2928' },
      { title: 'RV / AC Dispatcher', primary: '201-246-2786 / 2787', alternate: '1-800-742-2928' },
      { title: 'ME Dispatcher', primary: '201-246-2772 / 2773', alternate: '1-800-742-2832' },
      { title: 'ML Dispatcher', primary: '201-246-2770', alternate: '1-800-742-2832' },
      { title: 'Hoboken Term. Dispatcher', primary: '201-246-2840 / 2841', alternate: '1-866-200-0968' },
      { title: 'Crew Dispatcher (Engineers)', primary: '201-246-2965', alternate: '1-800-537-1165' },
      { title: 'Crew Dispatcher (Cond. — Hoboken)', primary: '201-246-2966 / 67', alternate: '1-800-537-1169' },
      { title: 'Crew Dispatcher (Cond. — Newark)', primary: '201-246-2963 / 64', alternate: '1-800-537-1168' },
      { title: 'NJT Police', primary: '973-378-6565 / 6567', alternate: '1-800-242-0236' },
      { title: 'Stations Response Center', primary: '973-491-8779', alternate: '24/7' },
      { title: 'Safety Hotline', primary: '877-806-8283' },
    ],
  },
  {
    group: 'Amtrak, Conrail & Partner Railroads',
    entries: [
      { title: 'Amtrak Chief Dispatcher - NY', primary: '212-630-7467' },
      { title: 'Amtrak Chief Dispatcher - Phil.', primary: '215-349-2226' },
      { title: 'Amtrak PSCC', primary: '212-630-7494 / 7495' },
      { title: 'Conrail Manager on Duty', primary: '856-231-6400 / 6401' },
      { title: 'Conrail North Jersey Dispatcher', primary: '856-231-2310' },
      { title: 'Conrail Terminal Dispatcher', primary: '856-231-2312' },
      { title: 'NYS&W Railway Dispatcher', primary: '1-800-366-6979 ext. 4' },
      { title: 'Dover & Delaware River RR', primary: '1-833-752-1849' },
    ],
  },
];

export const LINE_GROUP_LABELS: Record<TrainLineGroup, string> = {
  MORRISTOWN_GLADSTONE: 'Morristown / Gladstone',
  MONTCLAIR: 'Montclair-Boonton',
  MAIN_BERGEN_ST: 'Main / Bergen / Southern Tier',
  PASCACK_VALLEY: 'Pascack Valley',
  NEC_NJCL: 'Northeast Corridor / NJ Coast',
  PRINCETON: 'Princeton Branch',
  RARITAN_VALLEY: 'Raritan Valley',
  ATLANTIC_CITY: 'Atlantic City',
};

export const DIRECTION_LABELS: Record<TrainDirection, string> = {
  EASTWARD: 'Eastward',
  WESTWARD: 'Westward',
  NORTHWARD: 'Northward',
  SOUTHWARD: 'Southward',
};

export const DIRECTION_SHORT: Record<TrainDirection, string> = {
  EASTWARD: 'EB',
  WESTWARD: 'WB',
  NORTHWARD: 'NB',
  SOUTHWARD: 'SB',
};

const STOP_CELL_REGEX = /^(LV|EA|SA|S\*|R\*|[SLADHERM])\s*(\d{1,2}\.\d{2})$/;
const PASS_CELL_REGEX = /^(\d{1,2}\.\d{2})$/;
const TRAIN_NUM_REGEX = /^([XAS][A-Z]?\d{1,4}[A-Z]?|\d{2,4}[A-Z]?)$/;

function groupItemsIntoRows(items: PdfTextItem[], yTolerance = 2.5): { y: number; items: PdfTextItem[] }[] {
  const sorted = [...items]
    .filter((it) => it.str.trim().length > 0)
    .sort((a, b) => (Math.abs(a.y - b.y) <= yTolerance ? a.x - b.x : a.y - b.y));

  const rows: { y: number; items: PdfTextItem[] }[] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - it.y) <= yTolerance) {
      last.items.push(it);
    } else {
      rows.push({ y: it.y, items: [it] });
    }
  }
  for (const r of rows) {
    r.items.sort((a, b) => a.x - b.x);
  }
  return rows;
}

function normalizeExcelOrClockTime(raw: string): string {
  const trimmed = raw.trim();
  // Handle Excel serial fraction of day (e.g., "0.0208333" -> 12:30 AM)
  if (/^0\.\d+$/.test(trimmed)) {
    const val = parseFloat(trimmed);
    const totalMins = Math.round(val * 24 * 60) % (24 * 60);
    const h24 = Math.floor(totalMins / 60);
    const m = totalMins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }
  return trimmed;
}

function formatClockWithAmPm(rawDotTime: string, period: 'AM' | 'PM'): string {
  const [hStr, mStr] = rawDotTime.split('.');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return rawDotTime;
  return `${h}:${String(m).padStart(2, '0')} ${period}`;
}

function toMinutes12h(rawDotTime: string): number {
  const [hStr, mStr] = rawDotTime.split('.');
  const h = parseInt(hStr, 10) % 12;
  const m = parseInt(mStr, 10);
  return h * 60 + m;
}

interface DetectedPageMeta {
  lineGroup: TrainLineGroup;
  lineLabel: string;
  service: TrainServiceType;
  direction: TrainDirection | null;
  effectivePeriodNote: string | null;
  isWashMaintenance: boolean;
}

function detectPageMetadata(rows: { y: number; items: PdfTextItem[] }[]): DetectedPageMeta | null {
  const topText = rows
    .filter((r) => r.y < 68)
    .map((r) => r.items.map((i) => i.str).join(' '))
    .join(' ')
    .toUpperCase();

  let lineGroup: TrainLineGroup | null = null;
  if (topText.includes('NORTHEAST CORRIDOR') || topText.includes('NORTH JERSEY COAST')) {
    lineGroup = 'NEC_NJCL';
  } else if (topText.includes('PRINCETON BRANCH')) {
    lineGroup = 'PRINCETON';
  } else if (topText.includes('RARITAN VALLEY')) {
    lineGroup = 'RARITAN_VALLEY';
  } else if (topText.includes('ATLANTIC CITY')) {
    lineGroup = 'ATLANTIC_CITY';
  } else if (topText.includes('MONTCLAIR')) {
    lineGroup = 'MONTCLAIR';
  } else if (topText.includes('PASCACK VALLEY')) {
    lineGroup = 'PASCACK_VALLEY';
  } else if (
    topText.includes('SOUTHERN TIER') ||
    topText.includes('MAIN LINE') ||
    topText.includes('BERGEN COUNTY')
  ) {
    lineGroup = 'MAIN_BERGEN_ST';
  } else if (topText.includes('MORRISTOWN') || topText.includes('GLADSTONE')) {
    lineGroup = 'MORRISTOWN_GLADSTONE';
  }

  if (!lineGroup) return null;

  const isWashMaintenance = topText.includes('WASH/MAINTENANCE');

  let direction: TrainDirection | null = null;
  if (topText.includes('NORTHWARD')) direction = 'NORTHWARD';
  else if (topText.includes('SOUTHWARD')) direction = 'SOUTHWARD';
  else if (topText.includes('WESTWARD')) direction = 'WESTWARD';
  else if (topText.includes('EASTWARD')) direction = 'EASTWARD';

  // Standard timetable pages must have a direction in the header unless Princeton Branch or Wash/Maintenance
  if (!direction && lineGroup !== 'PRINCETON' && !isWashMaintenance) {
    return null;
  }

  const service: TrainServiceType =
    topText.includes('SATURDAY') || topText.includes('SUNDAY') ? 'WEEKEND_HOLIDAY' : 'WEEKDAY';

  let effectivePeriodNote: string | null = null;
  if (/EFFECTIVE\s+NOVEMBER\s+15\s*[-–]\s*DECEMBER\s+5,\s*2026/i.test(topText)) {
    effectivePeriodNote = 'Effective Nov 15–Dec 5, 2026';
  } else if (/EFFECTIVE\s+DECEMBER\s+6,\s*2026/i.test(topText)) {
    effectivePeriodNote = 'Effective Dec 6, 2026';
  }

  return {
    lineGroup,
    lineLabel: LINE_GROUP_LABELS[lineGroup],
    service,
    direction,
    effectivePeriodNote,
    isWashMaintenance,
  };
}

function resolveStopsAmPm(
  stops: TrainStop[],
  startPeriod: 'AM' | 'PM'
): TrainStop[] {
  let currentPeriod: 'AM' | 'PM' = startPeriod;
  let prevHour12 = -1;
  let prevMins = -1;

  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    const [hStr] = s.rawTime.split('.');
    const hour12 = parseInt(hStr, 10);
    const mins = toMinutes12h(s.rawTime);

    // Detect 11:xx -> 12:xx crossover (11:55 AM -> 12:02 PM, or 11:55 PM -> 12:02 AM)
    if (i > 0) {
      if (prevHour12 >= 10 && prevHour12 <= 11 && hour12 === 12) {
        currentPeriod = currentPeriod === 'AM' ? 'PM' : 'AM';
      } else if (prevMins > 600 && mins < 180 && prevHour12 !== 12) {
        currentPeriod = currentPeriod === 'AM' ? 'PM' : 'AM';
      }
    }

    s.time = formatClockWithAmPm(s.rawTime, currentPeriod);
    prevHour12 = hour12;
    prevMins = mins;
  }
  return stops;
}

function parseWashMaintenancePage(
  page: PdfPageItems,
  meta: DetectedPageMeta
): TrainSchedule[] {
  const schedules: TrainSchedule[] = [];
  const halves: {
    minX: number;
    maxX: number;
    mpMaxX: number;
    stationMaxX: number;
    defaultDirection: TrainDirection;
  }[] = [
    { minX: 0, maxX: 320, mpMaxX: 80, stationMaxX: 168, defaultDirection: 'EASTWARD' },
    { minX: 320, maxX: 650, mpMaxX: 370, stationMaxX: 455, defaultDirection: 'WESTWARD' },
  ];

  for (const half of halves) {
    const halfItems = page.items.filter(
      (i) => i.x >= half.minX && i.x < half.maxX && i.y > 70 && i.y < 700
    );
    // Use 4.2px y-tolerance to align slight vertical offsets between station and time cells
    const rows = groupItemsIntoRows(halfItems, 4.2);
    if (rows.length < 4) continue;

    let direction: TrainDirection = half.defaultDirection;
    let trainNumber = '';
    let startPeriod: 'AM' | 'PM' = 'AM';
    let topAmPmY = -1;
    let bottomAmPmY = 700;

    for (const r of rows) {
      const txt = r.items.map((i) => i.str.trim()).join(' ').toUpperCase();
      if (txt === 'EASTWARD') direction = 'EASTWARD';
      else if (txt === 'WESTWARD') direction = 'WESTWARD';
      else if (!trainNumber && r.items.length === 1 && TRAIN_NUM_REGEX.test(txt)) {
        trainNumber = txt;
      } else if (/^[AP]\.M\.?$/i.test(txt)) {
        if (topAmPmY < 0) {
          topAmPmY = r.y;
          startPeriod = txt.startsWith('P') ? 'PM' : 'AM';
        } else {
          bottomAmPmY = r.y;
        }
      }
    }

    if (!trainNumber || topAmPmY < 0) continue;

    const stops: TrainStop[] = [];
    for (const r of rows) {
      if (r.y <= topAmPmY + 1 || r.y >= bottomAmPmY - 1) continue;
      const milepost = r.items
        .filter((i) => i.x < half.mpMaxX)
        .map((i) => i.str.trim())
        .join(' ')
        .trim();
      const station = r.items
        .filter((i) => i.x >= half.mpMaxX && i.x < half.stationMaxX)
        .map((i) => i.str.trim())
        .join(' ')
        .trim();
      const timeStr = r.items
        .filter((i) => i.x >= half.stationMaxX)
        .map((i) => i.str.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!station || !timeStr || timeStr === '…' || timeStr === '...') continue;

      const stopMatch = timeStr.match(STOP_CELL_REGEX);
      if (stopMatch) {
        stops.push({
          milepost,
          station,
          prefix: stopMatch[1],
          rawTime: stopMatch[2],
          time: stopMatch[2],
          isStop: true,
        });
      } else {
        const passMatch = timeStr.match(PASS_CELL_REGEX);
        if (passMatch) {
          stops.push({
            milepost,
            station,
            prefix: '',
            rawTime: passMatch[1],
            time: passMatch[1],
            isStop: false,
          });
        }
      }
    }

    if (stops.length === 0) continue;
    resolveStopsAmPm(stops, startPeriod);
    const stopOnly = stops.filter((s) => s.isStop);
    const firstStop = stopOnly[0] || stops[0];
    const lastStop = stopOnly[stopOnly.length - 1] || stops[stops.length - 1];

    schedules.push({
      id: `${trainNumber}__${meta.service}`,
      trainNumber,
      lineGroup: meta.lineGroup,
      lineLabel: meta.lineLabel,
      service: meta.service,
      direction,
      isEquipmentMove: trainNumber.startsWith('X'),
      origin: firstStop.station,
      destination: lastStop.station,
      departTime: firstStop.time,
      arriveTime: lastStop.time,
      stops,
      footnotes: ['Runs as directed only (Saturday or Sunday, no holidays).'],
      sourcePage: page.pageNumber,
    });
  }

  return schedules;
}

function parseTimetablePage(page: PdfPageItems): TrainSchedule[] {
  const rows = groupItemsIntoRows(page.items, 2.5);
  const meta = detectPageMetadata(rows);
  if (!meta) return [];

  if (meta.isWashMaintenance) {
    return parseWashMaintenancePage(page, meta);
  }

  // Locate all pure A.M./P.M. rows on the page
  const amPmRows = rows.filter((r) => {
    const ampmCount = r.items.filter((i) => /^[AP]\.M\.?$/i.test(i.str.trim())).length;
    return ampmCount >= 1 && r.items.every((i) => /^[AP]\.M\.?$/i.test(i.str.trim()));
  });

  if (amPmRows.length === 0) return [];

  // Identify table blocks: each block starts with a trainNumRow immediately above a topAmPmRow
  // and ends at the next amPmRow (bottomAmPmRow). Supports both single-table pages and
  // stacked multi-block pages (Princeton Branch, Atlantic City Line).
  interface TableBlock {
    trainNumRow: { y: number; items: PdfTextItem[] };
    topAmPmRow: { y: number; items: PdfTextItem[] };
    bottomAmPmRow: { y: number; items: PdfTextItem[] } | null;
    direction: TrainDirection;
  }

  // Track section-level direction headings inside body (e.g., Princeton Branch EASTWARD / WESTWARD)
  const dirMarkers: { y: number; direction: TrainDirection }[] = [];
  for (const r of rows) {
    if (r.y < 68 || r.y > 720) continue;
    const leftText = r.items
      .filter((i) => i.x < 140)
      .map((i) => i.str.trim())
      .join(' ')
      .toUpperCase();
    if (leftText === 'EASTWARD') dirMarkers.push({ y: r.y, direction: 'EASTWARD' });
    else if (leftText === 'WESTWARD') dirMarkers.push({ y: r.y, direction: 'WESTWARD' });
    else if (leftText === 'NORTHWARD') dirMarkers.push({ y: r.y, direction: 'NORTHWARD' });
    else if (leftText === 'SOUTHWARD') dirMarkers.push({ y: r.y, direction: 'SOUTHWARD' });
  }

  const directionForY = (y: number): TrainDirection => {
    let dir: TrainDirection = meta.direction || 'EASTWARD';
    for (const m of dirMarkers) {
      if (m.y < y) dir = m.direction;
    }
    return dir;
  };

  const blocks: TableBlock[] = [];
  let apIdx = 0;
  while (apIdx < amPmRows.length) {
    const candidateTop = amPmRows[apIdx];
    const trainNumRow = rows
      .filter((r) => r.y < candidateTop.y && r.y >= candidateTop.y - 22)
      .reverse()
      .find((r) => r.items.some((i) => i.x >= 145 && TRAIN_NUM_REGEX.test(i.str.trim())));

    if (!trainNumRow) {
      apIdx++;
      continue;
    }

    // Look ahead for the matching bottom AM/PM row (next amPmRow that does NOT have its own trainNumRow directly above it)
    let bottomAmPmRow: { y: number; items: PdfTextItem[] } | null = null;
    if (apIdx + 1 < amPmRows.length) {
      const nextAp = amPmRows[apIdx + 1];
      const nextHasTrainHeader = rows
        .filter((r) => r.y < nextAp.y && r.y >= nextAp.y - 22 && r.y > candidateTop.y + 4)
        .some((r) => r.items.some((i) => i.x >= 145 && TRAIN_NUM_REGEX.test(i.str.trim())));
      if (!nextHasTrainHeader) {
        bottomAmPmRow = nextAp;
        apIdx += 2;
      } else {
        apIdx += 1;
      }
    } else {
      apIdx += 1;
    }

    blocks.push({
      trainNumRow,
      topAmPmRow: candidateTop,
      bottomAmPmRow,
      direction: directionForY(trainNumRow.y),
    });
  }

  if (blocks.length === 0) return [];

  // Parse footnote definitions once from the bottom of the page (below the last block's bottomAmPmRow)
  const lastBlock = blocks[blocks.length - 1];
  const lastBottomY = lastBlock.bottomAmPmRow ? lastBlock.bottomAmPmRow.y : 700;
  const footnoteDefs = new Map<string, string>();
  const noteItems = page.items
    .filter((i) => i.y > lastBottomY + 15 && i.y < 728 && i.str.trim().length > 0)
    .sort((a, b) => (Math.abs(a.y - b.y) <= 5 ? a.x - b.x : a.y - b.y));

  let currentNum: string | null = null;
  for (const it of noteItems) {
    const txt = it.str.trim();
    if (it.x <= 42 && /^\d{1,2}$/.test(txt)) {
      currentNum = txt;
      if (!footnoteDefs.has(currentNum)) footnoteDefs.set(currentNum, '');
    } else if (currentNum) {
      const prev = footnoteDefs.get(currentNum) || '';
      footnoteDefs.set(currentNum, prev ? `${prev} ${txt}` : txt);
    }
  }

  // Parse each table block independently
  const schedules: TrainSchedule[] = [];

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    const nextBlockTopY =
      bIdx + 1 < blocks.length ? blocks[bIdx + 1].trainNumRow.y - 2 : 700;

    interface ColumnDef {
      trainNumber: string;
      xCenter: number;
      startPeriod: 'AM' | 'PM';
      endPeriod: 'AM' | 'PM';
      footnoteRefs: string[];
      stops: TrainStop[];
    }

    const columns: ColumnDef[] = [];
    for (const item of block.trainNumRow.items) {
      const tn = item.str.trim().toUpperCase();
      if (item.x < 145 || !TRAIN_NUM_REGEX.test(tn)) continue;
      const xCenter = item.x + (item.width ? item.width / 2 : 9);

      let startPeriod: 'AM' | 'PM' = 'AM';
      let bestTopDist = Infinity;
      for (const ap of block.topAmPmRow.items) {
        const apCenter = ap.x + (ap.width ? ap.width / 2 : 8);
        const dist = Math.abs(apCenter - xCenter);
        if (dist < bestTopDist && dist < 20) {
          bestTopDist = dist;
          startPeriod = ap.str.toUpperCase().startsWith('P') ? 'PM' : 'AM';
        }
      }

      let endPeriod: 'AM' | 'PM' = startPeriod;
      if (block.bottomAmPmRow) {
        let bestBotDist = Infinity;
        for (const ap of block.bottomAmPmRow.items) {
          const apCenter = ap.x + (ap.width ? ap.width / 2 : 8);
          const dist = Math.abs(apCenter - xCenter);
          if (dist < bestBotDist && dist < 20) {
            bestBotDist = dist;
            endPeriod = ap.str.toUpperCase().startsWith('P') ? 'PM' : 'AM';
          }
        }
      }

      columns.push({
        trainNumber: tn,
        xCenter,
        startPeriod,
        endPeriod,
        footnoteRefs: [],
        stops: [],
      });
    }

    if (columns.length === 0) continue;

    const colBounds = columns.map((col, idx) => {
      const left =
        idx === 0 ? Math.max(145, col.xCenter - 15) : (columns[idx - 1].xCenter + col.xCenter) / 2;
      const right =
        idx === columns.length - 1
          ? col.xCenter + 18
          : (col.xCenter + columns[idx + 1].xCenter) / 2;
      return { left, right };
    });

    const findColumnIndex = (x: number, width = 14): number => {
      const cx = x + width / 2;
      for (let i = 0; i < colBounds.length; i++) {
        if (cx >= colBounds[i].left && cx < colBounds[i].right) return i;
      }
      let best = -1;
      let bestDist = 18;
      for (let i = 0; i < columns.length; i++) {
        const d = Math.abs(cx - columns[i].xCenter);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    };

    const bottomLimitY = block.bottomAmPmRow ? block.bottomAmPmRow.y : nextBlockTopY;
    const stationRows = rows.filter(
      (r) => r.y > block.topAmPmRow.y + 1 && r.y < bottomLimitY - 1
    );

    for (const row of stationRows) {
      const leftItems = row.items.filter((i) => i.x < 150);
      const mpItems = leftItems.filter((i) => i.x < 63);
      const stationItems = leftItems.filter((i) => i.x >= 62);

      const milepost = mpItems.map((i) => i.str.trim()).join(' ').trim();
      const station = stationItems.map((i) => i.str.trim()).join(' ').trim();

      if (!station) continue;

      const colCells: string[][] = columns.map(() => []);
      for (const item of row.items) {
        if (item.x < 145) continue;
        const colIdx = findColumnIndex(item.x, item.width ?? 14);
        if (colIdx >= 0) {
          colCells[colIdx].push(item.str.trim());
        }
      }

      for (let c = 0; c < columns.length; c++) {
        const joined = colCells[c].join(' ').replace(/\s+/g, ' ').trim();
        if (!joined || joined === '…' || joined === '...' || joined === '---') continue;

        const stopMatch = joined.match(STOP_CELL_REGEX);
        if (stopMatch) {
          columns[c].stops.push({
            milepost,
            station,
            prefix: stopMatch[1],
            rawTime: stopMatch[2],
            time: stopMatch[2],
            isStop: true,
          });
          continue;
        }

        const passMatch = joined.match(PASS_CELL_REGEX);
        if (passMatch) {
          columns[c].stops.push({
            milepost,
            station,
            prefix: '',
            rawTime: passMatch[1],
            time: passMatch[1],
            isStop: false,
          });
        }
      }
    }

    // Parse footnote markers directly under this block's bottomAmPmRow
    if (block.bottomAmPmRow) {
      const refRows = rows.filter(
        (r) =>
          r.y > block.bottomAmPmRow!.y + 1 &&
          r.y <= Math.min(block.bottomAmPmRow!.y + 18, nextBlockTopY) &&
          r.items.some((i) => i.x >= 145) &&
          r.items.every(
            (i) => i.x >= 145 || /^(?:NOTES?|REF(?:ERENCE)?|FOOTNOTES?):?$/i.test(i.str.trim())
          )
      );
      for (const r of refRows) {
        for (const item of r.items) {
          const colIdx = findColumnIndex(item.x, item.width ?? 6);
          if (colIdx >= 0) {
            const refs = item.str
              .trim()
              .split(/[,\s]+/)
              .filter((s) => /^\d+$/.test(s));
            columns[colIdx].footnoteRefs.push(...refs);
          }
        }
      }
    }

    // Build TrainSchedule entries for this block
    for (const col of columns) {
      if (col.stops.length === 0) continue;

      resolveStopsAmPm(col.stops, col.startPeriod);

      const isEquipmentMove = col.trainNumber.startsWith('X');
      if (isEquipmentMove && col.stops.length >= 2) {
        col.stops[0] = { ...col.stops[0], isStop: true };
        col.stops[col.stops.length - 1] = {
          ...col.stops[col.stops.length - 1],
          isStop: true,
        };
      }

      const stopOnly = col.stops.filter((s) => s.isStop);
      const firstStop = isEquipmentMove ? col.stops[0] : stopOnly[0] || col.stops[0];
      const lastStop = isEquipmentMove
        ? col.stops[col.stops.length - 1]
        : stopOnly[stopOnly.length - 1] || col.stops[col.stops.length - 1];

      const notes: string[] = [];
      if (meta.effectivePeriodNote) {
        notes.push(meta.effectivePeriodNote);
      }
      for (const ref of Array.from(new Set(col.footnoteRefs))) {
        const def = footnoteDefs.get(ref);
        if (def) notes.push(def.trim());
      }

      schedules.push({
        id: `${col.trainNumber}__${meta.service}`,
        trainNumber: col.trainNumber,
        lineGroup: meta.lineGroup,
        lineLabel: meta.lineLabel,
        service: meta.service,
        direction: block.direction,
        isEquipmentMove,
        origin: firstStop.station,
        destination: lastStop.station,
        departTime: firstStop.time,
        arriveTime: lastStop.time,
        stops: col.stops,
        footnotes: notes,
        sourcePage: page.pageNumber,
      });
    }
  }

  return schedules;
}

/**
 * Ensures equipment moves (e.g. X600: Orchard Street -> Dover) always treat their first and last
 * timetable entries as active endpoints even when the PDF prints the terminal without a stop-code letter.
 */
export function normalizeEquipmentMoveEndpoints(train: TrainSchedule): TrainSchedule {
  if (!train.isEquipmentMove || train.stops.length < 2) return train;
  const first = train.stops[0];
  const last = train.stops[train.stops.length - 1];
  const needsUpdate =
    !first.isStop ||
    !last.isStop ||
    train.origin !== first.station ||
    train.destination !== last.station ||
    train.departTime !== first.time ||
    train.arriveTime !== last.time;
  if (!needsUpdate) return train;

  const stops = train.stops.map((s, idx) =>
    idx === 0 || idx === train.stops.length - 1 ? { ...s, isStop: true } : s
  );
  return {
    ...train,
    origin: first.station,
    departTime: first.time,
    destination: last.station,
    arriveTime: last.time,
    stops,
  };
}

function parseYardOrFuelPage(page: PdfPageItems): YardFuelMove[] {
  const rows = groupItemsIntoRows(page.items, 3);
  const fullTop = rows
    .filter((r) => r.y < 50)
    .map((r) => r.items.map((i) => i.str).join(' '))
    .join(' ');

  const moves: YardFuelMove[] = [];

  // Case A: Weekday Yard Moves (p. 83)
  if (/Movements to\/from Yard \(Weekday\)/i.test(fullTop)) {
    for (const row of rows) {
      if (row.y < 82 || row.y > 730) continue;
      const getBand = (minX: number, maxX: number) =>
        row.items
          .filter((i) => i.x >= minX && i.x < maxX)
          .map((i) => i.str.trim())
          .join(' ')
          .trim();

      const ebTrain = getBand(25, 72);
      const eqType = getBand(72, 108);
      const ebArr = normalizeExcelOrClockTime(getBand(108, 155));
      const moveToYard = getBand(155, 205);
      const depDepot = normalizeExcelOrClockTime(getBand(205, 255));
      const arrYard = normalizeExcelOrClockTime(getBand(255, 300));
      const yardTrack = getBand(300, 350);
      const moveToDepot = getBand(350, 392);
      const depYard = normalizeExcelOrClockTime(getBand(392, 436));
      const arrDepot = normalizeExcelOrClockTime(getBand(436, 478));
      const wbTrain = getBand(478, 512);
      const wbDep = normalizeExcelOrClockTime(getBand(512, 570));

      if (/^X[A-Z]\d+/i.test(moveToYard)) {
        moves.push({
          id: `${moveToYard.toUpperCase()}__WEEKDAY__TO_YARD`,
          moveCode: moveToYard.toUpperCase(),
          dayType: 'WEEKDAY',
          moveCategory: 'TO_YARD',
          departLocation: 'Hoboken Depot',
          arriveLocation: yardTrack ? `Hoboken Yard (${yardTrack})` : 'Hoboken Yard',
          departTime: depDepot || ebArr,
          arriveTime: arrYard,
          yardTrack: yardTrack || undefined,
          equipment: eqType || undefined,
          fromTrain: ebTrain && ebTrain !== 'From Yd' ? ebTrain : undefined,
          fromTrainArrival: ebArr || undefined,
          toTrain: wbTrain && wbTrain !== 'To Yd' ? wbTrain : undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
      if (/^X[A-Z]\d+/i.test(moveToDepot)) {
        moves.push({
          id: `${moveToDepot.toUpperCase()}__WEEKDAY__FROM_YARD`,
          moveCode: moveToDepot.toUpperCase(),
          dayType: 'WEEKDAY',
          moveCategory: 'FROM_YARD',
          departLocation: yardTrack ? `Hoboken Yard (${yardTrack})` : 'Hoboken Yard',
          arriveLocation: 'Hoboken Depot',
          departTime: depYard,
          arriveTime: arrDepot,
          yardTrack: yardTrack || undefined,
          equipment: eqType || undefined,
          fromTrain: ebTrain && ebTrain !== 'From Yd' ? ebTrain : undefined,
          fromTrainArrival: ebArr || undefined,
          toTrain: wbTrain && wbTrain !== 'To Yd' ? wbTrain : undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
    }
    return moves;
  }

  // Case B: Weekend Yard Moves (p. 85)
  if (/Movements to\/from Yard \(Weekend\)/i.test(fullTop)) {
    let currentDay: 'SATURDAY' | 'SUNDAY' | 'WEEKEND' = 'SATURDAY';
    for (const row of rows) {
      if (row.y < 82 || row.y > 730) continue;
      const getBand = (minX: number, maxX: number) =>
        row.items
          .filter((i) => i.x >= minX && i.x < maxX)
          .map((i) => i.str.trim())
          .join(' ')
          .trim();

      const dayCol = getBand(30, 88).toUpperCase();
      if (dayCol.includes('SAT')) currentDay = 'SATURDAY';
      else if (dayCol.includes('SUN')) currentDay = 'SUNDAY';

      const ebTrain = getBand(88, 124);
      const eqType = getBand(124, 155);
      const ebArr = normalizeExcelOrClockTime(getBand(155, 195));
      const moveToYard = getBand(195, 236);
      const depDepot = normalizeExcelOrClockTime(getBand(236, 276));
      const arrYard = normalizeExcelOrClockTime(getBand(276, 316));
      const yardTrack = getBand(316, 358);
      const moveToDepot = getBand(358, 396);
      const depYard = normalizeExcelOrClockTime(getBand(396, 434));
      const arrDepot = normalizeExcelOrClockTime(getBand(434, 472));
      const wbTrain = getBand(472, 506);
      const wbDep = normalizeExcelOrClockTime(getBand(506, 565));

      if (/^X[A-Z]\d+/i.test(moveToYard)) {
        moves.push({
          id: `${moveToYard.toUpperCase()}__${currentDay}__TO_YARD`,
          moveCode: moveToYard.toUpperCase(),
          dayType: currentDay,
          moveCategory: 'TO_YARD',
          departLocation: 'Hoboken Depot',
          arriveLocation: yardTrack ? `Hoboken Yard (${yardTrack})` : 'Hoboken Yard',
          departTime: depDepot || ebArr,
          arriveTime: arrYard,
          yardTrack: yardTrack || undefined,
          equipment: eqType || undefined,
          fromTrain: ebTrain && ebTrain !== 'From Yd' ? ebTrain : undefined,
          fromTrainArrival: ebArr || undefined,
          toTrain: wbTrain && wbTrain !== 'To Yd' ? wbTrain : undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
      if (/^X[A-Z]\d+/i.test(moveToDepot)) {
        moves.push({
          id: `${moveToDepot.toUpperCase()}__${currentDay}__FROM_YARD`,
          moveCode: moveToDepot.toUpperCase(),
          dayType: currentDay,
          moveCategory: 'FROM_YARD',
          departLocation: yardTrack ? `Hoboken Yard (${yardTrack})` : 'Hoboken Yard',
          arriveLocation: 'Hoboken Depot',
          departTime: depYard,
          arriveTime: arrDepot,
          yardTrack: yardTrack || undefined,
          equipment: eqType || undefined,
          fromTrain: ebTrain && ebTrain !== 'From Yd' ? ebTrain : undefined,
          fromTrainArrival: ebArr || undefined,
          toTrain: wbTrain && wbTrain !== 'To Yd' ? wbTrain : undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
    }
    return moves;
  }

  // Case C: Weekday or Saturday/Sunday Fuel Movements (p. 84 & p. 86)
  if (/Fuel Movements/i.test(fullTop)) {
    let currentDay: 'WEEKDAY' | 'SATURDAY' | 'SUNDAY' = /Weekday/i.test(fullTop)
      ? 'WEEKDAY'
      : /Sunday/i.test(fullTop)
        ? 'SUNDAY'
        : 'SATURDAY';

    for (const row of rows) {
      if (row.y < 30 || row.y > 730) continue;
      const rowText = row.items.map((i) => i.str).join(' ');
      if (/Sunday Fuel Movements/i.test(rowText)) {
        currentDay = 'SUNDAY';
        continue;
      }
      if (/Saturday Fuel Movements/i.test(rowText)) {
        currentDay = 'SATURDAY';
        continue;
      }
      if (/EB.*Arrive.*Depart/i.test(rowText) || /Train.*Terminal/i.test(rowText)) continue;

      const getBand = (minX: number, maxX: number) =>
        row.items
          .filter((i) => i.x >= minX && i.x < maxX)
          .map((i) => i.str.trim())
          .join(' ')
          .trim();

      const ebTrain = getBand(40, 88);
      const arrTerm = normalizeExcelOrClockTime(getBand(88, 138));
      const depTerm = normalizeExcelOrClockTime(getBand(138, 185));
      const wbFuelMove = getBand(185, 250);
      const arrFuel = normalizeExcelOrClockTime(getBand(265, 312));
      const depFuel = normalizeExcelOrClockTime(getBand(312, 355));
      const ebFuelMove = getBand(355, 395);
      const arrTermBack = normalizeExcelOrClockTime(getBand(395, 442));
      const wbDep = normalizeExcelOrClockTime(getBand(442, 496));
      const wbTrain = getBand(496, 550);

      if (/^X[A-Z]\d+/i.test(wbFuelMove)) {
        moves.push({
          id: `${wbFuelMove.toUpperCase()}__${currentDay}__WB_FUEL`,
          moveCode: wbFuelMove.toUpperCase(),
          dayType: currentDay,
          moveCategory: 'WB_FUEL',
          departLocation: 'Hoboken Terminal',
          arriveLocation: 'Hoboken Fuel Track',
          departTime: depTerm,
          arriveTime: arrFuel,
          fromTrain: ebTrain || undefined,
          fromTrainArrival: arrTerm || undefined,
          toTrain: wbTrain || undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
      if (/^X[A-Z]\d+/i.test(ebFuelMove)) {
        moves.push({
          id: `${ebFuelMove.toUpperCase()}__${currentDay}__EB_FUEL`,
          moveCode: ebFuelMove.toUpperCase(),
          dayType: currentDay,
          moveCategory: 'EB_FUEL',
          departLocation: 'Hoboken Fuel Track',
          arriveLocation: 'Hoboken Terminal',
          departTime: depFuel,
          arriveTime: arrTermBack,
          fromTrain: ebTrain || undefined,
          fromTrainArrival: arrTerm || undefined,
          toTrain: wbTrain || undefined,
          toTrainDeparture: wbDep || undefined,
          sourcePage: page.pageNumber,
        });
      }
    }
  }

  return moves;
}

/**
 * Determine which line group is the "primary" home of a train number when a train appears on
 * two different line tables (e.g., Montclair trains on Morristown trunk, Pascack Valley on
 * Main/Bergen trunk, Raritan Valley on NEC/NJCL trunk, or Hoboken Midtown Direct on NEC/NJCL).
 */
export function linePriorityForTrain(trainNumber: string, lineGroup: TrainLineGroup): number {
  const upper = trainNumber.toUpperCase();

  // Amtrak / SEPTA trains live on NEC / NJCL
  if (/^[AS]\d/.test(upper)) {
    return lineGroup === 'NEC_NJCL' ? 10 : 1;
  }
  // Raritan Valley equipment moves (XR..)
  if (/^XR\d/.test(upper)) {
    return lineGroup === 'RARITAN_VALLEY' ? 10 : 1;
  }
  // Atlantic City equipment moves (XA.., X480, X481)
  if (/^XA\d/.test(upper) || upper === 'X480' || upper === 'X481') {
    return lineGroup === 'ATLANTIC_CITY' ? 10 : 1;
  }

  const numOnly = upper.replace(/^[A-Z]+/, '');
  const n = parseInt(numOnly, 10);

  // Pascack Valley trains: 16xx, 21xx
  if ((n >= 1600 && n <= 1699) || (n >= 2100 && n <= 2199)) {
    return lineGroup === 'PASCACK_VALLEY' ? 10 : 1;
  }
  // Montclair-Boonton trains: 2xx, 5xx (weekend Montclair), 10xx, 62xx
  if (
    (n >= 200 && n <= 299) ||
    (n >= 500 && n <= 599 && !upper.startsWith('X58')) ||
    (n >= 1000 && n <= 1099) ||
    (n >= 6200 && n <= 6299)
  ) {
    return lineGroup === 'MONTCLAIR' ? 10 : 2;
  }
  // Morristown / Gladstone / Midtown Direct trains: 3xx, 4xx, 6xx, 7xx, 8xx, 63xx-69xx, 89xx, 92xx
  if (
    (n >= 300 && n <= 499 && !upper.startsWith('X47') && !upper.startsWith('X48')) ||
    (n >= 600 && n <= 899 && !upper.startsWith('X7') && !upper.startsWith('X8')) ||
    (n >= 6300 && n <= 6999) ||
    (n >= 8900 && n <= 8999) ||
    (n >= 9200 && n <= 9299)
  ) {
    return lineGroup === 'MORRISTOWN_GLADSTONE' ? 10 : 2;
  }
  // Princeton Branch trains: 41xx, 42xx
  if (n >= 4100 && n <= 4299) {
    return lineGroup === 'PRINCETON' ? 10 : 1;
  }
  // Atlantic City Line trains: 46xx
  if (n >= 4600 && n <= 4699) {
    return lineGroup === 'ATLANTIC_CITY' ? 10 : 1;
  }
  // Raritan Valley trains: 51xx, 54xx, 55xx, 57xx, 59xx, 81xx, 85xx, X58x
  if (
    (n >= 5100 && n <= 5199) ||
    (n >= 5400 && n <= 5599) ||
    (n >= 5700 && n <= 5799) ||
    (n >= 5900 && n <= 5999) ||
    (n >= 8100 && n <= 8199) ||
    (n >= 8500 && n <= 8599) ||
    upper.startsWith('X58')
  ) {
    return lineGroup === 'RARITAN_VALLEY' ? 10 : 1;
  }
  // NEC / NJCL trains: 31xx-39xx, 43xx, 47xx, 52xx, 72xx, 76xx, 78xx, 82xx, 83xx, 88xx
  if (
    (n >= 3100 && n <= 3999) ||
    (n >= 4300 && n <= 4399) ||
    (n >= 4700 && n <= 4799) ||
    (n >= 5200 && n <= 5299) ||
    (n >= 7200 && n <= 7899) ||
    (n >= 8200 && n <= 8399) ||
    (n >= 8800 && n <= 8899)
  ) {
    return lineGroup === 'NEC_NJCL' ? 10 : 2;
  }
  return 5;
}

function isNewerEffectiveVariant(train: TrainSchedule): boolean {
  return train.footnotes.some((f) =>
    /STARTING\s+12\/[678]|EFFECTIVE\s+DEC(?:EMBER)?\s+6/i.test(f)
  );
}

function isOlderEffectiveVariant(train: TrainSchedule): boolean {
  return train.footnotes.some((f) =>
    /THROUGH\s+12\/[45]|EFFECTIVE\s+NOV(?:EMBER)?\s+15\s*[-–]\s*DEC(?:EMBER)?\s+5/i.test(f)
  );
}

function scheduleStopsSignature(train: TrainSchedule): string {
  return train.stops.map((s) => `${s.station}@${s.prefix}${s.time}`).join('|');
}

export function deduplicateAndSortTrains(rawTrains: TrainSchedule[]): TrainSchedule[] {
  const byKey = new Map<string, TrainSchedule[]>();
  for (const t of rawTrains) {
    const key = `${t.trainNumber.toUpperCase()}__${t.service}`;
    const list = byKey.get(key) || [];
    list.push(t);
    byKey.set(key, list);
  }

  const mergedTrains: TrainSchedule[] = [];
  for (const [key, list] of byKey.entries()) {
    if (list.length === 1) {
      mergedTrains.push({ ...list[0], id: key });
      continue;
    }

    // Group by lineGroup to resolve cross-trunk overlaps (e.g., Hoboken Midtown Direct vs NEC/NJCL,
    // or Raritan Valley vs NEC/NJCL) by keeping the authoritative home line / fuller stop list.
    const groupedByLine = new Map<TrainLineGroup, TrainSchedule[]>();
    for (const item of list) {
      const arr = groupedByLine.get(item.lineGroup) || [];
      arr.push(item);
      groupedByLine.set(item.lineGroup, arr);
    }

    let bestLine: TrainLineGroup = list[0].lineGroup;
    let bestScore = -1;
    for (const [lg, arr] of groupedByLine.entries()) {
      const maxStops = Math.max(...arr.map((x) => x.stops.length));
      const score = linePriorityForTrain(arr[0].trainNumber, lg) * 1000 + maxStops;
      if (score > bestScore) {
        bestScore = score;
        bestLine = lg;
      }
    }

    const winners = groupedByLine.get(bestLine) || [list[0]];
    if (winners.length === 1) {
      mergedTrains.push({ ...winners[0], id: key });
      continue;
    }

    // Sort variants so newer effective-date schedule (Dec 6 / Starting 12/7) comes first
    const ordered = [...winners].sort((a, b) => {
      const aNew = isNewerEffectiveVariant(a) ? 1 : 0;
      const bNew = isNewerEffectiveVariant(b) ? 1 : 0;
      if (aNew !== bNew) return bNew - aNew;
      const aOld = isOlderEffectiveVariant(a) ? 1 : 0;
      const bOld = isOlderEffectiveVariant(b) ? 1 : 0;
      if (aOld !== bOld) return aOld - bOld;
      return b.stops.length - a.stops.length;
    });

    // Collapse identical stop-sequence duplicates (e.g. unchanged RV trains across Nov 15 & Dec 6)
    const distinct: TrainSchedule[] = [];
    const seenSigs = new Set<string>();
    for (const w of ordered) {
      const sig = scheduleStopsSignature(w);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      distinct.push(w);
    }

    if (distinct.length === 1) {
      // If both Nov 15–Dec 5 and Dec 6 had identical stops, strip the redundant period-split note
      const only = distinct[0];
      const cleanedNotes =
        winners.length > 1 &&
        winners.some(isNewerEffectiveVariant) &&
        winners.some(isOlderEffectiveVariant)
          ? only.footnotes.filter(
              (f) => !/^Effective (Nov 15–Dec 5|Dec 6), 2026$/i.test(f.trim())
            )
          : only.footnotes;
      mergedTrains.push({ ...only, id: key, footnotes: cleanedNotes });
    } else {
      distinct.forEach((w, idx) => {
        const suffix = idx === 0 ? '' : `__v${idx + 1}`;
        mergedTrains.push({
          ...w,
          id: `${key}${suffix}`,
        });
      });
    }
  }

  // Ensure unique IDs across mergedTrains
  const usedIds = new Set<string>();
  const finalTrains = mergedTrains.map((t) => {
    let id = t.id;
    let n = 2;
    while (usedIds.has(id)) {
      id = `${t.id}_${n++}`;
    }
    usedIds.add(id);
    return { ...t, id };
  });

  // Sort trains naturally by numeric value then trainNumber then service
  finalTrains.sort((a, b) => {
    const na = parseInt(a.trainNumber.replace(/\D/g, ''), 10) || 0;
    const nb = parseInt(b.trainNumber.replace(/\D/g, ''), 10) || 0;
    if (na !== nb) return na - nb;
    if (a.trainNumber !== b.trainNumber) return a.trainNumber.localeCompare(b.trainNumber);
    return a.service.localeCompare(b.service);
  });

  return finalTrains;
}

export function poolTimetableDatasets(
  base: TimetableDataset,
  incoming: TimetableDataset
): TimetableDataset {
  const finalTrains = deduplicateAndSortTrains([...base.trains, ...incoming.trains]);
  const moveMap = new Map<string, YardFuelMove>();
  for (const m of [...base.yardMoves, ...incoming.yardMoves]) {
    moveMap.set(m.id, m);
  }
  const finalMoves = Array.from(moveMap.values()).sort((a, b) =>
    a.moveCode.localeCompare(b.moveCode)
  );

  return {
    meta: {
      title: 'Hoboken & Newark Divisions Employee Schedules',
      division: 'Hoboken & Newark Divisions',
      effectiveDate: incoming.meta.effectiveDate || base.meta.effectiveDate,
      sourceFile: [base.meta.sourceFile, incoming.meta.sourceFile].filter(Boolean).join(' + '),
      totalPages: (base.meta.totalPages || 0) + (incoming.meta.totalPages || 0),
    },
    trains: finalTrains,
    yardMoves: finalMoves,
  };
}

const TIMETABLE_HOBOKEN_LINE_GROUPS = new Set<TrainLineGroup>([
  'MORRISTOWN_GLADSTONE',
  'MONTCLAIR',
  'MAIN_BERGEN_ST',
  'PASCACK_VALLEY',
]);

const TIMETABLE_NEWARK_LINE_GROUPS = new Set<TrainLineGroup>([
  'NEC_NJCL',
  'PRINCETON',
  'RARITAN_VALLEY',
  'ATLANTIC_CITY',
]);

/**
 * Determines whether a parsed Employee Schedule belongs to the Hoboken Division or
 * Newark Division using explicit document headers first, then parsed line groups and
 * yard moves, then filename hints. Returns null if indeterminate or combined.
 */
export function detectTimetableDivision(params: {
  dataset: TimetableDataset;
  fileName?: string;
}): DivisionId | null {
  const { dataset, fileName } = params;

  // 1. Explicit division header detected inside document text (not combined "Hoboken & Newark")
  const explicitRaw = (dataset.meta.explicitDivision || '').toUpperCase();
  if (explicitRaw && !/HOBOKEN\s*(?:&|AND)\s*NEWARK/.test(explicitRaw)) {
    const hasHob = /\bHOBOKEN\b/.test(explicitRaw);
    const hasNwk = /\bNEWARK\b/.test(explicitRaw);
    if (hasHob && !hasNwk) return 'hoboken';
    if (hasNwk && !hasHob) return 'newark';
  }

  // 2. Vote across parsed train lineGroups and yard/fuel move locations
  let hobokenVotes = 0;
  let newarkVotes = 0;

  for (const train of dataset.trains || []) {
    if (TIMETABLE_HOBOKEN_LINE_GROUPS.has(train.lineGroup)) {
      hobokenVotes += 2;
    } else if (TIMETABLE_NEWARK_LINE_GROUPS.has(train.lineGroup)) {
      newarkVotes += 2;
    }
  }

  for (const move of dataset.yardMoves || []) {
    const loc = `${move.departLocation || ''} ${move.arriveLocation || ''}`.toUpperCase();
    if (/\bHOBOKEN\b/.test(loc)) {
      hobokenVotes += 1;
    } else if (
      /\b(NEWARK|SUNNYSIDE|MORRISVILLE|COUNTY|TRENTON|RARITAN|BAY HEAD|LONG BRANCH|ATLANTIC CITY)\b/.test(
        loc
      )
    ) {
      newarkVotes += 1;
    }
  }

  if (hobokenVotes > 0 && newarkVotes === 0) return 'hoboken';
  if (newarkVotes > 0 && hobokenVotes === 0) return 'newark';
  if (hobokenVotes >= newarkVotes * 4 && hobokenVotes > 0) return 'hoboken';
  if (newarkVotes >= hobokenVotes * 4 && newarkVotes > 0) return 'newark';

  // 3. Fallback to meta.division if it unambiguously names one division (when votes weren't mixed)
  if (hobokenVotes === 0 && newarkVotes === 0) {
    const metaDiv = (dataset.meta.division || '').toUpperCase();
    if (metaDiv && !/HOBOKEN\s*(?:&|AND)\s*NEWARK/.test(metaDiv)) {
      const hasHob = /\bHOBOKEN\b/.test(metaDiv);
      const hasNwk = /\bNEWARK\b/.test(metaDiv);
      if (hasHob && !hasNwk) return 'hoboken';
      if (hasNwk && !hasHob) return 'newark';
    }
  }

  // 4. Filename hint fallback (only when document headers & train lineGroups are inconclusive)
  if (hobokenVotes === 0 || newarkVotes === 0) {
    const fileUpper = (fileName || dataset.meta.sourceFile || '').toUpperCase();
    const fileHasHob = /(?:^|[^A-Z])(HOBOKEN|HOB)(?:[^A-Z]|$)/.test(fileUpper);
    const fileHasNwk = /(?:^|[^A-Z])(NEWARK|NWK)(?:[^A-Z]|$)/.test(fileUpper);
    if (fileHasHob && !fileHasNwk) return 'hoboken';
    if (fileHasNwk && !fileHasHob) return 'newark';
  }

  return null;
}

export function parseEmployeeSchedulePages(
  pages: PdfPageItems[],
  sourceFile = 'Employee Schedule.pdf'
): TimetableDataset {
  const rawTrains: TrainSchedule[] = [];
  const rawMoves: YardFuelMove[] = [];
  let hobokenHeaderHits = 0;
  let newarkHeaderHits = 0;

  for (const page of pages) {
    const pageText = page.items.map((i) => i.str).join(' ');
    if (!/HOBOKEN\s*(?:&|AND)\s*NEWARK/i.test(pageText)) {
      const divMatches = pageText.match(/\b(HOBOKEN|NEWARK)\s+DIVISION\b/gi);
      if (divMatches) {
        for (const m of divMatches) {
          if (/HOBOKEN/i.test(m)) hobokenHeaderHits += 1;
          else if (/NEWARK/i.test(m)) newarkHeaderHits += 1;
        }
      }
    }

    const yardOrFuel = parseYardOrFuelPage(page);
    if (yardOrFuel.length > 0) {
      rawMoves.push(...yardOrFuel);
      continue;
    }
    const trains = parseTimetablePage(page);
    if (trains.length > 0) {
      rawTrains.push(...trains);
    }
  }

  const finalTrains = deduplicateAndSortTrains(rawTrains);

  // Deduplicate yard/fuel moves by id
  const moveMap = new Map<string, YardFuelMove>();
  for (const m of rawMoves) {
    if (!moveMap.has(m.id)) moveMap.set(m.id, m);
  }
  const finalMoves = Array.from(moveMap.values()).sort((a, b) =>
    a.moveCode.localeCompare(b.moveCode)
  );

  const hasNewark = finalTrains.some((t) => TIMETABLE_NEWARK_LINE_GROUPS.has(t.lineGroup));
  const hasHoboken = finalTrains.some((t) => TIMETABLE_HOBOKEN_LINE_GROUPS.has(t.lineGroup));

  const explicitDivision =
    hobokenHeaderHits > newarkHeaderHits
      ? 'HOBOKEN DIVISION'
      : newarkHeaderHits > hobokenHeaderHits
        ? 'NEWARK DIVISION'
        : '';

  const hasHobokenMoves = finalMoves.some((m) =>
    /\bHOBOKEN\b/i.test(`${m.departLocation} ${m.arriveLocation}`)
  );

  const division =
    hasHoboken && hasNewark
      ? 'Hoboken & Newark Divisions'
      : explicitDivision === 'HOBOKEN DIVISION'
        ? 'Hoboken Division'
        : explicitDivision === 'NEWARK DIVISION'
          ? 'Newark Division'
          : hasNewark
            ? 'Newark Division'
            : hasHoboken || hasHobokenMoves
              ? 'Hoboken Division'
              : '';

  return {
    meta: {
      title: division ? `${division} Employee Schedule` : 'Employee Schedule',
      division,
      explicitDivision,
      effectiveDate: 'November 15, 2026',
      sourceFile,
      totalPages: pages.length,
    },
    trains: finalTrains,
    yardMoves: finalMoves,
  };
}
