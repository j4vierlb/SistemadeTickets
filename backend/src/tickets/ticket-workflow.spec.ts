import { describe, expect, it } from 'vitest';
import { canTransition } from './ticket-workflow.js';
import { TicketStatus } from './ticket.enums.js';

const ALLOWED: Array<[TicketStatus, TicketStatus]> = [
  [TicketStatus.OPEN, TicketStatus.IN_PROGRESS],
  [TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED],
  [TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.RESOLVED, TicketStatus.IN_PROGRESS],
];

describe('ticket workflow', () => {
  const all = Object.values(TicketStatus);

  it('allows exactly the documented transitions and nothing else', () => {
    for (const from of all) {
      for (const to of all) {
        const expected = ALLOWED.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(expected);
      }
    }
  });

  it('never leaves CLOSED', () => {
    for (const to of all)
      expect(canTransition(TicketStatus.CLOSED, to)).toBe(false);
  });
});
