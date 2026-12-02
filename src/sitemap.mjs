const SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';
export const SITEMAP_LIMITS = Object.freeze({ documents: 200, locations: 50000, bytes: 10000000 });
const failure = (reason, message = reason) => Object.assign(new Error(message), { reason });

export function robotsSitemaps(text) {
  return [...new Set(String(text ?? '').split(/\r?\n/u).flatMap((line) => {
    const match = /^\s*sitemap\s*:\s*(\S.*?)\s*$/iu.exec(line.split('#', 1)[0]);
    return match ? [match[1].trim()] : [];
  }))];
}

function entities(text) {
  return text.replace(/&([^;]*);|&/gu, (match, entity) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (Object.hasOwn(named, entity ?? '')) return named[entity];
    if (/^#(?:x[\da-f]+|\d+)$/iu.test(entity ?? '')) {
      const code = entity[1].toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      if ([9, 10, 13].includes(code) || (code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) && ![0xfffe, 0xffff].includes(code))) return String.fromCodePoint(code);
    }
    throw failure('invalid-sitemap-xml', `Unsupported or malformed XML entity: ${match.slice(0, 60)}`);
  });
}

function tagAttributes(value) {
  const attrs = {};
  let rest = value;
  while (rest.trim()) {
    const match = /^\s+([A-Za-z_][A-Za-z\d_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/u.exec(rest);
    if (!match || Object.hasOwn(attrs, match[1]) || /</u.test(match[2] ?? match[3])) throw failure('invalid-sitemap-xml', 'Malformed XML attributes.');
    attrs[match[1]] = entities(match[2] ?? match[3]);
    rest = rest.slice(match[0].length);
  }
  return attrs;
}

/**
 * A bounded XML reader for sitemap urlset/index structure, never a DTD resolver.
 * includeLocation can omit already-known URLs before the new-location budget.
 * Counts still cover the entire document, which is always validated to its end.
 */
export function parseSitemap(xml, { maxLocations = SITEMAP_LIMITS.locations, includeLocation } = {}) {
  if (includeLocation !== undefined && typeof includeLocation !== 'function') throw new TypeError('includeLocation must be a function.');
  const input = String(xml ?? '').replace(/^\uFEFF/u, '');
  const stack = [];
  const locations = [];
  let position = 0, kind = null, namespace = null, rootClosed = false, locationsFound = 0, eligibleLocationsFound = 0, skippedKnownCount = 0, invalidEntries = 0;
  function text(value, cdata = false) {
    const decoded = cdata ? value : entities(value);
    if (!stack.length && decoded.trim()) throw failure('not-sitemap', 'Text appeared outside the XML root.');
    if (stack.length === 3 && stack[2].isLocation) stack[2].text += decoded;
  }
  function close(node) {
    if (node.isLocation) stack.at(-1).locations.push(node.text.trim());
    if (node.isEntry) {
      if (node.locations.length !== 1 || !node.locations[0]) invalidEntries++;
      else {
        locationsFound++;
        const value = node.locations[0];
        if (includeLocation && !includeLocation(value, kind)) skippedKnownCount++;
        else {
          eligibleLocationsFound++;
          if (locations.length < maxLocations) locations.push(value);
        }
      }
    }
    if (!stack.length) rootClosed = true;
  }
  while (position < input.length) {
    if (input[position] !== '<') {
      const end = input.indexOf('<', position);
      text(input.slice(position, end < 0 ? input.length : end));
      position = end < 0 ? input.length : end;
      continue;
    }
    if (input.startsWith('<!--', position)) {
      const end = input.indexOf('-->', position + 4);
      if (end < 0 || input.slice(position + 4, end).includes('--')) throw failure('invalid-sitemap-xml', 'Unclosed or malformed XML comment.');
      position = end + 3; continue;
    }
    if (input.startsWith('<![CDATA[', position)) {
      const end = input.indexOf(']]>', position + 9);
      if (end < 0) throw failure('invalid-sitemap-xml', 'Unclosed XML CDATA.');
      text(input.slice(position + 9, end), true); position = end + 3; continue;
    }
    if (input.startsWith('<?', position)) {
      const end = input.indexOf('?>', position + 2);
      if (end < 0) throw failure('invalid-sitemap-xml', 'Unclosed XML processing instruction.');
      position = end + 2; continue;
    }
    if (input.startsWith('<!', position)) throw failure(!kind && /^<!doctype\s+html\b/iu.test(input.slice(position)) ? 'not-sitemap' : 'invalid-sitemap-xml', 'DTD and entity declarations are not supported.');
    if (input.startsWith('</', position)) {
      const match = /^<\/([A-Za-z_][A-Za-z\d_.:-]*)\s*>/u.exec(input.slice(position));
      if (!match || stack.at(-1)?.name !== match[1]) throw failure('invalid-sitemap-xml', 'Mismatched XML closing tag.');
      position += match[0].length; close(stack.pop()); continue;
    }
    if (rootClosed) throw failure('invalid-sitemap-xml', 'Multiple XML roots are not supported.');
    let end = position + 1, quote = null;
    for (; end < input.length; end++) {
      const char = input[end];
      if (quote) { if (char === quote) quote = null; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === '>') break;
    }
    if (end === input.length) throw failure('invalid-sitemap-xml', 'Unclosed XML tag.');
    let inside = input.slice(position + 1, end);
    const selfClosing = /\/\s*$/u.test(inside);
    if (selfClosing) inside = inside.replace(/\/\s*$/u, '');
    const match = /^([A-Za-z_][A-Za-z\d_.:-]*)([\s\S]*)$/u.exec(inside);
    if (!match || match[1].split(':').length > 2 || stack.at(-1)?.isLocation) throw failure('invalid-sitemap-xml', 'Malformed XML element or nested URL text.');
    const attrs = tagAttributes(match[2]);
    // Inherit bindings without copying every root declaration for every URL.
    // The XML depth limit also bounds the namespace lookup chain.
    const namespaces = Object.create(stack.at(-1)?.namespaces ?? null);
    namespaces.xml = 'http://www.w3.org/XML/1998/namespace';
    for (const [name, value] of Object.entries(attrs)) {
      if (name === 'xmlns') namespaces[''] = value;
      else if (name.startsWith('xmlns:')) namespaces[name.slice(6)] = value;
    }
    const [prefix, local] = match[1].includes(':') ? match[1].split(':') : ['', match[1]];
    if (prefix && !(prefix in namespaces)) throw failure('invalid-sitemap-xml', 'Undeclared XML namespace prefix.');
    const elementNamespace = namespaces[prefix] ?? '';
    if (!stack.length) {
      if (!['urlset', 'sitemapindex'].includes(local) || !['', SITEMAP_NAMESPACE].includes(elementNamespace)) throw failure('not-sitemap', 'The XML root is not a sitemap urlset or sitemapindex.');
      kind = local; namespace = elementNamespace;
    }
    const node = { name: match[1], local, namespaces, text: '', locations: [],
      isEntry: stack.length === 1 && elementNamespace === namespace && local === (kind === 'urlset' ? 'url' : 'sitemap'),
      isLocation: stack.length === 2 && stack[1].isEntry && local === 'loc' && elementNamespace === namespace,
    };
    if (stack.length > 64) throw failure('invalid-sitemap-xml', 'XML nesting is too deep.');
    stack.push(node); position = end + 1;
    if (selfClosing) close(stack.pop());
  }
  if (!kind || stack.length || !rootClosed) throw failure('invalid-sitemap-xml', 'The sitemap XML was not completely closed.');
  return { kind, locations, locationsFound, eligibleLocationsFound, skippedKnownCount, invalidEntries, limitReached: eligibleLocationsFound > locations.length };
}

/** Decode both XML files and raw .xml.gz files, with an uncompressed byte cap. */
export async function decodeSitemapBytes(input, { maxBytes = SITEMAP_LIMITS.bytes, signal } = {}) {
  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let truncated = bytes.length > maxBytes;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    let reader;
    try {
      reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
      const chunks = [];
      let length = 0;
      const abort = () => { reader.cancel().catch(() => {}); };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        while (true) {
          if (signal?.aborted) throw failure('cancelled');
          const { value, done } = await reader.read();
          if (signal?.aborted) throw failure('cancelled');
          if (done) break;
          const available = maxBytes - length;
          if (value.length > available) {
            if (available) chunks.push(value.subarray(0, available));
            length = maxBytes; truncated = true; await reader.cancel(); break;
          }
          chunks.push(value); length += value.length;
        }
      } finally { signal?.removeEventListener('abort', abort); reader.releaseLock(); }
      bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    } catch (error) { throw failure(error.reason ?? 'invalid-sitemap-gzip'); }
  }
  if (truncated) return { body: '', truncated: true };
  try { return { body: new TextDecoder('utf-8', { fatal: true }).decode(bytes), truncated: false }; }
  catch { throw failure('invalid-sitemap-encoding'); }
}
