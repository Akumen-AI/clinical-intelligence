import PropTypes from 'prop-types';
import { forwardRef } from 'react';
import { cx } from '../cx';
import Tooltip from './Tooltip';

/** An icon-only button. `label` is required: it is the accessible name and the tooltip. */
const IconButton = forwardRef(function IconButton(
  { as: Component = 'button', label, icon, size = 'md', variant = 'ghost', className, tooltip = true, ...props },
  ref,
) {
  const button = (
    <Component
      ref={ref}
      type={Component === 'button' ? 'button' : undefined}
      aria-label={label}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-fast ease-out',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-7 w-7' : 'h-8 w-8',
        variant === 'outline'
          ? 'border border-border bg-surface text-fg-secondary hover:bg-surface-sunken hover:text-fg'
          : 'text-fg-secondary hover:bg-surface-sunken hover:text-fg',
        className,
      )}
      {...props}
    >
      {icon}
    </Component>
  );
  return tooltip ? <Tooltip content={label}>{button}</Tooltip> : button;
});

IconButton.propTypes = {
  as: PropTypes.elementType,
  label: PropTypes.string.isRequired,
  icon: PropTypes.node.isRequired,
  size: PropTypes.oneOf(['sm', 'md']),
  variant: PropTypes.oneOf(['ghost', 'outline']),
  className: PropTypes.string,
  tooltip: PropTypes.bool,
};

export default IconButton;
