import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import BottomNav from './components/BottomNav';
import Dashboard from './pages/Dashboard';
import Tenants from './pages/Tenants';
import TenantForm from './pages/TenantForm';
import MoveOutCheck from './pages/MoveOutCheck';
import RentCollection from './pages/RentCollection';
import ElectricityEntry from './pages/ElectricityEntry';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import './index.css';

export default function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <div className="content-area">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/tenants" element={<Tenants />} />
            <Route path="/tenants/new" element={<TenantForm />} />
            <Route path="/tenants/:id/move-out" element={<MoveOutCheck />} />
            <Route path="/rent" element={<RentCollection />} />
            <Route path="/electricity" element={<ElectricityEntry />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
        <BottomNav />
      </div>
    </BrowserRouter>
  );
}
