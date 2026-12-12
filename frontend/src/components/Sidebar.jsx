import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/useAuth';
import { RBAC_MATRIX } from '../utils/rbac';
import { 
  Activity, 
  ClipboardCheck, 
   
  Users,
  MessageSquare,
  
  LogOut,
  BarChart2,
  UserCog,
  KeyRound
} from 'lucide-react';

const hasAccess = (role, routeKey) => {
  return RBAC_MATRIX[routeKey]?.includes(role.toLowerCase());
};

export default function Sidebar() {
  const { user, logout } = useAuth();
  const location = useLocation();

  if (!user) return null;

  return (
    <aside className="app-sidebar">
      <div className="sidebar-brand">
        <div className="brand-logo">
          <Activity size={24} color="#ffffff" />
        </div>
        <div className="brand-text">
          <span>Clinical</span>
          <span style={{ color: 'var(--primary-cyan)', fontWeight: 700 }}>Intelligence</span>
        </div>
      </div>

      <nav className="sidebar-nav">
        {hasAccess(user.role, 'intake') && (
          <NavLink to="/intake" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <Activity size={18} />
            <span>Document Intake</span>
          </NavLink>
        )}
        
        {hasAccess(user.role, 'review') && (
          <NavLink to="/review" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <ClipboardCheck size={18} />
            <span>Review Queue</span>
          </NavLink>
        )}
        
        {hasAccess(user.role, 'patients') && (
          <NavLink to="/patients" className={({ isActive }) => `sidebar-link ${isActive || location.pathname.startsWith('/patients/') ? 'active' : ''}`}>
            <Users size={18} />
            <span>Patients</span>
          </NavLink>
        )}

        {hasAccess(user.role, 'dashboards') && (
          <NavLink to="/operations-dashboard" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <BarChart2 size={18} />
            <span>Operations Dashboard</span>
          </NavLink>
        )}

        {hasAccess(user.role, 'reports') && (
          <NavLink to="/reports" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <BarChart2 size={18} />
            <span>Report Builder</span>
          </NavLink>
        )}

        {hasAccess(user.role, 'admin') && (
          <NavLink to="/admin/users" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <UserCog size={18} />
            <span>Users &amp; Access</span>
          </NavLink>
        )}

        <div className="sidebar-divider"></div>
        <div className="sidebar-section-title">Tools</div>

        {hasAccess(user.role, 'patientQA') && (
          <NavLink to="/patients/ask" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <MessageSquare size={18} />
            <span>Patient Q&A</span>
          </NavLink>
        )}

        {hasAccess(user.role, 'policyChat') && (
          <NavLink to="/policy-assistant" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
            <MessageSquare size={18} />
            <span>Policy Assistant</span>
          </NavLink>
        )}
      </nav>

      <div className="sidebar-footer">
        <div className="user-profile">
          <div className="user-info">
            <span className="user-email">{user.email}</span>
            <span className="user-role">{user.role}</span>
          </div>
          <NavLink to="/change-password" className="logout-btn" title="Change password">
            <KeyRound size={16} />
          </NavLink>
          <button onClick={logout} className="logout-btn" title="Logout">
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
