import PropTypes from 'prop-types';
import { useState } from 'react';
import { Sheet } from '../design-system';
import PolicyChat from '../features/policies/PolicyChat';
import PolicySourceSheet from '../features/policies/PolicySourceSheet';

/** Ask a policy question from anywhere (⌘/ or Ctrl /) without leaving the current page. */
export default function AskPolicySheet({ open, onOpenChange }) {
  const [source, setSource] = useState(null);
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Ask about policy" description="Answers from the hospital policy library only." width={480}>
        <div className="flex min-h-full flex-col">
          <PolicyChat onOpenSource={setSource} compact />
        </div>
      </Sheet>
      <PolicySourceSheet open={Boolean(source)} onOpenChange={(o) => { if (!o) setSource(null); }} {...(source || {})} />
    </>
  );
}

AskPolicySheet.propTypes = { open: PropTypes.bool.isRequired, onOpenChange: PropTypes.func.isRequired };
