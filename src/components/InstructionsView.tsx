import React from 'react';

export const InstructionsView: React.FC = () => {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          This is a simple app, it only extrapolates the information already given to us. It hosts
          no data of its own.
        </p>

        <div className="space-y-1.5">
          <p>This PWA is free for perpetuity, it is for the good of all.</p>
          <p>Information should be shared freely, access is for all Trainmen.</p>
          <p>Locally storage, runs offline.</p>
          <p>No data shared, no data mined.</p>
          <p>Updates will come sporadically.</p>
          <p>Any versions that are paid are fake.</p>
        </div>

        <div className="space-y-1.5 border-t border-slate-200 pt-6 dark:border-slate-800">
          <p>Users must add the files in Local Files (on the bottom left).</p>
          <p>Data is NOT PROVIDED, as that would potentially violate guidelines.</p>
          <p>
            Because there is NO DATA PROVIDED, user must ensure all proper documentation is loaded,
            including any weekly changes that may occur to schedules.
          </p>
          <p>There will be limited support, as that may violate guidelines.</p>
        </div>

        <div className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
          <p>
            If you have any complaints, you can blow me, this is a good will gesture to help out
            all fellow Trainmen.
          </p>
          <div className="space-y-0.5 font-mono text-xs text-slate-600 dark:text-slate-400">
            <p>Edward Kim</p>
            <p>554902</p>
            <p>viasacra89@gmail.com</p>
          </div>
        </div>
      </div>
    </div>
  );
};
