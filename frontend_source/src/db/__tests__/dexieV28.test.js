import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import Dexie from 'dexie';

const V27_STORES = {
  active_order_items: 'id, order_id, menu_item_id, item_status, created_at',
  businesses: 'id, name',
  catalog_items: 'id, name, category, created_at',
  customers: 'id, phone_number, phone, name, business_id, updated_at',
  device_sessions: 'id, business_id, device_id, employee_id, last_seen_at',
  discounts: 'id, name, business_id, is_active, discount_code',
  employees: 'id, name, nfc_id, pin_code, business_id, auth_user_id, is_driver',
  orders: 'id, order_number, order_status, order_type, order_origin, is_paid, customer_id, business_id, created_at, updated_at, server_updated_at, seen_at, _processing, pending_sync, [business_id+created_at], [business_id+order_status]',
  order_items: 'id, order_id, menu_item_id, item_status, course_stage, created_at',
  menu_items: 'id, name, category, business_id, is_active, kds_routing_logic, modifiers',
  sync_meta: 'table_name, last_synced_at, record_count',
  optiongroups: 'id, name, menu_item_id, business_id',
  optionvalues: 'id, group_id, value_name, price_adjustment',
  menuitemoptions: 'id, item_id, group_id',
  loyalty_cards: 'id, customer_id, customer_phone, business_id, points_balance, created_at, last_updated',
  loyalty_transactions: 'id, card_id, order_id, business_id, transaction_type, created_at',
  cached_images: 'url, cached_at',
  offline_queue: null,
  offline_queue_v2: null,
  offline_queue_v3: '++id, type, status, createdAt, table, recordId',
  sync_status: 'id, table, recordId, status, updated_at',
  delivery_settings: 'id, business_id',
  menu_cache: 'business_id, updated_at',
  onboarding_sessions: '++id, business_id, step, updated_at',
  system_health_checks: 'id, business_id, status, created_at',
  recurring_tasks: 'id, business_id, category, menu_item_id, is_active',
  task_completions: 'id, recurring_task_id, completion_date, business_id',
  prepared_items_inventory: 'item_id, business_id',
  suppliers: 'id, name, business_id',
  inventory_items: 'id, business_id, item_name, current_stock, updated_at',
  item_category: 'id, name, name_he, business_id, position',
  system_config: 'id, key, updated_at',
  local_assets: 'id, file_path, artist, title, album, genre, year, duration, scanned_at',
  music_cache_stats: null,
  rantunes_cache_stats: 'song_id, last_played_at, play_count, is_cached, file_size',
  playback_queue: '++id, track_id, position, is_current, added_at',
};

describe('Dexie KDSDatabase v27 -> v28 upgrade', () => {
  it('upgrades from v27 to v28 preserving existing rows and adding assembly_cards', async () => {
    // Seed a v27 KDSDatabase first
    const v27Db = new Dexie('KDSDatabase');
    v27Db.version(27).stores(V27_STORES);
    await v27Db.open();
    await v27Db.menu_items.put({ id: 101, name: 'קערת סביח', category: 'בוקר', business_id: 'biz-1' });
    await v27Db.inventory_items.put({ id: 201, business_id: 'biz-1', item_name: 'טחינה גולמית', current_stock: 5 });
    await v27Db.offline_queue_v3.add({ type: 'CREATE_ORDER', status: 'pending', createdAt: '2026-11-29T10:00:00Z', table: 'orders', recordId: 'ord-1' });
    v27Db.close();

    // Now open the real application Dexie v28 database
    const { default: db, assembly_cards } = await import('../database.js');
    await db.open();

    expect(db.verno).toBe(28);
    expect(assembly_cards).toBeDefined();

    const menuItem = await db.menu_items.get(101);
    const invItem = await db.inventory_items.get(201);
    const queued = await db.offline_queue_v3.toArray();
    expect(menuItem?.name).toBe('קערת סביח');
    expect(invItem?.current_stock).toBe(5);
    expect(queued).toHaveLength(1);

    await assembly_cards.put({
      id: 'card-1',
      business_id: 'biz-1',
      menu_item_id: 101,
      version_no: 1,
      card: { recipe_name: 'קערת סביח', ingredients: [] },
      updated_at: '2026-11-29T12:00:00Z',
    });
    const found = await assembly_cards.where('menu_item_id').equals(101).first();
    expect(found?.id).toBe('card-1');

    db.close();
  });
});
