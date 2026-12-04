import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileText } from 'lucide-react';
import { ReleaseNotesView } from './ReleaseNotesView';

export const InstructionsView: React.FC = React.memo(() => {
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          <div className="space-y-1.5">
            <p>
              This is a simple app, it only extrapolates the information already given to us. It hosts
              no data of its own.
            </p>
            <p>
              Visit{' '}
              <a
                href="https://railcrewcompanion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 underline hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
              >
                https://railcrewcompanion.com
              </a>{' '}
              for a nicer alternative. I have no connection to it.
            </p>
          </div>

          <div className="space-y-1.5">
            <p>This PWA is free for perpetuity, it is for the good of all.</p>
            <p>Feel free to take any ideas from here.</p>
            <p>
              Information about Garden State Rail should be shared freely, access is for all Trainmen.
            </p>
            <p>Local storage, runs offline.</p>
            <p>No data shared, no data mined.</p>
            <p>Updates will come sporadically.</p>
            <p>Any versions of Garden State Rail that are paid are fake.</p>
          </div>

          <div className="space-y-1.5 border-t border-slate-200 pt-6 dark:border-slate-800">
            <p>Users must add the files in Local Files.</p>
            <p>Data is NOT PROVIDED, as that would potentially violate guidelines.</p>
            <p>
              Because there is NO DATA PROVIDED, user must ensure all proper documentation is loaded,
              including any weekly changes that may occur to schedules.
            </p>
            <p>There will be limited support, any requests should be made in Github.</p>
          </div>

          <div className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
            <p>
              If you have any complaints, you can blow me, this is a good will gesture to help out
              all fellow Trainmen.
            </p>
            <div className="space-y-0.5 font-mono text-xs text-slate-600 dark:text-slate-400">
              <p>Edward Kim</p>
              <p>554902</p>
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setReleaseNotesOpen((open) => !open)}
          aria-expanded={releaseNotesOpen}
          aria-controls="instructions-release-notes-panel"
          className={`flex min-h-[44px] w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
            releaseNotesOpen
              ? 'rounded-t-lg border-b border-slate-200 dark:border-slate-800'
              : 'rounded-lg'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Release Notes
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Version history and work in progress
              </p>
            </div>
          </div>
          {releaseNotesOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          )}
        </button>

        {releaseNotesOpen && (
          <div id="instructions-release-notes-panel" className="p-6 sm:p-8">
            <ReleaseNotesView embedded />
          </div>
        )}
      </section>
    </div>
  );
});
