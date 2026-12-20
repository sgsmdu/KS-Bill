import React from 'react';
import { FileSpreadsheet, Lock } from 'lucide-react';
import { BusinessInvoiceConfig, TallyLedgerMapping } from '../../types/adminSettings';
import { CompletedBill } from '../../types/billing';
import { CustomerLedgerEntry, CustomerRecord, VendorRecord } from '../../types/directory';
import { ManagedProduct, PurchaseBill } from '../../types/inventory';
import { AddonId, PlatformRole } from '../../types/platform';
import {
  BusinessBackupStateInput,
  KsBusinessBackupPayload,
} from '../../utils/databaseBackup';
import {
  isDatabaseBackupAllowed,
  isEwayEinvoiceAllowed,
  isGstFilingAllowed,
  isTallyExportAllowed,
} from '../../utils/shopGating';
import { DatabaseBackupPanel } from '../admin/DatabaseBackupPanel';
import { EwayEinvoicePanel } from '../admin/EwayEinvoicePanel';
import { GstFilingPanel } from '../admin/GstFilingPanel';
import { TallyExportPanel } from '../admin/TallyExportPanel';

interface ExportsComplianceModuleProps {
  actorRole: PlatformRole;
  actorName?: string;
  enabledAddons: AddonId[];
  businessConfig: BusinessInvoiceConfig;
  gstType: 'with_gst' | 'without_gst';
  items: ManagedProduct[];
  customers: CustomerRecord[];
  customerLedger?: CustomerLedgerEntry[];
  vendors: VendorRecord[];
  invoices: CompletedBill[];
  purchaseBills: PurchaseBill[];
  getCurrentBackupInput?: () => BusinessBackupStateInput | null;
  onApplyRestoredBackup?: (payload: KsBusinessBackupPayload) => void;
  onSaveTallyLedgerMapping?: (mapping: TallyLedgerMapping) => void;
  onToggleEinvoiceApplicable?: (enabled: boolean) => void;
  onNotify: (msg: string) => void;
}

const DisabledModuleNotice: React.FC<{ title: string }> = ({ title }) => (
  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-center gap-2.5 text-xs text-slate-600">
    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
    <span>
      <strong>{title}</strong> is disabled for this store plan. Enable it in KS Billing Company
      Console to unlock.
    </span>
  </div>
);

export const ExportsComplianceModule: React.FC<ExportsComplianceModuleProps> = ({
  actorRole,
  actorName = 'Shop Admin',
  enabledAddons,
  businessConfig,
  gstType,
  items,
  customers,
  customerLedger = [],
  vendors,
  invoices,
  purchaseBills,
  getCurrentBackupInput,
  onApplyRestoredBackup,
  onSaveTallyLedgerMapping,
  onToggleEinvoiceApplicable,
  onNotify,
}) => {
  const gstAllowed = isGstFilingAllowed(actorRole, enabledAddons);
  const ewayAllowed = isEwayEinvoiceAllowed(actorRole, enabledAddons);
  const tallyAllowed = isTallyExportAllowed(actorRole, enabledAddons);
  const backupAllowed = isDatabaseBackupAllowed(actorRole, enabledAddons);

  return (
    <div data-testid="exports-compliance-module" className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-blue-700" />
            GST Returns, E-Way/IRN, Tally &amp; Database Backup — {businessConfig.businessName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Dedicated compliance exports and business backup tools, strictly isolated per business
            name and controlled by your Super Admin store plan.
          </p>
        </div>
      </div>

      {gstAllowed ? (
        <GstFilingPanel
          actorRole={actorRole}
          actorName={actorName}
          businessConfig={businessConfig}
          invoices={invoices}
          purchaseBills={purchaseBills}
          items={items}
          customerLedger={customerLedger}
          customers={customers}
          onNotify={onNotify}
        />
      ) : (
        <DisabledModuleNotice title="GSTR-1 & GSTR-3B Exports" />
      )}

      {ewayAllowed ? (
        <EwayEinvoicePanel
          actorRole={actorRole}
          actorName={actorName}
          businessConfig={businessConfig}
          gstType={gstType}
          invoices={invoices}
          items={items}
          onToggleEinvoiceApplicable={onToggleEinvoiceApplicable}
          onNotify={onNotify}
        />
      ) : (
        <DisabledModuleNotice title="E-Way Bill & GST E-Invoicing (IRN)" />
      )}

      {tallyAllowed ? (
        <TallyExportPanel
          actorRole={actorRole}
          actorName={actorName}
          enabledAddons={enabledAddons}
          businessConfig={businessConfig}
          gstType={gstType}
          items={items}
          customers={customers}
          vendors={vendors}
          invoices={invoices}
          purchaseBills={purchaseBills}
          onSaveLedgerMapping={onSaveTallyLedgerMapping}
          onNotify={onNotify}
        />
      ) : (
        <DisabledModuleNotice title="Tally Prime XML Sync" />
      )}

      {backupAllowed && getCurrentBackupInput && onApplyRestoredBackup ? (
        <DatabaseBackupPanel
          actorRole={actorRole}
          actorName={actorName}
          getCurrentBackupInput={getCurrentBackupInput}
          onApplyRestoredBackup={onApplyRestoredBackup}
          onNotify={onNotify}
        />
      ) : (
        !backupAllowed && <DisabledModuleNotice title="Database Backup & Export" />
      )}
    </div>
  );
};
