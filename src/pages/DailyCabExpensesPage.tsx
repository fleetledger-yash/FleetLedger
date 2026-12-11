import { useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { DEMO_CABS, DEMO_EXPENSES, DEMO_SITES, DEMO_SUB_VENDORS } from '../data/demoData';
import { usePermissions } from '../security/usePermissions';
import { DailyCabExpenseRecord, ToastMessage } from '../types/models';
import { formatDateIST, formatINR } from '../utils/formatters';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { ColumnDef, DataTable } from '../components/ui/DataTable';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusText } from '../components/ui/StatusText';

interface DailyCabExpensesPageProps {
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

export function DailyCabExpensesPage({ onToast }: DailyCabExpensesPageProps) {
  const { can, canRecord, filterByScope } = usePermissions();
  const [expenses, setExpenses] = useState<DailyCabExpenseRecord[]>(DEMO_EXPENSES);
  const [statusFilter, setStatusFilter] = useState('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [viewing, setViewing] = useState<DailyCabExpenseRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    expense: DailyCabExpenseRecord;
    action: 'Approve' | 'Reject' | 'Delete';
  } | null>(null);

  const permittedCabs = useMemo(
    () =>
      DEMO_CABS.filter((cab) => {
        const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === cab.ownerName);
        return canRecord('daily_expenses', 'create', {
          siteIdsOrNames: cab.permittedSites,
          vendorIdOrName: sub?.parentVendorName ?? (cab.ownerType === 'Vendor' ? cab.ownerName : null),
          subVendorIdOrName: cab.ownerType === 'Sub-Vendor' ? cab.ownerName : null,
          ownerType: cab.ownerType,
          ownerName: cab.ownerName,
        });
      }),
    [canRecord]
  );

  const [form, setForm] = useState({
    expenseDate: '2026-12-08',
    cabNumber: '',
    siteName: '',
    expenseCategory: 'Fuel' as DailyCabExpenseRecord['expenseCategory'],
    amount: '',
    description: '',
  });

  const effectiveCabNumber = form.cabNumber || permittedCabs[0]?.cabNumber || '';
  const selectedCab = permittedCabs.find((c) => c.cabNumber === effectiveCabNumber) ?? null;
  const cabPermittedSites = useMemo(() => {
    if (!selectedCab) return [];
    return selectedCab.permittedSites;
  }, [selectedCab]);
  const effectiveSiteName =
    (form.siteName && cabPermittedSites.includes(form.siteName) ? form.siteName : cabPermittedSites[0]) ||
    DEMO_SITES[0].siteName;

  const openLogModal = () => {
    const firstCab = permittedCabs[0];
    setForm({
      expenseDate: '2026-12-08',
      cabNumber: firstCab?.cabNumber ?? '',
      siteName: firstCab?.permittedSites[0] ?? '',
      expenseCategory: 'Fuel',
      amount: '',
      description: '',
    });
    setModalOpen(true);
  };

  const handleSave = () => {
    if (!can('daily_expenses', 'create')) {
      onToast({ type: 'error', title: 'Permission denied', message: 'Your role cannot submit cab expenses.' });
      return;
    }

    const targetCab = permittedCabs.find((c) => c.cabNumber === effectiveCabNumber);
    if (!targetCab) {
      onToast({
        type: 'error',
        title: 'Cab authorization denied',
        message: 'You can only submit daily expenses against your own registered and site-permitted cabs.',
      });
      return;
    }

    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === targetCab.ownerName);
    const hasCabScope = canRecord('daily_expenses', 'create', {
      siteIdOrName: effectiveSiteName,
      vendorIdOrName: sub?.parentVendorName ?? (targetCab.ownerType === 'Vendor' ? targetCab.ownerName : null),
      subVendorIdOrName: targetCab.ownerType === 'Sub-Vendor' ? targetCab.ownerName : null,
      ownerType: targetCab.ownerType,
      ownerName: targetCab.ownerName,
    });
    if (!hasCabScope) {
      onToast({
        type: 'error',
        title: 'Site or ownership violation blocked',
        message: `Cab ${targetCab.cabNumber} is not authorized under your account for site ${effectiveSiteName}.`,
      });
      return;
    }

    const amountNum = Number(form.amount);
    if (!targetCab.cabNumber || !form.amount || Number.isNaN(amountNum) || amountNum <= 0) {
      onToast({
        type: 'error',
        title: 'Invalid expense entry',
        message: 'Select a permitted cab number and enter a positive INR amount.',
      });
      return;
    }

    const created: DailyCabExpenseRecord = {
      id: `exp-${Date.now()}`,
      expenseDate: form.expenseDate,
      cabNumber: targetCab.cabNumber,
      subVendor: targetCab.ownerName,
      siteName: effectiveSiteName,
      expenseCategory: form.expenseCategory,
      amount: amountNum,
      description: form.description || 'Daily cab expense entry',
      receiptAttached: false,
      approvalStatus: 'Pending',
    };
    setExpenses((prev) => [created, ...prev]);
    setModalOpen(false);
    setForm({ ...form, amount: '', description: '' });
    onToast({
      type: 'success',
      title: 'Expense logged against cab',
      message: `Tagged strictly to ${created.cabNumber} (${created.siteName}) for approval.`,
    });
  };

  const handleConfirmAction = () => {
    if (!confirmAction) return;
    const { expense, action } = confirmAction;
    if (action === 'Delete') {
      if (!can('daily_expenses', 'delete')) {
        onToast({ type: 'error', title: 'Delete permission denied' });
        setConfirmAction(null);
        return;
      }
      setExpenses((prev) => prev.filter((e) => e.id !== expense.id));
      onToast({ type: 'info', title: 'Expense entry deleted' });
    } else {
      if (!can('daily_expenses', 'approve')) {
        onToast({ type: 'error', title: 'Approval permission denied' });
        setConfirmAction(null);
        return;
      }
      const nextStatus = action === 'Approve' ? 'Approved' : 'Rejected';
      setExpenses((prev) =>
        prev.map((e) => (e.id === expense.id ? { ...e, approvalStatus: nextStatus } : e))
      );
      onToast({
        type: action === 'Approve' ? 'success' : 'warning',
        title: `Expense ${nextStatus.toLowerCase()}`,
      });
    }
    setConfirmAction(null);
  };

  const scopedExpenses = filterByScope('daily_expenses', expenses, (e) => {
    const sub = DEMO_SUB_VENDORS.find((sv) => sv.subVendorName === e.subVendor);
    return {
      siteIdOrName: e.siteName,
      vendorIdOrName: sub?.parentVendorName ?? null,
      subVendorIdOrName: e.subVendor,
    };
  });

  const filtered =
    statusFilter === 'All'
      ? scopedExpenses
      : scopedExpenses.filter((e) => e.approvalStatus === statusFilter);

  const columns: ColumnDef<DailyCabExpenseRecord>[] = [
    {
      key: 'expenseDate',
      header: 'Expense Date',
      sortable: true,
      sortValue: (r) => r.expenseDate,
      render: (r) => <span className="tabular-nums whitespace-nowrap">{formatDateIST(r.expenseDate)}</span>,
    },
    {
      key: 'cabNumber',
      header: 'Cab Number',
      sortable: true,
      sortValue: (r) => r.cabNumber,
      render: (r) => <span className="font-mono text-xs font-semibold text-slate-900">{r.cabNumber}</span>,
    },
    {
      key: 'subVendor',
      header: 'Sub-Vendor',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-900">{r.subVendor}</p>
          <p className="text-slate-500">{r.siteName}</p>
        </div>
      ),
    },
    {
      key: 'expenseCategory',
      header: 'Category',
      render: (r) => r.expenseCategory,
    },
    {
      key: 'amount',
      header: 'Amount (₹)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.amount,
      render: (r) => <span className="tabular-nums font-semibold text-slate-900">{formatINR(r.amount)}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      render: (r) => <span className="text-xs text-slate-600 line-clamp-1 max-w-[240px]">{r.description}</span>,
    },
    {
      key: 'approvalStatus',
      header: 'Approval Status',
      render: (r) => <StatusText status={r.approvalStatus} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Daily Cab Expenses"
        description="Log and approve daily expenses strictly tagged to your authorized cabs and permitted operating sites."
        demoNotice="Cab isolation rule: Every expense belongs to one registered cab and never mixes with other sub-vendors or unauthorized sites."
        actions={
          can('daily_expenses', 'create') && permittedCabs.length > 0 ? (
            <button
              type="button"
              onClick={openLogModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Log Cab Expense</span>
            </button>
          ) : undefined
        }
      />

      <DataTable
        data={filtered}
        columns={columns}
        searchPlaceholder="Search cab number, sub-vendor, category, or description..."
        searchFilter={(row, q) =>
          row.cabNumber.toLowerCase().includes(q) ||
          row.subVendor.toLowerCase().includes(q) ||
          row.expenseCategory.toLowerCase().includes(q) ||
          row.description.toLowerCase().includes(q)
        }
        filterControls={
          <select
            aria-label="Filter expenses by approval status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="All">All Approval Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        }
        extraRowActions={(row) =>
          row.approvalStatus === 'Pending' && can('daily_expenses', 'approve') ? (
            <>
              <button
                type="button"
                title="Approve expense"
                aria-label="Approve expense"
                onClick={() => setConfirmAction({ expense: row, action: 'Approve' })}
                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded transition-colors"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Reject expense"
                aria-label="Reject expense"
                onClick={() => setConfirmAction({ expense: row, action: 'Reject' })}
                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : null
        }
        onView={(r) => setViewing(r)}
        onDelete={
          can('daily_expenses', 'delete')
            ? (r) => setConfirmAction({ expense: r, action: 'Delete' })
            : undefined
        }
      />

      <Modal open={Boolean(viewing)} title="Cab Expense Detail" onClose={() => setViewing(null)}>
        {viewing && (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Cab Number</dt>
              <dd className="font-mono font-semibold">{viewing.cabNumber}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Sub-Vendor · Site</dt>
              <dd>
                {viewing.subVendor} · {viewing.siteName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Expense Date</dt>
              <dd className="tabular-nums">{formatDateIST(viewing.expenseDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Category & Amount</dt>
              <dd className="font-semibold tabular-nums">
                {viewing.expenseCategory} · {formatINR(viewing.amount)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Description</dt>
              <dd>{viewing.description}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd>
                <StatusText status={viewing.approvalStatus} />
              </dd>
            </div>
          </dl>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title="Log Daily Cab Expense"
        subtitle="Only cabs registered to your account and permitted sites are eligible"
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expense Date</label>
              <input
                type="date"
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Permitted Cab *</label>
              <select
                value={effectiveCabNumber}
                onChange={(e) => setForm({ ...form, cabNumber: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              >
                {permittedCabs.map((c) => (
                  <option key={c.id} value={c.cabNumber}>
                    {c.cabNumber} ({c.ownerName})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Operating Site *</label>
              <select
                value={effectiveSiteName}
                onChange={(e) => setForm({ ...form, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                {cabPermittedSites.map((site) => (
                  <option key={site} value={site}>
                    {site}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expense Category</label>
              <select
                value={form.expenseCategory}
                onChange={(e) =>
                  setForm({
                    ...form,
                    expenseCategory: e.target.value as DailyCabExpenseRecord['expenseCategory'],
                  })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              >
                <option value="Fuel">Fuel</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Driver Advance">Driver Advance</option>
                <option value="Parking">Parking</option>
                <option value="Challan">Challan</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (INR ₹) *</label>
              <input
                type="number"
                min="1"
                placeholder="₹ 0"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Reason or receipt reference"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors"
            >
              Submit Expense
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={`${confirmAction?.action ?? ''} Cab Expense?`}
        description={
          confirmAction
            ? `${confirmAction.action} ${formatINR(confirmAction.expense.amount)} expense for cab ${
                confirmAction.expense.cabNumber
              }?`
            : ''
        }
        confirmLabel={confirmAction?.action ?? 'Confirm'}
        tone={confirmAction?.action === 'Approve' ? 'primary' : 'danger'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
