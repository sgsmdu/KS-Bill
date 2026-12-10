import React, { useEffect, useMemo, useState } from 'react';
import { Check, UserPlus, X } from 'lucide-react';
import { CASH_BILL_CUSTOMER } from '../data/catalog';
import { Customer } from '../types/billing';
import { resolveOrCreateCustomer, searchCustomers } from '../utils/billing';

interface CustomerModalProps {
  isOpen: boolean;
  customers: Customer[];
  selectedCustomer: Customer;
  onApplyCustomer: (customer: Customer, nextCustomers: Customer[], created: boolean) => void;
  onClose: () => void;
}

export const CustomerModal: React.FC<CustomerModalProps> = ({
  isOpen,
  customers,
  selectedCustomer,
  onApplyCustomer,
  onClose,
}) => {
  const [nameInput, setNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [gstinInput, setGstinInput] = useState('');

  useEffect(() => {
    if (isOpen) {
      if (selectedCustomer.id === CASH_BILL_CUSTOMER.id) {
        setNameInput('');
        setPhoneInput('');
        setGstinInput('');
      } else {
        setNameInput(selectedCustomer.name);
        setPhoneInput(selectedCustomer.phone);
        setGstinInput(selectedCustomer.gstin ?? '');
      }
    }
  }, [isOpen, selectedCustomer]);

  const suggestions = useMemo(
    () => searchCustomers(customers, nameInput, phoneInput),
    [customers, nameInput, phoneInput],
  );

  if (!isOpen) return null;

  const hasTypedQuery = nameInput.trim().length > 0 || phoneInput.trim().length > 0;
  const exactMatchExists = suggestions.some(
    (c) =>
      (nameInput.trim() && c.name.toLowerCase() === nameInput.trim().toLowerCase()) ||
      (phoneInput.trim() && c.phone.replace(/[^\d]/g, '') === phoneInput.replace(/[^\d]/g, '')),
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const { customer, nextCustomers, created } = resolveOrCreateCustomer(customers, {
      name: nameInput,
      phone: phoneInput,
      gstin: gstinInput,
    });
    onApplyCustomer(customer, nextCustomers, created);
    onClose();
  };

  const handleSelectSuggestion = (cust: Customer) => {
    onApplyCustomer(cust, customers, false);
    onClose();
  };

  const handleCashBill = () => {
    onApplyCustomer(CASH_BILL_CUSTOMER, customers, false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="customer-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 id="customer-modal-title" className="text-base font-bold text-slate-900">
              Customer Entry
            </h2>
            <p className="text-[11px] text-slate-500">
              Leave name empty for Cash Bill · Cart stays preserved
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer entry"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Simple 3-Field Entry Form */}
        <form onSubmit={handleSubmit} className="p-4 border-b border-slate-200 space-y-2.5 shrink-0">
          <div>
            <label
              htmlFor="customer-entry-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Customer Name
            </label>
            <input
              id="customer-entry-name"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Search or enter new customer name..."
              autoComplete="off"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="customer-entry-phone"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Mobile Number
              </label>
              <input
                id="customer-entry-phone"
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="e.g. 9845021409"
                autoComplete="off"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white font-mono text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="customer-entry-gst"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                GST Number (Optional)
              </label>
              <input
                id="customer-entry-gst"
                type="text"
                value={gstinInput}
                onChange={(e) => setGstinInput(e.target.value.toUpperCase())}
                placeholder="Optional GSTIN"
                autoComplete="off"
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-1 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCashBill}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Use Cash Bill
            </button>

            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {nameInput.trim() && !exactMatchExists && (
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {!nameInput.trim()
                  ? 'Save as Cash Bill'
                  : exactMatchExists
                    ? 'Select Customer'
                    : 'Save & Select New'}
              </span>
            </button>
          </div>
        </form>

        {/* Live Matching Suggestions */}
        <div className="flex-1 overflow-y-auto ks-scroll-y">
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>
              {hasTypedQuery ? 'Matching Customers' : 'Saved Customers'} ({suggestions.length})
            </span>
            <span>Tap to select</span>
          </div>

          {suggestions.length === 0 ? (
            <div className="p-5 text-center space-y-2">
              <p className="text-xs text-slate-600">
                No existing customer found for{' '}
                <strong>{nameInput.trim() || phoneInput.trim()}</strong>.
              </p>
              <p className="text-[11px] text-slate-500">
                Complete the fields above and tap <strong>Save &amp; Select New</strong> to auto-save this customer.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {suggestions.map((cust) => {
                const isSelected = cust.id === selectedCustomer.id;
                return (
                  <button
                    key={cust.id}
                    type="button"
                    onClick={() => handleSelectSuggestion(cust)}
                    className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/70' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {cust.name}
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>{cust.phone || 'No phone'}</span>
                        {cust.gstin && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[11px]">{cust.gstin}</span>
                          </>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
