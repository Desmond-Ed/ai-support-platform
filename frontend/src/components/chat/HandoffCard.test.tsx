import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HandoffCard } from './HandoffCard';

describe('HandoffCard', () => {
  it('hides estimated wait line when no wait data is provided', () => {
    render(<HandoffCard summary="Need help with my refund" estimatedWaitMinutes={null} />);
    expect(screen.getByText("I'm bringing in a person")).toBeInTheDocument();
    expect(screen.queryByText(/Estimated wait/i)).not.toBeInTheDocument();
  });

  it('shows estimated wait line when wait data is provided', () => {
    render(<HandoffCard summary="Need help with my refund" estimatedWaitMinutes={5} />);
    expect(screen.getByText(/Estimated wait: about 5 minutes/i)).toBeInTheDocument();
  });

  it('shows the specific AI-unavailable message when degraded', () => {
    render(<HandoffCard degraded summary="Order #1234" />);
    expect(
      screen.getByText("The assistant is unavailable, so I've alerted a person"),
    ).toBeInTheDocument();
  });

  it('supports editing and confirming the handoff summary', () => {
    const onUpdate = vi.fn();
    render(<HandoffCard summary="Initial issue" onUpdateSummary={onUpdate} />);
    fireEvent.click(screen.getByRole('button', { name: /edit summary/i }));
    const box = screen.getByLabelText(/edit handoff summary/i);
    fireEvent.change(box, { target: { value: 'Updated issue details' } });
    fireEvent.click(screen.getByRole('button', { name: /save summary/i }));
    expect(onUpdate).toHaveBeenCalledWith('Updated issue details');
    expect(screen.getByText('Updated issue details')).toBeInTheDocument();
  });
});
