import { useAuth } from '../../contexts/useAuth';
import { EmptyState } from '../../design-system';
import { AdminHome, ComplianceHome, DepartmentHeadHome, DoctorHome, ItHome, NurseHome } from './RoleHomes';

const HOMES = {
  nurse: NurseHome,
  doctor: DoctorHome,
  hospital_admin: AdminHome,
  department_head: DepartmentHeadHome,
  compliance: ComplianceHome,
  it: ItHome,
};

/** "My work": what needs this role now. Every number links to the list behind it. */
export default function HomePage() {
  const { user } = useAuth();
  const RoleHome = HOMES[String(user?.role || '').toLowerCase()];
  return (
    <div className="mx-auto flex w-full max-w-content flex-col gap-6 px-6 py-8 lg:px-8">
      {RoleHome ? <RoleHome user={user} /> : (
        <EmptyState title="Your account has no role yet">Ask a hospital administrator to set up your access.</EmptyState>
      )}
    </div>
  );
}
