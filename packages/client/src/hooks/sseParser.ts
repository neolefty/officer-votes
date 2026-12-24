export interface SSEEvent {
  event: string;
  data: unknown;
}

export interface SSEParseResult {
  /** Complete events found in this chunk, in arrival order. */
  events: SSEEvent[];
  /**
   * True if the chunk showed the connection is alive: a comment line (the
   * server's heartbeat) or the end of an event.
   */
  sawActivity: boolean;
}

export interface SSEParser {
  push(chunkText: string): SSEParseResult;
}

/**
 * Incremental parser for the server's event stream (`event: <name>`,
 * `data: <json>`, blank line). One parser per connection: the unfinished line
 * and the event being assembled both carry over between chunks, so an event
 * is delivered however the network splits it.
 */
export function createSSEParser(): SSEParser {
  let buffer = '';
  let currentEvent = 'message';
  let currentData = '';

  return {
    push(chunkText) {
      const events: SSEEvent[] = [];
      let sawActivity = false;

      buffer += chunkText;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        // SSE comments (starting with :) are used for heartbeats
        if (line.startsWith(':')) {
          sawActivity = true;
        } else if (line.startsWith('event: ')) {
          currentEvent = line.slice(7);
        } else if (line.startsWith('data: ')) {
          currentData = line.slice(6);
        } else if (line === '' && currentData) {
          // Real events also count as heartbeat
          sawActivity = true;
          try {
            events.push({ event: currentEvent, data: JSON.parse(currentData) });
          } catch (e) {
            console.error('SSE parse error:', e);
          }
          currentEvent = 'message';
          currentData = '';
        }
      }

      return { events, sawActivity };
    },
  };
}
