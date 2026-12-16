import PropTypes from 'prop-types';
import { cx } from '../cx';

/**
 * A bordered surface. With `title`, it is a labelled section (h2 by default).
 * `flush` removes the body padding (for a table or list that runs edge to edge).
 */
export function Card({ title, headingLevel = 2, actions, flush = false, className, children, ...props }) {
  const Heading = `h${headingLevel}`;
  return (
    <section className={cx('rounded-lg border border-border bg-surface', className)} {...props}>
      {(title || actions) && (
        <header className="flex min-h-12 items-center gap-3 border-b border-border px-4 py-2">
          {title && <Heading className="text-body-lg font-semibold text-fg">{title}</Heading>}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? undefined : 'p-4'}>{children}</div>
    </section>
  );
}

Card.propTypes = {
  title: PropTypes.node,
  headingLevel: PropTypes.oneOf([2, 3, 4]),
  actions: PropTypes.node,
  flush: PropTypes.bool,
  className: PropTypes.string,
  children: PropTypes.node,
};

/** Keyboard key hint, e.g. <Kbd>Enter</Kbd>. `inverse` for use on a primary (accent) button. */
export function Kbd({ children, inverse = false, className }) {
  return (
    <kbd
      className={cx(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-b-2 px-1 font-mono text-caption',
        inverse ? 'border-accent-fg/40 bg-transparent text-accent-fg' : 'border-border-strong bg-surface text-fg-secondary',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

Kbd.propTypes = { children: PropTypes.node, inverse: PropTypes.bool, className: PropTypes.string };

/** Placeholder block shown while content loads, sized like the content it stands in for. */
export function Skeleton({ className }) {
  return <div aria-hidden="true" className={cx('rounded-sm bg-surface-sunken', className)} />;
}

Skeleton.propTypes = { className: PropTypes.string };

/** What to show when a list or page has nothing in it, and what to do next. */
export function EmptyState({ icon, title, children, action, spacious = false, className }) {
  return (
    <div className={cx('flex flex-col items-center gap-2 px-6 text-center', spacious ? 'py-24' : 'py-12', className)}>
      {icon && <div className="mb-2 text-fg-tertiary" aria-hidden="true">{icon}</div>}
      <p className="text-body-lg font-semibold text-fg">{title}</p>
      {children && <div className="max-w-prose text-body text-fg-secondary">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

EmptyState.propTypes = {
  icon: PropTypes.node,
  title: PropTypes.node.isRequired,
  children: PropTypes.node,
  action: PropTypes.node,
  spacious: PropTypes.bool,
  className: PropTypes.string,
};
