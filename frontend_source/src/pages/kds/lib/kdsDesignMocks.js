/** Sample tickets from the 2026-11 refined KDS mockup (gen_refined.py / refined-kds.png). */

export function minutesSecondsAgo(min, sec = 0) {
  return new Date(Date.now() - (min * 60 + sec) * 1000).toISOString();
}

function item(id, name, quantity, production_area, modifiers = []) {
  return {
    id,
    name,
    quantity,
    production_area,
    status: 'in_progress',
    modifiers: modifiers.map((text) => ({ text })),
  };
}

export function buildRefinedKdsMockOrders() {
  const currentOrders = [
    {
      id: 'ord-dana',
      originalOrderId: 'ord-dana',
      orderNumber: '142',
      customerName: 'דנה',
      orderStatus: 'in_progress',
      isPaid: true,
      source: 'דלפק',
      created_at: minutesSecondsAgo(2, 10),
      items: [
        item('d1', 'הפוך גדול', 2, 'Kitchen', ['שיבולת', 'רותח']),
        item('d2', 'קרואסון שקדים', 1, 'Kitchen'),
      ],
    },
    {
      id: 'ord-uri',
      originalOrderId: 'ord-uri',
      orderNumber: '141',
      customerName: 'אורי',
      orderStatus: 'in_progress',
      isPaid: true,
      source: 'טייק אווי',
      created_at: minutesSecondsAgo(6, 45),
      items: [
        item('u1', 'טוסט אלפרדו', 1, 'Kitchen', ['בלי בצל']),
        item('u2', 'מילקשייק וניל', 1, 'Bar'),
        item('u3', 'נס על חלב', 1, 'Bar', ['סויה']),
      ],
    },
    {
      id: 'ord-yoav',
      originalOrderId: 'ord-yoav',
      orderNumber: '140',
      customerName: 'יואב',
      orderStatus: 'in_progress',
      isPaid: true,
      source: 'משלוח',
      created_at: minutesSecondsAgo(11, 20),
      notes: 'בלי שום',
      items: [
        item('y1', 'פיצה מרגריטה', 1, 'Kitchen', ['פטריות']),
        item('y2', 'קפה קר', 2, 'Bar', ['קצפת']),
        item('y3', 'מאפה שוקולד', 1, 'Kitchen'),
        item('y4', 'סלט ישראלי', 1, 'Kitchen'),
        item('y5', 'מים גדול', 1, 'Bar'),
      ],
    },
    {
      id: 'ord-michal',
      originalOrderId: 'ord-michal',
      orderNumber: '139',
      customerName: 'מיכל',
      orderStatus: 'in_progress',
      isPaid: true,
      source: 'דלפק',
      created_at: minutesSecondsAgo(1, 5),
      items: [item('m1', 'סחלב', 1, 'Bar', ['קינמון'])],
    },
    {
      id: 'ord-tal',
      originalOrderId: 'ord-tal',
      orderNumber: '138',
      customerName: 'טל',
      orderStatus: 'in_progress',
      isPaid: true,
      source: 'דלפק',
      created_at: minutesSecondsAgo(4, 5),
      items: [
        item('t1', 'הפוך גדול', 1, 'Bar', ['סויה', 'רותח']),
        item('t2', 'קפה קר', 1, 'Bar'),
        item('t3', 'מילקשייק וניל', 1, 'Bar'),
        item('t4', 'פיצה מרגריטה', 1, 'Kitchen', ['פטריות']),
        item('t5', 'סלט ישראלי', 1, 'Kitchen'),
        item('t6', 'קרואסון שקדים', 1, 'Kitchen'),
        item('t7', 'מאפה שוקולד', 1, 'Kitchen'),
        item('t8', 'מים גדול', 2, 'Bar'),
      ],
    },
  ];

  const completedOrders = [
    {
      id: 'ord-ron',
      originalOrderId: 'ord-ron',
      orderNumber: '137',
      customerName: 'רון',
      orderStatus: 'ready',
      isPaid: true,
      source: 'דלפק',
      created_at: minutesSecondsAgo(3, 40),
      ready_at: minutesSecondsAgo(0, 40),
      items: [
        { ...item('r1', 'אמריקנו', 1, 'Bar'), status: 'ready' },
        { ...item('r2', 'מאפה גבינה', 1, 'Kitchen'), status: 'ready' },
      ],
    },
    {
      id: 'ord-noa',
      originalOrderId: 'ord-noa',
      orderNumber: '136',
      customerName: 'נועה',
      orderStatus: 'ready',
      isPaid: true,
      source: 'איסוף',
      created_at: minutesSecondsAgo(8, 15),
      ready_at: minutesSecondsAgo(3, 15),
      items: [
        { ...item('n1', 'הפוך קטן', 2, 'Bar', ['דל שומן']), status: 'ready' },
        { ...item('n2', 'סלט חסלק', 1, 'Kitchen'), status: 'ready' },
      ],
    },
  ];

  return { currentOrders, completedOrders };
}
