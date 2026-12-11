import { useEffect, useMemo, useState } from 'react';
import { DEMO_AUDIT_LOGS, DEMO_SITES } from '../data/demoData';
import { subscribeAuditLogs } from '../firebase/userProfileService';
import { usePermissions } from '../security/usePermissions';
import { AuditLogRecord } from '../types/models';
import { formatDateTimeIST } from '../utils/formatters';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';

export function AuditLogsPage() {
  const { can, canSite, isSuperAdmin } = usePermissions();
  const [liveLogs, setLiveLogs] = useState<AuditLogRecord[]>([]);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [siteFilter, setSiteFilter] = useState('All');
  const [viewing, setViewing] = useState<AuditLogRecord | null>(null);

  useEffect(() => {
    if (!can('audit_logs', 'read')) return;
    const unsubscribe = subscribeAuditLogs(
      (records) => {
        setLiveLogs(records);
        setLiveError(null);
      },
      (err) => {
        setLiveError(err);
      }
    );
    return () => unsubscribe();
  }, [can]);

  const permittedSites = useMemo(
    () => DEMO_SITES.filter((s) => canSite(s.siteName)),
    [canSite]
  );

  const combinedLogs = useMemo(() => {
    const merged = liveLogs.length > 0 ? [...liveLogs, ...DEMO_AUDIT_LOGS] : DEMO_AUDIT_LOGS;
    if (isSuperAdmin) return merged;
    return merged.filter((entry) => entry.site === 'All Sites' || canSite(entry.siteId ?? entry.site));
  }, [liveLogs, isSuperAdmin, canSite]);

  const filtered =
    siteFilter === 'All'
      ? combinedLogs
      : combinedLogs.filter((a) => a.site === siteFilter || a.site === 'All Sites');

  const columns: ColumnDef<AuditLogRecord>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp (IST)',
      sortable: true,
      sortValue: (r) => r.timestamp,
      render: (r) => (
        <span className="tabular-nums text-xs text-slate-700 whitespace-nowrap">
          {formatDateTimeIST(r.timestamp)}
        </span>
      ),
    },
    {
      key: 'actorName',
      header: 'User & Role',
      render: (r) => (
        <div className="text-xs">
          <p className="font-medium text-slate-900">{r.actorName}</p>
          <p className="text-slate-500">{r.actorRole}</p>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Module',
      sortable: true,
      sortValue: (r) => r.module,
      render: (r) => <span className="text-xs font-medium text-slate-800">{r.module}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      render: (r) => <span className="text-xs text-slate-900">{r.action}</span>,
    },
    {
      key: 'recordRef',
      header: 'Record Ref',
      render: (r) => <span className="font-mono text-xs text-slate-700">{r.recordRef}</span>,
    },
    {
      key: 'site',
      header: 'Site',
      render: (r) => <span className="text-xs text-slate-600">{r.site}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Audit Logs"
        description="Read-only immutable chronological trail of role changes, roster uploads, KM edits, expense approvals, rate changes, and invoice locks."
        demoNotice={
          liveLogs.length > 0
            ? `Showing ${liveLogs.length} live Firestore audit entries alongside sample operational logs.`
            : liveError
              ? `Preview audit entries displayed (Firestore stream note: ${liveError}).`
              : 'Immutable audit trail — edits and deletions are blocked by Firestore Security Rules.'
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search actor, module, action, or record ref..."
        searchFilter={(row, q) =>
          row.actorName.toLowerCase().includes(q) ||
          row.module.toLowerCase().includes(q) ||
          row.action.toLowerCase().includes(q) ||
          row.recordRef.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter audit logs by site"
            value={siteFilter}
            onChange={(e) => setSiteFilter(e.target.value)}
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
        onView={(r) => setViewing(r)}
      />

      <Modal open={Boolean(viewing)} title="Audit Event Details" onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Timestamp (IST)</dt>
              <dd className="tabular-nums">{formatDateTimeIST(viewing.timestamp)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Actor</dt>
              <dd>
                {viewing.actorName} ({viewing.actorRole})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Module / Action</dt>
              <dd>
                {viewing.module} · {viewing.action}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Record Reference</dt>
              <dd className="font-mono text-xs">{viewing.recordRef}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Summary</dt>
              <dd className="text-slate-700">{viewing.summary}</dd>
            </div>
          </dl>
        )}
      </Modal>
    </div>
  );
}
