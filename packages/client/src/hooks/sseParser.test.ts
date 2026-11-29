import { describe, it, expect, vi, afterEach } from 'vitest';
import { createSSEParser } from './sseParser';

// The wire format the server writes in `sseManager.broadcast`.
const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createSSEParser', () => {
  it('delivers a complete event with its name and parsed data', () => {
    const parser = createSSEParser();
    const { events, sawActivity } = parser.push(frame('round_started', { roundId: 'r1' }));
    expect(events).toEqual([{ event: 'round_started', data: { roundId: 'r1' } }]);
    expect(sawActivity).toBe(true);
  });

  it('delivers several events from one chunk in order', () => {
    const parser = createSSEParser();
    const { events } = parser.push(frame('vote_status', { n: 1 }) + frame('all_voted', { n: 2 }));
    expect(events).toEqual([
      { event: 'vote_status', data: { n: 1 } },
      { event: 'all_voted', data: { n: 2 } },
    ]);
  });

  it("names an event 'message' when the stream gives it no name", () => {
    const parser = createSSEParser();
    expect(parser.push('data: {"n":1}\n\n').events).toEqual([{ event: 'message', data: { n: 1 } }]);
  });

  it('does not carry an event name over to the next event', () => {
    const parser = createSSEParser();
    const { events } = parser.push(frame('round_started', { n: 1 }) + 'data: {"n":2}\n\n');
    expect(events.map((e) => e.event)).toEqual(['round_started', 'message']);
  });

  describe('events split across chunks', () => {
    it('delivers an event whose blank-line terminator arrives in a later chunk', () => {
      const parser = createSSEParser();
      const first = parser.push('event: voting_closed\ndata: {"roundId":"r1"}\n');
      expect(first.events).toEqual([]);
      expect(first.sawActivity).toBe(false);

      const second = parser.push('\n');
      expect(second.events).toEqual([{ event: 'voting_closed', data: { roundId: 'r1' } }]);
      expect(second.sawActivity).toBe(true);
    });

    it('keeps the event name when the data line arrives in a later chunk', () => {
      const parser = createSSEParser();
      expect(parser.push('event: round_ended\n').events).toEqual([]);
      expect(parser.push('data: {"roundId":"r1"}\n\n').events).toEqual([
        { event: 'round_ended', data: { roundId: 'r1' } },
      ]);
    });

    it('delivers an event whose data line is split mid-way', () => {
      const parser = createSSEParser();
      expect(parser.push('event: vote_status\ndata: {"voted').events).toEqual([]);
      expect(parser.push('Count":3}\n\n').events).toEqual([
        { event: 'vote_status', data: { votedCount: 3 } },
      ]);
    });

    it('delivers an event that arrives one character at a time', () => {
      const parser = createSSEParser();
      const events = [...frame('participant_joined', { name: 'Alice' })].flatMap(
        (char) => parser.push(char).events
      );
      expect(events).toEqual([{ event: 'participant_joined', data: { name: 'Alice' } }]);
    });

    it('delivers a finished event and holds the unfinished one that follows it', () => {
      const parser = createSSEParser();
      const first = parser.push(frame('vote_status', { n: 1 }) + 'event: all_voted\ndata: {"n":2}\n');
      expect(first.events).toEqual([{ event: 'vote_status', data: { n: 1 } }]);
      expect(parser.push('\n').events).toEqual([{ event: 'all_voted', data: { n: 2 } }]);
    });
  });

  describe('heartbeats and comments', () => {
    it('reports a heartbeat comment as activity without delivering an event', () => {
      const parser = createSSEParser();
      expect(parser.push(':heartbeat\n\n')).toEqual({ events: [], sawActivity: true });
    });

    it('ignores the blank line the server sends when the stream opens', () => {
      const parser = createSSEParser();
      expect(parser.push('\n')).toEqual({ events: [], sawActivity: false });
    });

    it('delivers an event that follows a heartbeat', () => {
      const parser = createSSEParser();
      const { events } = parser.push(':heartbeat\n\n' + frame('round_started', { n: 1 }));
      expect(events).toEqual([{ event: 'round_started', data: { n: 1 } }]);
    });

    it('does not let a heartbeat disturb an event it interrupts', () => {
      const parser = createSSEParser();
      parser.push('event: round_started\n');
      parser.push(':heartbeat\n');
      expect(parser.push('data: {"n":1}\n\n').events).toEqual([
        { event: 'round_started', data: { n: 1 } },
      ]);
    });
  });

  describe('malformed data', () => {
    it('drops an event whose data is not JSON, without throwing', () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const parser = createSSEParser();
      expect(parser.push('event: round_started\ndata: {not json\n\n').events).toEqual([]);
      expect(logged).toHaveBeenCalledOnce();
    });

    it('still delivers later events, in the same chunk or a later one', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const parser = createSSEParser();
      const first = parser.push('event: bad\ndata: {not json\n\n' + frame('vote_status', { n: 1 }));
      expect(first.events).toEqual([{ event: 'vote_status', data: { n: 1 } }]);
      expect(parser.push(frame('all_voted', { n: 2 })).events).toEqual([
        { event: 'all_voted', data: { n: 2 } },
      ]);
    });

    it('does not carry the malformed event name over to the next event', () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const parser = createSSEParser();
      const { events } = parser.push('event: bad\ndata: oops\n\ndata: {"n":1}\n\n');
      expect(events).toEqual([{ event: 'message', data: { n: 1 } }]);
    });
  });

  it('keeps separate connections from sharing partial events', () => {
    const dropped = createSSEParser();
    dropped.push('event: round_started\ndata: {"n":1}\n');
    const fresh = createSSEParser();
    expect(fresh.push('\n').events).toEqual([]);
  });
});
