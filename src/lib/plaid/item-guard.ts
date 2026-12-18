// Treat Item slots as a budget (plan: principles, "Linking a bank" step 2). The Trial plan allows
// 10 Production Items for the life of the account and removing one never frees its slot, so the
// count is every plaid_items row ever created, revoked ones included. Two stay in reserve for
// re-linking an Item that update mode can't repair.

export const MAX_ITEMS = 10;
export const RESERVED_SLOTS = 2;
const USABLE = MAX_ITEMS - RESERVED_SLOTS;

export type SlotDecision = {
  allowed: boolean;
  nextSlot: number | null;
  confirm: string | null;
  reason: string | null;
  meter: string;
};

export function slotDecision(itemCount: number): SlotDecision {
  if (!Number.isInteger(itemCount) || itemCount < 0) throw new Error(`Invalid Item count: ${itemCount}`);
  const meter = `${itemCount} of ${MAX_ITEMS} connections used, ${RESERVED_SLOTS} held in reserve`;
  if (itemCount >= USABLE) {
    return {
      allowed: false,
      nextSlot: null,
      confirm: null,
      reason: `All ${USABLE} usable connections are taken; the last ${RESERVED_SLOTS} are held in reserve for re-linking.`,
      meter,
    };
  }
  const nextSlot = itemCount + 1;
  return { allowed: true, nextSlot, confirm: `This uses slot ${nextSlot} of ${MAX_ITEMS}.`, reason: null, meter };
}
