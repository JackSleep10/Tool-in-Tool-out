import { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    fetchFromSheet,
    getAuthSession,
    setAuthSession,
    clearAuthSession,
    touchAuthActivity,
    getSessionRemainingMs,
    safeStorageGet,
    AUTH_LAST_ACTIVITY_KEY,
    AUTH_TOKEN_KEY,
    SESSION_WARNING_THRESHOLD_MS,
} from '../services/api';
import { getTodayDateKey, toBangkokDateKey } from '../utils/date';
import { computeOutstanding, mergeRecentTransactions, normalizeId } from '../utils/transactions';

const StoreContext = createContext();

// eslint-disable-next-line react-refresh/only-export-components
export const useStore = () => useContext(StoreContext);

export const StoreProvider = ({ children }) => {
    // 1. Initial State from LocalStorage Cache (Instant render in < 50ms)
    const [employees, setEmployees] = useState(() => {
        try {
            const cached = localStorage.getItem('gse_cache_employees');
            return cached ? JSON.parse(cached) : [];
        } catch (e) {
            return [];
        }
    });

    const [tools, setTools] = useState(() => {
        try {
            const cached = localStorage.getItem('gse_cache_tools');
            return cached ? JSON.parse(cached) : [];
        } catch (e) {
            return [];
        }
    });

    const [transactions, setTransactions] = useState(() => {
        try {
            const cached = localStorage.getItem('gse_cache_transactions');
            return cached ? JSON.parse(cached) : [];
        } catch (e) {
            return [];
        }
    });

    // If cache already has tools & employees, loading starts as false
    const [loading, setLoading] = useState(() => {
        try {
            const hasTools = !!localStorage.getItem('gse_cache_tools');
            const hasEmployees = !!localStorage.getItem('gse_cache_employees');
            return !(hasTools && hasEmployees);
        } catch (e) {
            return true;
        }
    });

    const [authSession, setAuthSessionState] = useState(() => getAuthSession());
    const [authNotice, setAuthNotice] = useState('');
    const [syncError, setSyncError] = useState('');
    const [sessionRemainingMs, setSessionRemainingMs] = useState(() => getSessionRemainingMs(authSession));
    const lastActivityRef = useRef(authSession?.lastActivity || Date.now());
    const currentStoreId = authSession?.storeId || '';
    const isAuthenticated = Boolean(authSession?.token && authSession?.storeId);

    const [isRefreshing, setIsRefreshing] = useState(false);
    const [hasFullHistory, setHasFullHistory] = useState(false);
    const hasFullHistoryRef = useRef(false);
    const pendingMutationsRef = useRef(0);
    const [lastSyncTime, setLastSyncTime] = useState(() => {
        try {
            return localStorage.getItem('gse_cache_timestamp') || null;
        } catch (e) {
            return null;
        }
    });
    const lastSyncTimeRef = useRef(lastSyncTime);
    const lastSavedSyncRef = useRef(lastSyncTime);

    const markSynced = useCallback(() => {
        const prev = Number(lastSyncTimeRef.current || 0);
        const nowStr = String(Math.max(Date.now(), prev + 1));
        lastSyncTimeRef.current = nowStr;
        setLastSyncTime(nowStr);
    }, []);

    const cacheRecentTransactions = useCallback((txList, outstandingList) => {
        try {
            const cutoff = Date.now() - (30 * 24 * 60 * 60 * 1000);
            const outIds = new Set((outstandingList || []).map(item => item.id).filter(Boolean));
            const recent = (txList || []).filter(tx => {
                if (tx?.id && outIds.has(tx.id)) return true;
                const ts = tx?.date ? new Date(tx.date).getTime() : NaN;
                return !Number.isNaN(ts) && ts >= cutoff;
            });
            localStorage.setItem('gse_cache_transactions', JSON.stringify(recent));
        } catch (cacheErr) {
            console.warn('LocalStorage transaction cache error:', cacheErr);
        }
    }, []);

    // Persist synced state to LocalStorage cleanly outside state updaters (M10: bounded to 30-day + outstanding slice)
    useEffect(() => {
        if (!lastSyncTime || lastSyncTime === lastSavedSyncRef.current) return;
        if (pendingMutationsRef.current > 0) return;

        lastSavedSyncRef.current = lastSyncTime;
        try {
            localStorage.setItem('gse_cache_employees', JSON.stringify(employees));
            localStorage.setItem('gse_cache_tools', JSON.stringify(tools));
            localStorage.setItem('gse_cache_timestamp', lastSyncTime);
        } catch (cacheErr) {
            console.warn('LocalStorage save error (quota exceeded):', cacheErr);
        }

        if (hasFullHistoryRef.current) {
            const { outstandingList } = computeOutstanding(transactions);
            cacheRecentTransactions(transactions, outstandingList);
        } else {
            try {
                localStorage.setItem('gse_cache_transactions', JSON.stringify(transactions));
            } catch (cacheErr) {
                console.warn('LocalStorage transaction cache error:', cacheErr);
            }
        }
    }, [lastSyncTime, employees, tools, transactions, cacheRecentTransactions]);

    const clearCachedStoreData = useCallback(() => {
        try {
            localStorage.removeItem('gse_cache_employees');
            localStorage.removeItem('gse_cache_tools');
            localStorage.removeItem('gse_cache_transactions');
            localStorage.removeItem('gse_cache_timestamp');
        } catch (_) {
            // Ignore storage errors (e.g. private browsing / restricted environments)
        }
        setEmployees([]);
        setTools([]);
        setTransactions([]);
        hasFullHistoryRef.current = false;
        setHasFullHistory(false);
        lastSyncTimeRef.current = null;
        lastSavedSyncRef.current = null;
        setLastSyncTime(null);
        setSyncError('');
        setLoading(true);
    }, []);

    const handleAuthError = useCallback((err) => {
        if (err?.code === 'AUTH_REQUIRED') {
            clearAuthSession();
            clearCachedStoreData();
            setAuthSessionState(null);
            setSessionRemainingMs(0);
            setAuthNotice('เซสชันหมดอายุ กรุณาเข้าสู่ระบบด้วยรหัส Store ID อีกครั้ง');
            return true;
        }
        return false;
    }, [clearCachedStoreData]);

    const loginWithStoreId = useCallback(async (rawStoreId) => {
        const cleanId = String(rawStoreId ?? '').trim().toUpperCase();
        if (!cleanId) {
            throw new Error('กรุณากรอกรหัส Store ID');
        }
        const result = await fetchFromSheet('AUTH_LOGIN', { store_id: cleanId });
        const token = result?.data?.token;
        const storeId = result?.data?.store_id || cleanId;
        if (!token) {
            throw new Error('ไม่ได้รับโทเค็นสำหรับเข้าสู่ระบบ');
        }
        const saved = setAuthSession(token, storeId, result?.data?.expires_at);
        lastActivityRef.current = saved.lastActivity;
        setAuthSessionState(saved);
        setSessionRemainingMs(getSessionRemainingMs(saved));
        setAuthNotice('');
        setSyncError('');
        return result.data;
    }, []);

    const logout = useCallback(async (notice = '') => {
        const token = authSession?.token;
        const noticeText = typeof notice === 'string' ? notice : '';
        clearAuthSession();
        clearCachedStoreData();
        setAuthSessionState(null);
        setSessionRemainingMs(0);
        setAuthNotice(noticeText);
        if (token) {
            try {
                await fetchFromSheet('AUTH_LOGOUT', { auth_token: token });
            } catch (_) {
                // Ignore logout network error
            }
        }
    }, [authSession?.token, clearCachedStoreData]);

    const extendSession = useCallback(() => {
        if (!authSession?.token || !authSession?.storeId) return;
        const now = Date.now();
        lastActivityRef.current = now;
        touchAuthActivity(now);
        const updatedSession = { ...authSession, lastActivity: now };
        setAuthSessionState(updatedSession);
        setSessionRemainingMs(getSessionRemainingMs(updatedSession, now));
    }, [authSession]);

    const loadData = useCallback(async (silent = false) => {
        if (!isAuthenticated) return;
        // M2: avoid overwriting optimistic state while a write mutation is in flight
        if (silent && pendingMutationsRef.current > 0) return;

        if (!silent) {
            setLoading(true);
        }
        setIsRefreshing(true);
        try {
            // Always fetch recent+outstanding slice (cached on GAS); merge with older history if already loaded
            const result = await fetchFromSheet('GET_ALL_DATA');
            if (silent && pendingMutationsRef.current > 0) return;

            if (result && result.status === 'success') {
                const data = result.data;
                const newEmps = data.employees || [];
                const newTools = data.tools || [];
                const newTxs = data.transactions || [];

                setEmployees(newEmps);
                setTools(newTools);
                if (hasFullHistoryRef.current) {
                    setTransactions(prev => mergeRecentTransactions(prev, newTxs));
                } else {
                    setTransactions(newTxs);
                    const fullFlag = !!data.has_full_history;
                    hasFullHistoryRef.current = fullFlag;
                    setHasFullHistory(fullFlag);
                }
                setSyncError('');
                markSynced();
            } else {
                const msg = result?.message || 'ไม่สามารถซิงค์ข้อมูลล่าสุดได้ กรุณาลองใหม่';
                setSyncError(msg);
                console.error('Failed to load data:', result);
            }
        } catch (error) {
            if (!handleAuthError(error)) {
                setSyncError(error?.message || 'ไม่สามารถซิงค์ข้อมูลล่าสุดได้ กรุณาลองใหม่');
            }
            console.error('Error loading data:', error);
        } finally {
            setLoading(false);
            setIsRefreshing(false);
        }
    }, [isAuthenticated, markSynced, handleAuthError]);

    // Initial Data Load (Background update once authenticated)
    useEffect(() => {
        if (isAuthenticated) {
            loadData(true);
        }
    }, [isAuthenticated, loadData]);

    // Auto-refresh every 30s only when authenticated and tab is visible, and sync when returning to tab
    useEffect(() => {
        if (!isAuthenticated) return undefined;

        const interval = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return;
            loadData(true);
        }, 30000);

        const handleVisibilityChange = () => {
            if (typeof document === 'undefined' || document.hidden) return;
            const last = Number(lastSyncTimeRef.current || 0);
            if (Date.now() - last >= 15000) {
                loadData(true);
            }
        };

        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }
        return () => {
            clearInterval(interval);
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityChange);
            }
        };
    }, [isAuthenticated, loadData]);

    // Idle timeout (15 min) + hard max session expiry (4 hr) tracking & auto-logout
    useEffect(() => {
        if (!isAuthenticated || !authSession?.token || !authSession?.storeId) return undefined;

        let expiredTriggered = false;
        let lastRecordedTouch = lastActivityRef.current || Date.now();
        const ACTIVITY_THROTTLE_MS = 3000;

        const getEffectiveLastActivity = () => {
            const storedRaw = safeStorageGet(AUTH_LAST_ACTIVITY_KEY);
            const storedTs = storedRaw ? Number(storedRaw) : 0;
            return Math.max(lastActivityRef.current || 0, Number.isFinite(storedTs) ? storedTs : 0);
        };

        const checkSessionStatus = () => {
            if (expiredTriggered) return;
            const now = Date.now();
            const remaining = getSessionRemainingMs({
                token: authSession.token,
                storeId: authSession.storeId,
                expiresAt: authSession.expiresAt,
                lastActivity: getEffectiveLastActivity(),
            }, now);

            if (remaining <= 0) {
                expiredTriggered = true;
                logout('เซสชันหมดอายุอัตโนมัติ (ไม่มีการใช้งานเกิน 15 นาที หรือครบ 4 ชั่วโมง) กรุณาเข้าสู่ระบบด้วยรหัส Store ID');
                return;
            }
            setSessionRemainingMs(remaining);
        };

        const handleUserActivity = () => {
            const now = Date.now();
            if (now - lastRecordedTouch < ACTIVITY_THROTTLE_MS) return;
            lastRecordedTouch = now;
            lastActivityRef.current = now;
            touchAuthActivity(now);
            const remaining = getSessionRemainingMs({
                token: authSession.token,
                storeId: authSession.storeId,
                expiresAt: authSession.expiresAt,
                lastActivity: now,
            }, now);
            setSessionRemainingMs(remaining);
        };

        const handleStorage = (e) => {
            if (e.key === AUTH_TOKEN_KEY && !e.newValue) {
                expiredTriggered = true;
                clearAuthSession();
                clearCachedStoreData();
                setAuthSessionState(null);
                setSessionRemainingMs(0);
                setAuthNotice('ออกจากระบบจากแท็บอื่นแล้ว กรุณาเข้าสู่ระบบด้วยรหัส Store ID');
                return;
            }
            if (e.key === AUTH_LAST_ACTIVITY_KEY && e.newValue) {
                const parsed = Number(e.newValue);
                if (Number.isFinite(parsed) && parsed > lastActivityRef.current) {
                    lastActivityRef.current = parsed;
                    lastRecordedTouch = parsed;
                }
            }
        };

        const handleVisibilityCheck = () => {
            if (typeof document !== 'undefined' && !document.hidden) {
                checkSessionStatus();
            }
        };

        checkSessionStatus();
        const countdownTimer = setInterval(checkSessionStatus, 1000);
        const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'wheel'];
        if (typeof window !== 'undefined') {
            activityEvents.forEach((evt) => window.addEventListener(evt, handleUserActivity, { passive: true }));
            window.addEventListener('storage', handleStorage);
        }
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityCheck);
        }

        return () => {
            clearInterval(countdownTimer);
            if (typeof window !== 'undefined') {
                activityEvents.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
                window.removeEventListener('storage', handleStorage);
            }
            if (typeof document !== 'undefined') {
                document.removeEventListener('visibilitychange', handleVisibilityCheck);
            }
        };
    }, [isAuthenticated, authSession?.token, authSession?.storeId, authSession?.expiresAt, logout, clearCachedStoreData]);

    const fetchFullHistory = async () => {
        if (!isAuthenticated || hasFullHistoryRef.current) return;
        setIsRefreshing(true);
        try {
            const result = await fetchFromSheet('GET_FULL_HISTORY');
            if (result && result.status === 'success') {
                const fullTxs = result.data.transactions || [];
                setTransactions(fullTxs);
                hasFullHistoryRef.current = true;
                setHasFullHistory(true);
                setSyncError('');
                markSynced();
            } else {
                setSyncError(result?.message || 'ไม่สามารถโหลดประวัติทั้งหมดได้ กรุณาลองใหม่');
            }
        } catch (error) {
            if (!handleAuthError(error)) {
                setSyncError(error?.message || 'ไม่สามารถโหลดประวัติทั้งหมดได้ กรุณาลองใหม่');
            }
            console.error('Error fetching full history:', error);
        } finally {
            setIsRefreshing(false);
        }
    };

    const realOutstanding = useMemo(() => {
        const { outstandingList } = computeOutstanding(transactions);
        return [...outstandingList].reverse();
    }, [transactions]);

    // M7: O(1) lookup maps for tools and currently-out tools
    const toolsByIdMap = useMemo(() => {
        const map = new Map();
        for (const tool of tools) {
            const key = normalizeId(tool?.id);
            if (key && !map.has(key)) {
                map.set(key, tool);
            }
        }
        return map;
    }, [tools]);

    const outstandingByToolIdMap = useMemo(() => {
        const map = new Map();
        for (const tx of realOutstanding) {
            const key = normalizeId(tx?.tool_id);
            if (key && !map.has(key)) {
                map.set(key, tx);
            }
        }
        return map;
    }, [realOutstanding]);

    // Helper: Is this specific physical tool currently borrowed by ANYONE?
    const isToolCurrentlyOut = (toolId) => {
        const target = normalizeId(toolId);
        return target !== '' && outstandingByToolIdMap.has(target);
    };

    // Helper: Who has this tool? (optional metadata)
    const getToolBorrower = (toolId) => {
        const target = normalizeId(toolId);
        return target ? outstandingByToolIdMap.get(target) : undefined;
    };

    // Actions
    const addTransaction = async (transactionData) => {
        const tempId = `temp_${Date.now()}`;
        const optimisticTx = {
            ...transactionData,
            id: tempId,
            date: new Date().toISOString(),
            status: 'PENDING_SERVER'
        };

        pendingMutationsRef.current += 1;
        let released = false;
        const releaseMutation = () => {
            if (!released) {
                released = true;
                pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
            }
        };

        setTransactions(prev => [...prev, optimisticTx]);

        try {
            const result = await fetchFromSheet(transactionData.action, transactionData);
            const serverTx = result?.data?.transaction;
            if (serverTx) {
                setTransactions(prev => [...prev.filter(tx => tx.id !== tempId), serverTx]);
                releaseMutation();
                markSynced();
            } else {
                releaseMutation();
                await loadData(true);
            }
            return result.data;
        } catch (e) {
            setTransactions(prev => prev.filter(tx => tx.id !== tempId));
            handleAuthError(e);
            console.error('Network Error', e);
            throw e;
        } finally {
            releaseMutation();
        }
    };

    const addBatchTransactions = async (transactionsArray) => {
        if (!transactionsArray || transactionsArray.length === 0) return null;

        const now = new Date().toISOString();
        const batchNonce = Date.now();
        const tempIds = new Set();
        const optimisticTxs = transactionsArray.map((tx, index) => {
            const tempId = `temp_${batchNonce}_${index}`;
            tempIds.add(tempId);
            return {
                ...tx,
                id: tempId,
                date: now,
                status: 'PENDING_SERVER'
            };
        });

        pendingMutationsRef.current += 1;
        let released = false;
        const releaseMutation = () => {
            if (!released) {
                released = true;
                pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
            }
        };

        setTransactions(prev => [...prev, ...optimisticTxs]);

        try {
            const result = await fetchFromSheet('BATCH_TRANSACTIONS', {
                transactions: transactionsArray
            });
            const serverTxs = result?.data?.transactions;
            if (Array.isArray(serverTxs) && serverTxs.length > 0) {
                setTransactions(prev => [...prev.filter(tx => !tempIds.has(tx.id)), ...serverTxs]);
                releaseMutation();
                markSynced();
            } else {
                releaseMutation();
                await loadData(true);
            }
            return result.data;
        } catch (e) {
            setTransactions(prev => prev.filter(tx => !tempIds.has(tx.id)));
            handleAuthError(e);
            console.error('Batch Network Error', e);
            throw e;
        } finally {
            releaseMutation();
        }
    };

    const markUnserviceable = async (toolId, reason, markedBy) => {
        const targetId = normalizeId(toolId);
        const previousTool = targetId ? toolsByIdMap.get(targetId) || null : null;

        pendingMutationsRef.current += 1;
        let released = false;
        const releaseMutation = () => {
            if (!released) {
                released = true;
                pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
            }
        };

        setTools(prev => prev.map(t => {
            if (targetId && normalizeId(t.id) === targetId) {
                return {
                    ...t,
                    serviceability_status: 'UNSERVICEABLE',
                    unserviceable_reason: reason,
                    unserviceable_date: new Date().toISOString(),
                    unserviceable_by: markedBy
                };
            }
            return t;
        }));

        try {
            const result = await fetchFromSheet('MARK_UNSERVICEABLE', {
                tool_id: toolId,
                reason: reason,
                marked_by: markedBy
            });
            if (result?.data?.serviceability_status) {
                setTools(prev => prev.map(t => {
                    if (targetId && normalizeId(t.id) === targetId) {
                        return {
                            ...t,
                            serviceability_status: result.data.serviceability_status,
                            unserviceable_reason: result.data.unserviceable_reason ?? reason,
                            unserviceable_date: result.data.unserviceable_date ?? t.unserviceable_date,
                            unserviceable_by: result.data.unserviceable_by ?? markedBy
                        };
                    }
                    return t;
                }));
                releaseMutation();
                markSynced();
            } else {
                releaseMutation();
                await loadData(true);
            }
            return result.data;
        } catch (e) {
            if (previousTool) {
                setTools(prev => prev.map(t => (t.id === previousTool.id ? previousTool : t)));
            }
            handleAuthError(e);
            console.error('Error marking unserviceable:', e);
            throw e;
        } finally {
            releaseMutation();
        }
    };

    const markServiceable = async (toolId) => {
        const targetId = normalizeId(toolId);
        const previousTool = targetId ? toolsByIdMap.get(targetId) || null : null;

        pendingMutationsRef.current += 1;
        let released = false;
        const releaseMutation = () => {
            if (!released) {
                released = true;
                pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
            }
        };

        setTools(prev => prev.map(t => {
            if (targetId && normalizeId(t.id) === targetId) {
                return {
                    ...t,
                    serviceability_status: 'SERVICEABLE',
                    unserviceable_reason: '',
                    unserviceable_date: '',
                    unserviceable_by: ''
                };
            }
            return t;
        }));

        try {
            const result = await fetchFromSheet('MARK_SERVICEABLE', {
                tool_id: toolId
            });
            if (result?.data?.serviceability_status) {
                setTools(prev => prev.map(t => {
                    if (targetId && normalizeId(t.id) === targetId) {
                        return {
                            ...t,
                            serviceability_status: result.data.serviceability_status,
                            unserviceable_reason: '',
                            unserviceable_date: '',
                            unserviceable_by: ''
                        };
                    }
                    return t;
                }));
                releaseMutation();
                markSynced();
            } else {
                releaseMutation();
                await loadData(true);
            }
            return result.data;
        } catch (e) {
            if (previousTool) {
                setTools(prev => prev.map(t => (t.id === previousTool.id ? previousTool : t)));
            }
            handleAuthError(e);
            console.error('Error marking serviceable:', e);
            throw e;
        } finally {
            releaseMutation();
        }
    };

    const getStats = () => {
        if (loading && !tools.length) return { borrowedToday: 0, returnedToday: 0, outstanding: 0, unserviceable: 0 };
        const today = getTodayDateKey();
        const todayTx = transactions.filter(t => toBangkokDateKey(t?.date) === today);

        const unserviceableCount = tools.filter(t =>
            String(t.serviceability_status ?? '').toUpperCase() === 'UNSERVICEABLE'
        ).length;

        return {
            borrowedToday: todayTx.filter(t => t.action === 'BORROW').length,
            returnedToday: todayTx.filter(t => t.action === 'RETURN').length,
            outstanding: realOutstanding.length,
            unserviceable: unserviceableCount
        };
    };

    const isSessionExpiringSoon = isAuthenticated && sessionRemainingMs > 0 && sessionRemainingMs <= SESSION_WARNING_THRESHOLD_MS;

    return (
        <StoreContext.Provider value={{
            loading,
            isRefreshing,
            hasFullHistory,
            lastSyncTime,
            syncError,
            currentStoreId,
            isAuthenticated,
            authNotice,
            sessionRemainingMs,
            isSessionExpiringSoon,
            extendSession,
            loginWithStoreId,
            logout,
            employees,
            tools,
            toolsByIdMap,
            transactions,
            outstandingTransactions: realOutstanding,
            addTransaction,
            addBatchTransactions,
            markUnserviceable,
            markServiceable,
            getStats,
            isToolCurrentlyOut,
            getToolBorrower,
            fetchFullHistory,
            refreshData: () => loadData(false),
            silentRefresh: () => loadData(true)
        }}>
            {children}
        </StoreContext.Provider>
    );
};
