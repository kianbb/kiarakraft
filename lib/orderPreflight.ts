import { recordedTitle } from './listing-title';
import { checkoutIssue } from './product-moderation';

export type PreflightIssueReason = 'inactive' | 'insufficient_stock';

export interface PreflightProduct {
  id: string;
  title: string;
  stock: number;
  active: boolean;
  isTest: boolean;
  eligibilityStatus: string;
}

export interface PreflightItem {
  snapshotTitle?: string | null;
  snapshotTitleEn?: string | null;
  productId: string;
  quantity: number;
  product: Omit<PreflightProduct, 'id'>;
}

export interface PreflightIssue {
  productId: string;
  title: string;
  requested: number;
  available: number;
  reason: PreflightIssueReason;
}

export function collectPreflightIssues(
  items: PreflightItem[],
  locale = 'fa'
): PreflightIssue[] {
  const issues: PreflightIssue[] = [];
  for (const it of items) {
    const reason = checkoutIssue(it.product, it.quantity);
    if (!reason) continue;
    const hidden = reason === 'inactive';
    issues.push({
      productId: it.productId,
      title: recordedTitle(it, locale) ?? (hidden ? '' : it.product.title),
      requested: it.quantity,
      available: hidden ? 0 : it.product.stock,
      reason,
    });
  }
  return issues;
}
