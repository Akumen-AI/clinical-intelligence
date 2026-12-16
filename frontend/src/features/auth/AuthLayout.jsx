import PropTypes from 'prop-types';

/** Focused, single-task frame for signing in and changing a password. */
export default function AuthLayout({ title, description, children }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12 text-fg">
      <div className="w-full max-w-sm">
        <p className="mb-8 text-body-lg font-semibold tracking-tight">Clinical Intelligence</p>
        <div className="rounded-lg border border-border bg-surface p-6">
          <h1 className="text-title-lg font-semibold">{title}</h1>
          {description && <p className="mt-1 text-body text-fg-secondary">{description}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-6 text-caption text-fg-tertiary">
          For authorised hospital staff. Activity is recorded for patient safety and privacy.
        </p>
      </div>
    </div>
  );
}

AuthLayout.propTypes = { title: PropTypes.node.isRequired, description: PropTypes.node, children: PropTypes.node };
