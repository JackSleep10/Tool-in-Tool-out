import { useState } from 'react';
import { LayoutDashboard, ShoppingBasket, History, Menu, X, UserCircle, ClipboardList, QrCode, ShieldAlert, RefreshCw, LogOut, Clock } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import logo from '../assets/logo.png';
import './Layout.css';

const formatCountdown = (ms) => {
  const totalSec = Math.max(0, Math.ceil((ms || 0) / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const Layout = ({ children, activeTab, onTabChange }) => {
  const {
    isRefreshing,
    currentStoreId,
    logout,
    sessionRemainingMs,
    isSessionExpiringSoon,
    extendSession,
  } = useStore();
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'borrow', label: 'Borrow (เบิกของ)', icon: ShoppingBasket },
    { id: 'return', label: 'Return (คืนของ)', icon: History },
    { id: 'summary', label: 'Summary (สรุปรายวัน)', icon: ClipboardList },
    { id: 'qr-mgmt', label: 'QR Codes (จัดการ QR)', icon: QrCode },
    { id: 'unserviceable', label: 'Unserviceable (อุปกรณ์ชำรุด)', icon: ShieldAlert },
  ];

  return (
    <div className="layout">
      {/* Sidebar */}
      <aside className={`sidebar ${isSidebarOpen ? 'open' : 'closed'}`}>
        <div className="sidebar-header">
          <div className="logo-container">
            <img src={logo} alt="Thai Lion Air" className="sidebar-logo" />
            <div className="logo-text">
              <h2>Tools in - Tools out</h2>
              <span className="badge">Admin</span>
            </div>
          </div>
          <button
            type="button"
            className="mobile-toggle"
            onClick={() => setIsSidebarOpen(false)}
            aria-label="ปิดเมนูด้านข้าง"
          >
            <X size={24} />
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                type="button"
                key={item.id}
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => {
                  onTabChange(item.id);
                  if (window.innerWidth < 768) setIsSidebarOpen(false);
                }}
              >
                <Icon size={20} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-info">
            <UserCircle size={32} />
            <div>
              <p className="name">{currentStoreId || 'Staff Store'}</p>
              <p className="role">Store Staff • Online</p>
              <p className={`session-timer ${isSessionExpiringSoon ? 'expiring' : ''}`}>
                <Clock size={12} />
                <span>เหลือเวลา {formatCountdown(sessionRemainingMs)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            className="logout-btn"
            onClick={() => logout()}
            title="ออกจากระบบ / เปลี่ยนรหัส Store ID"
            aria-label="ออกจากระบบ / เปลี่ยนรหัส Store ID"
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      {/* Mobile Backdrop */}
      {isSidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Content */}
      <main className="main-content">
        <header className="top-bar">
          <button
            type="button"
            className="menu-btn"
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            aria-label={isSidebarOpen ? 'ซ่อนเมนูนำทาง' : 'เปิดเมนูนำทาง'}
          >
            <Menu size={24} />
          </button>
          <h1 className="page-title">
            {NAV_ITEMS.find(i => i.id === activeTab)?.label}
          </h1>
          {isRefreshing && (
            <div className="sync-status-badge">
              <RefreshCw size={13} className="spin-icon" />
              <span>ซิงค์ข้อมูล...</span>
            </div>
          )}
        </header>

        {isSessionExpiringSoon && (
          <div className="session-warning-banner no-print" role="alert">
            <div className="session-warning-text">
              <Clock size={18} />
              <span>
                เซสชันของ <strong>{currentStoreId}</strong> จะหมดอายุใน{' '}
                <strong>{Math.ceil(sessionRemainingMs / 1000)} วินาที</strong>
              </span>
            </div>
            <div className="session-warning-actions">
              <button
                type="button"
                className="session-extend-btn"
                onClick={extendSession}
              >
                ใช้งานต่อ
              </button>
              <button
                type="button"
                className="session-logout-btn"
                onClick={() => logout()}
              >
                ออกจากระบบ
              </button>
            </div>
          </div>
        )}

        <div className="content-area" key={activeTab}>
          {children}
        </div>
      </main>
    </div>
  );
};

export default Layout;
