/**
 * Full-screen crash notice for uncaught errors. The message and stack can contain text from
 * data (an order note, a customer name), so they are only ever set as textContent.
 */
const el = (tag, style, text) => {
    const node = document.createElement(tag);
    if (style) node.style.cssText = style;
    if (text !== undefined) node.textContent = text;
    return node;
};

export function buildCrashOverlay(errorMsg, errorStack = '', onReload = () => window.location.reload()) {
    const overlay = el('div',
        'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(15,23,42,0.95);color:white;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:10000;font-family:Inter,sans-serif;text-align:center;direction:ltr;backdrop-filter:blur(10px);');
    overlay.id = 'crash-overlay';

    const card = el('div',
        'background:#1e293b;padding:30px;border-radius:24px;border:1px solid #334155;box-shadow:0 25px 50px -12px rgba(0,0,0,0.5);max-width:90%;max-height:90%;overflow-y:auto;text-align:left;');
    card.append(
        el('h3', 'font-size:20px;font-weight:900;margin-bottom:12px;color:#ef4444;text-align:center;', '⚠️ Application Error'),
        el('p', 'color:#f1f5f9;margin-bottom:12px;font-weight:bold;font-size:14px;word-break:break-all;', String(errorMsg))
    );
    if (errorStack) {
        card.append(el('pre',
            'background:#0f172a;color:#cbd5e1;padding:12px;border-radius:8px;font-size:10px;overflow-x:auto;max-height:300px;margin-bottom:16px;white-space:pre-wrap;word-break:break-all;',
            String(errorStack)));
    }

    const actions = el('div', 'text-align:center;');
    const reload = el('button',
        'background:#000000;color:white;border:1px solid #475569;padding:12px 32px;border-radius:12px;font-weight:bold;cursor:pointer;transition:transform 0.2s;',
        'Reload System');
    reload.type = 'button';
    reload.addEventListener('click', onReload);
    actions.append(reload);
    card.append(actions);
    overlay.append(card);
    return overlay;
}
