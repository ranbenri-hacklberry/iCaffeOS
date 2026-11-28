const NAME_EMOJI = [
  [/גליד|ice\s*cream|gelato/i, '🍨'],
  [/אלכוהול|alcohol|wine|beer|cocktail/i, '🍷'],
  [/קינוח|dessert|cake|sweet/i, '🍰'],
  [/סלט|salad/i, '🥗'],
  [/טוסט|כריך|sandwich|toast/i, '🥪'],
  [/מאפ|pastr|croissant|bakery|bagel/i, '🥐'],
  [/בורגר|burger/i, '🍔'],
  [/פיצה|pizza/i, '🍕'],
  [/עיקר|main|entree/i, '🍽️'],
  [/חם|hot\s*drink|coffee|espresso/i, '☕'],
  [/קר|cold|iced/i, '🧊'],
  [/שתייה|drink|beverage/i, '🥤'],
];

/** Pick a display emoji for a category (stored icon if it's already an emoji, else from the name). */
export function categoryEmoji(category) {
  const icon = String(category?.icon || '').trim();
  if (icon && !/^[A-Za-z0-9_]+$/.test(icon)) return icon;
  const name = `${category?.name_he || ''} ${category?.name || ''}`;
  for (const [re, emoji] of NAME_EMOJI) {
    if (re.test(name)) return emoji;
  }
  return '🍽️';
}
