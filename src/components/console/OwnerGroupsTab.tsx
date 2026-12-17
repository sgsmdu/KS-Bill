import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Edit2,
  Link2,
  Plus,
  Store,
  Unlink,
  Users,
} from 'lucide-react';
import { OwnerGroup, PlatformState, StoreRecord } from '../../types/platform';
import {
  addOrMoveStoreToOwnerGroupInState,
  createOwnerGroupInState,
  unlinkStoreFromOwnerGroupInState,
  updateOwnerGroupEmailsInState,
} from '../../services/platformStore';

interface OwnerGroupsTabProps {
  platformState: PlatformState;
  onUpdatePlatformState: (next: PlatformState) => void;
  onOpenStoreDetail: (storeId: string) => void;
  onNotify: (msg: string) => void;
}

export const OwnerGroupsTab: React.FC<OwnerGroupsTabProps> = ({
  platformState,
  onUpdatePlatformState,
  onOpenStoreDetail,
  onNotify,
}) => {
  const customerStores = platformState.stores.filter((s) => !s.isInternalCompanyStore);
  const groups = platformState.ownerGroups;

  // Create new group form
  const [groupName, setGroupName] = useState('');
  const [email1, setEmail1] = useState('');
  const [email2, setEmail2] = useState('');
  const [initialStoreIds, setInitialStoreIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Edit group emails inline
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail1, setEditEmail1] = useState('');
  const [editEmail2, setEditEmail2] = useState('');

  // Add branch store selector per group
  const [addStoreSelection, setAddStoreSelection] = useState<Record<string, string>>({});
  // Move store selector: key = `${groupId}:${storeId}` -> targetGroupId
  const [moveTargetByStore, setMoveTargetByStore] = useState<Record<string, string>>({});

  // Unlink confirmation dialog
  const [unlinkConfirm, setUnlinkConfirm] = useState<{
    group: OwnerGroup;
    store: StoreRecord;
  } | null>(null);

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const { nextState, createdGroup } = createOwnerGroupInState(platformState, {
        name: groupName,
        ownerEmails: [email1, email2].filter((x) => x.trim()),
        storeIds: initialStoreIds,
      });
      onUpdatePlatformState(nextState);
      setGroupName('');
      setEmail1('');
      setEmail2('');
      setInitialStoreIds([]);
      onNotify(`Created owner group "${createdGroup.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create owner group.');
    }
  };

  const handleSaveEditGroup = (groupId: string) => {
    setError(null);
    try {
      const next = updateOwnerGroupEmailsInState(
        platformState,
        groupId,
        [editEmail1, editEmail2].filter((x) => x.trim()),
        editName,
      );
      onUpdatePlatformState(next);
      setEditingGroupId(null);
      onNotify('Updated owner group emails.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update owner group.');
    }
  };

  const handleAddStoreToGroup = (groupId: string) => {
    setError(null);
    const storeId = addStoreSelection[groupId];
    if (!storeId) return;
    try {
      const next = addOrMoveStoreToOwnerGroupInState(platformState, storeId, groupId);
      onUpdatePlatformState(next);
      setAddStoreSelection((prev) => ({ ...prev, [groupId]: '' }));
      onNotify('Added branch store to owner group.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to link store.');
    }
  };

  const handleMoveStore = (storeId: string, currentGroupId: string) => {
    setError(null);
    const key = `${currentGroupId}:${storeId}`;
    const targetGroupId = moveTargetByStore[key];
    if (!targetGroupId || targetGroupId === currentGroupId) return;
    try {
      const next = addOrMoveStoreToOwnerGroupInState(platformState, storeId, targetGroupId);
      onUpdatePlatformState(next);
      onNotify('Moved branch store to the selected owner group.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to move store.');
    }
  };

  const handleConfirmUnlink = () => {
    if (!unlinkConfirm) return;
    const next = unlinkStoreFromOwnerGroupInState(
      platformState,
      unlinkConfirm.group.id,
      unlinkConfirm.store.id,
    );
    onUpdatePlatformState(next);
    onNotify(
      `Unlinked "${unlinkConfirm.store.companyName}" from "${unlinkConfirm.group.name}" (all store data retained).`,
    );
    setUnlinkConfirm(null);
  };

  return (
    <div data-testid="console-owner-groups-view" className="space-y-4 text-xs">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-semibold"
        >
          {error}
        </div>
      )}

      {/* Create Owner Group Card */}
      <form
        onSubmit={handleCreateGroup}
        className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
      >
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-blue-700" />
            <span>Create Owner Group (1–2 Owner Mails)</span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            When an owner group links 2 or more stores (branches), its owner emails get the
            read-only Owner view (<span className="font-mono">#/owner</span>). Owner emails stay
            separate from store Admin/Cashier logins.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            data-testid="owner-group-name-input"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="Group Name * (e.g. Coimbatore Retail Group)"
            className="sm:col-span-4 h-9 px-3 rounded-lg border border-slate-300"
          />
          <input
            type="email"
            data-testid="owner-group-email1-input"
            value={email1}
            onChange={(e) => setEmail1(e.target.value)}
            placeholder="Owner Mail 1 * (Gmail)"
            className="sm:col-span-3 h-9 px-3 rounded-lg border border-slate-300"
          />
          <input
            type="email"
            data-testid="owner-group-email2-input"
            value={email2}
            onChange={(e) => setEmail2(e.target.value)}
            placeholder="Owner Mail 2 (optional)"
            className="sm:col-span-3 h-9 px-3 rounded-lg border border-slate-300"
          />
          <button
            type="submit"
            data-testid="owner-group-create-btn"
            className="sm:col-span-2 h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Group</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-semibold text-slate-600">Attach initial stores:</span>
          {customerStores.map((st) => {
            const checked = initialStoreIds.includes(st.id);
            return (
              <label
                key={st.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${
                  checked
                    ? 'border-blue-600 bg-blue-50 text-blue-950 font-semibold'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setInitialStoreIds((prev) =>
                      prev.includes(st.id) ? prev.filter((x) => x !== st.id) : [...prev, st.id],
                    )
                  }
                />
                <span>{st.companyName}</span>
              </label>
            );
          })}
        </div>
      </form>

      {/* Owner Groups List */}
      <div className="space-y-3">
        {groups.map((group) => {
          const groupStores = customerStores.filter(
            (s) => group.storeIds.includes(s.id) || s.ownerGroupId === group.id,
          );
          const availableToLink = customerStores.filter(
            (s) => !groupStores.some((gs) => gs.id === s.id),
          );
          const otherGroups = groups.filter((g) => g.id !== group.id);
          const ownerRoleActive = groupStores.length >= 2;
          const isEditing = editingGroupId === group.id;

          return (
            <section
              key={group.id}
              data-testid={`owner-group-card-${group.id}`}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-extrabold text-slate-900">{group.name}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                        ownerRoleActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {ownerRoleActive
                        ? `Owner role ACTIVE (${groupStores.length} stores)`
                        : `${groupStores.length} store (needs 2+ stores for Owner role)`}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600">
                    Owner Mails: {group.ownerEmails.join(' · ') || 'None'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditing) {
                        setEditingGroupId(null);
                      } else {
                        setEditingGroupId(group.id);
                        setEditName(group.name);
                        setEditEmail1(group.ownerEmails[0] ?? '');
                        setEditEmail2(group.ownerEmails[1] ?? '');
                      }
                    }}
                    className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{isEditing ? 'Cancel' : 'Edit Mails'}</span>
                  </button>
                </div>
              </div>

              {isEditing && (
                <div className="p-3 bg-blue-50/50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Group Name"
                    className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <input
                    type="email"
                    value={editEmail1}
                    onChange={(e) => setEditEmail1(e.target.value)}
                    placeholder="Owner Mail 1 *"
                    className="sm:col-span-4 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <input
                    type="email"
                    value={editEmail2}
                    onChange={(e) => setEditEmail2(e.target.value)}
                    placeholder="Owner Mail 2 (optional)"
                    className="sm:col-span-3 h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEditGroup(group.id)}
                    className="sm:col-span-2 h-8 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                </div>
              )}

              <div className="p-4 space-y-3">
                {groupStores.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-slate-500">
                    No stores linked to this group yet. Add a branch store below.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                    {groupStores.map((st) => {
                      const moveKey = `${group.id}:${st.id}`;
                      return (
                        <div
                          key={st.id}
                          className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-white"
                        >
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenStoreDetail(st.id)}
                              className="font-bold text-slate-900 hover:text-blue-700 flex items-center gap-1.5 cursor-pointer"
                            >
                              <Store className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span>{st.companyName}</span>
                            </button>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {st.businessUnits.map((b) => b.name).join(' · ')}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {otherGroups.length > 0 && (
                              <div className="flex items-center gap-1">
                                <select
                                  aria-label={`Move ${st.companyName} to another group`}
                                  value={moveTargetByStore[moveKey] ?? ''}
                                  onChange={(e) =>
                                    setMoveTargetByStore((prev) => ({
                                      ...prev,
                                      [moveKey]: e.target.value,
                                    }))
                                  }
                                  className="h-7 px-2 rounded border border-slate-300 bg-white text-[11px]"
                                >
                                  <option value="">Move to group...</option>
                                  {otherGroups.map((og) => (
                                    <option key={og.id} value={og.id}>
                                      {og.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={!moveTargetByStore[moveKey]}
                                  onClick={() => handleMoveStore(st.id, group.id)}
                                  className="h-7 px-2 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-45 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  <span>Move</span>
                                </button>
                              </div>
                            )}

                            <button
                              type="button"
                              data-testid={`unlink-store-${st.id}`}
                              onClick={() => setUnlinkConfirm({ group, store: st })}
                              className="h-7 px-2.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Unlink className="w-3 h-3" />
                              <span>Unlink</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {availableToLink.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <select
                      aria-label={`Add store to ${group.name}`}
                      value={addStoreSelection[group.id] ?? ''}
                      onChange={(e) =>
                        setAddStoreSelection((prev) => ({
                          ...prev,
                          [group.id]: e.target.value,
                        }))
                      }
                      className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="">Select store / branch to add...</option>
                      {availableToLink.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.companyName}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!addStoreSelection[group.id]}
                      onClick={() => handleAddStoreToGroup(group.id)}
                      className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Add Branch Store</span>
                    </button>
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Unlink Confirmation Dialog (keeps all store data) */}
      {unlinkConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="unlink-confirm-modal"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Unlink &quot;{unlinkConfirm.store.companyName}&quot;?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  This removes <strong>{unlinkConfirm.store.companyName}</strong> from{' '}
                  <strong>{unlinkConfirm.group.name}</strong>. All store data (items, bills,
                  stock, customers, and ledgers) will be preserved.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnlinkConfirm(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-unlink-store-btn"
                onClick={handleConfirmUnlink}
                className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Unlink
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
