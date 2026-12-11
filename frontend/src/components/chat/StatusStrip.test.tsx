import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusStrip } from './StatusStrip';

describe('StatusStrip', () => {
  it('marks AI assistant active for AI_HANDLING', () => {
    render(<StatusStrip status="AI_HANDLING" />);
    expect(screen.getByText('AI assistant')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('Waiting for an agent')).not.toHaveAttribute('aria-current');
  });

  it('shows waiting pill for ESCALATED', () => {
    render(<StatusStrip status="ESCALATED" />);
    expect(screen.getByText(/Waiting for an agent/)).toHaveAttribute('aria-current', 'step');
  });

  it('shows agent name when WITH_AGENT', () => {
    render(<StatusStrip status="WITH_AGENT" agentName="Alex Rivera" />);
    expect(screen.getByText(/With Alex Rivera/)).toHaveAttribute('aria-current', 'step');
  });

  it('marks Resolved active for RESOLVED and CLOSED', () => {
    const { rerender } = render(<StatusStrip status="RESOLVED" />);
    expect(screen.getByText('Resolved')).toHaveAttribute('aria-current', 'step');
    rerender(<StatusStrip status="CLOSED" />);
    expect(screen.getByText('Resolved')).toHaveAttribute('aria-current', 'step');
  });
});
