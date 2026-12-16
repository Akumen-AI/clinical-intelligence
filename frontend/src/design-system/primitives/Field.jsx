import PropTypes from 'prop-types';
import { Children, cloneElement, forwardRef, isValidElement, useId } from 'react';
import { AlertCircle } from 'lucide-react';
import { cx } from '../cx';

const control = (invalid) => cx(
  'w-full rounded-sm border bg-surface px-2.5 text-body text-fg placeholder:text-fg-tertiary',
  'transition-colors duration-fast ease-out focus:border-accent focus:outline-none focus-visible:outline-none',
  'focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-fg-tertiary',
  invalid ? 'border-critical' : 'border-border-strong hover:border-fg-tertiary',
);

/**
 * A labelled form control. Wires the label, hint and error to the child control by id,
 * so screen readers announce all three. Fields are required by default in our forms, so
 * only optional ones are marked.
 */
export function Field({ label, hint, error, required, optional, className, children }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const child = Children.only(children);
  const childProps = isValidElement(child) ? child.props : {};
  const isRequired = required ?? childProps.required;
  const describedBy = [childProps['aria-describedby'], hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <label htmlFor={childProps.id || id} className="text-label font-medium text-fg-secondary">
        {label}
        {optional && <span className="font-normal text-fg-tertiary"> (optional)</span>}
      </label>
      {isValidElement(child) && cloneElement(child, {
        id: childProps.id || id,
        required: isRequired,
        invalid: Boolean(error) || childProps.invalid,
        'aria-describedby': describedBy,
      })}
      {hint && <p id={hintId} className="text-caption text-fg-tertiary">{hint}</p>}
      {error && (
        <p id={errorId} className="flex items-center gap-1 text-caption text-critical">
          <AlertCircle size={12} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

Field.propTypes = {
  label: PropTypes.node.isRequired,
  hint: PropTypes.node,
  error: PropTypes.node,
  required: PropTypes.bool,
  optional: PropTypes.bool,
  className: PropTypes.string,
  children: PropTypes.element.isRequired,
};

export const Input = forwardRef(function Input({ invalid, className, ...props }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx(control(invalid), 'h-9', className)} {...props} />;
});
Input.propTypes = { invalid: PropTypes.bool, className: PropTypes.string };

export const Textarea = forwardRef(function Textarea({ invalid, className, rows = 4, ...props }, ref) {
  return <textarea ref={ref} rows={rows} aria-invalid={invalid || undefined} className={cx(control(invalid), 'py-2', className)} {...props} />;
});
Textarea.propTypes = { invalid: PropTypes.bool, className: PropTypes.string, rows: PropTypes.number };

export const Select = forwardRef(function Select({ invalid, className, children, ...props }, ref) {
  return (
    <select ref={ref} aria-invalid={invalid || undefined} className={cx(control(invalid), 'h-9 pr-8', className)} {...props}>
      {children}
    </select>
  );
});
Select.propTypes = { invalid: PropTypes.bool, className: PropTypes.string, children: PropTypes.node };

/** A checkbox with its label to the right; the whole row is the click target. */
export const Checkbox = forwardRef(function Checkbox({ label, description, className, ...props }, ref) {
  const id = useId();
  return (
    <div className={cx('flex items-start gap-2', className)}>
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded-sm border-border-strong accent-accent"
        aria-describedby={description ? `${id}-desc` : undefined}
        {...props}
      />
      <label htmlFor={id} className="flex cursor-pointer flex-col text-body text-fg">
        {label}
        {description && <span id={`${id}-desc`} className="text-caption text-fg-tertiary">{description}</span>}
      </label>
    </div>
  );
});
Checkbox.propTypes = { label: PropTypes.node.isRequired, description: PropTypes.node, className: PropTypes.string };
