import PropTypes from 'prop-types';
import * as RadixDialog from '@radix-ui/react-dialog';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import * as RadixTabs from '@radix-ui/react-tabs';
import { X } from 'lucide-react';
import { cx } from '../cx';

const Backdrop = () => (
  <RadixDialog.Overlay className="fixed inset-0 z-40 animate-fade-in bg-[rgb(16_24_32/0.32)]" />
);

const CloseButton = () => (
  <RadixDialog.Close
    aria-label="Close"
    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-secondary hover:bg-surface-sunken hover:text-fg"
  >
    <X size={16} aria-hidden="true" />
  </RadixDialog.Close>
);

/**
 * A modal dialog for a decision that must be made before going on. Focus is trapped,
 * Escape closes it (unless `dismissible` is false), and the title is its accessible name.
 */
export function Dialog({ open, onOpenChange, title, description, footer, dismissible = true, size = 'md', children }) {
  const block = (e) => { if (!dismissible) e.preventDefault(); };
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <Backdrop />
        <RadixDialog.Content
          onEscapeKeyDown={block}
          onPointerDownOutside={block}
          onInteractOutside={block}
          className={cx(
            'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col',
            'animate-pop-in rounded-lg border border-border bg-surface shadow-overlay focus:outline-none',
            size === 'sm' ? 'max-w-sm' : size === 'lg' ? 'max-w-2xl' : 'max-w-md',
          )}
        >
          <div className="flex items-start gap-3 px-5 pb-2 pt-4">
            <div className="flex flex-1 flex-col gap-1">
              <RadixDialog.Title className="text-title font-semibold text-fg">{title}</RadixDialog.Title>
              {description
                ? <RadixDialog.Description className="text-body text-fg-secondary">{description}</RadixDialog.Description>
                : <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>}
            </div>
            {dismissible && <CloseButton />}
          </div>
          {children && <div className="overflow-y-auto px-5 py-2">{children}</div>}
          {footer && <div className="flex justify-end gap-2 px-5 pb-4 pt-3">{footer}</div>}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

Dialog.propTypes = {
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
  title: PropTypes.node.isRequired,
  description: PropTypes.node,
  footer: PropTypes.node,
  dismissible: PropTypes.bool,
  size: PropTypes.oneOf(['sm', 'md', 'lg']),
  children: PropTypes.node,
};

/** A panel from the right edge for supporting detail (a source document, an audit event). */
export function Sheet({ open, onOpenChange, title, description, width = 420, children }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <Backdrop />
        <RadixDialog.Content
          style={{ width: `min(${width}px, 100vw)` }}
          className="fixed inset-y-0 right-0 z-50 flex animate-sheet-in flex-col border-l border-border bg-surface shadow-overlay focus:outline-none"
        >
          <div className="flex items-start gap-3 border-b border-border px-5 py-3">
            <div className="flex flex-1 flex-col gap-0.5">
              <RadixDialog.Title className="text-title font-semibold text-fg">{title}</RadixDialog.Title>
              {description
                ? <RadixDialog.Description className="text-label text-fg-secondary">{description}</RadixDialog.Description>
                : <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>}
            </div>
            <CloseButton />
          </div>
          {/* Focusable so a sheet holding only text (a policy, a source) can still be scrolled by keyboard. */}
          <div
            tabIndex={0}
            role="region"
            aria-label={typeof title === 'string' ? title : 'Sheet content'}
            className="flex-1 overflow-y-auto p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            {children}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

Sheet.propTypes = {
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
  title: PropTypes.node.isRequired,
  description: PropTypes.node,
  width: PropTypes.number,
  children: PropTypes.node,
};

/** A dropdown menu of actions. `items` are { label, icon, onSelect, tone, separatorBefore }. */
export function Menu({ trigger, items, align = 'end', label }) {
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={6}
          aria-label={label}
          className="z-50 min-w-48 animate-pop-in rounded-md border border-border bg-surface p-1 shadow-overlay"
        >
          {items.map((item) => (
            <div key={item.label}>
              {item.separatorBefore && <RadixMenu.Separator className="my-1 h-px bg-border" />}
              <RadixMenu.Item
                onSelect={item.onSelect}
                className={cx(
                  'flex h-8 cursor-pointer select-none items-center gap-2 rounded-sm px-2 text-body outline-none',
                  'data-[highlighted]:bg-surface-sunken',
                  item.tone === 'critical' ? 'text-critical' : 'text-fg',
                )}
              >
                {item.icon && <span className="text-fg-tertiary" aria-hidden="true">{item.icon}</span>}
                {item.label}
              </RadixMenu.Item>
            </div>
          ))}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  );
}

Menu.propTypes = {
  trigger: PropTypes.element.isRequired,
  items: PropTypes.arrayOf(PropTypes.shape({
    label: PropTypes.string.isRequired,
    icon: PropTypes.node,
    onSelect: PropTypes.func,
    tone: PropTypes.oneOf(['critical']),
    separatorBefore: PropTypes.bool,
  })).isRequired,
  align: PropTypes.oneOf(['start', 'center', 'end']),
  label: PropTypes.string,
};

/** Tabs: `tabs` are { value, label, content }. Arrow keys move between tabs. */
export function Tabs({ tabs, value, defaultValue, onValueChange, label, className }) {
  return (
    <RadixTabs.Root
      value={value}
      defaultValue={defaultValue ?? tabs[0]?.value}
      onValueChange={onValueChange}
      className={cx('flex flex-col', className)}
    >
      <RadixTabs.List aria-label={label} className="flex gap-1 border-b border-border">
        {tabs.map((tab) => (
          <RadixTabs.Trigger
            key={tab.value}
            value={tab.value}
            className={cx(
              '-mb-px h-10 border-b-2 border-transparent px-3 text-body text-fg-secondary transition-colors duration-fast',
              'hover:text-fg data-[state=active]:border-accent data-[state=active]:font-semibold data-[state=active]:text-fg',
            )}
          >
            {tab.label}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      {tabs.map((tab) => (
        <RadixTabs.Content key={tab.value} value={tab.value} className="pt-4 focus-visible:outline-none">
          {tab.content}
        </RadixTabs.Content>
      ))}
    </RadixTabs.Root>
  );
}

Tabs.propTypes = {
  tabs: PropTypes.arrayOf(PropTypes.shape({
    value: PropTypes.string.isRequired,
    label: PropTypes.node.isRequired,
    content: PropTypes.node,
  })).isRequired,
  value: PropTypes.string,
  defaultValue: PropTypes.string,
  onValueChange: PropTypes.func,
  label: PropTypes.string,
  className: PropTypes.string,
};
