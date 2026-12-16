import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/useAuth';
import { Button, Dialog } from '../design-system';

/** Warns before an idle sign-out and lets the user stay signed in. */
export default function SessionGuard() {
  const { idleSignOutAt, staySignedIn, logout } = useAuth() || {};
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!idleSignOutAt) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [idleSignOutAt]);

  if (!idleSignOutAt) return null;
  const seconds = Math.max(0, Math.ceil((idleSignOutAt - now) / 1000));

  return (
    <Dialog
      open
      dismissible={false}
      size="sm"
      title="Are you still there?"
      description={`For patient privacy you will be signed out in ${seconds} second${seconds === 1 ? '' : 's'} because there has been no activity.`}
      footer={(
        <>
          <Button variant="secondary" onClick={() => logout({ reason: 'manual' })}>Sign out now</Button>
          <Button variant="primary" onClick={staySignedIn} autoFocus>Stay signed in</Button>
        </>
      )}
    />
  );
}
