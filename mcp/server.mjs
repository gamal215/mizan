#!/usr/bin/env node
/**
 * ميزان — MCP server (Model Context Protocol, stdio transport)
 *
 * Exposes the mizan checker to any MCP client — Claude Desktop, Cursor, VS Code,
 * or a custom agent — so an AI can verify a verse or document a hadith before it
 * publishes Arabic religious content.
 *
 * Run:  node mcp/server.mjs
 * No dependencies. Node >= 18.
 *
 * Protocol: newline-delimited JSON-RPC 2.0 on stdin/stdout.
 * Nothing but protocol messages may be written to stdout; logs go to stderr.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { loadQuran, findQuote, ayahRef } from '../src/sources/quran.mjs';
import { loadHadith, findHadith, BOOK_NAMES } from '../src/sources/hadith.mjs';
import { loadFiqh } from '../src/checks/fiqh.mjs';
import { runCommittee, VERSION } from '../src/committee.mjs';
import { extractFromDir, extractUnits } from '../src/extract.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');

const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'mizan', version: VERSION };

// ---------- corpora (loaded once, on first use) ----------

const cache = {};
function quran() {
  if (!cache.quran) cache.quran = loadQuran();
  return cache.quran;
}
function hadith() {
  if (!cache.hadith) cache.hadith = loadHadith();
  return cache.hadith;
}
function fiqh() {
  if (!cache.fiqh) cache.fiqh = loadFiqh();
  return cache.fiqh;
}

// ---------- helpers ----------

function textUnits(text) {
  return String(text)
    .split('\n')
    .map((line, i) => ({ file: 'input', line: i + 1, col: 1, text: line }))
    .filter((u) => u.text.trim());
}

function summarize(result) {
  const errors = result.findings.filter((f) => f.severity === 'error');
  const reviews = result.findings.filter((f) => f.severity === 'review');
  return {
    decision: result.decision.code, // accept | fix | reject
    decisionLabel: { accept: 'ACCEPTED', fix: 'NEEDS FIX', reject: 'REJECTED' }[result.decision.code] || result.decision.code,
    errors: errors.length,
    reviews: reviews.length,
    counts: Object.fromEntries(
      result.reports.map((r) => [r.reviewerId, { error: r.counts.error, review: r.counts.review, note: r.counts.info, pass: r.counts.pass }]),
    ),
    findings: result.findings
      .filter((f) => f.severity !== 'pass')
      .map((f) => ({
        severity: f.severity,
        status: f.status,
        check: f.check,
        file: f.file,
        line: f.line,
        quote: f.quote,
        reference: f.reference || null,
        canonical: f.referenceText || null,
        diff: f.diff || null,
        suggestion: f.suggestion || null,
      })),
  };
}

// ---------- tools ----------

const TOOLS = [
  {
    name: 'check_text',
    description:
      'Check Arabic religious text before publishing: verifies every Quran quote word-for-word against the mushaf, flags hadith quoted without book/number/grading, and checks rakat counts and wudu order. Returns a decision (accept / fix / reject) plus one finding per problem.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The Arabic text to check. Markdown, HTML or plain text.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'check_path',
    description:
      'Same check, run over a file or folder on the machine running this server. Text, Markdown, HTML, JSON and JS files are scanned.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or relative path to a file or a folder of content.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'verify_verse',
    description:
      'Verify a single Quran quote against the mushaf (6,236 verses). Returns the surah:ayah reference, the canonical wording, and a word-by-word diff when the quote does not match.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The quoted verse, with or without diacritics.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'verify_hadith',
    description:
      'Find a hadith in the six books (34,153 hadith) and return its book, number, grading and canonical text. Use it to document a hadith or to catch a wrong book or number.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The hadith wording to look up (at least three words).' },
        book: {
          type: 'string',
          description: 'Optional: prefer this book.',
          enum: Object.keys(BOOK_NAMES),
        },
      },
      required: ['text'],
    },
  },
];

function runCheck(units) {
  const result = runCommittee(units, { quran: quran(), hadith: hadith(), fiqh: fiqh() });
  return summarize(result);
}

const HANDLERS = {
  check_text(args) {
    const text = String(args?.text ?? '');
    if (!text.trim()) throw new Error('check_text needs a non-empty "text"');
    const units = textUnits(text);
    if (!units.length) throw new Error('check_text found no text lines to check');
    return runCheck(units);
  },

  check_path(args) {
    const target = resolve(String(args?.path ?? ''));
    if (!target || !existsSync(target)) throw new Error(`path not found: ${args?.path}`);
    const units = statSync(target).isDirectory() ? extractFromDir(target) : extractUnits(target);
    const usable = units.filter((u) => !u.error);
    if (!usable.length) throw new Error(`no text found under ${target}`);
    return { path: target, units: usable.length, ...runCheck(usable) };
  },

  verify_verse(args) {
    const text = String(args?.text ?? '');
    if (!text.trim()) throw new Error('verify_verse needs a non-empty "text"');
    const r = findQuote(quran(), text);
    if (r.status === 'empty') throw new Error('no Arabic words found in "text"');
    return {
      status: r.status, // exact | partial | mismatch | not_found
      reference: ayahRef(r) || null,
      surah: r.surah ?? null,
      surahName: r.surahName ?? null,
      ayah: r.ayah ?? null,
      canonical: r.referenceText ?? null,
      canonicalNext: r.referenceTextEnd ?? null,
      purity: r.purity ?? null,
      diff: r.diff ?? [],
    };
  },

  verify_hadith(args) {
    const text = String(args?.text ?? '');
    if (!text.trim()) throw new Error('verify_hadith needs a non-empty "text"');
    const r = findHadith(hadith(), text, { book: args?.book });
    return {
      status: r.status, // found | partial | not_found | too_short
      book: r.book ?? null,
      bookName: r.bookName ?? null,
      number: r.number ?? null,
      grades: r.grades ?? null,
      canonical: r.text ? String(r.text).slice(0, 1200) : null,
      purity: r.purity ?? null,
      diff: r.diff ?? [],
    };
  },
};

// ---------- JSON-RPC ----------

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function reply(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function replyError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize':
      return reply(id, {
        protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return; // no response for notifications

    case 'ping':
      return reply(id, {});

    case 'tools/list':
      return reply(id, { tools: TOOLS });

    case 'tools/call': {
      const name = params?.name;
      const handler = HANDLERS[name];
      if (!handler) return replyError(id, -32602, `unknown tool: ${name}`);
      try {
        const payload = handler(params?.arguments || {});
        return reply(id, { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] });
      } catch (err) {
        return reply(id, { content: [{ type: 'text', text: `mizan: ${err.message}` }], isError: true });
      }
    }

    case 'resources/list':
      return reply(id, { resources: [] });

    case 'prompts/list':
      return reply(id, { prompts: [] });

    default:
      if (isNotification) return;
      return replyError(id, -32601, `method not found: ${method}`);
  }
}

function handleLine(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return replyError(null, -32700, 'parse error');
  }
  try {
    handle(msg);
  } catch (err) {
    process.stderr.write(`mizan mcp: ${err.stack || err}\n`);
    if (msg && msg.id !== undefined) replyError(msg.id, -32603, String(err.message || err));
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line) handleLine(line);
  }
});
process.stdin.on('end', () => {
  if (buf.trim()) handleLine(buf.trim());
  process.exit(0);
});

process.stderr.write(`mizan MCP server ${VERSION} ready on stdio (root: ${ROOT})\n`);
