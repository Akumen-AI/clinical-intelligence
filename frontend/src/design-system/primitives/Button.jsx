import PropTypes from 'prop-types';
import { forwardRef } from 'react';
import { cx } from '../cx';
import Spinner from './Spinner';

const VARIANTS = {
  // The accent is reserved for the one primary action on a screen.
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover border border-transparent',
  secondary: 'bg-surface text-fg border border-border-strong hover:bg-surface-sunken',
  ghost: 'bg-transparent text-fg-secondary border border-transparent hover:bg-surface-sunken hover:text-fg',
  // Destructive actions stay calm until hovered; their danger is in the words and the confirm step.
  danger: 'bg-surface text-critical border border-border-strong hover:bg-critical-subtle hover:border-critical',
};

const SIZES = {
  sm: 'h-7 px-2.5 gap-1.5 text-label',
  md: 'h-9 px-3.5 gap-2 text-body',
};

const Button = forwardRef(function Button(
  { as: Component = 'button', variant = 'secondary', size = 'md', loading = false, icon, trailing, className, children, disabled, type, ...props },
  ref,
) {
  const isButton = Component === 'button';
  return (
    <Component
      ref={ref}
      type={isButton ? type || 'button' : undefined}
      disabled={isButton ? disabled || loading : undefined}
      aria-disabled={!isButton && disabled ? true : undefined}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-md font-medium no-underline',
        'transition-colors duration-fast ease-out disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? <Spinner size={size === 'sm' ? 14 : 16} /> : icon}
      {children}
      {trailing}
    </Component>
  );
});

Button.propTypes = {
  as: PropTypes.elementType,
  variant: PropTypes.oneOf(Object.keys(VARIANTS)),
  size: PropTypes.oneOf(Object.keys(SIZES)),
  loading: PropTypes.bool,
  icon: PropTypes.node,
  trailing: PropTypes.node,
  className: PropTypes.string,
  children: PropTypes.node,
  disabled: PropTypes.bool,
  type: PropTypes.string,
};

export default Button;
