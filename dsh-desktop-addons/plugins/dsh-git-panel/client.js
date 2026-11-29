/**
 * Client half of the Git panel: a Start-guide card plus the tab body that renders
 * one Session workspace's Git state, read from the Host's read-only route.
 *
 * The body keeps three fixed regions — identity, changes, commits — so each long
 * list scrolls inside its own card instead of stretching the whole panel.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-git-panel',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const Fragment = React.Fragment;

    /** Locale namespace owned by this plugin. */
    const NS = 'gitPanel';
    /** Tab-type identity; also the key its body registers under. */
    const GIT_ID = '@local/dsh-git-panel';
    /** Tab kind opened by the guide card. */
    const GIT_KIND = 'git';
    /** Guide card order: after New terminal, before Browser. */
    const GUIDE_ORDER = 25;
    /** Host route the body reads. */
    const ROUTE = 'api/git.panel';
    /** Automatic refresh cadence while the tab stays mounted. */
    const REFRESH_MS = 20000;
    /** How many changed files the card lists before offering the rest as one row. */
    const VISIBLE_FILES = 300;
    /** Deeper directories start collapsed. */
    const AUTO_EXPAND_DEPTH = 2;
    /** Last payload per Session, so reopening the tab paints at once. */
    const memoryCache = new Map();
    /** How many Sessions keep a payload in memory. */
    const MEMORY_CACHE_LIMIT = 8;

    /**
     * Read one Session's last payload, marking it most recently used.
     * @param sessionId - Session whose payload is read.
     * @returns the cached payload, or undefined.
     */
    function readMemory(sessionId) {
      if (typeof sessionId !== 'string') return undefined;
      const value = memoryCache.get(sessionId);
      if (value === undefined) return undefined;
      memoryCache.delete(sessionId);
      memoryCache.set(sessionId, value);
      return value;
    }

    /**
     * Remember one Session's payload, evicting the least recently used Session.
     * @param sessionId - Session whose payload is stored.
     * @param data - the payload to store.
     */
    function writeMemory(sessionId, data) {
      if (typeof sessionId !== 'string' || data === undefined) return;
      memoryCache.delete(sessionId);
      memoryCache.set(sessionId, data);
      while (memoryCache.size > MEMORY_CACHE_LIMIT) {
        const oldest = memoryCache.keys().next().value;
        if (oldest === undefined) return;
        memoryCache.delete(oldest);
      }
    }

    const tok = {
      bg: 'var(--dsw-alias-bg-layer-1)',
      nested: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l1)',
      strongBorder: 'var(--dsw-alias-border-l2)',
      text: 'var(--dsw-alias-label-primary)',
      muted: 'var(--dsw-alias-label-secondary)',
      accent: 'var(--dsw-alias-brand-primary)',
      success: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      error: 'var(--dsw-alias-state-error-primary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    };

    const mono = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

    const en = {
      'type.label': 'Git',
      'guide.title': 'Git',
      'guide.description': 'Branch, changes, and recent commits',
      'panel.loading': 'Reading the repository…',
      'panel.refresh': 'Refresh',
      'panel.failed': 'The Git state could not be read.',
      'panel.retry': 'Try again',
      'panel.updated': 'Updated {time}',
      'panel.cached': 'Showing the last saved state',
      'state.notRepo': 'This workspace is not a Git repository',
      'state.notRepo.hint': 'Open a Session inside a checkout to see its branch and changes.',
      'state.gitMissing': 'Git is not available on this Host',
      'state.unknownSession': 'This Session is no longer open',
      'state.noWorkspace': 'This Session has no workspace directory',
      'changes.title': 'Changes',
      'changes.clean': 'No local changes — the working tree is clean.',
      'changes.staged': '{count} staged',
      'changes.modified': '{count} modified',
      'changes.untracked': '{count} untracked',
      'changes.unmerged': '{count} unmerged',
      'changes.more': 'and {count} more changed files',
      'changes.binary': 'binary',
      'changes.totals': '{added} lines added, {deleted} lines deleted',
      'commits.title': 'Recent commits',
      'commits.empty': 'No commits yet.',
      'commit.label': 'commit',
      'commit.copy': 'Copy commit hash',
      'commit.copied': 'Copied',
      'commit.merge': 'merge',
      'commit.stats': '{added} added, {deleted} deleted',
      'branch.detached': 'detached HEAD',
      'branch.ahead': '{count} ahead',
      'branch.behind': '{count} behind',
      'github.issues': '{count} open issues',
      'github.pulls': '{count} open PRs',
      'github.unavailable': 'GitHub status unavailable',
      'file.open': 'Open {path}',
      'file.renamed': 'renamed from {path}',
      'folder.toggle': 'Toggle {name}',
      'sr.changes': 'Changed files',
      'sr.commits': 'Recent commits',
    };

    const ru = {
      'type.label': 'Git',
      'guide.title': 'Git',
      'guide.description': 'Ветка, изменения и последние коммиты',
      'panel.loading': 'Читаем репозиторий…',
      'panel.refresh': 'Обновить',
      'panel.failed': 'Не удалось прочитать состояние Git.',
      'panel.retry': 'Повторить',
      'panel.updated': 'Обновлено в {time}',
      'panel.cached': 'Показаны последние сохранённые данные',
      'state.notRepo': 'Рабочая папка не является Git-репозиторием',
      'state.notRepo.hint': 'Откройте сессию внутри репозитория, чтобы увидеть ветку и изменения.',
      'state.gitMissing': 'Git не найден на этом хосте',
      'state.unknownSession': 'Эта сессия больше не открыта',
      'state.noWorkspace': 'У этой сессии нет рабочей папки',
      'changes.title': 'Изменения',
      'changes.clean': 'Локальных изменений нет — рабочее дерево чистое.',
      'changes.staged': '{count} в индексе',
      'changes.modified': '{count} изменено',
      'changes.untracked': '{count} не отслеживается',
      'changes.unmerged': '{count} с конфликтами',
      'changes.more': 'и ещё {count} изменённых файлов',
      'changes.binary': 'бинарный',
      'changes.totals': 'Добавлено строк: {added}, удалено: {deleted}',
      'commits.title': 'Последние коммиты',
      'commits.empty': 'Коммитов пока нет.',
      'commit.label': 'коммит',
      'commit.copy': 'Скопировать хеш коммита',
      'commit.copied': 'Скопировано',
      'commit.merge': 'merge',
      'commit.stats': 'Добавлено: {added}, удалено: {deleted}',
      'branch.detached': 'detached HEAD',
      'branch.ahead': '{count} впереди',
      'branch.behind': '{count} позади',
      'github.issues': '{count} открытых issues',
      'github.pulls': '{count} открытых PR',
      'github.unavailable': 'Статус GitHub недоступен',
      'file.open': 'Открыть {path}',
      'file.renamed': 'переименован из {path}',
      'folder.toggle': 'Свернуть или развернуть {name}',
      'sr.changes': 'Изменённые файлы',
      'sr.commits': 'Последние коммиты',
    };

    const zh = {
      'type.label': 'Git',
      'guide.title': 'Git',
      'guide.description': '分支、改动与最近提交',
      'panel.loading': '正在读取仓库…',
      'panel.refresh': '刷新',
      'panel.failed': '无法读取 Git 状态。',
      'panel.retry': '重试',
      'panel.updated': '更新于 {time}',
      'panel.cached': '显示上次保存的状态',
      'state.notRepo': '此工作区不是 Git 仓库',
      'state.notRepo.hint': '在仓库内打开会话即可查看分支与改动。',
      'state.gitMissing': '此主机上没有可用的 Git',
      'state.unknownSession': '该会话已关闭',
      'state.noWorkspace': '该会话没有工作区目录',
      'changes.title': '改动',
      'changes.clean': '没有本地改动——工作树是干净的。',
      'changes.staged': '{count} 个已暂存',
      'changes.modified': '{count} 个已修改',
      'changes.untracked': '{count} 个未跟踪',
      'changes.unmerged': '{count} 个冲突',
      'changes.more': '还有 {count} 个改动文件',
      'changes.binary': '二进制',
      'changes.totals': '新增 {added} 行，删除 {deleted} 行',
      'commits.title': '最近提交',
      'commits.empty': '还没有提交。',
      'commit.label': '提交',
      'commit.copy': '复制提交哈希',
      'commit.copied': '已复制',
      'commit.merge': '合并',
      'commit.stats': '新增 {added} 行，删除 {deleted} 行',
      'branch.detached': '分离的 HEAD',
      'branch.ahead': '领先 {count}',
      'branch.behind': '落后 {count}',
      'github.issues': '{count} 个开启的 issue',
      'github.pulls': '{count} 个开启的 PR',
      'github.unavailable': 'GitHub 状态不可用',
      'file.open': '打开 {path}',
      'file.renamed': '重命名自 {path}',
      'folder.toggle': '展开或折叠 {name}',
      'sr.changes': '改动的文件',
      'sr.commits': '最近提交',
    };

    /** Scrollbar styling for the two independently scrolling cards. */
    const styles = [
      '.dsh-git-panel-scroll{scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2) transparent;scrollbar-gutter:stable;overscroll-behavior:contain}',
      '.dsh-git-panel-scroll::-webkit-scrollbar{width:10px;height:10px}',
      '.dsh-git-panel-scroll::-webkit-scrollbar-track{background:transparent}',
      '.dsh-git-panel-scroll::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:999px;border:2px solid transparent;background-clip:padding-box}',
      '.dsh-git-panel-scroll::-webkit-scrollbar-thumb:hover{background:var(--dsw-alias-label-secondary);background-clip:padding-box}',
      '.dsh-git-panel-scroll::-webkit-scrollbar-corner{background:transparent}',
    ].join('');

    /** Guide-card artwork: a Git branch glyph at the guide's authored size. */
    function GitGuideIcon() {
      return h('svg', {
        width: 22,
        height: 22,
        viewBox: '0 0 22 22',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', {
          d: 'M7.2 5.4v8.2a3.6 3.6 0 0 0 3.6 3.6h2.6',
          stroke: '#F06D3B',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
        }),
        h('circle', { cx: 7.2, cy: 4.6, r: 2.2, fill: '#F06D3B' }),
        h('circle', { cx: 7.2, cy: 15.6, r: 2.2, fill: 'none', stroke: '#F06D3B', strokeWidth: 1.6 }),
        h('circle', { cx: 15.4, cy: 8.4, r: 2.2, fill: 'none', stroke: '#F06D3B', strokeWidth: 1.6 }),
        h('path', { d: 'M15.4 10.6v6.6', stroke: '#F06D3B', strokeWidth: 1.6, strokeLinecap: 'round' }),
      );
    }

    /** Small inline glyphs used by the tab body. */
    const glyph = {
      branch: (color) => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M5 3.5v7.2a2.8 2.8 0 0 0 2.8 2.8h2.7', stroke: color, strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('circle', { cx: 5, cy: 3, r: 1.7, fill: color }),
        h('circle', { cx: 5, cy: 12.4, r: 1.7, fill: 'none', stroke: color, strokeWidth: 1.4 }),
        h('circle', { cx: 11.6, cy: 6.4, r: 1.7, fill: 'none', stroke: color, strokeWidth: 1.4 }),
        h('path', { d: 'M11.6 8.1v4.4', stroke: color, strokeWidth: 1.4, strokeLinecap: 'round' })),
      folder: (color) => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M1.8 4.2c0-.7.6-1.2 1.2-1.2h2.5l1.3 1.4h5.2c.7 0 1.2.6 1.2 1.2v5.2c0 .7-.6 1.2-1.2 1.2H3c-.7 0-1.2-.6-1.2-1.2V4.2Z', stroke: color, strokeWidth: 1.3, strokeLinejoin: 'round' })),
      chevron: (open, color) => h('svg', {
        width: 12,
        height: 12,
        viewBox: '0 0 12 12',
        fill: 'none',
        'aria-hidden': true,
        style: { transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 120ms ease' },
      }, h('path', { d: 'M4.5 2.5 8 6l-3.5 3.5', stroke: color, strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })),
      refresh: (color) => h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M13 8a5 5 0 1 1-1.5-3.6', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('path', { d: 'M13.2 2.5v3.2H10', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })),
      check: (color) => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 6.4, stroke: color, strokeWidth: 1.4 }),
        h('path', { d: 'M5.2 8.2 7.2 10l3.6-3.8', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })),
      warning: (color) => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M8 2.6 14 13H2L8 2.6Z', stroke: color, strokeWidth: 1.4, strokeLinejoin: 'round' }),
        h('path', { d: 'M8 6.3v3.1', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('circle', { cx: 8, cy: 11.2, r: 0.8, fill: color })),
      copy: (color) => h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('rect', { x: 5.4, y: 5.4, width: 8, height: 8, rx: 1.6, stroke: color, strokeWidth: 1.3 }),
        h('path', { d: 'M10.6 3.8V3a1.4 1.4 0 0 0-1.4-1.4H3a1.4 1.4 0 0 0-1.4 1.4v6.2A1.4 1.4 0 0 0 3 10.6h.8', stroke: color, strokeWidth: 1.3, strokeLinecap: 'round' })),
      ok: (color) => h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
        h('path', { d: 'M3 8.4 6.2 11.6 13 4.8', stroke: color, strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' })),
    };

    /** Map a porcelain status letter to a themed tone. */
    function statusTone(index, worktree) {
      const letter = worktree !== '.' && worktree !== '?' ? worktree : index;
      switch (letter) {
        case 'A': return tok.success;
        case 'M': return tok.warn;
        case 'T': return tok.warn;
        case 'D': return tok.error;
        case 'R': return tok.accent;
        case 'C': return tok.accent;
        case 'U': return tok.error;
        default: return tok.muted;
      }
    }

    /** Render the two-letter explorer-style status for one changed file. */
    function statusBadge(file) {
      if (file.unmerged === true) return 'UU';
      if (file.index === '?') return '??';
      const index = file.index === '.' ? ' ' : file.index;
      const worktree = file.worktree === '.' ? ' ' : file.worktree;
      return index + worktree;
    }

    /** Build a directory tree out of changed-file paths. */
    function buildTree(files) {
      const root = { name: '', dirs: new Map(), files: [] };
      for (const file of files) {
        const parts = file.path.split('/');
        let node = root;
        for (let index = 0; index < parts.length - 1; index += 1) {
          const name = parts[index];
          let child = node.dirs.get(name);
          if (child === undefined) {
            child = { name, dirs: new Map(), files: [] };
            node.dirs.set(name, child);
          }
          node = child;
        }
        node.files.push(file);
      }
      return root;
    }

    /** Sum files and line counts under one tree node. */
    function statsUnder(node) {
      let files = node.files.length;
      let added = 0;
      let deleted = 0;
      let counted = false;
      for (const file of node.files) {
        if (typeof file.added === 'number') {
          added += file.added;
          counted = true;
        }
        if (typeof file.deleted === 'number') {
          deleted += file.deleted;
          counted = true;
        }
      }
      for (const child of node.dirs.values()) {
        const inner = statsUnder(child);
        files += inner.files;
        added += inner.added;
        deleted += inner.deleted;
        counted = counted || inner.counted;
      }
      return { files, added, deleted, counted };
    }

    /** Render a `+N −M` line-count pair; nothing when no file reported counts. */
    function Delta(props) {
      const { added, deleted, subtle } = props;
      const hasAdded = typeof added === 'number';
      const hasDeleted = typeof deleted === 'number';
      if (!hasAdded && !hasDeleted) return null;
      const size = subtle === true ? 10.5 : 11;
      return h('span', {
        style: { display: 'inline-flex', gap: 5, fontFamily: mono, fontSize: size, whiteSpace: 'nowrap', flexShrink: 0 },
      },
        hasAdded ? h('span', { style: { color: added === 0 ? tok.muted : tok.success } }, `+${added}`) : null,
        hasDeleted ? h('span', { style: { color: deleted === 0 ? tok.muted : tok.error } }, `−${deleted}`) : null);
    }

    /** Copy one hash to the clipboard and confirm it briefly. */
    function CopyButton(props) {
      const { text, tr, size } = props;
      const [copied, setCopied] = React.useState(false);
      React.useEffect(() => {
        if (!copied) return undefined;
        const timer = setTimeout(() => setCopied(false), 1400);
        return () => clearTimeout(timer);
      }, [copied]);
      const copy = () => {
        if (typeof text !== 'string' || text.length === 0) return;
        const clipboard = navigator.clipboard;
        if (clipboard === undefined || typeof clipboard.writeText !== 'function') return;
        clipboard.writeText(text).then(() => setCopied(true)).catch(() => undefined);
      };
      return h('button', {
        type: 'button',
        onClick: copy,
        title: copied ? tr('commit.copied') : tr('commit.copy'),
        'aria-label': copied ? tr('commit.copied') : tr('commit.copy'),
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size ?? 20,
          height: size ?? 20,
          padding: 0,
          border: 0,
          borderRadius: 6,
          background: 'transparent',
          color: tok.muted,
          cursor: 'pointer',
          flexShrink: 0,
        },
      }, copied ? glyph.ok(tok.success) : glyph.copy(tok.muted));
    }

    /** Pill used for branch distance and GitHub tallies, optionally a web link. */
    function pill(text, tone, options = {}) {
      const style = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '2px 7px',
        borderRadius: 999,
        border: `1px solid ${tok.border}`,
        color: tone,
        fontSize: 11,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
        textDecoration: 'none',
      };
      if (typeof options.href === 'string' && options.href.length > 0) {
        return h('a', {
          href: options.href,
          target: '_blank',
          rel: 'noreferrer noopener',
          title: options.title,
          style,
        }, text);
      }
      return h('span', { title: options.title, style }, text);
    }

    /** One state card shared by loading, failure, and non-repository states. */
    function stateCard(tone, title, hint, action) {
      return h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
          padding: '28px 18px',
          textAlign: 'center',
        },
      },
        glyph.warning(tone),
        h('div', { style: { color: tok.text, fontSize: 13, fontWeight: 600 } }, title),
        hint === undefined ? null : h('div', { style: { color: tok.muted, fontSize: 12, lineHeight: 1.5, maxWidth: 320 } }, hint),
        action === undefined ? null : action);
    }

    /** One commit row: hash link, subject, relative time, counts, copy control. */
    function CommitRow(props) {
      const { commit, tr, rowStyle } = props;
      const hashStyle = {
        fontFamily: mono,
        fontSize: 11,
        flexShrink: 0,
        color: commit.url === null || commit.url === undefined ? tok.warn : tok.accent,
        textDecoration: 'none',
      };
      return h('li', {
        style: rowStyle,
        title: commit.subject,
      },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 } },
          commit.url === null || commit.url === undefined
            ? h('span', { style: hashStyle }, commit.hash)
            : h('a', {
              href: commit.url,
              target: '_blank',
              rel: 'noreferrer noopener',
              title: tr('commit.copy'),
              style: hashStyle,
            }, commit.hash),
          h('span', {
            style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          }, commit.subject),
          h('span', { style: { color: tok.muted, fontSize: 11, flexShrink: 0, whiteSpace: 'nowrap' } }, commit.when)),
        h('div', {
          style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 1, minHeight: 16 },
        },
          commit.merge === true
            ? h('span', { style: { color: tok.muted, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.04em' } }, tr('commit.merge'))
            : h(Delta, { added: commit.added, deleted: commit.deleted, subtle: true }),
          h('span', { style: { flex: 1 } }),
          h(CopyButton, { text: commit.oid ?? commit.hash, tr, size: 18 })));
    }

    /** One collapsed/expanded directory node. */
    function TreeLevel(props) {
      const { node, depth, prefix, collapsed, onToggle, onOpenFile, tr } = props;
      const directories = [...node.dirs.values()].sort((left, right) => left.name.localeCompare(right.name));
      const files = node.files.slice().sort((left, right) => left.path.localeCompare(right.path));
      return h(Fragment, null,
        directories.map((child) => {
          const childPrefix = `${prefix}/${child.name}`;
          const key = `${depth}:${childPrefix}`;
          const open = !collapsed.has(key);
          const stats = statsUnder(child);
          return h('div', { key: `dir-${key}` },
            h('button', {
              type: 'button',
              onClick: () => onToggle(key),
              'aria-expanded': open,
              'aria-label': tr('folder.toggle', { name: child.name }),
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                width: '100%',
                padding: `3px 6px 3px ${6 + depth * 12}px`,
                border: 0,
                borderRadius: 6,
                background: 'transparent',
                color: tok.muted,
                font: 'inherit',
                fontSize: 12,
                cursor: 'pointer',
                textAlign: 'left',
              },
            },
              glyph.chevron(open, tok.muted),
              glyph.folder(tok.muted),
              h('span', { style: { color: tok.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, child.name),
              h('span', { style: { color: tok.idle, fontSize: 10, flexShrink: 0 } }, String(stats.files)),
              h('span', { style: { flex: 1 } }),
              stats.counted ? h(Delta, { added: stats.added, deleted: stats.deleted, subtle: true }) : null),
            open ? h(TreeLevel, { node: child, depth: depth + 1, prefix: childPrefix, collapsed, onToggle, onOpenFile, tr }) : null);
        }),
        files.map((file) => {
          const name = file.path.split('/').pop();
          const tone = statusTone(file.index, file.worktree);
          const hasCount = typeof file.added === 'number' || typeof file.deleted === 'number';
          return h('button', {
            key: `file-${file.path}`,
            type: 'button',
            title: file.origPath === undefined ? file.path : `${file.path} — ${tr('file.renamed', { path: file.origPath })}`,
            'aria-label': tr('file.open', { path: file.path }),
            onClick: () => onOpenFile(file.path),
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              width: '100%',
              padding: `3px 6px 3px ${6 + depth * 12}px`,
              border: 0,
              borderRadius: 6,
              background: 'transparent',
              color: tok.text,
              font: 'inherit',
              fontSize: 12,
              cursor: 'pointer',
              textAlign: 'left',
            },
            onMouseEnter: (event) => { event.currentTarget.style.background = tok.nested; },
            onMouseLeave: (event) => { event.currentTarget.style.background = 'transparent'; },
          },
            h('span', {
              style: {
                fontFamily: mono,
                fontSize: 11,
                whiteSpace: 'pre',
                minWidth: 18,
                color: tone,
                opacity: file.index === '?' ? 0.85 : 1,
                flexShrink: 0,
              },
            }, statusBadge(file)),
            h('span', {
              style: {
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                textDecoration: file.index === 'D' || file.worktree === 'D' ? 'line-through' : 'none',
              },
            }, name),
            hasCount
              ? h(Delta, { added: file.added, deleted: file.deleted, subtle: true })
              : file.binary === true
                ? h('span', { style: { color: tok.muted, fontSize: 10, whiteSpace: 'nowrap', flexShrink: 0 } }, tr('changes.binary'))
                : null);
        }));
    }

    /** The tab body registered under `sidebar.right.pane.tab`. */
    function GitTabBody(props) {
      const { sessionId } = props;
      const tr = props.t ?? ((key, params) => fallbackTranslate(key, params));
      const tabInfo = typeof props.useTabInfo === 'function' ? props.useTabInfo() : undefined;
      const tab = tabInfo?.tab;
      const tabVisible = tab?.visible !== false;
      const [state, setState] = React.useState(() => {
        const cached = readMemory(sessionId);
        return cached === undefined
          ? { status: 'loading' }
          : { status: 'ready', data: cached, cached: true };
      });
      const [nonce, setNonce] = React.useState(0);
      const [collapsed, setCollapsed] = React.useState(() => new Set());
      const [seeded, setSeeded] = React.useState(false);
      const forceFresh = React.useRef(false);
      const staleTimer = React.useRef(undefined);
      const staleFollowUps = React.useRef(0);

      React.useEffect(() => {
        setState((current) => (current.status === 'ready' ? { ...current, refreshing: true } : { status: 'loading' }));
        const controller = new AbortController();
        const query = new URLSearchParams({ sessionId: sessionId ?? '', nonce: String(nonce) });
        if (forceFresh.current === true) {
          query.set('fresh', '1');
          forceFresh.current = false;
        }
        fetch(`${ROUTE}?${query.toString()}`, {
          signal: controller.signal,
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        })
          .then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          })
          .then((data) => {
            writeMemory(sessionId, data);
            const followUp = data.stale === true || data.githubPending === true;
            staleFollowUps.current = followUp ? staleFollowUps.current + 1 : 0;
            setState({ status: 'ready', data });
            if (followUp && staleFollowUps.current <= 6) {
              clearTimeout(staleTimer.current);
              staleTimer.current = setTimeout(() => setNonce((value) => value + 1), 1600);
            }
          })
          .catch((error) => {
            if (error?.name === 'AbortError') return;
            const message = String(error?.message ?? error);
            setState((current) => (current.status === 'ready'
              ? { ...current, error: message }
              : { status: 'failed', message }));
          });
        return () => controller.abort();
      }, [sessionId, nonce]);

      React.useEffect(() => () => clearTimeout(staleTimer.current), []);

      React.useEffect(() => {
        const timer = setInterval(() => {
          if (document.visibilityState !== 'visible' || tabVisible === false) return;
          setNonce((value) => value + 1);
        }, REFRESH_MS);
        return () => clearInterval(timer);
      }, [tabVisible]);

      React.useEffect(() => {
        const onFocus = () => {
          if (document.visibilityState !== 'visible' || tabVisible === false) return;
          setNonce((value) => value + 1);
        };
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
      }, [tabVisible]);

      const data = state.status === 'ready' ? state.data : undefined;
      const files = data?.ok === true ? data.files : [];

      const tree = React.useMemo(() => buildTree(files), [files]);

      React.useEffect(() => {
        if (data?.ok !== true || seeded) return;
        const next = new Set();
        const walk = (node, depth, prefix) => {
          for (const child of node.dirs.values()) {
            const childPrefix = `${prefix}/${child.name}`;
            if (depth >= AUTO_EXPAND_DEPTH) next.add(`${depth}:${childPrefix}`);
            walk(child, depth + 1, childPrefix);
          }
        };
        walk(tree, 0, '');
        setCollapsed(next);
        setSeeded(true);
      }, [data, seeded, tree]);

      React.useEffect(() => {
        setSeeded(false);
        const cached = readMemory(sessionId);
        setState((current) => {
          if (cached !== undefined) {
            return current.status === 'ready' && current.data === cached
              ? current
              : { status: 'ready', data: cached, cached: true };
          }
          return { status: 'loading' };
        });
      }, [sessionId]);

      const toggle = React.useCallback((key) => {
        setCollapsed((current) => {
          const next = new Set(current);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      }, []);

      const openFile = React.useCallback((path) => {
        if (tab === undefined || typeof tab.actions?.openResource !== 'function') return;
        const root = data?.repoRoot ?? '';
        const absolute = root === '' ? path : `${root}/${path}`;
        const segments = absolute.split('/').map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ':'));
        const address = `dsh-resource://file/session/${encodeURIComponent(sessionId ?? '')}/${segments.join('/')}`;
        try {
          tab.actions.openResource(address);
        } catch {
          /* opening is a convenience; a refusal must not break the panel */
        }
      }, [data, sessionId, tab]);

      const refresh = () => {
        forceFresh.current = true;
        staleFollowUps.current = 0;
        clearTimeout(staleTimer.current);
        setNonce((value) => value + 1);
      };

      if (state.status === 'loading') {
        return h('div', { style: { padding: 18, color: tok.muted, fontSize: 12 } }, tr('panel.loading'));
      }

      if (state.status === 'failed') {
        return stateCard(tok.error, tr('panel.failed'), state.message, h('button', {
          type: 'button',
          onClick: refresh,
          style: {
            marginTop: 4,
            padding: '5px 12px',
            borderRadius: 8,
            border: `1px solid ${tok.strongBorder}`,
            background: tok.nested,
            color: tok.text,
            font: 'inherit',
            fontSize: 12,
            cursor: 'pointer',
          },
        }, tr('panel.retry')));
      }

      if (data === undefined || data.ok !== true) {
        const reason = data?.reason ?? 'error';
        const copy = {
          not_a_repo: ['state.notRepo', 'state.notRepo.hint'],
          git_missing: ['state.gitMissing', 'state.notRepo.hint'],
          unknown_session: ['state.unknownSession', 'state.notRepo.hint'],
          no_workspace: ['state.noWorkspace', 'state.notRepo.hint'],
        }[reason] ?? ['panel.failed', 'state.notRepo.hint'];
        return stateCard(tok.warn, tr(copy[0]), tr(copy[1]), h('button', {
          type: 'button',
          onClick: refresh,
          style: {
            marginTop: 4,
            padding: '5px 12px',
            borderRadius: 8,
            border: `1px solid ${tok.strongBorder}`,
            background: tok.nested,
            color: tok.text,
            font: 'inherit',
            fontSize: 12,
            cursor: 'pointer',
          },
        }, tr('panel.refresh')));
      }

      let staged = 0;
      let modified = 0;
      let untracked = 0;
      let unmerged = 0;
      for (const file of data.files) {
        if (file.unmerged === true) unmerged += 1;
        else if (file.index === '?') untracked += 1;
        if (file.index !== '.' && file.index !== '?' && file.index !== '!') staged += 1;
        if (file.worktree !== '.' && file.worktree !== '?') modified += 1;
      }

      const summary = [];
      if (staged > 0) summary.push(tr('changes.staged', { count: staged }));
      if (modified > 0) summary.push(tr('changes.modified', { count: modified }));
      if (untracked > 0) summary.push(tr('changes.untracked', { count: untracked }));
      if (unmerged > 0) summary.push(tr('changes.unmerged', { count: unmerged }));

      const totals = data.totals ?? { added: 0, deleted: 0 };
      const visible = data.files.slice(0, VISIBLE_FILES);
      const hidden = data.files.length - visible.length;

      const branchLabel = data.detached === true
        ? tr('branch.detached')
        : (data.branch ?? '(no branch)');

      const chips = [];
      if (data.detached !== true && data.ahead > 0) chips.push(pill(`↑ ${tr('branch.ahead', { count: data.ahead })}`, tok.success));
      if (data.detached !== true && data.behind > 0) chips.push(pill(`↓ ${tr('branch.behind', { count: data.behind })}`, tok.warn));
      if (data.github !== null && data.github !== undefined) {
        if (typeof data.github.issues === 'number') {
          chips.push(pill(tr('github.issues', { count: data.github.issues }), tok.accent, {
            href: data.issuesUrl ?? undefined,
            title: data.issuesUrl ?? undefined,
          }));
        }
        if (typeof data.github.pulls === 'number') {
          chips.push(pill(tr('github.pulls', { count: data.github.pulls }), tok.accent, {
            href: data.pullsUrl ?? undefined,
            title: data.pullsUrl ?? undefined,
          }));
        }
      }

      const sectionStyle = {
        border: `1px solid ${tok.border}`,
        borderRadius: 10,
        background: tok.bg,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      };

      const headerStyle = {
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 8,
        padding: '8px 10px',
        borderBottom: `1px solid ${tok.border}`,
        fontSize: 11,
        fontWeight: 600,
        letterSpacing: '0.02em',
        textTransform: 'uppercase',
        color: tok.muted,
        flexShrink: 0,
      };

      const updated = new Date(data.generatedAt);
      const updatedLabel = Number.isNaN(updated.getTime())
        ? ''
        : tr('panel.updated', { time: updated.toLocaleTimeString() });

      const hasTotals = totals.added > 0 || totals.deleted > 0;
      const head = data.head ?? null;

      const cleanBody = data.files.length === 0
        ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px', color: tok.muted, fontSize: 12 } },
          glyph.check(tok.success),
          tr('changes.clean'))
        : h('div', { style: { padding: '6px 6px 8px' } },
          h(TreeLevel, { node: tree, depth: 0, prefix: '', collapsed, onToggle: toggle, onOpenFile: openFile, tr }),
          data.truncated === true
            ? h('div', { style: { padding: '6px 8px', color: tok.muted, fontSize: 11 } },
              tr('changes.more', { count: data.totalFiles - data.files.length }))
            : hidden > 0
              ? h('div', { style: { padding: '6px 8px', color: tok.muted, fontSize: 11 } },
                tr('changes.more', { count: hidden }))
              : null);

      return h('div', {
        style: {
          height: '100%',
          minHeight: 0,
          overflow: 'hidden',
          padding: '14px 14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          fontSize: 13,
          color: tok.text,
        },
      },
        h('style', { key: 'git-panel-scroll-style' }, styles),

        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, color: tok.muted, fontSize: 12, minWidth: 0 } },
            glyph.branch(tok.muted),
            h('span', { style: { color: tok.text, fontWeight: 600, flexShrink: 0, maxWidth: '55%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, data.name),
            h('span', { style: { opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, updatedLabel)),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
            h('span', {
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 9px',
                borderRadius: 8,
                background: tok.nested,
                border: `1px solid ${tok.border}`,
                color: tok.text,
                fontSize: 12,
                fontWeight: 600,
                maxWidth: '100%',
                minWidth: 0,
              },
            }, glyph.branch(tok.accent), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, branchLabel)),
            chips.map((chip, index) => h(Fragment, { key: `chip-${index}` }, chip)),
            h('button', {
              type: 'button',
              onClick: refresh,
              title: tr('panel.refresh'),
              style: {
                marginLeft: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '4px 8px',
                borderRadius: 8,
                border: `1px solid ${tok.border}`,
                background: 'transparent',
                color: tok.muted,
                font: 'inherit',
                fontSize: 11,
                cursor: 'pointer',
              },
            }, glyph.refresh(tok.muted), tr('panel.refresh'))),
          data.remote === null || data.remote === undefined
            ? null
            : h('div', {
              style: { color: tok.muted, fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, data.remote),
          state.error === undefined
            ? null
            : h('div', {
              title: state.error,
              style: { color: tok.warn, fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, tr('panel.cached'))),

        h('section', { style: { ...sectionStyle, flex: '3 1 0' }, 'aria-label': tr('changes.title') },
          h('div', { style: headerStyle },
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
              h('span', null, tr('changes.title')),
              summary.length === 0
                ? null
                : h('span', {
                  style: {
                    fontWeight: 400,
                    textTransform: 'none',
                    letterSpacing: 0,
                    color: tok.muted,
                    fontSize: 11,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                }, summary.join(' · '))),
            h('span', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 6, paddingTop: 1, flexShrink: 0 },
              title: tr('changes.totals', { added: totals.added, deleted: totals.deleted }),
            }, hasTotals
              ? h(Delta, { added: totals.added, deleted: totals.deleted })
              : h('span', { style: { fontWeight: 400, textTransform: 'none', letterSpacing: 0, color: tok.muted, fontSize: 11 } }, ''))),
          head === null
            ? null
            : h('div', {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                borderBottom: `1px solid ${tok.border}`,
                fontSize: 11,
                color: tok.muted,
                flexShrink: 0,
                minWidth: 0,
              },
            },
              h('span', { style: { flexShrink: 0 } }, tr('commit.label')),
              head.url === null || head.url === undefined
                ? h('span', { style: { fontFamily: mono, color: tok.warn, flexShrink: 0 } }, head.short)
                : h('a', {
                  href: head.url,
                  target: '_blank',
                  rel: 'noreferrer noopener',
                  title: head.oid,
                  style: { fontFamily: mono, color: tok.accent, textDecoration: 'none', flexShrink: 0 },
                }, head.short),
              h(CopyButton, { text: head.oid, tr, size: 18 }),
              h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, head.subject)),
          h('div', { className: 'dsh-git-panel-scroll', style: { flex: 1, minHeight: 0, overflow: 'auto' } }, cleanBody)),

        h('section', { style: { ...sectionStyle, flex: '2 1 0' }, 'aria-label': tr('commits.title') },
          h('div', { style: headerStyle },
            h('span', null, tr('commits.title')),
            h('span', { style: { fontWeight: 400, letterSpacing: 0 } }, String(data.commits.length))),
          data.commits.length === 0
            ? h('div', { style: { padding: '14px 12px', color: tok.muted, fontSize: 12 } }, tr('commits.empty'))
            : h('ul', {
              className: 'dsh-git-panel-scroll',
              style: { listStyle: 'none', margin: 0, padding: '4px 0', flex: 1, minHeight: 0, overflow: 'auto' },
            },
              data.commits.map((commit) => h(CommitRow, {
                key: `${commit.oid ?? commit.hash}-${commit.when}`,
                commit,
                tr,
                rowStyle: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                  padding: '5px 12px',
                },
              })))));
    }

    /** Translate through the shared dictionary without a plugged translator. */
    function fallbackTranslate(key, params = {}) {
      const dict = en[key] ?? key;
      return dict.replace(/\{(\w+)\}/g, (_match, name) => (params[name] === undefined ? '' : String(params[name])));
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, ru, zh }), 'git-panel: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: GIT_ID,
          kind: GIT_KIND,
          priority: 'extension',
          title: () => t('type.label'),
          guide: [{
            id: 'panel',
            order: GUIDE_ORDER,
            title: () => t('guide.title'),
            description: () => t('guide.description'),
            icon: GitGuideIcon,
          }],
        }), 'git-panel: tab type');
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: GIT_ID,
          locale: NS,
        }, GitTabBody));
      },
    };
  },
});
