import { ChangeEvent, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { DEMO_ROSTER_UPLOADS, DEMO_SITES } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { RosterUploadRecord, ToastMessage } from '../types/models';
import { formatDateIST, formatDateTimeIST } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface DailyRosterUploadPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function DailyRosterUploadPage({ onToast }: DailyRosterUploadPageProps) {
  const { can, canSite, filterByScope, userProfile } = usePermissions();
  const permittedSites = DEMO_SITES.filter((s) => canSite(s.id));

  const [uploads, setUploads] = useState<RosterUploadRecord[]>(DEMO_ROSTER_UPLOADS);
  const [selectedSite, setSelectedSite] = useState(
    permittedSites[0]?.siteName ?? DEMO_SITES[0].siteName
  );
  const [rosterDate, setRosterDate] = useState('2026-12-08');
  const [uploadType, setUploadType] = useState<'Daily Roster' | 'Final Reconciled Sheet'>('Daily Roster');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [processingState, setProcessingState] = useState<'Idle' | 'Validating' | 'Ready'>('Idle');
  const [filterSite, setFilterSite] = useState('All');
  const [viewingUpload, setViewingUpload] = useState<RosterUploadRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RosterUploadRecord | null>(null);

  const effectiveSelectedSite =
    permittedSites.some((s) => s.siteName === selectedSite)
      ? selectedSite
      : (permittedSites[0]?.siteName ?? '');

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    if (file) {
      setProcessingState('Validating');
      window.setTimeout(() => {
        setProcessingState('Ready');
      }, 450);
    } else {
      setProcessingState('Idle');
    }
  };

  const handleStageUpload = () => {
    if (!can('daily_rosters', 'create') || !canSite(effectiveSelectedSite)) {
      onToast({
        type: 'error',
        title: 'Site or upload permission denied',
        message: 'You can only upload daily rosters for your assigned operating sites.',
      });
      return;
    }
    if (!selectedFile) {
      onToast({
        type: 'error',
        title: 'No file selected',
        message: 'Please select an Excel (.xlsx/.xls) or CSV (.csv) roster file first.',
      });
      return;
    }

    const newEntry: RosterUploadRecord = {
      id: `ros-${Date.now()}`,
      fileName: selectedFile.name,
      uploadDate: new Date().toISOString(),
      rosterDate,
      siteName: effectiveSelectedSite,
      uploadType,
      totalRows: 0,
      matchedCabs: 0,
      processingStatus: 'Preview Validated',
      uploadedBy: userProfile?.fullName ?? 'Authorized User',
    };

    setUploads((prev) => [newEntry, ...prev]);
    setSelectedFile(null);
    setProcessingState('Idle');
    onToast({
      type: 'success',
      title: 'Roster staged for site',
      message: `${newEntry.fileName} staged for ${effectiveSelectedSite}.`,
    });
  };

  const scopedUploads = filterByScope('daily_rosters', uploads, (u) => ({
    siteIdOrName: u.siteName,
  }));

  const filteredUploads =
    filterSite === 'All' ? scopedUploads : scopedUploads.filter((u) => u.siteName === filterSite);

  const columns: ColumnDef<RosterUploadRecord>[] = [
    {
      key: 'fileName',
      header: 'File Name',
      sortable: true,
      sortValue: (r) => r.fileName,
      render: (r) => (
        <div>
          <p className="font-medium text-slate-900">{r.fileName}</p>
          <p className="text-xs text-slate-500">{r.uploadType}</p>
        </div>
      ),
    },
    {
      key: 'siteName',
      header: 'Operating Site',
      sortable: true,
      sortValue: (r) => r.siteName,
      render: (r) => r.siteName,
    },
    {
      key: 'rosterDate',
      header: 'Roster Date',
      sortable: true,
      sortValue: (r) => r.rosterDate,
      render: (r) => <span className="tabular-nums">{formatDateIST(r.rosterDate)}</span>,
    },
    {
      key: 'uploadDate',
      header: 'Uploaded At (IST)',
      sortable: true,
      sortValue: (r) => r.uploadDate,
      render: (r) => <span className="tabular-nums text-xs">{formatDateTimeIST(r.uploadDate)}</span>,
    },
    {
      key: 'rows',
      header: 'Rows / Matched',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums">
          {r.matchedCabs}/{r.totalRows}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Processing Status',
      render: (r) => <StatusText status={r.processingStatus} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Daily Roster Upload"
        description="Upload daily Excel or CSV rosters scoped to your assigned operating sites."
        demoNotice="Only operating sites assigned to your user profile appear for upload and history review."
      />

      {/* Upload Workspace Card */}
      {can('daily_rosters', 'create') && permittedSites.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5 mb-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Stage New Roster File</h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5">
            <div>
              <label htmlFor="roster-site" className="block text-xs font-medium text-slate-700 mb-1.5">
                Operating Site
              </label>
              <select
                id="roster-site"
                value={effectiveSelectedSite}
                onChange={(e) => setSelectedSite(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
              >
                {permittedSites.map((s) => (
                  <option key={s.id} value={s.siteName}>
                    {s.siteName} ({s.siteCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="roster-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                Roster Date
              </label>
              <input
                id="roster-date"
                type="date"
                value={rosterDate}
                onChange={(e) => setRosterDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
              />
            </div>

            <div>
              <label htmlFor="roster-type" className="block text-xs font-medium text-slate-700 mb-1.5">
                Upload Mode
              </label>
              <select
                id="roster-type"
                value={uploadType}
                onChange={(e) =>
                  setUploadType(e.target.value as 'Daily Roster' | 'Final Reconciled Sheet')
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
              >
                <option value="Daily Roster">Daily Roster (Initial Import)</option>
                <option value="Final Reconciled Sheet">Final Reconciled Excel Sheet</option>
              </select>
            </div>
          </div>

          {/* File Picker Area */}
          <div className="border-2 border-dashed border-slate-300 hover:border-teal-400 transition-colors rounded-lg p-6 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-md bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900">
                  {selectedFile ? selectedFile.name : 'Select an Excel (.xlsx, .xls) or CSV file'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedFile
                    ? `Size: ${(selectedFile.size / 1024).toFixed(1)} KB · Selected Date: ${formatDateIST(
                        rosterDate
                      )}`
                    : 'Columns expected: Trip Ref, Date, Client, Cab Number, Driver, Pickup, Drop'}
                </p>
                <div className="mt-2 flex items-center gap-2 text-xs">
                  <span className="text-slate-500">Processing Status:</span>
                  {processingState === 'Validating' ? (
                    <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Checking file metadata...
                    </span>
                  ) : processingState === 'Ready' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Ready to stage
                    </span>
                  ) : (
                    <span className="text-slate-600">Awaiting file selection</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <label className="cursor-pointer px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap">
                <span>Browse File</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
              <button
                type="button"
                onClick={handleStageUpload}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Roster</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Upload History Table */}
      <DataTable
        data={filteredUploads}
        columns={columns}
        searchPlaceholder="Search by file name, site, or uploader..."
        searchFilter={(row, q) =>
          row.fileName.toLowerCase().includes(q) ||
          row.siteName.toLowerCase().includes(q) ||
          row.uploadedBy.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter uploads by site"
            value={filterSite}
            onChange={(e) => setFilterSite(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Permitted Sites</option>
            {permittedSites.map((s) => (
              <option key={s.id} value={s.siteName}>
                {s.siteName}
              </option>
            ))}
          </select>
        }
        onView={(row) => setViewingUpload(row)}
        onDelete={can('daily_rosters', 'delete') ? (row) => setDeleteTarget(row) : undefined}
        emptyTitle="No roster uploads found"
        emptyDescription="Upload a daily roster Excel or CSV file above to see upload history."
      />

      <Modal
        open={Boolean(viewingUpload)}
        title="Roster Upload Details"
        subtitle="Site-scoped upload record"
        onClose={() => setViewingUpload(null)}
      >
        {viewingUpload && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">File Name</dt>
              <dd className="font-medium text-slate-900 mt-0.5">{viewingUpload.fileName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Operating Site</dt>
              <dd className="font-medium text-slate-900 mt-0.5">{viewingUpload.siteName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Roster Date</dt>
              <dd className="tabular-nums mt-0.5">{formatDateIST(viewingUpload.rosterDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Uploaded At (IST)</dt>
              <dd className="tabular-nums mt-0.5">{formatDateTimeIST(viewingUpload.uploadDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Upload Mode</dt>
              <dd className="mt-0.5">{viewingUpload.uploadType}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="mt-0.5">
                <StatusText status={viewingUpload.processingStatus} />
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Upload Entry?"
        description={`Are you sure you want to remove "${deleteTarget?.fileName}" from upload history?`}
        confirmLabel="Remove"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget && can('daily_rosters', 'delete')) {
            setUploads((prev) => prev.filter((u) => u.id !== deleteTarget.id));
            onToast({ type: 'info', title: 'Upload entry removed' });
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
