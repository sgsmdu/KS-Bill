import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  Lock,
  Plus,
  Save,
  X,
} from 'lucide-react';
import {
  CustomerRecord,
  PartyBaseRecord,
  PartyRole,
  RolePermissions,
  VendorRecord,
} from '../../types/directory';
import { checkDuplicateContact } from '../../utils/directoryLogic';
import { roundMoney } from '../../utils/inventoryLogic';

interface PartyFormModalProps {
  isOpen: boolean;
  role: PartyRole;
  sameRoleRecords: PartyBaseRecord[];
  oppositeRoleRecords: PartyBaseRecord[];
  editingRecord?: CustomerRecord | VendorRecord | null;
  defaultAdvancedOpen?: boolean;
  permissions: RolePermissions;
  actorName: string;
  onSaveCustomer?: (record: CustomerRecord, isEdit: boolean) => void;
  onSaveVendor?: (record: VendorRecord, isEdit: boolean) => void;
  onOpenExistingRecord?: (id: string) => void;
  onClose: () => void;
}

export const PartyFormModal: React.FC<PartyFormModalProps> = ({
  isOpen,
  role,
  sameRoleRecords,
  oppositeRoleRecords,
  editingRecord,
  defaultAdvancedOpen = false,
  permissions,
  actorName,
  onSaveCustomer,
  onSaveVendor,
  onOpenExistingRecord,
  onClose,
}) => {
  const isCustomer = role === 'customer';
  const roleLabel = isCustomer ? 'Customer' : 'Vendor';
  const oppositeLabel = isCustomer ? 'Vendor' : 'Customer';

  const [advancedOpen, setAdvancedOpen] = useState(defaultAdvancedOpen);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');

  // Common Advanced Fields
  const [alternatePhone, setAlternatePhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [address, setAddress] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('Tamil Nadu');
  const [pinCode, setPinCode] = useState('');
  const [notes, setNotes] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');

  // Customer-specific fields
  const [customerType, setCustomerType] = useState<'Retail' | 'Business' | 'Wholesale'>('Retail');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [creditLimit, setCreditLimit] = useState('0');
  const [preferredLanguage, setPreferredLanguage] = useState<'English' | 'Tamil'>('English');
  const [whatsappOptIn, setWhatsappOptIn] = useState(true);

  // Vendor-specific fields
  const [vendorType, setVendorType] = useState<'GST' | 'Non-GST'>('GST');
  const [creditPeriodDays, setCreditPeriodDays] = useState('15');
  const [bankName, setBankName] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upiId, setUpiId] = useState('');

  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const resetFields = (openAdv = defaultAdvancedOpen) => {
    setAdvancedOpen(openAdv);
    setName('');
    setPhone('');
    setAlternatePhone('');
    setEmail('');
    setGstin('');
    setBusinessName('');
    setContactPerson('');
    setAddress('');
    setBillingAddress('');
    setCity('');
    setStateName('Tamil Nadu');
    setPinCode('');
    setNotes('');
    setOpeningBalance('0');
    setCustomerType('Retail');
    setDeliveryAddress('');
    setCreditLimit('0');
    setPreferredLanguage('English');
    setWhatsappOptIn(true);
    setVendorType('GST');
    setCreditPeriodDays('15');
    setBankName('');
    setAccountHolderName('');
    setAccountNumber('');
    setIfsc('');
    setUpiId('');
    setDuplicateConfirmed(false);
    setError(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSavedNotice(null);
    if (editingRecord) {
      setAdvancedOpen(true);
      setName(editingRecord.name);
      setPhone(editingRecord.phone || '');
      setAlternatePhone(editingRecord.alternatePhone || '');
      setEmail(editingRecord.email || '');
      setGstin(editingRecord.gstin || '');
      setBusinessName(editingRecord.businessName || '');
      setContactPerson(editingRecord.contactPerson || '');
      setAddress(editingRecord.address || '');
      setBillingAddress(editingRecord.billingAddress || '');
      setCity(editingRecord.city || '');
      setStateName(editingRecord.state || 'Tamil Nadu');
      setPinCode(editingRecord.pinCode || '');
      setNotes(editingRecord.notes || '');
      setOpeningBalance(String(editingRecord.openingBalance ?? 0));

      if (editingRecord.role === 'customer') {
        setCustomerType(editingRecord.customerType);
        setDeliveryAddress(editingRecord.deliveryAddress || '');
        setCreditLimit(String(editingRecord.creditLimit ?? 0));
        setPreferredLanguage(editingRecord.preferredLanguage);
        setWhatsappOptIn(editingRecord.whatsappOptIn);
      } else {
        setVendorType(editingRecord.vendorType);
        setCreditPeriodDays(String(editingRecord.creditPeriodDays ?? 15));
        setBankName(editingRecord.bankName || '');
        setAccountHolderName(editingRecord.accountHolderName || '');
        setAccountNumber(editingRecord.accountNumber || '');
        setIfsc(editingRecord.ifsc || '');
        setUpiId(editingRecord.upiId || '');
      }
      setDuplicateConfirmed(false);
      setError(null);
    } else {
      resetFields(defaultAdvancedOpen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingRecord, defaultAdvancedOpen, role]);

  const dupCheck = useMemo(
    () =>
      checkDuplicateContact(
        sameRoleRecords,
        oppositeRoleRecords,
        { phone, gstin },
        editingRecord?.id,
      ),
    [sameRoleRecords, oppositeRoleRecords, phone, gstin, editingRecord?.id],
  );

  // Reset confirmation whenever phone/GSTIN changes
  useEffect(() => {
    setDuplicateConfirmed(false);
  }, [phone, gstin]);

  if (!isOpen) return null;

  const hasSameRoleDuplicate = dupCheck.sameRoleMatches.length > 0;

  const handleSubmit = (addAnother: boolean) => {
    setError(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setError(`${roleLabel} Name is required.`);
      return;
    }
    if (hasSameRoleDuplicate && !duplicateConfirmed) {
      setError(
        `Possible duplicate ${roleLabel.toLowerCase()} detected. Open the existing record or check "Continue anyway" to confirm creating a separate record.`,
      );
      return;
    }

    const now = new Date().toLocaleString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const parsedOpening = permissions.canChangeOpeningBalance
      ? roundMoney(parseFloat(openingBalance) || 0)
      : editingRecord?.openingBalance ?? 0;

    const base: PartyBaseRecord = {
      id: editingRecord?.id ?? `${role === 'customer' ? 'cust' : 'vend'}-${Date.now()}`,
      name: cleanName,
      phone: phone.trim(),
      alternatePhone: alternatePhone.trim() || undefined,
      email: email.trim() || undefined,
      gstin: gstin.trim().toUpperCase() || undefined,
      businessName: businessName.trim() || undefined,
      contactPerson: contactPerson.trim() || undefined,
      address: address.trim() || undefined,
      billingAddress: billingAddress.trim() || undefined,
      city: city.trim() || undefined,
      state: stateName.trim() || undefined,
      pinCode: pinCode.trim() || undefined,
      notes: notes.trim() || undefined,
      openingBalance: parsedOpening,
      status: editingRecord?.status ?? 'active',
      createdAt: editingRecord?.createdAt ?? now,
      createdBy: editingRecord?.createdBy ?? actorName,
      updatedAt: now,
      updatedBy: actorName,
    };

    if (isCustomer && onSaveCustomer) {
      const existingCust =
        editingRecord && editingRecord.role === 'customer' ? editingRecord : undefined;
      const record: CustomerRecord = {
        ...base,
        role: 'customer',
        customerType,
        deliveryAddress: deliveryAddress.trim() || undefined,
        creditLimit: permissions.canChangeCreditLimit
          ? roundMoney(Math.max(0, parseFloat(creditLimit) || 0))
          : existingCust?.creditLimit ?? 0,
        preferredLanguage,
        whatsappOptIn,
        linkedVendorId: existingCust?.linkedVendorId,
      };
      onSaveCustomer(record, Boolean(editingRecord));
    } else if (!isCustomer && onSaveVendor) {
      const existingVend =
        editingRecord && editingRecord.role === 'vendor' ? editingRecord : undefined;
      const record: VendorRecord = {
        ...base,
        role: 'vendor',
        vendorType,
        creditPeriodDays: Math.max(0, parseInt(creditPeriodDays, 10) || 0),
        bankName: permissions.canEditBankDetails
          ? bankName.trim() || undefined
          : existingVend?.bankName,
        accountHolderName: permissions.canEditBankDetails
          ? accountHolderName.trim() || undefined
          : existingVend?.accountHolderName,
        accountNumber: permissions.canEditBankDetails
          ? accountNumber.trim() || undefined
          : existingVend?.accountNumber,
        ifsc: permissions.canEditBankDetails
          ? ifsc.trim().toUpperCase() || undefined
          : existingVend?.ifsc,
        upiId: permissions.canEditBankDetails
          ? upiId.trim() || undefined
          : existingVend?.upiId,
        linkedCustomerId: existingVend?.linkedCustomerId,
      };
      onSaveVendor(record, Boolean(editingRecord));
    }

    if (addAnother && !editingRecord) {
      setSavedNotice(`Saved ${roleLabel} "${cleanName}" — ready for next entry.`);
      resetFields(false);
    } else {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="party-form-title"
      data-testid={`${role}-form-modal`}
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Identical Header Structure for Both Customer & Vendor */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 id="party-form-title" className="text-sm sm:text-base font-bold text-slate-900">
              {editingRecord ? `Edit ${roleLabel}` : `Add ${roleLabel}`}
            </h2>
            <p className="text-[11px] text-slate-500">
              Simple entry by default. Expand Advanced Details only when you need full business or
              accounting fields.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${roleLabel.toLowerCase()} form`}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit(false);
          }}
          className="p-4 sm:p-5 overflow-y-auto ks-scroll-y flex-1 space-y-4"
        >
          {savedNotice && (
            <div
              role="status"
              className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800"
            >
              {savedNotice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              data-testid={`${role}-form-error`}
              className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* SIMPLE ENTRY (IDENTICAL FOR BOTH CUSTOMER AND VENDOR) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={`${role}-name-input`}
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {roleLabel} Name <span className="text-red-600">*</span>
              </label>
              <input
                id={`${role}-name-input`}
                data-testid={`${role}-name-input`}
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isCustomer ? 'e.g. Suresh Traders' : 'e.g. Metro Hardware Supply'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${role}-phone-input`}
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Mobile Number <span className="text-slate-400">(optional)</span>
              </label>
              <input
                id={`${role}-phone-input`}
                data-testid={`${role}-phone-input`}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Duplicate Contact Warning (Same Role) */}
          {hasSameRoleDuplicate && (
            <div
              data-testid="duplicate-contact-warning"
              className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2 text-xs"
            >
              <div className="flex items-start gap-2 text-amber-950 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Possible Duplicate {roleLabel} Found (Never Auto-Merged)</span>
              </div>
              <div className="space-y-1.5">
                {dupCheck.sameRoleMatches.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{m.name}</div>
                      <div className="text-[11px] font-mono text-slate-600">
                        {m.reason} · {m.phone}
                        {m.gstin ? ` · ${m.gstin}` : ''}
                      </div>
                    </div>
                    {onOpenExistingRecord && (
                      <button
                        type="button"
                        data-testid="duplicate-open-existing-btn"
                        onClick={() => {
                          onOpenExistingRecord(m.id);
                          onClose();
                        }}
                        className="h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        <span>Open Existing</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <label className="flex items-center gap-2 font-semibold text-amber-950 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="duplicate-continue-confirm"
                  checked={duplicateConfirmed}
                  onChange={(e) => setDuplicateConfirmed(e.target.checked)}
                />
                <span>Continue anyway and create a separate {roleLabel.toLowerCase()} record</span>
              </label>
            </div>
          )}

          {/* Opposite-Role Informational Suggestion (NEVER auto-links) */}
          {dupCheck.oppositeRoleSuggestions.length > 0 && (
            <div
              data-testid="opposite-role-suggestion"
              className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 flex items-start gap-2 text-xs text-blue-950"
            >
              <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold">
                  Matching {oppositeLabel} Record Exists ({dupCheck.oppositeRoleSuggestions[0].name})
                </div>
                <p className="text-[11px] text-blue-800 mt-0.5">
                  Records are never linked automatically and ledgers stay strictly separate. After
                  saving, you can optionally link this {roleLabel} to the {oppositeLabel} from the
                  Profile page.
                </p>
              </div>
            </div>
          )}

          {/* EXPANDABLE ADVANCED DETAILS (SAME STRUCTURE FOR BOTH) */}
          <div className="pt-1 border-t border-slate-200">
            <button
              type="button"
              data-testid={`${role}-advanced-toggle`}
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((o) => !o)}
              className="w-full py-2 flex items-center justify-between text-xs font-bold text-blue-700 hover:text-blue-800 cursor-pointer"
            >
              <span>
                Advanced Details ({isCustomer ? 'GSTIN, Addresses, Credit Limit & Preferences' : 'GSTIN, Address, Credit Period & Bank Details'})
              </span>
              {advancedOpen ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {advancedOpen && (
              <div
                data-testid={`${role}-advanced-section`}
                className="mt-2 pt-3 border-t border-slate-100 space-y-4"
              >
                {/* Common Advanced Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Alternate Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={alternatePhone}
                      onChange={(e) => setAlternatePhone(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                    <input
                      type="text"
                      data-testid={`${role}-gstin-input`}
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value.toUpperCase())}
                      placeholder="e.g. 33AABCA8412K1Z5"
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Business / Company Name
                    </label>
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Contact Person
                    </label>
                    <input
                      type="text"
                      value={contactPerson}
                      onChange={(e) => setContactPerson(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Opening Balance (₹){' '}
                      {!permissions.canChangeOpeningBalance && (
                        <span className="text-slate-400">(Restricted)</span>
                      )}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={!permissions.canChangeOpeningBalance}
                      value={openingBalance}
                      onChange={(e) => setOpeningBalance(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">State</label>
                      <input
                        type="text"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        PIN Code
                      </label>
                      <input
                        type="text"
                        value={pinCode}
                        onChange={(e) => setPinCode(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>

                {/* Role-Specific Fields (Never leak vendor fields into Customer or vice versa) */}
                {isCustomer ? (
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Customer Type
                      </label>
                      <select
                        value={customerType}
                        onChange={(e) =>
                          setCustomerType(e.target.value as 'Retail' | 'Business' | 'Wholesale')
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                      >
                        <option value="Retail">Retail</option>
                        <option value="Business">Business</option>
                        <option value="Wholesale">Wholesale</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Credit Limit (₹){' '}
                        {!permissions.canChangeCreditLimit && (
                          <span className="text-slate-400">(Restricted)</span>
                        )}
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        disabled={!permissions.canChangeCreditLimit}
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Billing Address
                      </label>
                      <input
                        type="text"
                        value={billingAddress}
                        onChange={(e) => setBillingAddress(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Delivery Address
                      </label>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Preferred Language
                      </label>
                      <select
                        value={preferredLanguage}
                        onChange={(e) =>
                          setPreferredLanguage(e.target.value as 'English' | 'Tamil')
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                      >
                        <option value="English">English</option>
                        <option value="Tamil">தமிழ் (Tamil)</option>
                      </select>
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={whatsappOptIn}
                          onChange={(e) => setWhatsappOptIn(e.target.checked)}
                        />
                        <span>WhatsApp invoice &amp; reminder preference enabled</span>
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Vendor Type
                        </label>
                        <select
                          value={vendorType}
                          onChange={(e) => setVendorType(e.target.value as 'GST' | 'Non-GST')}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
                        >
                          <option value="GST">GST Registered</option>
                          <option value="Non-GST">Non-GST</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Credit Period (Days)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={creditPeriodDays}
                          onChange={(e) => setCreditPeriodDays(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Billing Address
                        </label>
                        <input
                          type="text"
                          value={billingAddress}
                          onChange={(e) => setBillingAddress(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                        />
                      </div>
                    </div>

                    {/* Access-Controlled Optional Bank Details */}
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          Optional Bank &amp; UPI Details (Access-Controlled)
                        </span>
                        {!permissions.canEditBankDetails && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-semibold">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            Owner / Admin Only
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          disabled={!permissions.canEditBankDetails}
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="Bank Name"
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          disabled={!permissions.canEditBankDetails}
                          value={accountHolderName}
                          onChange={(e) => setAccountHolderName(e.target.value)}
                          placeholder="Account Holder Name"
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          disabled={!permissions.canEditBankDetails}
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="Account Number"
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          disabled={!permissions.canEditBankDetails}
                          value={ifsc}
                          onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                          placeholder="IFSC Code"
                          className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs disabled:bg-slate-100"
                        />
                        <input
                          type="text"
                          disabled={!permissions.canEditBankDetails}
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="UPI ID (e.g. supplier@bank)"
                          className="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Notes */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Internal remarks or billing instructions..."
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {!editingRecord && (
              <button
                type="button"
                data-testid={`${role}-save-another-btn`}
                onClick={() => handleSubmit(true)}
                className="h-9 px-3.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Save &amp; Add Another</span>
              </button>
            )}
            <button
              type="button"
              data-testid={`${role}-save-btn`}
              onClick={() => handleSubmit(false)}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{editingRecord ? 'Save Changes' : `Save ${roleLabel}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
