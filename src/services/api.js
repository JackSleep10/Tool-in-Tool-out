// This service will handle communication with Google Apps Script
// Once you have the Web App URL, replace it here.

const GOOGLE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwFrI5N6LtVDguJgxs4hNjj7SZE4eg0_yikz11v2TGJqSJtG-ISQy1anJEOLMAYs8rM/exec';

const memoryFallbackStorage = new Map();

export const AUTH_TOKEN_KEY = 'gse_auth_token';
export const AUTH_STORE_ID_KEY = 'gse_auth_store_id';
export const AUTH_EXPIRES_AT_KEY = 'gse_auth_expires_at';
export const AUTH_LAST_ACTIVITY_KEY = 'gse_auth_last_activity';

export const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const SESSION_MAX_DURATION_MS = 4 * 60 * 60 * 1000;
export const SESSION_WARNING_THRESHOLD_MS = 60 * 1000;

export const safeStorageGet = (key) => {
    try {
        if (typeof localStorage !== 'undefined') {
            const val = localStorage.getItem(key);
            if (val !== null) return val;
        }
    } catch (_) {
        // Ignore storage errors (e.g. Safari Private / restricted iframe)
    }
    return memoryFallbackStorage.has(key) ? memoryFallbackStorage.get(key) : null;
};

export const safeStorageSet = (key, value) => {
    memoryFallbackStorage.set(key, String(value));
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, String(value));
        }
    } catch (_) {
        // Ignore storage errors
    }
};

export const safeStorageRemove = (key) => {
    memoryFallbackStorage.delete(key);
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.removeItem(key);
        }
    } catch (_) {
        // Ignore storage errors
    }
};

export const clearAuthSession = () => {
    safeStorageRemove(AUTH_TOKEN_KEY);
    safeStorageRemove(AUTH_STORE_ID_KEY);
    safeStorageRemove(AUTH_EXPIRES_AT_KEY);
    safeStorageRemove(AUTH_LAST_ACTIVITY_KEY);
};

export const getSessionRemainingMs = (session, now = Date.now()) => {
    if (!session?.token || !session?.storeId) return 0;
    const hardRemaining = session.expiresAt ? session.expiresAt - now : SESSION_MAX_DURATION_MS;
    const idleRemaining = session.lastActivity
        ? (session.lastActivity + SESSION_IDLE_TIMEOUT_MS) - now
        : SESSION_IDLE_TIMEOUT_MS;
    return Math.max(0, Math.min(hardRemaining, idleRemaining));
};

export const touchAuthActivity = (now = Date.now()) => {
    if (!safeStorageGet(AUTH_TOKEN_KEY)) return null;
    safeStorageSet(AUTH_LAST_ACTIVITY_KEY, String(now));
    return now;
};

export const getAuthSession = (now = Date.now()) => {
    const token = safeStorageGet(AUTH_TOKEN_KEY);
    const storeId = safeStorageGet(AUTH_STORE_ID_KEY);
    if (!token || !storeId) return null;

    const rawExpires = safeStorageGet(AUTH_EXPIRES_AT_KEY);
    let expiresAt = rawExpires ? Number(rawExpires) : NaN;
    if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
        expiresAt = now + SESSION_MAX_DURATION_MS;
        safeStorageSet(AUTH_EXPIRES_AT_KEY, String(expiresAt));
    }

    const rawLastActivity = safeStorageGet(AUTH_LAST_ACTIVITY_KEY);
    let lastActivity = rawLastActivity ? Number(rawLastActivity) : NaN;
    if (!Number.isFinite(lastActivity) || lastActivity <= 0) {
        lastActivity = now;
        safeStorageSet(AUTH_LAST_ACTIVITY_KEY, String(lastActivity));
    }

    if (now >= expiresAt || now - lastActivity >= SESSION_IDLE_TIMEOUT_MS) {
        clearAuthSession();
        return null;
    }

    return { token, storeId, expiresAt, lastActivity };
};

export const setAuthSession = (token, storeId, expiresAtIso = null) => {
    if (!token || !storeId) return null;
    const now = Date.now();
    const parsedExp = expiresAtIso ? new Date(expiresAtIso).getTime() : NaN;
    const expiresAt = !Number.isNaN(parsedExp) && parsedExp > now
        ? parsedExp
        : now + SESSION_MAX_DURATION_MS;

    safeStorageSet(AUTH_TOKEN_KEY, token);
    safeStorageSet(AUTH_STORE_ID_KEY, storeId);
    safeStorageSet(AUTH_EXPIRES_AT_KEY, String(expiresAt));
    safeStorageSet(AUTH_LAST_ACTIVITY_KEY, String(now));
    return { token, storeId, expiresAt, lastActivity: now };
};

const validateApiResult = (result) => {
    if (!result || result.status !== 'success') {
        const err = new Error(result?.message || 'เกิดข้อผิดพลาดในการติดต่อเซิร์ฟเวอร์');
        if (result?.code) err.code = result.code;
        throw err;
    }

    // Guard against legacy nested error shape { status: 'success', data: { status: 'error', message } }
    if (result.data && result.data.status === 'error') {
        const err = new Error(result.data.message || 'ไม่สามารถดำเนินการได้');
        if (result.data.code) err.code = result.data.code;
        throw err;
    }

    return result;
};

const canUseGasBridge = () =>
    typeof window !== 'undefined' &&
    typeof window.google?.script?.run?.apiRequest === 'function';

const callGasBridge = (action, payload) =>
    new Promise((resolve, reject) => {
        window.google.script.run
            .withSuccessHandler((raw) => {
                try {
                    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                    resolve(parsed);
                } catch (parseErr) {
                    reject(parseErr);
                }
            })
            .withFailureHandler((err) => {
                const msg = err?.message || (typeof err === 'string' ? err : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
                reject(new Error(msg));
            })
            .apiRequest(action, payload);
    });

export const fetchFromSheet = async (action, payload = {}) => {
    try {
        const requestPayload = { ...payload };
        if (action !== 'AUTH_LOGIN' && !requestPayload.auth_token) {
            const session = getAuthSession();
            if (session?.token) {
                requestPayload.auth_token = session.token;
            }
        }

        // Prefer direct google.script.run RPC when served from GAS HtmlService (avoids 302 redirect)
        if (canUseGasBridge()) {
            const result = await callGasBridge(action, requestPayload);
            return validateApiResult(result);
        }

        // Mock behavior if no URL is configured (or matches placeholder)
        if (GOOGLE_SCRIPT_URL === 'YOUR_WEB_APP_URL_HERE' || GOOGLE_SCRIPT_URL === '') {
            console.warn('API URL not configured. Using Mock Data.');
            return null;
        }

        const response = await fetch(GOOGLE_SCRIPT_URL, {
            method: 'POST',
            body: JSON.stringify({ action, ...requestPayload }),
        });

        if (!response.ok) {
            throw new Error(`HTTP error ${response.status}`);
        }

        const result = await response.json();
        return validateApiResult(result);
    } catch (error) {
        console.error('API Error:', error);
        throw error;
    }
};
