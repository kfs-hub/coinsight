/**
 * VaultWealth Assistant — Server-Sent Events (SSE) parser and writer helpers.
 */

/**
 * Creates a streaming SSE parser that invokes `onEvent(parsedJson)` for each
 * valid JSON `data:` payload, handling partial chunks, multi-line data fields,
 * and CRLF/LF line endings.
 * @param {(data: any) => void} onEvent
 */
function createSseParser(onEvent) {
  let buffer = '';

  return function push(chunkString) {
    if (!chunkString) return;
    buffer += String(chunkString);

    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      if (!block.trim()) continue;
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (!dataLines.length) continue;
      const raw = dataLines.join('\n').trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        onEvent(JSON.parse(raw));
      } catch {
        // Ignore unparsable/incomplete SSE frames
      }
    }
  };
}

/**
 * Writes a single named SSE event frame to a Node HTTP response.
 */
function sseWrite(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

module.exports = { createSseParser, sseWrite };
