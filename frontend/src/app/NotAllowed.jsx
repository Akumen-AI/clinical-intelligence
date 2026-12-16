import { Link } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { Button, EmptyState } from '../design-system';

/** Shown in place of a page the signed-in role may not open. */
export default function NotAllowed() {
  return (
    <EmptyState
      spacious
      icon={<ShieldOff size={32} />}
      title="This page is not available for your role"
      action={<Button as={Link} to="/home" variant="primary">Go to Home</Button>}
    >
      If you need it for your work, ask a hospital administrator to change your access.
    </EmptyState>
  );
}
