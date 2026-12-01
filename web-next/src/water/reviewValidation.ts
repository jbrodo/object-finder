import type { ReviewRow } from './EditDraftRow'
// @ts-expect-error The legacy dashboard provides the shared review rules.
import { reviewRow } from '../../../web/review-domain.js'
export function isReviewable(row: ReviewRow): boolean {
  const result = reviewRow({ unit_id: row.unit_id ?? '', kind: row.kind ?? '', period_start: row.period_start ?? '', period_end: row.period_end ?? '', amount: row.amount == null ? '' : String(row.amount) }) as { error?: string }
  return !result.error
}
