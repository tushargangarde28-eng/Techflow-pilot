import type { OrderItemInput } from '@/types/pos';

export function stagedMapToInputs(staged: Record<string, number>): OrderItemInput[] {
  return Object.entries(staged)
    .filter(([, qty]) => qty > 0)
    .map(([menu_item_id, quantity]) => ({ menu_item_id, quantity }));
}
