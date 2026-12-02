import { useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import LoginGate from './components/LoginGate';
import Dashboard from './components/Dashboard';
import BorrowForm from './components/BorrowForm';
import ReturnForm from './components/ReturnForm';
import Summary from './components/Summary';
import QRManagement from './components/QRManagement';
import Unserviceable from './components/Unserviceable';
import './App.css';

function AppContent() {
    const { isAuthenticated } = useStore();
    const [activeTab, setActiveTab] = useState('dashboard');

    if (!isAuthenticated) {
        return <LoginGate />;
    }

    const renderContent = () => {
        switch (activeTab) {
            case 'dashboard': return <Dashboard />;
            case 'borrow': return <BorrowForm />;
            case 'return': return <ReturnForm />;
            case 'summary': return <Summary />;
            case 'qr-mgmt': return <QRManagement />;
            case 'unserviceable': return <Unserviceable />;
            default: return <Dashboard />;
        }
    };

    return (
        <Layout activeTab={activeTab} onTabChange={setActiveTab}>
            <ErrorBoundary key={activeTab}>
                {renderContent()}
            </ErrorBoundary>
        </Layout>
    );
}

function App() {
    return (
        <ErrorBoundary>
            <StoreProvider>
                <AppContent />
            </StoreProvider>
        </ErrorBoundary>
    );
}

export default App;
