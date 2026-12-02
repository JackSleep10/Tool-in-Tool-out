import { useState } from 'react';
import { KeyRound, Loader2, AlertCircle, ShieldCheck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import logo from '../assets/logo.png';
import './LoginGate.css';

const LoginGate = () => {
    const { loginWithStoreId, authNotice } = useStore();
    const [storeId, setStoreId] = useState('');
    const [error, setError] = useState('');
    const [isLoggingIn, setIsLoggingIn] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isLoggingIn) return;

        const cleanId = storeId.trim().toUpperCase();
        if (!cleanId) {
            setError('กรุณากรอกรหัส Store ID');
            return;
        }

        setError('');
        setIsLoggingIn(true);
        try {
            await loginWithStoreId(cleanId);
        } catch (err) {
            setError(err?.message || 'ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่');
        } finally {
            setIsLoggingIn(false);
        }
    };

    const displayMessage = error || authNotice;

    return (
        <div className="login-gate-wrapper">
            <div className="login-gate-card">
                <div className="login-gate-brand">
                    <img src={logo} alt="Thai Lion Air" className="login-gate-logo" />
                    <h1>Tools in - Tools out</h1>
                    <p className="login-gate-subtitle">GSE Store Management</p>
                </div>

                <form onSubmit={handleSubmit} className="login-gate-form">
                    <div className="login-gate-field">
                        <label htmlFor="store-id-input">
                            <KeyRound size={16} />
                            รหัส Store ID ผู้ใช้งาน
                        </label>
                        <input
                            id="store-id-input"
                            type="text"
                            placeholder="ระบุรหัส Store ID (เช่น TLxxxxxx)"
                            value={storeId}
                            onChange={(e) => {
                                setStoreId(e.target.value.toUpperCase());
                                if (error) setError('');
                            }}
                            autoComplete="username"
                            autoCapitalize="characters"
                            autoFocus
                            disabled={isLoggingIn}
                        />
                    </div>

                    {displayMessage && (
                        <div className={`login-gate-alert ${error ? 'is-error' : 'is-notice'}`} role="alert">
                            <AlertCircle size={16} />
                            <span>{displayMessage}</span>
                        </div>
                    )}

                    <button
                        type="submit"
                        className="login-gate-submit"
                        disabled={isLoggingIn || !storeId.trim()}
                    >
                        {isLoggingIn ? (
                            <>
                                <Loader2 size={18} className="spin-icon" />
                                กำลังตรวจสอบ...
                            </>
                        ) : (
                            <>
                                <ShieldCheck size={18} />
                                เข้าสู่ระบบ
                            </>
                        )}
                    </button>
                </form>

                <p className="login-gate-hint">
                    เข้าใช้งานได้เฉพาะรหัส Store ID ที่ได้รับอนุญาตเท่านั้น
                </p>
            </div>
        </div>
    );
};

export default LoginGate;
