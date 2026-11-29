/**
 * Host half of the Git panel: one authenticated read-only route that reports the
 * session workspace's Git state — branch, working tree with per-file line counts,
 * recent commits with their own counts and web links, and an optional GitHub
 * count of open issues and pull requests.
 *
 * Everything here is read-only. The route never stages, commits, or writes index
 * state, and every Git command runs with optional locks disabled.
 */
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** Route the Client half reads; document-relative on the browser side. */
const ROUTE = '/api/git.panel';

/** Command deadline for one Git read. */
const GIT_TIMEOUT_MS = 12000;

/** Upper bound for one command's captured output. */
const GIT_MAX_BUFFER = 8 * 1024 * 1024;

/** How many changed files one response may list. */
const MAX_FILES = 800;

/** How many recent commits one response may list. */
const MAX_COMMITS = 10;

/** How many untracked files get a line count. */
const MAX_COUNTED_UNTRACKED = 200;

/** Untracked files larger than this are reported without a line count. */
const MAX_COUNTED_BYTES = 256 * 1024;

/** Several counted untracked files may not read more than this together. */
const MAX_COUNTED_TOTAL_BYTES = 8 * 1024 * 1024;

/** How long an issue tally is reused, in milliseconds. */
const GITHUB_CACHE_MS = 180000;

/** How long a failed tally waits before `gh` is tried again. */
const GITHUB_FAILURE_CACHE_MS = 30000;

/** Deadline for one `gh` command. */
const GH_TIMEOUT_MS = 20000;

/** How long the snapshot waits for a pending GitHub count before answering without it. */
const GITHUB_WAIT_MS = 600;

/** A snapshot younger than this is served without recomputation. */
const SNAPSHOT_FRESH_MS = 5000;

/** A snapshot older than this is recomputed before answering. */
const SNAPSHOT_STALE_MS = 120000;

/** How many workspaces keep a cached snapshot. */
const SNAPSHOT_CACHE_LIMIT = 40;

/** Environment selectors Git must not inherit from the Host process. */
const GIT_SELECTORS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
];

export const name = 'git-panel';

export const inject = ['connection', 'sessions', 'workingDirectory'];

/**
 * Run one Git command and resolve to its stdout.
 * @param cwd - directory the command runs in.
 * @param args - Git arguments after the executable.
 * @param options - optional deadline and output ceiling.
 * @returns the command's standard output as UTF-8 text.
 */
function git(cwd, args, options = {}) {
  const env = { ...process.env };
  for (const key of GIT_SELECTORS) delete env[key];
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_TERMINAL_PROMPT = '0';
  env.LC_ALL = 'C';
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotePath=false', '-c', 'color.ui=false', ...args],
      {
        cwd,
        env,
        timeout: options.timeout ?? GIT_TIMEOUT_MS,
        maxBuffer: options.maxBuffer ?? GIT_MAX_BUFFER,
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout) => {
        if (error !== null && error !== undefined) {
          reject(error);
          return;
        }
        resolve(stdout);
      },
    );
  });
}

/**
 * Decode one possibly C-quoted porcelain path.
 * @param value - the path field as Git printed it.
 * @returns the plain path.
 */
function unquote(value) {
  if (!value.startsWith('"') || !value.endsWith('"') || value.length < 2) return value;
  const inner = value.slice(1, -1);
  return inner.replace(/\\(.)/g, (_match, character) => {
    switch (character) {
      case 't': return '\t';
      case 'n': return '\n';
      case 'r': return '\r';
      default: return character;
    }
  });
}

/**
 * Read branch headers and changed entries out of `git status --porcelain=v2 --branch`.
 * @param text - the command's standard output.
 * @returns branch facts and changed files in porcelain order.
 */
function parseStatus(text) {
  const result = {
    branch: null,
    oid: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
    files: [],
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.length === 0) continue;
    if (line.startsWith('1 ')) {
      const fields = line.split(' ');
      result.files.push({
        path: unquote(fields.slice(8).join(' ')),
        index: fields[1][0],
        worktree: fields[1][1],
      });
    } else if (line.startsWith('2 ')) {
      const fields = line.split(' ');
      const [path, origPath] = fields.slice(9).join(' ').split('\t');
      result.files.push({
        path: unquote(path),
        index: fields[1][0],
        worktree: fields[1][1],
        origPath: origPath === undefined ? undefined : unquote(origPath),
      });
    } else if (line.startsWith('u ')) {
      const fields = line.split(' ');
      result.files.push({
        path: unquote(fields.slice(10).join(' ')),
        index: fields[1][0],
        worktree: fields[1][1],
        unmerged: true,
      });
    } else if (line.startsWith('? ')) {
      result.files.push({ path: unquote(line.slice(2)), index: '?', worktree: '?' });
    } else if (line.startsWith('# branch.oid ')) {
      const value = line.slice('# branch.oid '.length).trim();
      result.oid = value === '(initial)' ? null : value;
    } else if (line.startsWith('# branch.head ')) {
      const value = line.slice('# branch.head '.length).trim();
      if (value === '(detached)') result.detached = true;
      else result.branch = value;
    } else if (line.startsWith('# branch.upstream ')) {
      result.upstream = line.slice('# branch.upstream '.length).trim();
    } else if (line.startsWith('# branch.ab ')) {
      const match = /^# branch\.ab \+(-?\d+) -(-?\d+)$/.exec(line);
      if (match !== null) {
        result.ahead = Number(match[1]);
        result.behind = Number(match[2]);
      }
    }
  }
  return result;
}

/**
 * Read the working tree, shrinking the untracked-file walk when a huge checkout
 * overflows the output ceiling or runs past the deadline.
 * @param cwd - repository root.
 * @returns the porcelain text.
 */
async function readStatus(cwd) {
  const modes = ['all', 'normal', 'no'];
  const deadlines = [12000, 6000, 4000];
  let lastError;
  for (const [index, mode] of modes.entries()) {
    try {
      return await git(cwd, ['status', '--porcelain=v2', '--branch', `--untracked-files=${mode}`], {
        timeout: deadlines[index],
      });
    } catch (error) {
      lastError = error;
      if (error?.code === 'ENOENT') throw error;
    }
  }
  throw lastError;
}

/**
 * Read per-file line counts between `HEAD` and the working tree.
 * Rename records carry their two paths in the following NUL-separated fields.
 * @param cwd - repository root.
 * @returns a path-to-counts map; empty when `HEAD` does not exist yet.
 */
async function readNumstat(cwd) {
  const counts = new Map();
  let text;
  try {
    text = await git(cwd, ['diff', 'HEAD', '--numstat', '-z', '-M'], { timeout: 8000 });
  } catch {
    return counts;
  }
  const parts = text.split('\0');
  for (let index = 0; index < parts.length; index += 1) {
    const record = parts[index];
    if (record.length === 0) continue;
    const [added, deleted, path] = record.split('\t');
    if (added === undefined || deleted === undefined) continue;
    let filePath = path ?? '';
    if (filePath === '') {
      filePath = parts[index + 2] ?? '';
      index += 2;
    }
    if (filePath === '') continue;
    const binary = added === '-' || deleted === '-';
    counts.set(filePath, {
      added: binary ? null : Number(added),
      deleted: binary ? null : Number(deleted),
      binary,
    });
  }
  return counts;
}

/**
 * Count the lines of one untracked file, treating a NUL byte as binary content.
 * @param repoRoot - repository root.
 * @param relativePath - repository-relative path.
 * @returns counts, or undefined when the file is too large, binary, or unreadable.
 */
async function countFileLines(repoRoot, relativePath) {
  try {
    const full = join(repoRoot, relativePath);
    const info = await stat(full);
    if (!info.isFile() || info.size > MAX_COUNTED_BYTES) return undefined;
    const bytes = await readFile(full);
    const size = bytes.length;
    if (bytes.includes(0)) return { added: null, deleted: null, binary: true, bytes: size };
    let lines = 0;
    for (const byte of bytes) if (byte === 10) lines += 1;
    if (bytes.length > 0 && bytes[bytes.length - 1] !== 10) lines += 1;
    return { added: lines, deleted: 0, binary: false, bytes: size };
  } catch {
    return undefined;
  }
}

/**
 * Count untracked files line by line inside one byte budget, so a checkout full of
 * generated files cannot stall the snapshot.
 * @param repoRoot - repository root.
 * @param files - changed files from `parseStatus`.
 * @returns a path-to-counts map.
 */
async function readUntrackedCounts(repoRoot, files) {
  const counts = new Map();
  const targets = files
    .filter((file) => file.index === '?' && !file.path.endsWith('/'))
    .slice(0, MAX_COUNTED_UNTRACKED);
  let budget = MAX_COUNTED_TOTAL_BYTES;
  for (const file of targets) {
    const result = await countFileLines(repoRoot, file.path);
    if (result === undefined) continue;
    const size = result.bytes ?? 0;
    if (size > budget) continue;
    budget -= size;
    counts.set(file.path, { added: result.added, deleted: result.deleted, binary: result.binary });
    if (budget <= 0) break;
  }
  return counts;
}

/**
 * Read the recent commit log with each commit's own line counts.
 * @param cwd - repository root.
 * @returns commit records in display order, each with `added`, `deleted`, `files`.
 */
async function readCommits(cwd) {
  try {
    const text = await git(cwd, [
      'log',
      '-n', String(MAX_COMMITS),
      '--pretty=format:@@%H%x1f%h%x1f%ar%x1f%p%x1f%s',
      '--numstat',
    ]);
    const commits = [];
    let current;
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('@@')) {
        const [oid, hash, when, parents, subject] = line.slice(2).split('\x1f');
        current = {
          oid,
          hash,
          when,
          subject,
          merge: parents.split(' ').filter((parent) => parent.length > 0).length > 1,
          added: 0,
          deleted: 0,
          files: 0,
          binaryFiles: 0,
        };
        commits.push(current);
        continue;
      }
      if (current === undefined) continue;
      const match = /^(\d+|-)\t(\d+|-)\t/.exec(line);
      if (match === null) continue;
      current.files += 1;
      if (match[1] === '-' || match[2] === '-') {
        current.binaryFiles += 1;
        continue;
      }
      current.added += Number(match[1]);
      current.deleted += Number(match[2]);
    }
    return commits;
  } catch {
    return [];
  }
}

/**
 * Read the commit `HEAD` names, when the repository has one.
 * @param cwd - repository root.
 * @returns the head commit's identity and subject.
 */
async function readHead(cwd) {
  try {
    const text = await git(cwd, ['log', '-1', '--pretty=format:%H%x1f%h%x1f%s']);
    const [oid, short, subject] = text.trim().split('\x1f');
    return oid === undefined || oid.length === 0 ? null : { oid, short, subject };
  } catch {
    return null;
  }
}

/**
 * Normalize the web home of one remote, without credentials.
 * @param remote - the configured remote URL.
 * @returns the repository's web home and forge family, or undefined.
 */
function remoteWebHome(remote) {
  if (typeof remote !== 'string' || remote.trim().length === 0) return undefined;
  let value = remote.trim();
  const scp = /^[^@/]+@([^:/]+):(.+)$/.exec(value);
  if (scp !== null) {
    value = `https://${scp[1]}/${scp[2]}`;
  } else if (/^(?:ssh|git):\/\//.test(value)) {
    try {
      const parsed = new URL(value);
      value = `https://${parsed.hostname}${parsed.pathname}`;
    } catch {
      return undefined;
    }
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  let pathname = url.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('.git')) pathname = pathname.slice(0, -4);
  if (pathname.length === 0) return undefined;
  const host = url.hostname.toLowerCase();
  const kind = host === 'github.com'
    ? 'github'
    : host.includes('gitlab')
      ? 'gitlab'
      : host === 'bitbucket.org' || host.endsWith('.bitbucket.org')
        ? 'bitbucket'
        : host === 'codeberg.org' || host === 'gitea.com'
          ? 'gitea'
          : undefined;
  return {
    web: `${url.protocol}//${url.host}${pathname}`,
    kind,
  };
}

/**
 * Build the web address of one commit.
 * @param home - result of `remoteWebHome`.
 * @param oid - full commit object name.
 * @returns the commit's web address, or null for an unknown forge.
 */
function commitWebUrl(home, oid) {
  if (home === undefined || typeof oid !== 'string' || oid.length === 0) return null;
  switch (home.kind) {
    case 'github':
    case 'gitea': return `${home.web}/commit/${oid}`;
    case 'gitlab': return `${home.web}/-/commit/${oid}`;
    case 'bitbucket': return `${home.web}/commits/${oid}`;
    default: return null;
  }
}

/**
 * Build the web address of one issue or change-request list.
 * @param home - result of `remoteWebHome`.
 * @param which - which list to address.
 * @returns the list's web address, or null.
 */
function listWebUrl(home, which) {
  if (home === undefined) return null;
  if (which === 'issues') {
    switch (home.kind) {
      case 'github':
      case 'gitea':
      case 'bitbucket': return `${home.web}/issues`;
      case 'gitlab': return `${home.web}/-/issues`;
      default: return null;
    }
  }
  switch (home.kind) {
    case 'github':
    case 'gitea': return `${home.web}/pulls`;
    case 'gitlab': return `${home.web}/-/merge_requests`;
    case 'bitbucket': return `${home.web}/pull-requests`;
    default: return null;
  }
}

/**
 * Normalize one path for resource addresses: forward slashes, no trailing slash.
 * @param value - host path.
 * @returns address-ready path.
 */
function addressPath(value) {
  return value.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Count GitHub issues and pull requests through the `gh` CLI.
 * @param cwd - repository root.
 * @returns counts, or null when `gh` is missing or not signed in.
 */
async function gatherGitHub(cwd) {
  const tally = async (args) => {
    try {
      const text = await new Promise((resolve, reject) => {
        execFile(
          'gh',
          args,
          {
            cwd,
            timeout: GH_TIMEOUT_MS,
            maxBuffer: 4 * 1024 * 1024,
            windowsHide: true,
            encoding: 'utf8',
            env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' },
          },
          (error, stdout) => (error === null ? resolve(stdout) : reject(error)),
        );
      });
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed.length : null;
    } catch {
      return null;
    }
  };
  const [issues, pulls] = await Promise.all([
    tally(['issue', 'list', '--state', 'open', '--limit', '400', '--json', 'number']),
    tally(['pr', 'list', '--state', 'open', '--limit', '400', '--json', 'number']),
  ]);
  return issues === null && pulls === null ? null : { issues, pulls };
}

/**
 * Read the cached GitHub tally and keep one background count in flight, so the
 * Git snapshot never waits for the network.
 * @param cwd - repository root.
 * @param remote - the origin URL, used only to skip non-GitHub hosts.
 * @param cache - per-process tally cache.
 * @returns the last known counts and whether a count is still running.
 */
function githubState(cwd, remote, cache) {
  if (typeof remote !== 'string' || !/github\.com/i.test(remote)) {
    return { value: null, pending: false, settled: undefined };
  }
  const entry = cache.get(cwd);
  if (entry?.pending !== undefined) {
    return { value: entry.value ?? null, pending: true, settled: entry.pending };
  }
  const ttl = entry?.value === null ? GITHUB_FAILURE_CACHE_MS : GITHUB_CACHE_MS;
  if (entry !== undefined && Date.now() - entry.at < ttl) {
    return { value: entry.value ?? null, pending: false, settled: undefined };
  }
  const pending = gatherGitHub(cwd).then(
    (value) => {
      cache.set(cwd, { at: Date.now(), value });
      return value;
    },
    () => {
      cache.set(cwd, { at: Date.now(), value: null });
      return null;
    },
  );
  cache.set(cwd, { at: entry?.at ?? 0, value: entry?.value ?? null, pending });
  return { value: entry?.value ?? null, pending: true, settled: pending };
}

/**
 * Wait a bounded time for one value that may never arrive.
 * @param promise - the value to wait for.
 * @param ms - the most time to wait.
 * @returns the value, or undefined when the deadline won.
 */
async function within(promise, ms) {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
    if (typeof timer?.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve one Session's workspace directory without running a command.
 * @param ctx - host context providing session and working-directory access.
 * @param sessionId - Session id from the request.
 * @returns the workspace directory, or the failure payload to return.
 */
function resolveTarget(ctx, sessionId) {
  const session = sessionId.length > 0 ? ctx.sessions.get(sessionId) : undefined;
  if (session === undefined) return { ok: false, payload: { ok: false, reason: 'unknown_session' } };
  let cwd;
  try {
    cwd = ctx.workingDirectory.get(session);
  } catch {
    cwd = undefined;
  }
  if (typeof cwd !== 'string' || cwd.length === 0) {
    return { ok: false, payload: { ok: false, reason: 'no_workspace' } };
  }
  return { ok: true, cwd };
}

/**
 * Drop the least recently computed snapshots once the cache is too large.
 * @param cache - snapshot cache.
 */
function pruneCache(cache) {
  while (cache.size > SNAPSHOT_CACHE_LIMIT) {
    let oldestKey;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [key, entry] of cache) {
      const at = entry.payload === undefined ? -1 : entry.at;
      if (at < oldestAt) {
        oldestAt = at;
        oldestKey = key;
      }
    }
    if (oldestKey === undefined) return;
    cache.delete(oldestKey);
  }
}

/**
 * Start one background computation, joining a refresh already in flight.
 * @param cache - snapshot cache.
 * @param key - cache key.
 * @param task - the computation to run.
 * @returns the computed payload, or undefined when the computation failed.
 */
function startRefresh(cache, key, task) {
  const current = cache.get(key);
  if (current?.pending !== undefined) return current.pending;
  const record = { at: current?.at ?? 0, payload: current?.payload, pending: undefined };
  const pending = task().then(
    (payload) => {
      record.payload = payload;
      record.at = Date.now();
      record.pending = undefined;
      cache.set(key, record);
      pruneCache(cache);
      return payload;
    },
    () => {
      record.pending = undefined;
      cache.set(key, record);
      return undefined;
    },
  );
  record.pending = pending;
  cache.set(key, record);
  return pending;
}

/**
 * Read the snapshot of one Session workspace, serving a cached copy while a stale
 * one is recomputed behind the request.
 * @param ctx - host context.
 * @param sessionId - Session whose workspace is read.
 * @param githubCache - per-process GitHub tally cache.
 * @param cache - snapshot cache.
 * @param force - recompute even when the cached copy is fresh.
 * @returns the JSON payload the Client renders.
 */
async function readSnapshot(ctx, sessionId, githubCache, cache, force) {
  const target = resolveTarget(ctx, sessionId);
  if (target.ok !== true) return target.payload;
  const key = `${sessionId}\u0000${target.cwd}`;
  const entry = cache.get(key);
  const awaitingGitHub = entry?.payload?.githubPending === true;
  if (force !== true && entry?.payload !== undefined) {
    const age = Date.now() - entry.at;
    if (!awaitingGitHub && age < SNAPSHOT_FRESH_MS) return { ...entry.payload, cached: true };
    if (age < SNAPSHOT_STALE_MS || awaitingGitHub) {
      startRefresh(cache, key, () => computeSnapshot(target.cwd, githubCache));
      return { ...entry.payload, cached: true, stale: true };
    }
  }
  const payload = await startRefresh(cache, key, () => computeSnapshot(target.cwd, githubCache));
  if (payload === undefined) return { ok: false, reason: 'error', message: 'Git snapshot failed' };
  return { ...payload, cached: false };
}

/**
 * Build one workspace's whole Git snapshot from Git and the GitHub CLI.
 * @param cwd - Session workspace directory.
 * @param githubCache - per-process GitHub tally cache.
 * @returns the JSON payload the Client renders.
 */
async function computeSnapshot(cwd, githubCache) {

  let repoRoot;
  try {
    const top = await git(cwd, ['rev-parse', '--show-toplevel']);
    repoRoot = top.trim();
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: false, reason: 'git_missing' };
    return { ok: false, reason: 'not_a_repo' };
  }
  if (repoRoot.length === 0) return { ok: false, reason: 'not_a_repo' };

  const [statusText, commits, head, remoteText, numstat] = await Promise.all([
    readStatus(repoRoot),
    readCommits(repoRoot),
    readHead(repoRoot),
    git(repoRoot, ['remote', 'get-url', 'origin']).catch(() => ''),
    readNumstat(repoRoot),
  ]).catch(() => []);

  if (typeof statusText !== 'string') {
    return { ok: false, reason: 'error', message: 'git status failed' };
  }

  const status = parseStatus(statusText);
  const untracked = await readUntrackedCounts(repoRoot, status.files);
  const home = remoteWebHome(remoteText.trim());

  let totals = { added: 0, deleted: 0 };
  const files = [];
  for (const file of status.files) {
    const counts = file.index === '?' ? untracked.get(file.path) : numstat.get(file.path);
    const added = counts?.added ?? null;
    const deleted = counts?.deleted ?? null;
    if (typeof added === 'number') totals.added += added;
    if (typeof deleted === 'number') totals.deleted += deleted;
    if (files.length < MAX_FILES) {
      files.push({
        ...file,
        added,
        deleted,
        binary: counts?.binary === true,
      });
    }
  }

  let github = githubState(repoRoot, remoteText.trim(), githubCache);
  if (github.pending === true && github.settled !== undefined) {
    const settled = await within(github.settled, GITHUB_WAIT_MS);
    if (settled !== undefined) github = { value: settled, pending: false, settled: undefined };
  }
  const root = addressPath(repoRoot);
  const totalFiles = status.files.length;

  return {
    ok: true,
    repoRoot: root,
    name: root.split('/').pop() ?? root,
    cwd: addressPath(cwd),
    branch: status.branch,
    detached: status.detached,
    oid: status.oid,
    upstream: status.upstream,
    ahead: status.ahead,
    behind: status.behind,
    remote: home === undefined ? null : home.web,
    webUrl: home === undefined ? null : home.web,
    issuesUrl: listWebUrl(home, 'issues'),
    pullsUrl: listWebUrl(home, 'pulls'),
    head: head === null || head === undefined
      ? null
      : { ...head, url: commitWebUrl(home, head.oid) },
    files,
    totalFiles,
    truncated: totalFiles > files.length,
    totals,
    commits: (commits ?? []).map((commit) => ({
      ...commit,
      url: commitWebUrl(home, commit.oid),
    })),
    github: github.value,
    githubPending: github.pending,
    generatedAt: Date.now(),
  };
}

/**
 * Mount the read-only route.
 * @param ctx - host context owning the route.
 */
export function apply(ctx) {
  const githubCache = new Map();
  const snapshotCache = new Map();
  const handler = async (request) => {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get('sessionId') ?? '';
    const force = url.searchParams.get('fresh') === '1';
    let payload;
    try {
      payload = await readSnapshot(ctx, sessionId, githubCache, snapshotCache, force);
    } catch (error) {
      payload = { ok: false, reason: 'error', message: String(error?.message ?? error) };
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  };
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: handler,
    }),
    'git-panel: read-only route',
  );
}
