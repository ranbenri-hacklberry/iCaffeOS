/**
 * KDS ticket sizing: cards fit the zone (max 368px). When items overflow
 * the available height, switch to the existing ~1.5x wide two-column layout
 * before truncating with "+N פריטים נוספים".
 *
 * Facelift item rows are py-1.5 + text-[18px] leading-7 (~40px), not a
 * padded 56px row. Capacity uses the card's measured height and, when
 * provided, the measured items-area height, so visible items fill the card
 * before "+N" appears. The action footer is always reserved.
 */

export const KDS_CARD_WIDTH_PX = 310;
export const KDS_WIDE_CARD_WIDTH_PX = 465; // 310 * 1.5
export const KDS_CARD_MAX_HEIGHT_PX = 368;
export const KDS_CARD_HEADER_PX = 76;
export const KDS_CARD_FOOTER_PX = 76; // 52px action + padding
/** py-1.5 (12px) + text-[18px] leading-7 (28px) */
export const KDS_ITEM_ROW_PX = 40;
export const KDS_MORE_LINE_PX = 36;
export const KDS_ZONE_CHROME_PX = 40; // scroll padding
export const KDS_DEFAULT_APP_HEADER_PX = 65;

export const KDS_TICKET_SCROLL_CLASS = 'kds-ticket-scroll';
export const KDS_TICKET_GRID_CLASS = 'kds-ticket-grid';

export function estimateKdsCardHeight({
  viewportHeight,
  splitZones = true,
  chromeHeight = KDS_DEFAULT_APP_HEADER_PX,
  zoneChrome = KDS_ZONE_CHROME_PX,
} = {}) {
  const vh = Number(viewportHeight) || KDS_CARD_MAX_HEIGHT_PX * 2;
  const body = Math.max(0, vh - chromeHeight);
  const zone = splitZones ? body / 2 : body;
  const available = zone - zoneChrome;
  return Math.max(160, Math.min(KDS_CARD_MAX_HEIGHT_PX, Math.floor(available)));
}

export function planKdsTicketLayout({
  itemCount = 0,
  cardHeight = KDS_CARD_MAX_HEIGHT_PX,
  itemsAreaPx,
  itemRowPx = KDS_ITEM_ROW_PX,
  moreLinePx = KDS_MORE_LINE_PX,
  isHistory = false,
} = {}) {
  const count = Math.max(0, Number(itemCount) || 0);
  const height = Math.min(
    KDS_CARD_MAX_HEIGHT_PX,
    Math.max(0, Number(cardHeight) || KDS_CARD_MAX_HEIGHT_PX),
  );
  const row = Math.max(1, Number(itemRowPx) || KDS_ITEM_ROW_PX);
  const moreLine = Math.max(0, Number(moreLinePx) || KDS_MORE_LINE_PX);
  const measuredArea = Number(itemsAreaPx);
  const itemsArea = Number.isFinite(measuredArea) && measuredArea >= 0
    ? measuredArea
    : Math.max(0, height - KDS_CARD_HEADER_PX - KDS_CARD_FOOTER_PX);

  const columnCapacity = (area, reserveMoreLine = false) => {
    const usable = reserveMoreLine ? Math.max(0, area - moreLine) : area;
    return Math.max(0, Math.floor(usable / row));
  };

  const oneColCapacity = columnCapacity(itemsArea, false);
  const isWide = !isHistory && count > oneColCapacity;
  const columns = isWide ? 2 : 1;

  let perCol = oneColCapacity;
  let visibleCount;
  let hiddenCount;

  const rawTotal = perCol * columns;
  if (count <= rawTotal) {
    visibleCount = count;
    hiddenCount = 0;
  } else {
    perCol = columnCapacity(itemsArea, true);
    const totalVisible = Math.max(0, perCol * columns);
    visibleCount = Math.min(count, totalVisible);
    hiddenCount = Math.max(0, count - visibleCount);
  }

  const rightCount = isWide ? Math.min(visibleCount, perCol) : visibleCount;
  const leftCount = isWide ? Math.max(0, visibleCount - rightCount) : 0;

  return {
    isWide,
    useWide: isWide,
    cardWidth: isWide ? KDS_WIDE_CARD_WIDTH_PX : KDS_CARD_WIDTH_PX,
    cardHeight: height,
    visibleCount,
    hiddenCount,
    rightCount,
    leftCount,
    columns,
    oneColCapacity,
    itemsAreaPx: itemsArea,
    itemRowPx: row,
  };
}
