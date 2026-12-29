import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialPlatformState } from '../data/platformSeed';
import { CATEGORIES } from '../data/catalog';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { loadBusinessCategories, saveBusinessCategories } from '../services/categoryStore';
import { ManagedProduct } from '../types/inventory';
import { AddonId } from '../types/platform';
import { createFeatureFlagsForPreset } from './adminSettings';
import {
  addBusinessCategory,
  createInitialCategoriesForPreset,
  deleteBusinessCategory,
  getAssignableCategories,
  getVisibleCategories,
  hasDefaultItCategories,
  renameBusinessCategory,
  reorderBusinessCategory,
  resetDefaultItCategories,
  toggleHideBusinessCategory,
} from './inventoryCategories';
import { getEffectiveFeatureFlagsForStore, isRecipeAndWastageEnabled } from './shopGating';

test('Dynamic per-business categories: hotel/retail stores never leak hardcoded CCTV or Computer defaults', () => {
  const hotelCats = createInitialCategoriesForPreset('restaurant');
  const retailCats = createInitialCategoriesForPreset('retail');
  const compCats = createInitialCategoriesForPreset('computer_shop');

  const hotelNames = hotelCats.map((c) => c.name.toLowerCase());
  const retailNames = retailCats.map((c) => c.name.toLowerCase());
  const compNames = compCats.map((c) => c.name.toLowerCase());

  assert.equal(hotelNames.includes('cctv'), false);
  assert.equal(hotelNames.includes('laptop'), false);
  assert.equal(hotelNames.includes('monitors'), false);
  assert.equal(retailNames.includes('cctv'), false);
  assert.equal(retailNames.includes('laptop'), false);
  assert.equal(compNames.includes('cctv'), true);

  // Per-business CRUD + strict With-GST vs Without-GST isolation
  const mem = new MemoryStorage();
  const gstInitial = loadBusinessCategories('biz_hotel_gst', 'restaurant', mem);
  const added = addBusinessCategory(gstInitial, 'Sweets & Bakery');
  assert.equal(added.ok, true);
  const renamed = renameBusinessCategory(
    added.categories,
    added.category!.id,
    'Fresh Sweets',
  );
  assert.equal(renamed.ok, true);
  assert.ok(renamed.categories.some((c) => c.name === 'Fresh Sweets'));

  saveBusinessCategories('biz_hotel_gst', renamed.categories, mem);

  const gstReloaded = loadBusinessCategories('biz_hotel_gst', 'restaurant', mem);
  const noGstIsolated = loadBusinessCategories('biz_hotel_nongst', 'restaurant', mem);
  assert.ok(gstReloaded.some((c) => c.name === 'Fresh Sweets'));
  assert.equal(noGstIsolated.some((c) => c.name === 'Fresh Sweets'), false);

  // Deleting a category cleanly reassigns affected items to fallback
  const dummyProduct: ManagedProduct = {
    id: 'p-sweet-1',
    businessId: 'biz_hotel_gst',
    plu: '1',
    shortcutCode: 'MYS',
    sku: 'SWT-1',
    barcode: '',
    name: 'Mysore Pak',
    shortName: 'Mysore Pak',
    tamilName: 'மைசூர் பாக்',
    categoryId: added.category!.id,
    price: 120,
    taxRate: 5,
    unit: 'Nos',
    stock: 10,
    minStock: 2,
    purchasePrice: 70,
    brand: 'Kitchen',
    rackNumber: 'A1',
    marginType: 'percent',
    marginValue: 30,
    gstMode: 'exclusive',
    description: 'Fresh sweet',
    status: 'active',
    createdAt: '2026-12-22',
    updatedAt: '2026-12-22',
    trackStock: true,
    sellable: true,
    sellMode: 'direct',
  };
  const delRes = deleteBusinessCategory(gstReloaded, added.category!.id, [dummyProduct]);
  assert.equal(delRes.ok, true);
  assert.equal(delRes.categories.some((c) => c.id === added.category!.id), false);
  assert.equal(delRes.products[0].categoryId, 'other');
});

test('Recipe & Wastage feature flag is decoupled cleanly from KOT Menu items', () => {
  const state = createInitialPlatformState();
  const baseStore = state.stores.find((s) => s.id === 'store-murugan-kitchen')!;

  // Case 1: KOT ON, recipes_portions (Recipe & Wastage) OFF
  const kotOnlyStore = {
    ...baseStore,
    enabledAddons: baseStore.enabledAddons.filter(
      (a): a is AddonId => a !== 'recipes_portions',
    ),
  };
  const restaurantFlags = createFeatureFlagsForPreset('restaurant');
  const effectiveKotOnly = getEffectiveFeatureFlagsForStore(kotOnlyStore, restaurantFlags);

  assert.equal(effectiveKotOnly.enableRecipes, false);
  assert.equal(effectiveKotOnly.enableRawMaterials, false);
  assert.equal(isRecipeAndWastageEnabled(effectiveKotOnly), false);

  // Case 2: recipes_portions ON + restaurant flags -> Recipe & Wastage ON
  const withRecipesStore = {
    ...kotOnlyStore,
    enabledAddons: Array.from(new Set<AddonId>([...kotOnlyStore.enabledAddons, 'recipes_portions'])),
  };
  const effectiveWithRecipes = getEffectiveFeatureFlagsForStore(withRecipesStore, restaurantFlags);
  assert.equal(effectiveWithRecipes.enableRecipes, true);
  assert.equal(effectiveWithRecipes.enableRawMaterials, true);
  assert.equal(isRecipeAndWastageEnabled(effectiveWithRecipes), true);
});

test('Category Reorder, Hide/Archive, explicit Reassignment Delete guard, and one-click Reset Default IT Categories', () => {
  const initial = createInitialCategoriesForPreset('restaurant');
  // Initial starts with C00 All pinned at index 0
  assert.equal(initial[0].id, 'all');
  assert.equal(initial[0].code, 'C00');

  // Reorder C02 ('main') UP -> moves to index 1 and re-numbers codes cleanly
  const moved = reorderBusinessCategory(initial, 'main', 'up');
  assert.equal(moved.ok, true);
  assert.equal(moved.categories[0].id, 'all');
  assert.equal(moved.categories[1].id, 'main');
  assert.equal(moved.categories[1].code, 'C01');
  assert.equal(moved.categories[2].id, 'starters');
  assert.equal(moved.categories[2].code, 'C02');

  // Hide/Archive removes from Touch Billing visible strip and product dropdown without deleting history
  const hidden = toggleHideBusinessCategory(moved.categories, 'desserts', true);
  assert.equal(hidden.ok, true);
  assert.equal(
    getVisibleCategories(hidden.categories).some((c) => c.id === 'desserts'),
    false,
  );
  assert.equal(
    getAssignableCategories(hidden.categories).some((c) => c.id === 'desserts'),
    false,
  );

  // Safe Delete guard: when products reference a category and requireExplicitIfReferenced=true without target -> blocked
  const dosaProd: ManagedProduct = {
    id: 'p-dosa-1',
    businessId: 'biz_hotel_gst',
    plu: '1',
    shortcutCode: 'DOSA',
    sku: 'DOSA-1',
    barcode: '',
    name: 'Ghee Roast',
    shortName: 'Ghee Roast',
    tamilName: 'நெய் ரோஸ்ட்',
    categoryId: 'main',
    price: 90,
    taxRate: 5,
    unit: 'Plate',
    stock: 10,
    minStock: 2,
    purchasePrice: 40,
    brand: 'House Kitchen',
    rackNumber: 'K1',
    marginType: 'percent',
    marginValue: 50,
    gstMode: 'exclusive',
    description: 'Hot crisp dosa',
    status: 'active',
    createdAt: '2026-12-27',
    updatedAt: '2026-12-27',
    trackStock: false,
    sellable: true,
    sellMode: 'direct',
  };

  const blockedDelete = deleteBusinessCategory(hidden.categories, 'main', [dosaProd], {
    requireExplicitIfReferenced: true,
  });
  assert.equal(blockedDelete.ok, false);
  assert.match(blockedDelete.error ?? '', /reassign/i);

  // With explicit reassignment target ('starters'), delete succeeds & moves products cleanly
  const explicitDelete = deleteBusinessCategory(hidden.categories, 'main', [dosaProd], {
    reassignToId: 'starters',
    requireExplicitIfReferenced: true,
  });
  assert.equal(explicitDelete.ok, true);
  assert.equal(explicitDelete.categories.some((c) => c.id === 'main'), false);
  assert.equal(explicitDelete.products[0].categoryId, 'starters');

  // One-click Reset / Remove Default IT Categories strips 14 IT defaults while keeping custom categories and reassigning items
  const legacyWithCustom = addBusinessCategory(CATEGORIES, 'Tiffin Special').categories;
  assert.equal(hasDefaultItCategories(legacyWithCustom), true);
  const legacyItem: ManagedProduct = {
    ...dosaProd,
    id: 'p-old-it',
    categoryId: 'laptop',
  };
  const customItem: ManagedProduct = {
    ...dosaProd,
    id: 'p-custom-tiffin',
    categoryId: 'tiffin-special',
  };

  const reset = resetDefaultItCategories(
    legacyWithCustom,
    [legacyItem, customItem],
    'restaurant',
  );
  assert.equal(hasDefaultItCategories(reset.categories), false);
  assert.equal(reset.categories.some((c) => c.id === 'laptop'), false);
  assert.equal(reset.categories.some((c) => c.id === 'cctv'), false);
  assert.equal(reset.categories.some((c) => c.id === 'tiffin-special'), true);
  assert.equal(reset.reassignedCount, 1);
  assert.equal(reset.products.find((p) => p.id === 'p-old-it')?.categoryId, 'other');
  assert.equal(
    reset.products.find((p) => p.id === 'p-custom-tiffin')?.categoryId,
    'tiffin-special',
  );
});
