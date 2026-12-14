import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CUSTOMERS } from '../data/catalog';
import { createInitialManagedProducts } from '../data/sampleModules';
import { parseVoiceUtterance } from './voiceParser';
import {
  applyDictationCandidatePick,
  applyDictationQtyEdit,
  createDebouncedDictationParser,
  DEFAULT_DICTATION_DEBOUNCE_MS,
  DICTATION_PLACEHOLDER,
  getConfirmedDictationEntries,
  getDictationChipKind,
  getDictationChipLabel,
} from './voiceDictation';

const PRODUCTS = createInitialManagedProducts();

test('Debounced live dictation parser coalesces rapid edits (600ms), flushes immediately on Enter, and clears on empty', async () => {
  assert.equal(DEFAULT_DICTATION_DEBOUNCE_MS, 600);
  assert.equal(DICTATION_PLACEHOLDER, 'Tap the keyboard mic and speak, e.g. laptop 2 cctv 3');

  const parsed: string[] = [];
  let clearedCount = 0;

  // Use a short delay (40ms) to verify debounce coalescing deterministically without slow waits
  const parser = createDebouncedDictationParser({
    delayMs: 40,
    onParse: (text) => parsed.push(text),
    onClear: () => {
      clearedCount += 1;
    },
  });

  parser.schedule('lap');
  assert.equal(parser.hasPending(), true);
  parser.schedule('laptop 2');
  parser.schedule('laptop 2 cctv 3');
  assert.equal(parsed.length, 0, 'Must not fire synchronously during debounce');

  await new Promise((r) => setTimeout(r, 70));
  assert.deepEqual(parsed, ['laptop 2 cctv 3']);
  assert.equal(parser.hasPending(), false);

  // Flush immediately (e.g. pressing Enter) cancels pending debounce and parses once
  parser.schedule('router 2');
  assert.equal(parser.hasPending(), true);
  parser.flushNow('router 2 keyboard 3');
  assert.equal(parser.hasPending(), false);
  assert.deepEqual(parsed, ['laptop 2 cctv 3', 'router 2 keyboard 3']);

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(parsed.length, 2, 'Cancelled timer must not double-fire after flushNow');

  // Empty input clears immediately
  parser.schedule('   ');
  assert.equal(clearedCount, 1);
  assert.equal(parser.hasPending(), false);
});

test('Live dictation parsing maps chips accurately (Matched / Pick one / Not found) and blocks unconfirmed items', () => {
  const parsed = parseVoiceUtterance({
    transcript: 'samsung 4gb ram 2 cctv 3 apple watch 1',
    products: PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });

  assert.equal(parsed.commandType, 'ADD_ITEMS');
  assert.equal(parsed.requiresConfirmation, true);
  assert.equal(parsed.items.length, 3);

  const [ramLine, cctvLine, unknownLine] = parsed.items;
  assert.equal(getDictationChipKind(ramLine), 'matched');
  assert.equal(getDictationChipLabel(ramLine), 'Matched');

  assert.equal(getDictationChipKind(cctvLine), 'pick_one');
  assert.equal(getDictationChipLabel(cctvLine), 'Pick one');

  assert.equal(getDictationChipKind(unknownLine), 'not_found');
  assert.equal(getDictationChipLabel(unknownLine), 'Not found');

  // Only the matched line is eligible for confirmation; ambiguous & unknown are excluded
  const initialConfirmed = getConfirmedDictationEntries(parsed.items);
  assert.equal(initialConfirmed.length, 1);
  assert.equal(initialConfirmed[0].qty, 2);
});

test('Chip confirmation flow supports picking an ambiguous candidate and editing qty before adding', () => {
  const parsed = parseVoiceUtterance({
    transcript: 'laptop 2 cctv 3',
    products: PRODUCTS,
    customers: INITIAL_CUSTOMERS,
  });

  assert.equal(parsed.commandType, 'ADD_ITEMS');
  assert.equal(parsed.items.length, 2);

  // Both generic "laptop" and "cctv" are ambiguous (Pick one) -> 0 confirmed initially
  assert.equal(getConfirmedDictationEntries(parsed.items).length, 0);

  const [laptopLine, cctvLine] = parsed.items;
  assert.ok((laptopLine.candidateProducts?.length ?? 0) >= 2);
  assert.ok((cctvLine.candidateProducts?.length ?? 0) >= 2);

  // Pick specific products for both ambiguous chips
  let lines = applyDictationCandidatePick(
    parsed.items,
    laptopLine.id,
    laptopLine.candidateProducts![0],
  );
  lines = applyDictationCandidatePick(lines, cctvLine.id, cctvLine.candidateProducts![0]);
  assert.equal(getConfirmedDictationEntries(lines).length, 2);

  // Edit quantity on first chip to 5, and clear quantity on second chip -> second becomes needs_qty & blocked
  lines = applyDictationQtyEdit(lines, laptopLine.id, 5);
  lines = applyDictationQtyEdit(lines, cctvLine.id, null);

  assert.equal(getDictationChipKind(lines[1]), 'set_qty');
  assert.equal(getDictationChipLabel(lines[1]), 'Set qty');

  const partialConfirmed = getConfirmedDictationEntries(lines);
  assert.equal(partialConfirmed.length, 1);
  assert.equal(partialConfirmed[0].product.id, laptopLine.candidateProducts![0].id);
  assert.equal(partialConfirmed[0].qty, 5);

  // Restore valid qty on second chip -> both confirmed with updated quantities
  lines = applyDictationQtyEdit(lines, cctvLine.id, 4);
  const finalConfirmed = getConfirmedDictationEntries(lines);
  assert.equal(finalConfirmed.length, 2);
  assert.equal(finalConfirmed[0].qty, 5);
  assert.equal(finalConfirmed[1].qty, 4);
});
