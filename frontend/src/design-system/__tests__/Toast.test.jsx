import PropTypes from 'prop-types';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ToastProvider, useToast } from '..';

const Trigger = ({ onUndo }) => {
  const { toast } = useToast();
  return <button type="button" onClick={() => toast({ title: 'Metformin confirmed', action: { label: 'Undo', onAction: onUndo } })}>Go</button>;
};

Trigger.propTypes = { onUndo: PropTypes.func.isRequired };

describe('Toast', () => {
  it('announces politely, runs Undo once and closes', () => {
    const onUndo = vi.fn();
    render(<ToastProvider><Trigger onUndo={onUndo} /></ToastProvider>);
    fireEvent.click(screen.getByText('Go'));
    const message = screen.getByText('Metformin confirmed');
    expect(message.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Metformin confirmed')).not.toBeInTheDocument();
  });

  it('keeps an undoable toast for 10 seconds', () => {
    vi.useFakeTimers();
    render(<ToastProvider><Trigger onUndo={() => {}} /></ToastProvider>);
    fireEvent.click(screen.getByText('Go'));
    act(() => { vi.advanceTimersByTime(9000); });
    expect(screen.getByText('Metformin confirmed')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByText('Metformin confirmed')).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
