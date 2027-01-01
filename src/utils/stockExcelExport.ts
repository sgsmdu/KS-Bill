import { ManagedProduct } from '../types/inventory';
import { getStockStatus, roundMoney } from './inventoryLogic';
import { downloadPdfBlob } from './invoicePdf';
import { InventoryReportsBundle, normalizeItemUnitConfig } from './itemRecipeLogic';
import { paiseToRupees, rupeesToPaise } from './money';

const UTF8_BOM = '\uFEFF';

export function escapeExcelCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvLine(cells: (string | number | null | undefined)[]): string {
  return cells.map((c) => escapeExcelCsvCell(c)).join(',');
}

/**
 * Exports Simple Stock View rows as a UTF-8 BOM CSV file compatible with Microsoft Excel.
 * Strictly isolated by `businessId` (`With-GST` and `Without-GST` never mix).
 */
export function buildSimpleStockExcelCsv(params: {
  businessId: string;
  businessName?: string;
  products: ManagedProduct[];
  exportedAt?: string;
}): string {
  const scoped = params.products.filter(
    (p) => !p.businessId || p.businessId === params.businessId,
  );
  const lines: string[] = [];
  if (params.businessName || params.exportedAt) {
    lines.push(
      toCsvLine([
        'Simple Stock Report',
        params.businessName || params.businessId,
        params.exportedAt || new Date().toISOString().slice(0, 10),
      ]),
    );
  }
  lines.push(
    toCsvLine([
      'SKU',
      'PLU',
      'Item Name',
      'Tamil Name',
      'HSN Code',
      'Current Stock',
      'Unit',
      'Min Stock',
      'Status',
      'Purchase Price (INR)',
      'Selling Price (INR)',
      'Stock Value (INR)',
      'Rack',
    ]),
  );

  let totalValuePaise = 0;
  for (const p of scoped) {
    const unit = normalizeItemUnitConfig(p.unit, p.unitConfig).stockUnit;
    const status = getStockStatus(p.stock, p.minStock);
    const valPaise = Math.max(0, Math.round(p.stock * rupeesToPaise(p.purchasePrice)));
    totalValuePaise += valPaise;

    lines.push(
      toCsvLine([
        p.sku,
        p.plu,
        p.name,
        p.tamilName || '',
        p.hsnCode || '',
        p.stock,
        unit,
        p.minStock,
        status,
        roundMoney(p.purchasePrice).toFixed(2),
        roundMoney(p.price).toFixed(2),
        paiseToRupees(valPaise).toFixed(2),
        p.rackNumber || '',
      ]),
    );
  }

  lines.push(
    toCsvLine([
      'TOTAL',
      '',
      `${scoped.length} items`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      paiseToRupees(totalValuePaise).toFixed(2),
      '',
    ]),
  );

  return UTF8_BOM + lines.join('\r\n');
}

/**
 * Exports Stock Value / Stock Summary report as a UTF-8 BOM CSV file compatible with Microsoft Excel.
 * Strictly isolated by `businessId`.
 */
export function buildStockValuationExcelCsv(params: {
  businessId: string;
  businessName?: string;
  bundle: InventoryReportsBundle;
  items: ManagedProduct[];
  exportedAt?: string;
}): string {
  const itemById = new Map(
    params.items
      .filter((i) => !i.businessId || i.businessId === params.businessId)
      .map((i) => [i.id, i]),
  );

  const lines: string[] = [];
  lines.push(
    toCsvLine([
      'Stock Value & Summary Report',
      params.businessName || params.businessId,
      params.exportedAt || new Date().toISOString().slice(0, 10),
    ]),
  );
  lines.push(
    toCsvLine([
      'Item Name',
      'Role',
      'HSN Code',
      'Current Stock',
      'Unit',
      'Wastage Qty',
      'Status',
      'Unit Cost (INR)',
      'Stock Value (INR)',
    ]),
  );

  for (const row of params.bundle.stockSummary) {
    const matched = itemById.get(row.itemId);
    lines.push(
      toCsvLine([
        row.itemName,
        row.sellable ? 'Sellable Stock' : 'Raw Material',
        matched?.hsnCode || '',
        row.currentStock,
        row.stockUnit,
        row.wastageQty,
        row.status,
        matched ? roundMoney(matched.purchasePrice).toFixed(2) : '',
        paiseToRupees(row.stockValuePaise).toFixed(2),
      ]),
    );
  }

  lines.push(
    toCsvLine([
      'TOTAL STOCK VALUE',
      `${params.bundle.stockSummary.length} tracked items`,
      '',
      '',
      '',
      '',
      '',
      '',
      paiseToRupees(params.bundle.totalStockValuePaise).toFixed(2),
    ]),
  );

  return UTF8_BOM + lines.join('\r\n');
}

export function downloadExcelCsvFile(fileName: string, csvContent: string): void {
  const content = csvContent.startsWith(UTF8_BOM) ? csvContent : UTF8_BOM + csvContent;
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  downloadPdfBlob(blob, fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
}
