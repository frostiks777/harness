/**
 * Client half of the chat rail: a floating column of recent and pinned chats
 * that appears only while the left sidebar is collapsed, so another session
 * opens with one click instead of expanding the column first.
 *
 * Pinned Sessions always hold a slot in the rail, even when another chat is
 * active or the pinned chat is older than the recent window. The rail shows at
 * most five chats: pinned first, then the most recent ones. A small settings
 * panel changes the rail's accent, background and avatar colours; the choice is
 * kept per browser profile in localStorage.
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
    /** Hard cap on rail entries: pinned chats first, recent chats fill the rest. */
    const MAX_CHATS = 5;
    /** Browser-local key for the colour settings. */
    const SETTINGS_KEY = 'dsh.chat-rail.settings.v1';

    const en = {
      'rail.label': 'Recent chats',
      'rail.open': 'Open {title}',
      'rail.running': 'Running',
      'rail.pinned': 'Pinned',
      'rail.empty': 'No chats yet',
      'settings.title': 'Rail settings',
      'settings.accent': 'Accent',
      'settings.background': 'Background',
      'settings.avatars': 'Avatars',
      'settings.avatarHue': 'Per chat',
      'settings.avatarAccent': 'Accent colour',
      'settings.avatarSolid': 'One colour',
      'settings.solid': 'Avatar colour',
      'settings.icons': 'Icon colours',
      'settings.iconsReset': 'Reset icon colours',
      'settings.iconDefault': 'Default colour',
      'settings.theme': 'Use theme colour',
      'settings.reset': 'Reset to theme',
    };

    const ru = {
      'rail.label': 'Недавние чаты',
      'rail.open': 'Открыть {title}',
      'rail.running': 'Выполняется',
      'rail.pinned': 'Закреплён',
      'rail.empty': 'Чатов пока нет',
      'settings.title': 'Настройки рейки',
      'settings.accent': 'Акцент',
      'settings.background': 'Фон',
      'settings.avatars': 'Аватары',
      'settings.avatarHue': 'По чату',
      'settings.avatarAccent': 'Цвет акцента',
      'settings.avatarSolid': 'Один цвет',
      'settings.solid': 'Цвет аватара',
      'settings.icons': 'Цвета иконок',
      'settings.iconsReset': 'Сбросить цвета иконок',
      'settings.iconDefault': 'Цвет по умолчанию',
      'settings.theme': 'Цвет темы',
      'settings.reset': 'Сбросить к теме',
    };

    const zh = {
      'rail.label': '最近的对话',
      'rail.open': '打开 {title}',
      'rail.running': '运行中',
      'rail.pinned': '已固定',
      'rail.empty': '还没有对话',
      'settings.title': '对话栏设置',
      'settings.accent': '强调色',
      'settings.background': '背景',
      'settings.avatars': '头像',
      'settings.avatarHue': '按对话',
      'settings.avatarAccent': '强调色',
      'settings.avatarSolid': '单一颜色',
      'settings.solid': '头像颜色',
      'settings.icons': '图标颜色',
      'settings.iconsReset': '恢复图标颜色',
      'settings.iconDefault': '默认颜色',
      'settings.theme': '使用主题颜色',
      'settings.reset': '恢复主题',
    };

    /** Defaults: empty colour strings mean "follow the DSH theme". */
    const DEFAULT_SETTINGS = Object.freeze({
      accent: '',
      background: '',
      avatars: 'hue',
      solid: '#4f6bed',
      chatColors: Object.freeze({}),
    });

    /** Colour shown by a picker while the setting still follows the theme. */
    const THEME_SWATCH = Object.freeze({
      accent: '#6d5efc',
      background: '#20242e',
    });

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

    /** Convert an HSL triple into the `#rrggbb` form a colour input expects. */
    function hslToHex(hue, saturation, lightness) {
      const s = saturation / 100;
      const l = lightness / 100;
      const a = s * Math.min(l, 1 - l);
      const channel = (n) => {
        const k = (n + hue / 30) % 12;
        const value = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
        return Math.round(255 * value).toString(16).padStart(2, '0');
      };
      return `#${channel(0)}${channel(8)}${channel(4)}`;
    }

    /** Last path segment of a workspace directory. */
    function baseName(path) {
      if (typeof path !== 'string') return '';
      const parts = path.split(/[\\/]/).filter((part) => part.length > 0);
      return parts.length === 0 ? '' : parts[parts.length - 1];
    }

    /** Accept only a plain `#rrggbb` colour; anything else resets to the theme. */
    function plainColor(value) {
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '';
    }

    /** Read the persisted settings, falling back to defaults on any damage. */
    function readSettings() {
      try {
        const raw = window.localStorage.getItem(SETTINGS_KEY);
        if (raw === null) return { ...DEFAULT_SETTINGS };
        const parsed = JSON.parse(raw);
        const avatars = parsed?.avatars;
        const chatColors = {};
        const storedColors = parsed?.chatColors;
        if (storedColors !== null && typeof storedColors === 'object' && !Array.isArray(storedColors)) {
          for (const [sessionId, value] of Object.entries(storedColors)) {
            const color = plainColor(value);
            if (color !== '') chatColors[sessionId] = color;
          }
        }
        return {
          accent: plainColor(parsed?.accent),
          background: plainColor(parsed?.background),
          avatars: avatars === 'accent' || avatars === 'solid' ? avatars : 'hue',
          solid: plainColor(parsed?.solid) || DEFAULT_SETTINGS.solid,
          chatColors,
        };
      } catch {
        return { ...DEFAULT_SETTINGS };
      }
    }

    /** Persist the settings; a blocked storage write must not break the rail. */
    function saveSettings(settings) {
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        /* Private mode or a full quota: the rail keeps its in-memory choice. */
      }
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
      '.dsh-chat-rail-button:focus-visible{outline:2px solid var(--chat-rail-accent,var(--dsw-alias-brand-primary));outline-offset:2px}',
      '.dsh-chat-rail-button[data-current="true"]{box-shadow:0 0 0 2px var(--chat-rail-accent,var(--dsw-alias-brand-primary))}',
      '.dsh-chat-rail-dot{position:absolute;right:-1px;bottom:-1px;width:10px;height:10px;border-radius:999px;',
      'background:var(--dsw-alias-state-success-primary);border:2px solid var(--dsw-alias-bg-layer-1);pointer-events:none}',
      '.dsh-chat-rail-pin{position:absolute;left:-1px;top:-1px;width:9px;height:9px;border-radius:999px;',
      'background:var(--chat-rail-accent,var(--dsw-alias-brand-primary));border:2px solid var(--dsw-alias-bg-layer-1);pointer-events:none}',
      '.dsh-chat-rail-tip{position:absolute;left:calc(100% + 10px);top:50%;transform:translateY(-50%) translateX(-4px);',
      'opacity:0;pointer-events:none;white-space:nowrap;max-width:250px;overflow:hidden;text-overflow:ellipsis;',
      'padding:4px 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);',
      'background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);',
      'font:400 11px/1.45 var(--dsw-font-family-ui,system-ui,sans-serif);',
      'box-shadow:0 4px 14px rgb(0 0 0 / 18%);transition:opacity .1s ease,transform .1s ease;z-index:2}',
      '.dsh-chat-rail-item:hover .dsh-chat-rail-tip,.dsh-chat-rail-item:focus-within .dsh-chat-rail-tip{opacity:1;transform:translateY(-50%) translateX(0)}',
      '.dsh-chat-rail-where{color:var(--dsw-alias-label-secondary);font-size:10px;margin-left:6px}',
      '.dsh-chat-rail-settings{position:relative;display:flex;align-items:center;justify-content:center;',
      'width:100%;margin-top:2px;padding-top:6px;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dsh-chat-rail-gear{width:28px;height:28px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);',
      'background:transparent;color:var(--dsw-alias-label-secondary);display:flex;align-items:center;',
      'justify-content:center;cursor:pointer;padding:0}',
      '.dsh-chat-rail-gear:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-chat-rail-gear:focus-visible{outline:2px solid var(--chat-rail-accent,var(--dsw-alias-brand-primary));outline-offset:2px}',
      '.dsh-chat-rail-panel{position:absolute;left:calc(100% + 12px);bottom:0;width:268px;z-index:3;',
      'display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:12px;',
      'max-height:min(72vh,540px);overflow-y:auto;',
      'border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);',
      'color:var(--dsw-alias-label-primary);box-shadow:0 12px 32px rgb(0 0 0 / 28%);',
      'font:400 11px/1.4 var(--dsw-font-family-ui,system-ui,sans-serif)}',
      '.dsh-chat-rail-panel-title{font-weight:600;font-size:11px;letter-spacing:.02em}',
      '.dsh-chat-rail-panel-section{margin-top:2px;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l1);',
      'font-weight:600;font-size:11px;letter-spacing:.02em}',
      '.dsh-chat-rail-chat-label{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'color:var(--dsw-alias-label-secondary)}',
      '.dsh-chat-rail-field{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.dsh-chat-rail-field-label{color:var(--dsw-alias-label-secondary)}',
      '.dsh-chat-rail-swatches{display:flex;align-items:center;gap:4px}',
      '.dsh-chat-rail-color{width:30px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l1);',
      'border-radius:6px;background:transparent;cursor:pointer}',
      '.dsh-chat-rail-clear{width:22px;height:22px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;',
      'background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:0;font-size:12px;line-height:1}',
      '.dsh-chat-rail-clear:hover{color:var(--dsw-alias-label-primary)}',
      '.dsh-chat-rail-select{max-width:118px;height:24px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1);',
      'background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;padding:0 4px}',
      '.dsh-chat-rail-reset{margin-top:2px;border:0;border-radius:7px;background:transparent;',
      'color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer;padding:4px 6px;text-align:left}',
      '.dsh-chat-rail-reset:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}',
    ].join('');

    /** Slider glyph for the settings button; no icon dependency. */
    function SettingsIcon() {
      return h('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        'aria-hidden': 'true',
      },
        h('path', { d: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h12M20 17h0' }),
        h('circle', { cx: 15, cy: 7, r: 2 }),
        h('circle', { cx: 9, cy: 12, r: 2 }),
        h('circle', { cx: 18, cy: 17, r: 2 }));
    }

    /** One colour row: picker plus a "follow theme" reset. */
    function ColorField({ label, value, fallback, themeLabel, onChange, onClear }) {
      return h('label', { className: 'dsh-chat-rail-field' },
        h('span', { className: 'dsh-chat-rail-field-label' }, label),
        h('span', { className: 'dsh-chat-rail-swatches' },
          h('input', {
            className: 'dsh-chat-rail-color',
            type: 'color',
            value: value || fallback,
            'aria-label': label,
            onChange: (event) => onChange(event.target.value),
          }),
          h('button', {
            type: 'button',
            className: 'dsh-chat-rail-clear',
            title: themeLabel,
            'aria-label': themeLabel,
            onClick: onClear,
          }, '↺')));
    }

    /** The colour settings popover; rendered only while open. */
    function SettingsPanel({ settings, tr, update, reset, chats, setChatColor, resetChatColors }) {
      return h('div', {
        className: 'dsh-chat-rail-panel',
        role: 'dialog',
        'aria-label': tr('settings.title'),
      },
        h('div', { className: 'dsh-chat-rail-panel-title' }, tr('settings.title')),
        h(ColorField, {
          label: tr('settings.accent'),
          value: settings.accent,
          fallback: THEME_SWATCH.accent,
          themeLabel: tr('settings.theme'),
          onChange: (value) => update({ accent: value }),
          onClear: () => update({ accent: '' }),
        }),
        h(ColorField, {
          label: tr('settings.background'),
          value: settings.background,
          fallback: THEME_SWATCH.background,
          themeLabel: tr('settings.theme'),
          onChange: (value) => update({ background: value }),
          onClear: () => update({ background: '' }),
        }),
        h('label', { className: 'dsh-chat-rail-field' },
          h('span', { className: 'dsh-chat-rail-field-label' }, tr('settings.avatars')),
          h('select', {
            className: 'dsh-chat-rail-select',
            value: settings.avatars,
            'aria-label': tr('settings.avatars'),
            onChange: (event) => update({ avatars: event.target.value }),
          },
            h('option', { value: 'hue' }, tr('settings.avatarHue')),
            h('option', { value: 'accent' }, tr('settings.avatarAccent')),
            h('option', { value: 'solid' }, tr('settings.avatarSolid')))),
        settings.avatars === 'solid'
          ? h(ColorField, {
            label: tr('settings.solid'),
            value: settings.solid,
            fallback: DEFAULT_SETTINGS.solid,
            themeLabel: tr('settings.reset'),
            onChange: (value) => update({ solid: value }),
            onClear: () => update({ solid: DEFAULT_SETTINGS.solid }),
          })
          : null,
        h('div', { className: 'dsh-chat-rail-panel-section' }, tr('settings.icons')),
        chats.map((chat) => h('label', { key: chat.id, className: 'dsh-chat-rail-field' },
          h('span', { className: 'dsh-chat-rail-chat-label', title: chat.title }, chat.title),
          h('span', { className: 'dsh-chat-rail-swatches' },
            h('input', {
              className: 'dsh-chat-rail-color',
              type: 'color',
              value: settings.chatColors[chat.id] ?? chat.defaultColor,
              'aria-label': `${tr('settings.icons')}: ${chat.title}`,
              onChange: (event) => setChatColor(chat.id, event.target.value),
            }),
            h('button', {
              type: 'button',
              className: 'dsh-chat-rail-clear',
              title: tr('settings.iconDefault'),
              'aria-label': tr('settings.iconDefault'),
              onClick: () => setChatColor(chat.id, null),
            }, '↺')))),
        h('button', {
          type: 'button',
          className: 'dsh-chat-rail-reset',
          onClick: resetChatColors,
        }, tr('settings.iconsReset')),
        h('button', {
          type: 'button',
          className: 'dsh-chat-rail-reset',
          onClick: reset,
        }, tr('settings.reset')));
    }

    /** The rail overlay registered at `shell.overlay`. */
    function ChatRail(props) {
      const { sessionsStore, workspacesStore, openSession } = props;
      const tr = props.t ?? ((key, params) => fallbackTranslate(key, params));
      const sessions = useStoreValue(sessionsStore);
      const workspaces = useStoreValue(workspacesStore);

      const [settings, setSettings] = React.useState(readSettings);
      const [settingsOpen, setSettingsOpen] = React.useState(false);
      const railRef = React.useRef(null);

      React.useEffect(() => {
        if (!settingsOpen) return undefined;
        const close = (event) => {
          const root = railRef.current;
          if (root !== null && !root.contains(event.target)) setSettingsOpen(false);
        };
        const onKey = (event) => {
          if (event.key === 'Escape') setSettingsOpen(false);
        };
        document.addEventListener('pointerdown', close);
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('pointerdown', close);
          document.removeEventListener('keydown', onKey);
        };
      }, [settingsOpen]);

      const update = React.useCallback((patch) => {
        setSettings((previous) => {
          const next = { ...previous, ...patch };
          saveSettings(next);
          return next;
        });
      }, []);

      const reset = React.useCallback(() => {
        const next = { ...DEFAULT_SETTINGS };
        saveSettings(next);
        setSettings(next);
      }, []);

      const setChatColor = React.useCallback((sessionId, color) => {
        setSettings((previous) => {
          const chatColors = { ...previous.chatColors };
          if (color === null) delete chatColors[sessionId];
          else chatColors[sessionId] = color;
          const next = { ...previous, chatColors };
          saveSettings(next);
          return next;
        });
      }, []);

      const resetChatColors = React.useCallback(() => {
        setSettings((previous) => {
          const next = { ...previous, chatColors: {} };
          saveSettings(next);
          return next;
        });
      }, []);

      if (sessions === undefined || sessions === null || sessions.phase !== 'ready') return null;
      const ids = Array.isArray(sessions.ids) ? sessions.ids : [];
      const byId = sessions.byId ?? {};
      const archived = new Set(Array.isArray(workspaces?.archivedSessionIds) ? workspaces.archivedSessionIds : []);
      const pinnedIds = new Set(Array.isArray(workspaces?.pinnedSessionIds) ? workspaces.pinnedSessionIds : []);
      const workspaceRows = Array.isArray(workspaces?.items) ? workspaces.items : [];

      const workspaceOf = new Map();
      for (const workspace of workspaceRows) {
        for (const id of Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []) {
          workspaceOf.set(id, workspace);
        }
      }

      const current = Object.values(byId).find((row) => (row?.retainedBy?.mainView ?? 0) > 0)?.id;

      const known = [];
      for (const id of ids) {
        const row = byId[id];
        if (row === undefined || row === null) continue;
        if (row.origin === 'subagent' || row.blank === true || archived.has(row.id)) continue;
        known.push(row);
      }
      known.sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0));

      const isPinned = (row) => pinnedIds.has(row.id) || row.pinned === true;
      const pinnedRows = known.filter(isPinned);
      const otherRows = known.filter((row) => !isPinned(row));

      // A pinned Session may be older than the loaded recent window; keep a
      // synthetic entry so the rail can still open it by id.
      const knownIds = new Set(known.map((row) => row.id));
      const pinnedPlaceholders = [...pinnedIds]
        .filter((id) => !knownIds.has(id) && !archived.has(id))
        .map((id) => ({ id, displayTitle: id, updatedAt: 0, placeholder: true }));

      const rows = pinnedRows.concat(pinnedPlaceholders).concat(otherRows).slice(0, MAX_CHATS);
      if (rows.length === 0) return null;

      const accent = settings.accent || 'var(--dsw-alias-brand-primary)';
      const avatarBackground = (row) => {
        const custom = settings.chatColors[row.id];
        if (custom !== undefined) return custom;
        if (settings.avatars === 'accent') return accent;
        if (settings.avatars === 'solid') return settings.solid;
        return `hsl(${hueOf(row.id)} 42% 33%)`;
      };
      const chatChoices = rows.map((row) => ({
        id: row.id,
        title: row.displayTitle ?? row.id,
        defaultColor: hslToHex(hueOf(row.id), 42, 33),
      }));
      const railStyle = {
        '--chat-rail-accent': accent,
        ...(settings.background === '' ? {} : { background: settings.background }),
      };

      return h('div', {
        ref: railRef,
        className: 'dsh-chat-rail',
        role: 'navigation',
        'aria-label': tr('rail.label'),
        style: railStyle,
      },
        h('style', { key: 'dsh-chat-rail-style' }, styles),
        rows.map((row) => {
          const title = row.displayTitle ?? row.id;
          const workspace = workspaceOf.get(row.id);
          const where = workspace === undefined
            ? ''
            : (workspace.title ?? baseName(workspace.path));
          const pinned = isPinned(row);
          const isCurrent = row.id === current;
          const open = () => openSession(row.id);
          return h('div', {
            key: row.id,
            className: 'dsh-chat-rail-item',
            'data-pinned': pinned ? 'true' : 'false',
          },
            h('button', {
              type: 'button',
              className: 'dsh-chat-rail-button',
              'data-current': isCurrent ? 'true' : 'false',
              'aria-current': isCurrent ? 'true' : undefined,
              'aria-label': tr('rail.open', { title }),
              onClick: open,
              style: { background: avatarBackground(row) },
            }, initialsOf(title, row.id)),
            pinned
              ? h('span', {
                className: 'dsh-chat-rail-pin',
                'aria-hidden': 'true',
                title: tr('rail.pinned'),
              })
              : null,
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
                : h('span', { className: 'dsh-chat-rail-where' }, where),
              pinned
                ? h('span', { className: 'dsh-chat-rail-where' }, tr('rail.pinned'))
                : null));
        }),
        h('div', { key: 'dsh-chat-rail-settings', className: 'dsh-chat-rail-settings' },
          h('button', {
            type: 'button',
            className: 'dsh-chat-rail-gear',
            'aria-label': tr('settings.title'),
            'aria-expanded': settingsOpen ? 'true' : 'false',
            onClick: () => setSettingsOpen((open) => !open),
          }, h(SettingsIcon, null)),
          settingsOpen
            ? h(SettingsPanel, {
              settings,
              tr,
              update,
              reset,
              chats: chatChoices,
              setChatColor,
              resetChatColors,
            })
            : null));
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
