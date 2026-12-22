import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialPlatformState } from '../data/platformSeed';
import { MemoryStorage } from '../repositories/localBillingRepository';
import { loadBusinessCategories, saveBusinessCategories } from '../services/categoryStore';
import { ManagedProduct } from '../types/inventory';
import { AddonId } from '../types/platform';
import { createFeatureFlagsForPreset } from './adminSettings';
import {
  addBusinessCategory,
  createInitialCategoriesForPreset,
  deleteBusinessCategory,
  renameBusinessCategory,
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
