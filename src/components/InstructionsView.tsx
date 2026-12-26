import React, { useCallback, useState } from 'react';
import { ChevronRight, FileText } from 'lucide-react';
import { ChangelogModal } from './ChangelogModal';

export const InstructionsView: React.FC = React.memo(() => {
  const [changelogOpen, setChangelogOpen] = useState(false);

  const handleOpenChangelog = useCallback(() => {
    setChangelogOpen(true);
  }, []);

  const handleCloseChangelog = useCallback(() => {
    setChangelogOpen(false);
  }, []);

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
              for an alternative with active support. I have no connection to it.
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
            <p>If the server ever dies, the app will still run forever, as it is run and stored on your local device</p>
            <p>Any versions of Garden State Rail that are paid are fake.</p>
          </div>

          <div className="space-y-1.5 border-t border-slate-200 pt-6 dark:border-slate-800">
            <p>Users must add the files in Config.</p>
            <p>Enable persistent storage for faster loading times.</p>
            <p>Data is NOT PROVIDED, as that would potentially violate guidelines.</p>
            <p>
              Because there is NO DATA PROVIDED, user must ensure all proper documentation is loaded,
              including any weekly changes that may occur to schedules.
            </p>
            <p>If there are issues, try reloading the files, or deleting them if nothing else works.</p>
            <p>There will be limited support, any requests should be made in Github.</p>
          </div>

          <div className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
            <p>
              If you have any complaints, you can blow me.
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
          onClick={handleOpenChangelog}
          aria-haspopup="dialog"
          aria-expanded={changelogOpen}
          className="flex min-h-[44px] w-full items-center justify-between gap-4 rounded-lg px-6 py-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
        >
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Release Notes &amp; Changelogs
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                View version history and work in progress
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </section>

      <ChangelogModal open={changelogOpen} onClose={handleCloseChangelog} />
    </div>
  );
});
