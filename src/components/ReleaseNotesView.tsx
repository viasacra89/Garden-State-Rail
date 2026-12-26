import React, { useState } from 'react';

interface ReleaseEntry {
  version: string;
  changes: string[];
}

const RECENT_RELEASE_COUNT = 3;

const RELEASE_HISTORY: ReleaseEntry[] = [
  {
    version: '1.2.7',
    changes: [
      'Limited automatic app update checks to at most once every 24 hours across reloads and restarts, while keeping manual checks available on demand via the Update button in Config.',
    ],
  },
  {
    version: '1.2.6a',
    changes: [
      'Added a Delete Bulletin Files button with confirmation under Config → Bulletin to remove all uploaded Bulletin files at once.',
      'Locked the Overtime header height so toggling column sorts or filters no longer shifts the search bar and table on mobile, and darkened the selected job row highlight.',
      'Updated Longest Break under Jobs to display "Holiday" when a job is off for a holiday.',
    ],
  },
  {
    version: '1.2.6',
    changes: [
      'Updated the Overtime panel by adding an Extra toggle (hiding Extra Assignments and Extra Yard jobs by default, and showing only Extra jobs when enabled), removing the On Duty column, Holiday toggle, Holiday search, and sort bar, and renaming Legs to Trains with clickable weekly total sorting.',
      'Shortened Overtime table status messages to "IN EFFECT <date>" and "ERROR IN SOURCE" and locked column widths so pages stay evenly aligned.',
      'Flagged non-Extra jobs with fewer than 5 working days as an error in the Crew Board or Bulletin across Jobs, Overtime, and Job Details.',
      'Increased the maximum number of Bulletins from 10 to 20.',
      'Updated version upgrades so saved files only reload automatically when file-parsing logic changes, and updated the new-version banner wording to "Please Update To Version".',
    ],
  },
  {
    version: '1.2.5',
    changes: [
      'Added interactive sorting for Longest Break and Weekly Overtime columns in the Overtime panel, allowing jobs to be ranked from longest to shortest break (or reversed) and switched back to Weekly Overtime.',
    ],
  },
  {
    version: '1.2.4',
    changes: [
      'Flagged jobs with Total Hours exceeding 16 hours as an error in the Crew Board or Bulletin across Jobs, Overtime, and Job Details.',
      'Cleaned up the mobile Overtime panel columns so all information fits cleanly on screen without horizontal scrolling.',
      'Fixed installed mobile app back-button navigation so pressing Back from Jobs or other tabs no longer causes a blank white screen.',
    ],
  },
  {
    version: '1.2.1',
    changes: [
      'Updated the Overtime panel by replacing the Highest/Lowest OT toggle with a Role filter pulldown (TC, AC, CO), streamlining search to job and terminal, removing the # column, renaming Paid Hours (Normalized) to Paid Hours, and adding a Longest Break column showing the duration and days it occurs.',
      'Fixed the mobile date header layout in Jobs and Trains so the Today button and date search stay anchored on the right while the Holiday indicator appears on the left.',
      'Added a utulocal60 quick link next to Update in Config, added Active badges to all active Bulletins, and added a reminder next to the Bulletin header to upload all relevant Bulletins.',
      'Streamlined Config section headings and upload summaries across Crew Board, Employee Schedule, Bulletin, and Roster.',
    ],
  },
  {
    version: '1.2.0',
    changes: [
      'Added a Today button and interactive date search calendar picker to the Trains navigation panel, matching the Jobs header bar size and layout.',
      'Added a Holiday indicator next to the Today button and date search in both Jobs and Trains whenever a holiday date is selected.',
      'Updated Trains so clicking any Crew Board job working a train opens that job directly in the Jobs navigation panel for the selected date.',
      'Added a Date column next to Employee Number in Roster displaying each employee’s Seniority date formatted as Month/Day/Year (MM/DD/YYYY), with date sorting and search support.',
      'Added Longest Break tracking to the Jobs daily schedule summary.',
      'Updated Ticket Collector (TC) jobs so the first train route starts at the job’s Terminal and the last train route ends at the job’s Terminal.',
      'Updated DHSS and DHNY deadhead durations to 25 minutes, mapped YN jobs to SUNNYSIDE YARD, and mapped train station code MN to MONTCLAIR STATE UNIV.',
    ],
  },
  {
    version: '1.1.3',
    changes: [
      'Added a 12 hr / 24 hr Time Format toggle in Config applied across Jobs, Trains, Overtime, and Job Detail schedules.',
      'Renamed Local Files to Config, moved the Theme selector into Config beside Time Format, and updated all app references.',
      'Moved the My Job button to the top-right header next to Install App and made it accessible across Jobs, Trains, Overtime, Roster, and Optionals.',
      'Added a Terminal filter pulldown in Overtime and aligned the search, Terminal, Highest/Lowest OT, Holiday week, and Normal/Holiday controls with fixed widths across desktop and mobile.',
      'Hardened Config file deletion and empty-data handling, improved cross-platform compatibility (including iOS Safari input zoom prevention and older browser fallbacks), and strengthened offline PWA cache protection.',
    ],
  },
  {
    version: '1.1.2',
    changes: [
      'Updated the app icon across bookmarks, installed home-screen shortcuts, and the Garden State Rail navigation header, with the icon embedded directly into the application.',
      'Improved automatic update checking when opening or resuming the installed app so new versions load reliably while keeping offline mode and saved local files intact.',
    ],
  },
  {
    version: '1.1.1a',
    changes: [
      'UI improvements.',
    ],
  },
  {
    version: '1.1.1',
    changes: [
      'Kept only the Active Crew Board, Active Employee Schedule, and current/upcoming Bulletins in the database and schedule pool; older Bulletins, Crew Boards, and Employee Schedules prior to the Active Crew Board date are marked "Inactive" in Local Files without loading into the database, while future-dated uploads stage as "Scheduled" until their effective date.',
      'Snapshotted uploaded files immediately into local browser storage so Crew Boards, Employee Schedules, Bulletins, and Rosters continue functioning offline and across reloads even if the original local files are deleted.',
      'Updated Flagman role parsing (including CO/FL jobs such as HF-82) so Flag roles without Off Duty or Total Hours display Daily Assignment details with no Train Numbers and ignore irrelevant CONTACT and VICE lines.',
      'Updated Weekly Schedule calculations so Drill-only days display "Drill" for Paid Hours (Normalized) and Overtime.',
    ],
  },
  {
    version: '1.1.0',
    changes: [
      'Renamed the Deadhead tab to Optionals (with header "Optionals (Pulled from utulocal60)").',
      'Added a built-in Mileage lookup under Optionals with searchable Origin and Destination pulldowns displaying One Way and Round Trip distances in Miles.',
      'Added a built-in Deadhead travel-time lookup under Optionals with searchable Origin and Destination pulldowns displaying directional times in hours and minutes (e.g. 1 Hour 20 Minutes).',
      'Added a collapsible, searchable Claim Codes reference section under Optionals covering payroll and PTO claim codes.',
      'Updated Installed App back-button behavior so pressing Back from other tabs returns to Jobs and pressing Back from Jobs exits cleanly without a blank screen.',
      'Fixed station code M1 (e.g. 6273M1 on GN-39 TC) to map to Montclair State Univ.',
    ],
  },
  {
    version: '1.0.9',
    changes: [
      'Added effective date notifications for jobs from Bulletins not yet in effect (e.g. DO-45 TC in Bulletin 49-2026T is in effect 12/13/2026).',
      'Restricted effective date warnings strictly to newly advertised jobs that do not exist in the Crew Board, preventing false pending notices on existing Crew Board jobs.',
      'Added effective date badges in Job Search results, warning banners across the Daily, Weekly, and Regular schedule cards, and effective date metadata in the Job Detail drawer.',
      'Enhanced Bulletin code and filename parsing to flexibly handle variations in separators and optional trailing designations.',
    ],
  },
  {
    version: '1.8',
    changes: [
      'Improved Bulletin PDF and Word parsing so non-abolished advertised jobs (including vacancies, re-advertisements, and hold downs such as DO-45 in Bulletin 49-2026T) are added to the job pool automatically without overwriting existing Crew Board assignments.',
      'Improved division inference and Job Search ranking so newly added Bulletin jobs appear under the correct division and rank immediately when searching by symbol or job number.',
    ],
  },
  {
    version: '1.0.7',
    changes: [
      'Fixed an issue where automatic file reloading on a new app version could enter a continuous loop when multiple Crew Boards, Bulletins, or a Roster were loaded.',
    ],
  },
  {
    version: '1.06a',
    changes: [
      'Enabled Background Tone switching in Light Mode (Slate, Soft Gray, Warm Stone, Sky Blue, Soft Sage, and High Contrast) across the page background, cards, sidebar, header, bottom bar, and browser theme color.',
      'Added a "My Job" shortcut button to the Jobs menu and moved the "Save Job" button next to the job search bar.',
      'Updated Bulletin processing so new non-abolished jobs are added to the job pool automatically, abolished jobs are never added, and existing abolished jobs are removed on the Bulletin effective date.',
      'Fixed GitHub Pages blank white screen on subpath deployments and improved cached-bundle recovery.',
    ],
  },
  {
    version: '1.0.6',
    changes: [
      'Added a Changelogs & Release Notes popup modal accessible from the Instructions tab and header.',
      'Added an "INCOMPLETE INFORMATION IN THE CREW BOARD OR BULLETIN" warning for jobs missing an On Duty or Off Duty time.',
      'Fixed TR-58 TC leading HOS tag bleed on train number TR3896NB and added Bound Brook (BB) train suffix recognition for RA-34 TC (5515BB).',
      'Added automatic full re-processing of all stored Crew Boards, Employee Schedules, Bulletins, and Rosters whenever a new app version is deployed.',
      'Fixed Bulletin effective dates so they are determined solely from the filename and displayed as "Bulletin <code/number> is Effective MM/DD/YYYY" (e.g. Bulletin 49-2026T is Effective 12/13/2026).',
    ],
  },
  {
    version: '1.0.5',
    changes: [
      'Added parallel startup preloading and tab pre-warming for faster initial load and instant tab switching.',
      'Enhanced full offline PWA support with precached PDF/Word/Roster parsers, cache-first asset routing, and a dismissible offline notice.',
      'Hardened file removal and Delete All Uploaded Files so deleted schedules, bulletins, and rosters stay cleared across reloads.',
      'Improved iOS and Android compatibility with safe-area padding, touch-friendly controls, and mobile bottom navigation.',
      'Updated Release Notes to display the latest 3 versions with earlier releases accessible from a Previous Versions pulldown menu.',
      'Removed the passcode lock screen.',
    ],
  },
  {
    version: '1.0.4',
    changes: [
      'Added Appearance & Colors customizer with accent presets, custom color picker, and background tones (Slate, Neutral, Warm Stone, Midnight, and OLED Black).',
      'Moved Light/Dark mode switching into the color palette menu and removed the standalone header toggle.',
      'Added Release Notes tab.',
    ],
  },
  {
    version: '1.0.3',
    changes: [
      'Added single-file Roster upload in Local Files (requires "roster" in the file name, 20 MB limit) stored separately from Crew Boards, Employee Schedules, and Bulletins.',
      'Added searchable Roster tab displaying Rank, Name, and Employee Number with sorting pulldown menu and pagination.',
      'Hardened Roster deletion so removing a file clears all stored Roster data while keeping Roster ready for future uploads.',
    ],
  },
  {
    version: '1.0.2',
    changes: [
      'Updated Instructions wording and added link to railcrewcompanion.com.',
    ],
  },
  {
    version: '1.0.1',
    changes: [
      'Fixed Install App behavior on Android.',
      'Fixed GitHub Pages loading with relative asset paths.',
      'Removed Door Codes tab and refined Instructions text.',
    ],
  },
  {
    version: '1.0.0',
    changes: [
      'Initial release of Garden State Rail offline PWA.',
      'Added Jobs, Trains, Overtime, Instructions, and Local Files management for Crew Boards, Employee Schedules, and Bulletins.',
    ],
  },
];

interface ReleaseNotesViewProps {
  embedded?: boolean;
}

export const ReleaseNotesView: React.FC<ReleaseNotesViewProps> = React.memo(({ embedded = false }) => {
  const recentReleases = RELEASE_HISTORY.slice(0, RECENT_RELEASE_COUNT);
  const olderReleases = RELEASE_HISTORY.slice(RECENT_RELEASE_COUNT);
  const [selectedOlderVersion, setSelectedOlderVersion] = useState<string>('');

  const selectedOlderRelease =
    olderReleases.find((entry) => entry.version === selectedOlderVersion) || null;

  const content = (
    <div className="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
      {/* Work in Progress */}
        <section className="rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Work in Progress
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
            <li>some station codes are still messed up</li>
            <li>figuring out DHSS and DHNY</li>
          </ul>
        </section>

        {/* Latest 3 Versions */}
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {recentReleases.map((release) => (
            <section
              key={release.version}
              className="py-5 first:pt-1 last:pb-0"
            >
              <h3 className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                Version {release.version}
              </h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                {release.changes.map((change, idx) => (
                  <li key={idx}>{change}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* Earlier Versions Pulldown */}
        {olderReleases.length > 0 && (
          <section className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor="previous-release-select"
                className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
              >
                Previous Versions
              </label>
              <select
                id="previous-release-select"
                value={selectedOlderVersion}
                onChange={(e) => setSelectedOlderVersion(e.target.value)}
                aria-label="View previous version release notes"
                className="h-11 rounded-md border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-700 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 sm:h-9 sm:w-56 sm:text-xs"
              >
                <option value="">Select an earlier version...</option>
                {olderReleases.map((release) => (
                  <option key={release.version} value={release.version}>
                    Version {release.version}
                  </option>
                ))}
              </select>
            </div>

            {selectedOlderRelease && (
              <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <h3 className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                  Version {selectedOlderRelease.version}
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
                  {selectedOlderRelease.changes.map((change, idx) => (
                    <li key={idx}>{change}</li>
                  ))}
                </ul>
              </div>
            )}
        </section>
      )}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
      {content}
    </div>
  );
});
