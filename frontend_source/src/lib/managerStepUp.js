/**
 * Step-up for manager edit screens.
 * Face scan or a passkey may satisfy the local check, but elevation is only
 * granted after the existing approval RPCs see a signed-in Supabase session.
 * SMS OTP stays the fallback when there is no session, or when the scan fails.
 */
import { supabase } from '@/lib/supabase';
import { isManagerEmployee } from '@/lib/appVisibility';
import { findEmployeeForAuthUser } from '@/lib/resolveEmployeeSession';
import {
    createApprovalChallenge,
    approveApprovalChallenge,
    consumeApprovalChallenge,
} from '@/lib/managerApproval';

export const DEFAULT_FACE_MATCH_THRESHOLD = 0.55;

export async function getSupabaseSessionUser(client = supabase) {
    if (!client?.auth?.getSession) return null;
    const { data } = await client.auth.getSession();
    return data?.session?.user || null;
}

/**
 * Resolve the signed-in manager, if any.
 * canApproveWithSession is true only when a Supabase auth session exists and
 * maps to an active manager — the server RPC keys off auth.uid().
 */
export async function resolveSignedInManager({ client = supabase, currentUser } = {}) {
    const sessionUser = await getSupabaseSessionUser(client);
    let employee = currentUser && isManagerEmployee(currentUser) ? currentUser : null;
    if ((!employee || !isManagerEmployee(employee)) && sessionUser) {
        const found = await findEmployeeForAuthUser(client, sessionUser);
        if (found.employee && isManagerEmployee(found.employee)) {
            employee = found.employee;
        }
    }
    if (employee && !isManagerEmployee(employee)) employee = null;
    return {
        manager: employee || null,
        sessionUser,
        hasAuthSession: !!sessionUser,
        canApproveWithSession: !!(sessionUser && employee),
    };
}

export function faceMatchesSignedInManager(match, manager) {
    if (!match?.id || !manager?.id) return false;
    return String(match.id) === String(manager.id);
}

function toEmbeddingArray(embedding) {
    if (Array.isArray(embedding)) return embedding;
    if (embedding && typeof embedding.length === 'number') return Array.from(embedding);
    return null;
}

export function embeddingToVectorString(embedding) {
    const values = toEmbeddingArray(embedding);
    if (!values || values.length !== 128) return null;
    return `[${values.join(',')}]`;
}

/**
 * Identify the scanned face via the existing match_employee_face RPC, and
 * require it to be the already signed-in manager. Does not grant elevation.
 */
export async function verifyFaceAgainstManager({
    client = supabase,
    embedding,
    manager,
    businessId,
    threshold = DEFAULT_FACE_MATCH_THRESHOLD,
} = {}) {
    if (!manager?.id) return { ok: false, reason: 'no_manager' };
    const vectorString = embeddingToVectorString(embedding);
    if (!vectorString) return { ok: false, reason: 'invalid_embedding' };

    const res = await client.rpc('match_employee_face', {
        embedding: vectorString,
        match_threshold: Number(threshold),
        match_count: 5,
    });
    if (res?.error) {
        return { ok: false, reason: 'unavailable', error: res.error };
    }
    const rows = Array.isArray(res?.data) ? res.data : [];
    const wantedBusiness = businessId || manager.business_id || null;
    const matches = wantedBusiness
        ? rows.filter((row) => !row.business_id || String(row.business_id) === String(wantedBusiness))
        : rows;
    if (matches.length === 0) {
        const enrolled = await managerHasStoredFace({ client, managerId: manager.id });
        return { ok: false, reason: enrolled ? 'no_match' : 'not_enrolled' };
    }
    const best = matches[0];
    if (!faceMatchesSignedInManager(best, manager)) {
        return { ok: false, reason: 'mismatch', employee: best };
    }
    return { ok: true, employee: best, similarity: best.similarity };
}

/** Approve a challenge that already exists (phone /approve page). Does not consume. */
export async function approveChallengeWithSession(token) {
    if (!token) return { ok: false, reason: 'missing_token' };
    return approveApprovalChallenge(token, null);
}

/**
 * On the same station: create, approve with the signed-in session, and consume
 * so the existing elevation RPC path issues the token. No PIN and no SMS.
 */
export async function elevateWithSignedInSession({ purpose = 'sudo', featureName } = {}) {
    const created = await createApprovalChallenge({ purpose, featureName });
    if (!created.ok) return created;
    const approved = await approveApprovalChallenge(created.token, null);
    if (!approved.ok) return approved;
    return consumeApprovalChallenge(created.token);
}


/** True when the manager has a stored face descriptor. Does not read the vector itself. */
export async function managerHasStoredFace({ client = supabase, managerId } = {}) {
    if (!managerId || !client?.from) return false;
    const { data, error } = await client
        .from('employees')
        .select('id')
        .eq('id', managerId)
        .not('face_embedding', 'is', null)
        .maybeSingle();
    if (error) return false;
    return Boolean(data?.id);
}

/**
 * Store a 128-d descriptor for the signed-in manager via the existing
 * update_employee_face RPC. Caller must have already completed a fallback
 * verification in this session. Does not grant elevation.
 */
export async function enrollManagerFace({ client = supabase, managerId, embedding } = {}) {
    if (!managerId) return { ok: false, reason: 'no_manager' };
    const vectorString = embeddingToVectorString(embedding);
    if (!vectorString) return { ok: false, reason: 'invalid_embedding' };
    const res = await client.rpc('update_employee_face', {
        p_employee_id: managerId,
        p_embedding: vectorString,
    });
    if (res?.error) {
        return { ok: false, reason: 'unavailable', error: res.error };
    }
    const body = res?.data;
    if (body && body.success === false) {
        return { ok: false, reason: 'unavailable', error: body };
    }
    return { ok: true, employee: body || { id: managerId } };
}


/** After a WebAuthn sheet closes, Safari can deliver a click-through that
 *  would dismiss the sudo modal before the enrollment scan can run. */
export function shouldIgnoreSudoBackdropClose({
    pendingFaceEnroll = false,
    step = '',
    ignoreBackdropUntil = 0,
    now = Date.now(),
} = {}) {
    if (pendingFaceEnroll || step === 'enroll_scan') return true;
    if (ignoreBackdropUntil && now < ignoreBackdropUntil) return true;
    return false;
}
