import { useState, useMemo } from 'react';
import { useStore } from '../context/StoreContext';
import { ShieldAlert, CheckCircle, AlertTriangle, Search, User, RefreshCw, X, QrCode, MapPin, Check } from 'lucide-react';
import { useQrScanner } from '../hooks/useQrScanner';
import { useModal } from '../hooks/useModal';
import { normalizeId } from '../utils/transactions';
import { matchSearch, isToolUnserviceable } from '../utils/tools';
import { formatThaiDateTime } from '../utils/date';
import Modal from './Modal';
import './Unserviceable.css';

const Unserviceable = () => {
    const { tools, currentStoreId, markUnserviceable, markServiceable, isToolCurrentlyOut, getToolBorrower } = useStore();

    // Modal state for marking unserviceable
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [selectedTool, setSelectedTool] = useState(null);
    const [reason, setReason] = useState('');
    const [toolSearch, setToolSearch] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const { modal, showModal, closeModal } = useModal();

    // Filter tools that are currently UNSERVICEABLE
    const unserviceableTools = useMemo(
        () => tools.filter(t => isToolUnserviceable(t)),
        [tools]
    );

    // Tools available to mark as unserviceable (only SERVICEABLE ones)
    const serviceableTools = useMemo(
        () => tools.filter(t => !isToolUnserviceable(t)),
        [tools]
    );

    const filteredServiceableTools = useMemo(
        () => serviceableTools.filter(t =>
            matchSearch(t, toolSearch, ['name', 'id', 'location'])
        ).slice(0, 30),
        [serviceableTools, toolSearch]
    );

    const handleMarkSubmit = async (e) => {
        e.preventDefault();
        if (isSubmitting) return;
        if (!selectedTool) {
            showModal('error', 'แจ้งเตือน', 'กรุณาเลือกอุปกรณ์ที่ต้องการแจ้งเสีย');
            return;
        }
        if (isToolCurrentlyOut(selectedTool.id)) {
            const borrower = getToolBorrower(selectedTool.id);
            showModal(
                'error',
                'อุปกรณ์กำลังถูกยืมอยู่',
                `"${selectedTool.name || selectedTool.id}" อยู่กับ ${borrower?.employee_name || '-'} (${borrower?.employee_id || '-'}) กรุณารับคืนก่อนแจ้งชำรุด`
            );
            return;
        }
        if (!reason.trim()) {
            showModal('error', 'แจ้งเตือน', 'กรุณาระบุสาเหตุอาการชำรุด');
            return;
        }
        if (!currentStoreId) {
            showModal('error', 'แจ้งเตือน', 'ไม่พบรหัส Store ID กรุณาเข้าสู่ระบบใหม่');
            return;
        }

        setIsSubmitting(true);
        try {
            await markUnserviceable(selectedTool.id, reason.trim(), currentStoreId);
            setIsFormOpen(false);
            setSelectedTool(null);
            setReason('');
            setToolSearch('');
            showModal('success', 'สำเร็จ', 'บันทึกอุปกรณ์ชำรุดเรียบร้อยแล้ว');
        } catch (err) {
            showModal('error', 'บันทึกไม่สำเร็จ', err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่');
        } finally {
            setIsSubmitting(false);
        }
    };

    const { isScanning, startScanning, stopScanning } = useQrScanner({
        elementId: 'reader-unserviceable',
        onScan: (decodedText, stop) => {
            stop();
            const scannedId = normalizeId(decodedText);
            const tool = scannedId ? serviceableTools.find(t => normalizeId(t.id) === scannedId) : null;

            if (tool) {
                if (isToolCurrentlyOut(tool.id)) {
                    const borrower = getToolBorrower(tool.id);
                    showModal(
                        'error',
                        'อุปกรณ์กำลังถูกยืมอยู่',
                        `"${tool.name || tool.id}" อยู่กับ ${borrower?.employee_name || '-'} (${borrower?.employee_id || '-'}) กรุณารับคืนก่อนแจ้งชำรุด`
                    );
                    return;
                }
                setSelectedTool(tool);
                setToolSearch('');
                showModal('success', 'สแกนสำเร็จ', `เลือก "${tool.name || tool.id}" เรียบร้อยแล้ว`);
            } else {
                showModal('error', 'ไม่พบข้อมูล', `ไม่พบอุปกรณ์รหัส "${decodedText}" ที่พร้อมใช้งาน`);
            }
        },
        onError: (err) => {
            showModal('error', 'Camera Error', 'ไม่สามารถเข้าถึงกล้องได้: ' + err);
        }
    });

    const handleRestoreClick = (tool) => {
        if (isSubmitting) return;
        showModal(
            'confirm',
            'คืนสภาพพร้อมใช้งาน',
            `ต้องการคืนสภาพอุปกรณ์ "${tool.name || tool.id}" ให้พร้อมใช้งาน ใช่หรือไม่?`,
            async () => {
                if (isSubmitting) return;
                setIsSubmitting(true);
                try {
                    await markServiceable(tool.id);
                    showModal('success', 'สำเร็จ', `อุปกรณ์ "${tool.name || tool.id}" เปลี่ยนสถานะเป็นพร้อมใช้งานแล้ว`);
                } catch (err) {
                    showModal('error', 'ดำเนินการไม่สำเร็จ', err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่');
                } finally {
                    setIsSubmitting(false);
                }
            }
        );
    };

    return (
        <div className="unserviceable-container">
            {/* Content Area */}
            <div className="unserviceable-header-card">
                <div className="header-left">
                    <ShieldAlert size={24} className="icon-shield" />
                    <h2>Unserviceable Tools (อุปกรณ์เสีย)</h2>
                </div>
                <button
                    className="mark-unserviceable-btn"
                    onClick={() => {
                        setIsFormOpen(true);
                        setSelectedTool(null);
                        setToolSearch('');
                    }}
                >
                    <AlertTriangle size={18} />
                    Mark Tool as Unserviceable
                </button>
            </div>

            {/* Content Area */}
            <div className="unserviceable-content">
                {unserviceableTools.length === 0 ? (
                    <div className="empty-unserviceable-card">
                        <CheckCircle size={56} className="check-icon" />
                        <p className="empty-text">ไม่มีอุปกรณ์เสีย — ทุกอย่างพร้อมใช้งาน ✅</p>
                    </div>
                ) : (
                    <div className="unserviceable-list-card">
                        <div className="list-title">
                            <h3>รายการอุปกรณ์ชำรุดทั้งหมด ({unserviceableTools.length})</h3>
                        </div>
                        <div className="table-responsive">
                            {/* Desktop Table View */}
                            <div className="desktop-table-view">
                                <table className="modern-table">
                                    <thead>
                                        <tr>
                                            <th>ข้อมูลอุปกรณ์</th>
                                            <th>สาเหตุการชำรุด / อาการ</th>
                                            <th>ผู้แจ้ง</th>
                                            <th>วันที่แจ้ง</th>
                                            <th width="140">จัดการ</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {unserviceableTools.map((tool, idx) => (
                                            <tr key={tool.id || `us-${idx}`}>
                                                <td>
                                                    <div className="tool-info-cell">
                                                        <span className="tool-name">{tool.name || 'ไม่ระบุชื่อ'}</span>
                                                        <span className="tool-sub">ID: {tool.id || '-'} | Location: {tool.location || '-'}</span>
                                                    </div>
                                                </td>
                                                <td>
                                                    <span className="reason-badge">
                                                        {tool.unserviceable_reason || 'ไม่ระบุสาเหตุ'}
                                                    </span>
                                                </td>
                                                <td>
                                                    <span className="marked-by-text">{tool.unserviceable_by || '-'}</span>
                                                </td>
                                                <td>
                                                    <span className="date-text">
                                                        {formatThaiDateTime(tool.unserviceable_date)}
                                                    </span>
                                                </td>
                                                <td>
                                                    <button
                                                        className="restore-btn"
                                                        onClick={() => handleRestoreClick(tool)}
                                                        disabled={isSubmitting}
                                                        title="คืนสภาพพร้อมใช้งาน"
                                                    >
                                                        <RefreshCw size={14} />
                                                        คืนสภาพ
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile Cards View */}
                            <div className="mobile-cards-view">
                                {unserviceableTools.map((tool, idx) => {
                                    const dateStr = formatThaiDateTime(tool.unserviceable_date);

                                    return (
                                        <div key={tool.id || `us-m-${idx}`} className="mobile-us-card">
                                            <div className="m-us-header">
                                                <div className="m-us-tool">
                                                    <span className="m-tool-title">{tool.name || 'ไม่ระบุชื่อ'}</span>
                                                    <span className="m-tool-loc">ID: {tool.id || '-'} | 📍 {tool.location || '-'}</span>
                                                </div>
                                                <button
                                                    className="restore-btn m-restore-btn"
                                                    onClick={() => handleRestoreClick(tool)}
                                                    disabled={isSubmitting}
                                                    title="คืนสภาพพร้อมใช้งาน"
                                                >
                                                    <RefreshCw size={14} /> คืนสภาพ
                                                </button>
                                            </div>

                                            <div className="m-us-body">
                                                <div className="m-row">
                                                    <span className="m-label">อาการชำรุด:</span>
                                                    <span className="reason-badge">{tool.unserviceable_reason || 'ไม่ระบุสาเหตุ'}</span>
                                                </div>
                                                <div className="m-row">
                                                    <span className="m-label">ผู้แจ้ง:</span>
                                                    <span className="m-val emp-highlight">{tool.unserviceable_by || '-'}</span>
                                                </div>
                                                <div className="m-row">
                                                    <span className="m-label">วันที่แจ้ง:</span>
                                                    <span className="m-val time-highlight">{dateStr}</span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Modal Form for Marking Tool Unserviceable */}
            {isFormOpen && (
                <div className="modal-overlay">
                    <div className="modal-content form-modal">
                        <div className="modal-header">
                            <h3><AlertTriangle size={20} className="text-warning" /> แจ้งอุปกรณ์ชำรุด / ส่งซ่อม</h3>
                            <button
                                type="button"
                                className="close-btn"
                                onClick={() => { stopScanning(); setIsFormOpen(false); }}
                                aria-label="ปิดหน้าต่างแจ้งเสีย"
                            >
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleMarkSubmit} className="modal-body form-body">
                            
                            {/* Smart Autocomplete Tool Search */}
                            <div className="form-group relative">
                                <label>เลือกอุปกรณ์ชำรุด (Select Tool)</label>
                                
                                {selectedTool ? (
                                    <div className="selected-tool-card">
                                        <div className="selected-tool-info">
                                            <div className="selected-tool-name">
                                                <Check size={18} className="text-success" />
                                                <strong>{selectedTool.name || 'อุปกรณ์ไม่ระบุชื่อ'}</strong>
                                            </div>
                                            <div className="selected-tool-sub">
                                                <span>ID: {selectedTool.id || '-'}</span>
                                                {selectedTool.location && <span> | <MapPin size={12} /> {selectedTool.location}</span>}
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            className="btn-change-tool"
                                            onClick={() => {
                                                setSelectedTool(null);
                                                setToolSearch('');
                                            }}
                                        >
                                            เปลี่ยน
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <div className="search-wrap">
                                            <Search className="icon" size={18} />
                                            <input
                                                type="text"
                                                placeholder="พิมพ์ชื่อ, รหัส (ID) หรือ สถานที่เก็บ (Location)..."
                                                value={toolSearch}
                                                onChange={e => setToolSearch(e.target.value)}
                                                autoFocus
                                            />
                                            <button
                                                type="button"
                                                className="scan-btn-inline"
                                                onClick={startScanning}
                                                title="สแกน QR Code"
                                                aria-label="เปิดกล้องสแกน QR Code อุปกรณ์"
                                            >
                                                <QrCode size={18} />
                                            </button>
                                        </div>

                                        {isScanning && (
                                            <div className="scanner-overlay">
                                                <div className="scanner-container">
                                                    <div className="scanner-header">
                                                        <h4>Scan Tool QR Code</h4>
                                                        <button
                                                            type="button"
                                                            onClick={() => stopScanning()}
                                                            className="close-scanner"
                                                            aria-label="ปิดกล้องสแกน QR Code"
                                                        >
                                                            <X size={20} />
                                                        </button>
                                                    </div>
                                                    <div id="reader-unserviceable"></div>
                                                    <p className="scanner-tip">วาง QR Code ให้อยู่ในกรอบเพื่อสแกน</p>
                                                </div>
                                            </div>
                                        )}

                                        {/* Live Autocomplete Suggestions */}
                                        <ul className="suggestions tool-suggestions">
                                            {filteredServiceableTools.length > 0 ? (
                                                filteredServiceableTools.map((t, idx) => {
                                                    const isOut = isToolCurrentlyOut(t.id);
                                                    return (
                                                        <li
                                                            key={t.id || `srv-${idx}`}
                                                            className={isOut ? 'is-borrowed' : ''}
                                                            onClick={() => {
                                                                if (isOut) {
                                                                    const borrower = getToolBorrower(t.id);
                                                                    showModal(
                                                                        'error',
                                                                        'อุปกรณ์กำลังถูกยืมอยู่',
                                                                        `"${t.name || t.id}" อยู่กับ ${borrower?.employee_name || '-'} (${borrower?.employee_id || '-'}) กรุณารับคืนก่อนแจ้งชำรุด`
                                                                    );
                                                                    return;
                                                                }
                                                                setSelectedTool(t);
                                                                setToolSearch('');
                                                            }}
                                                        >
                                                            <div className="suggestion-item-row">
                                                                <strong className="suggest-name">{t.name || 'อุปกรณ์ไม่ระบุชื่อ'}</strong>
                                                                <div className="suggest-meta">
                                                                    <span className="badge-id">ID: {t.id || '-'}</span>
                                                                    {t.location && (
                                                                        <span className="badge-loc">
                                                                            <MapPin size={12} /> {t.location}
                                                                        </span>
                                                                    )}
                                                                    {isOut && (
                                                                        <span className="badge-out-us">
                                                                            <AlertTriangle size={12} /> ถูกยืมอยู่
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </li>
                                                    );
                                                })
                                            ) : (
                                                <li className="no-suggest">ไม่พบอุปกรณ์ที่ตรงกับการค้นหา</li>
                                            )}
                                        </ul>
                                    </>
                                )}
                            </div>

                            <div className="form-group">
                                <label>Store ID (ผู้แจ้งเรื่อง)</label>
                                <div className="search-wrap">
                                    <User className="icon" size={18} />
                                    <input
                                        type="text"
                                        className="store-id-readonly"
                                        value={currentStoreId}
                                        readOnly
                                        aria-label="Store ID ผู้แจ้งเรื่อง"
                                    />
                                </div>
                            </div>

                            <div className="form-group">
                                <label>สาเหตุ / อาการชำรุด (Reason)</label>
                                <textarea
                                    className="remark-area"
                                    placeholder="ระบุรายละเอียดอาการเสีย เช่น ด้ามจับหัก, สวิตช์เปิดไม่ติด..."
                                    value={reason}
                                    onChange={e => setReason(e.target.value)}
                                    rows="3"
                                    required
                                ></textarea>
                            </div>

                            <div className="modal-footer">
                                <button type="button" className="btn-secondary" onClick={() => { stopScanning(); setIsFormOpen(false); }}>
                                    ยกเลิก
                                </button>
                                <button type="submit" className="btn-primary confirm-warning" disabled={!selectedTool || isSubmitting}>
                                    {isSubmitting ? 'กำลังบันทึก...' : 'บันทึกแจ้งเสีย'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* General Notification Modal (Placed at the end to ensure it is always on top) */}
            <Modal
                isOpen={modal.isOpen}
                onClose={closeModal}
                type={modal.type}
                title={modal.title}
                message={modal.message}
                onConfirm={modal.onConfirm}
                confirmText="ยืนยัน"
                cancelText="ยกเลิก"
            />
        </div>
    );
};

export default Unserviceable;
