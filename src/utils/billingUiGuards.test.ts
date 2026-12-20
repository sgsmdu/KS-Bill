import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  BILLING_VIEW_FRAME_CLASS,
  BILLING_ZERO_SCROLL_CART_RAIL_CLASS,
  BILLING_ZERO_SCROLL_GRID_CLASS,
  BILLING_ZERO_SCROLL_MAIN_CLASS,
  BILLING_ZERO_SCROLL_SECTION_CLASS,
  BILLING_ZERO_SCROLL_SHELL_CLASS,
  COMPACT_SIGNOUT_BUTTON_CLASS,
} from './viewportLayout';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('zero-scroll billing shell layout constants enforce 100dvh and overflow-hidden without page growth', () => {
  assert.match(BILLING_ZERO_SCROLL_SHELL_CLASS, /h-dvh/);
  assert.match(BILLING_ZERO_SCROLL_SHELL_CLASS, /overflow-hidden/);
  assert.match(BILLING_ZERO_SCROLL_MAIN_CLASS, /flex-1 min-h-0/);
  assert.match(BILLING_ZERO_SCROLL_MAIN_CLASS, /overflow-hidden/);
  assert.match(BILLING_ZERO_SCROLL_GRID_CLASS, /flex-1 min-h-0/);
  assert.match(BILLING_ZERO_SCROLL_SECTION_CLASS, /min-h-0.*overflow-hidden/);
  assert.match(BILLING_ZERO_SCROLL_CART_RAIL_CLASS, /min-h-0.*overflow-hidden/);
  assert.match(BILLING_VIEW_FRAME_CLASS, /h-full min-h-0 flex flex-col overflow-hidden/);
  assert.match(COMPACT_SIGNOUT_BUTTON_CLASS, /shrink-0/);
});

test('all 4 billing screens enforce bounded height and wire soundEnabled from shop settings', () => {
  const appSource = readRepoFile('src/App.tsx');
  assert.match(appSource, /BILLING_ZERO_SCROLL_SHELL_CLASS/);
  assert.match(appSource, /BILLING_ZERO_SCROLL_MAIN_CLASS/);
  assert.match(appSource, /playPaymentSuccessChime/);
  assert.match(appSource, /playWarningTone/);

  for (const viewFile of [
    'src/components/TouchBillingView.tsx',
    'src/components/NormalBillingView.tsx',
    'src/components/MachineBillingView.tsx',
    'src/components/ScanBillingView.tsx',
  ]) {
    const src = readRepoFile(viewFile);
    assert.match(src, /h-full min-h-0/, `${viewFile} must constrain height to parent 100dvh frame`);
    assert.match(src, /overflow-hidden/, `${viewFile} must prevent outer horizontal/vertical overflow`);
    assert.match(src, /soundEnabled/, `${viewFile} must accept soundEnabled setting`);
  }
});

test('non-billing headers and billing header keep Sign out visible with shrink-0 and responsive wrapping', () => {
  for (const headerFile of [
    'src/components/BillingHeader.tsx',
    'src/components/WorkspaceShell.tsx',
    'src/components/owner/OwnerDashboard.tsx',
    'src/components/console/CompanyConsole.tsx',
    'src/components/admin/AdminSettingsPanel.tsx',
  ]) {
    const src = readRepoFile(headerFile);
    assert.match(src, /aria-label="Sign out"/, `${headerFile} must provide accessible Sign out label`);
    assert.match(src, /shrink-0[^"]*rounded-lg|rounded-lg[^"]*shrink-0/, `${headerFile} Sign out button must use shrink-0`);
  }

  const printerSettingsSrc = readRepoFile('src/components/admin/PrinterSettingsPage.tsx');
  assert.match(printerSettingsSrc, /data-testid="shop-sound-cues-toggle"/);
  assert.match(printerSettingsSrc, /soundFeedback/);
});
