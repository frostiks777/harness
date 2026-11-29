/**
 * Client half of the chat rail: a floating column of the most recent chats that
 * appears only while the left sidebar is collapsed, so another session opens with
 * one click instead of expanding the column first.
 *
 * Visibility is pure CSS against the frame's `data-sidebar-collapsed` marker, so
 * the rail follows collapse animations without a second source of truth.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-chat-rail',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Locale namespace owned by this plugin. */
    const NS = 'chatRail';
    /** How many recent chats the rail shows before it stops. */
    const MAX_CHATS = 6;

    const en = {
      'rail.label': 'Recent chats',
      'rail.open': 'Open {title}',
      'rail.running': 'Running',
      'rail.empty': 'No chats yet',
    };

    const ru = {
      'rail.label': 'Недавние чаты',
      'rail.open': 'Открыть {title}',
      'rail.running': 'Выполняется',
      'rail.empty': 'Чатов пока нет',
    };

    const zh = {
      'rail.label': '最近的对话',
      'rail.open': '打开 {title}',
      'rail.running': '运行中',
      'rail.empty': '还没有对话',
    };

    /** Store shim so a missing store still satisfies the hook order rules. */
    const EMPTY_STORE = {
      getSnapshot: () => undefined,
      subscribe: () => () => {},
    };

    /**
     * Subscribe one component to a client store handle.
     * @param store - a `{ getSnapshot, subscribe }` store, or undefined.
     * @returns the current snapshot.
     */
    function useStoreValue(store) {
      const handle = store ?? EMPTY_STORE;
      const subscribe = React.useCallback((listener) => handle.subscribe(listener), [handle]);
      const read = React.useCallback(() => handle.getSnapshot(), [handle]);
      return React.useSyncExternalStore(subscribe, read, read);
    }

    /** Initials used as the avatar face. */
    function initialsOf(title, id) {
      const text = typeof title === 'string' ? title.trim() : '';
      if (text.length === 0) return String(id ?? '?').slice(0, 2).toUpperCase();
      const words = text.split(/\s+/).filter((word) => word.length > 0);
      if (words.length >= 2) {
        return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
      }
      return words[0].slice(0, 2).toUpperCase();
    }

    /** Stable avatar hue per Session, so the same chat keeps its color. */
    function hueOf(id) {
      let hash = 0;
      for (const character of String(id ?? '')) {
        hash = (hash * 31 + character.codePointAt(0)) >>> 0;
      }
      return hash % 360;
    }

    /** Last path segment of a workspace directory. */
    function baseName(path) {
      if (typeof path !== 'string') return '';
      const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
      return parts.length === 0 ? '' : parts[parts.length - 1];
    }

    /** The rail's own styling; a `<style>` child unmounts with the panel. */
    const styles = [
      '.dsh-chat-rail{display:none}',
      '[data-sidebar-collapsed] .dsh-chat-rail{display:flex}',
      '@media (max-width:767px){.dsh-chat-rail{display:none!important}}',
      '.dsh-chat-rail{position:absolute;left:8px;top:50%;transform:translateY(-50%);',
      'z-index:21;pointer-events:auto;flex-direction:column;align-items:center;gap:6px;',
      'padding:6px;border-radius:16px;border:1px solid var(--dsw-alias-border-l1);',
      'background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 90%,transparent);',
      'backdrop-filter:blur(10px);box-shadow:0 8px 24px rgb(0 0 0 / 22%)}',
      '.dsh-chat-rail-item{position:relative;display:flex;align-items:center;justify-content:center}',
      '.dsh-chat-rail-button{width:34px;height:34px;border-radius:11px;border:0;padding:0;',
      'display:flex;align-items:center;justify-content:center;cursor:pointer;color:#fff;',
      'font:600 11px/1 var(--dsw-font-family-ui,system-ui,sans-serif);letter-spacing:.02em;',
      'transition:transform .12s ease,box-shadow .12s ease,filter .12s ease}',
      '.dsh-chat-rail-button:hover{transform:scale(1.07);filter:brightness(1.12)}',
      '.dsh-chat-rail-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.dsh-chat-rail-button[data-current="true"]{box-shadow:0 0 0 2px var(--dsw-alias-brand-primary)}',
      '.dsh-chat-rail-dot{position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:999px;',
      'background:var(--dsw-alias-state-success-primary);border:2px solid var(--dsw-alias-bg-layer-1);pointer-events:none}',
      '.dsh-chat-rail-tip{position:absolute;left:calc(100% + 10px);top:50%;transform:translateY(-50%) translateX(-4px);',
      'opacity:0;pointer-events:none;white-space:nowrap;max-width:250px;overflow:hidden;text-overflow:ellipsis;',
      'padding:4px 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);',
      'background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);',
      'font:400 11px/1.45 var(--dsw-font-family-ui,system-ui,sans-serif);',
      'box-shadow:0 4px 14px rgb(0 0 0 / 18%);transition:opacity .1s ease,transform .1s ease;z-index:2}',
      '.dsh-chat-rail-item:hover .dsh-chat-rail-tip,.dsh-chat-rail-item:focus-within .dsh-chat-rail-tip{opacity:1;transform:translateY(-50%) translateX(0)}',
      '.dsh-chat-rail-where{color:var(--dsw-alias-label-secondary);font-size:10px;margin-left:6px}',
    ].join('');

    /** The rail overlay registered at `shell.overlay`. */
    function ChatRail(props) {
      const { sessionsStore, workspacesStore, openSession } = props;
      const tr = props.t ?? ((key, params) => fallbackTranslate(key, params));
      const sessions = useStoreValue(sessionsStore);
      const workspaces = useStoreValue(workspacesStore);

      if (sessions === undefined || sessions === null || sessions.phase !== 'ready') return null;
      const ids = Array.isArray(sessions.ids) ? sessions.ids : [];
      const byId = sessions.byId ?? {};
      const archived = new Set(Array.isArray(workspaces?.archivedSessionIds) ? workspaces.archivedSessionIds : []);
      const workspaceRows = Array.isArray(workspaces?.items) ? workspaces.items : [];

      const workspaceOf = new Map();
      for (const workspace of workspaceRows) {
        for (const id of Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []) {
          workspaceOf.set(id, workspace);
        }
      }

      const current = Object.values(byId).find((row) => (row?.retainedBy?.mainView ?? 0) > 0)?.id;
      const rows = ids
        .map((id) => byId[id])
        .filter((row) => row !== undefined && row !== null
          && row.origin !== 'subagent'
          && row.blank !== true
          && !archived.has(row.id))
        .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
        .slice(0, MAX_CHATS);

      if (rows.length === 0) return null;

      return h('div', {
        className: 'dsh-chat-rail',
        role: 'navigation',
        'aria-label': tr('rail.label'),
      },
        h('style', { key: 'dsh-chat-rail-style' }, styles),
        rows.map((row) => {
          const title = row.displayTitle ?? row.id;
          const workspace = workspaceOf.get(row.id);
          const where = workspace === undefined
            ? ''
            : (workspace.title ?? baseName(workspace.path));
          const isCurrent = row.id === current;
          const open = () => openSession(row.id);
          return h('div', { key: row.id, className: 'dsh-chat-rail-item' },
            h('button', {
              type: 'button',
              className: 'dsh-chat-rail-button',
              'data-current': isCurrent ? 'true' : 'false',
              'aria-current': isCurrent ? 'true' : undefined,
              'aria-label': tr('rail.open', { title }),
              onClick: open,
              style: { background: `hsl(${hueOf(row.id)} 42% 33%)` },
            }, initialsOf(title, row.id)),
            row.running === true
              ? h('span', {
                className: 'dsh-chat-rail-dot',
                'aria-hidden': 'true',
              })
              : null,
            h('span', { className: 'dsh-chat-rail-tip', 'aria-hidden': 'true' },
              title,
              where.length === 0
                ? null
                : h('span', { className: 'dsh-chat-rail-where' }, where)));
        }));
    }

    /** Translate through the shared dictionary without a plugged translator. */
    function fallbackTranslate(key, params = {}) {
      const dict = en[key] ?? key;
      return dict.replace(/\{(\w+)\}/g, (_match, name) => (params[name] === undefined ? '' : String(params[name])));
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, ru, zh }), 'chat-rail: copy');
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'chat-rail',
          order: 60,
          locale: NS,
          inject: () => ({
            sessionsStore: ctx.sessions.list,
            workspacesStore: ctx.workspaces.list,
            openSession: (sessionId) => {
              ctx.uiWorkspace.openSession(sessionId);
            },
          }),
        }, ChatRail));
      },
    };
  },
});
