import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/database';

/**
 * Live Dexie subscription for a dish's AssemblyCard by menu_item_id.
 */
export function useAssemblyCard(menuItemId) {
  const numericId = menuItemId != null ? Number(menuItemId) : null;
  const card = useLiveQuery(
    async () => {
      if (!numericId || !db.assembly_cards) return undefined;
      return db.assembly_cards.where('menu_item_id').equals(numericId).first();
    },
    [numericId]
  );

  return {
    cardRecord: card || null,
    loading: card === undefined && numericId !== null,
  };
}

export default useAssemblyCard;
