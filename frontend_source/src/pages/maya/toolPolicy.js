/**
 * Review of MCP tool calls that Maya's model output asks for.
 *
 * The model also reads business data (customer names, notes), so a tool call in its reply can
 * be the result of prompt injection. Calls are limited to the tools Maya advertises, SQL must
 * be a single read-only query, list_inventory is pinned to the signed-in business, and the user
 * confirms every call. The MCP server should still run query_supa with a read-only role.
 */

export const MAYA_TOOLS = ['inspect_schema', 'query_supa', 'list_inventory'];

const WRITE_KEYWORDS = /\b(insert|update|delete|merge|upsert|drop|alter|truncate|create|grant|revoke|comment|copy|call|do|execute|prepare|vacuum|analyze|refresh|reindex|cluster|lock|listen|notify|set|reset|into)\b/i;

// Keywords that are followed by "(" in ordinary read-only queries, and side-effect-free functions.
const ALLOWED_CALLS = new Set([
    'select', 'from', 'join', 'where', 'on', 'and', 'or', 'not', 'in', 'exists', 'any', 'all', 'as',
    'over', 'filter', 'by', 'using', 'lateral', 'values', 'when', 'then', 'else', 'with', 'having',
    'count', 'sum', 'avg', 'min', 'max', 'coalesce', 'nullif', 'greatest', 'least', 'round', 'floor',
    'ceil', 'abs', 'lower', 'upper', 'length', 'trim', 'substring', 'concat', 'replace', 'cast',
    'extract', 'date_trunc', 'date_part', 'to_char', 'to_date', 'now', 'age', 'interval',
    'array_agg', 'string_agg', 'json_agg', 'jsonb_agg', 'row_number', 'rank', 'dense_rank'
]);

export function isReadOnlySql(sql) {
    const text = String(sql ?? '').trim().replace(/;\s*$/, '');
    if (!text) return false;
    const code = text
        .replace(/'(?:[^']|'')*'/g, "''")
        .replace(/"(?:[^"]|"")*"/g, '""');
    if (code.includes(';') || /--|\/\*/.test(code)) return false;
    // Dollar quoting and quoted function names would hide text from the checks below.
    if (code.includes('$') || /""\s*\(/.test(code)) return false;
    if (!/^(select|with)\b/i.test(code)) return false;
    if (WRITE_KEYWORDS.test(code)) return false;
    for (const match of code.matchAll(/([A-Za-z_][A-Za-z0-9_$.]*)\s*\(/g)) {
        if (!ALLOWED_CALLS.has(match[1].toLowerCase())) return false;
    }
    return true;
}

/**
 * @returns {{ allowed: true, tool: string, args: object, confirmText: string } | { allowed: false, reason: string }}
 */
export function reviewMayaToolCall(toolCall, businessId) {
    const tool = toolCall?.tool;
    if (!MAYA_TOOLS.includes(tool)) {
        return { allowed: false, reason: 'כלי לא מוכר' };
    }
    const args = { ...(toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {}) };

    if (tool === 'query_supa' && !isReadOnlySql(args.sql)) {
        return { allowed: false, reason: 'מותרת רק שאילתת SELECT אחת לקריאה בלבד' };
    }
    if (tool === 'list_inventory') {
        if (!businessId) return { allowed: false, reason: 'לא נמצא עסק מחובר' };
        args.business_id = businessId;
    }

    const details = tool === 'query_supa' ? args.sql : JSON.stringify(args);
    return {
        allowed: true,
        tool,
        args,
        confirmText: `מאיה מבקשת להפעיל את הכלי "${tool}":\n\n${details}\n\nלאשר?`
    };
}
