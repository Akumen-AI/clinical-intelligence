import PropTypes from 'prop-types';
import * as RadixTooltip from '@radix-ui/react-tooltip';

/** Supplementary text on hover and focus. Never the only place information lives. */
export default function Tooltip({ content, side = 'bottom', children }) {
  if (!content) return children;
  return (
    <RadixTooltip.Root delayDuration={300}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className="z-50 max-w-xs animate-fade-in rounded-sm bg-fg px-2 py-1 text-caption text-canvas shadow-overlay"
        >
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

Tooltip.propTypes = {
  content: PropTypes.node,
  side: PropTypes.oneOf(['top', 'right', 'bottom', 'left']),
  children: PropTypes.element.isRequired,
};

export const TooltipProvider = RadixTooltip.Provider;
