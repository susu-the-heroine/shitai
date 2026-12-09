/**
 * 识胎 · DSH 浏览器半端
 * 侧边栏一个小金圈「胎」，点进去 iframe 到本地识胎 UI。
 * 注册方式抄识海：client bundle 是自注册脚本，不是 ESM。
 */
window.__ModuleLoader__.load({
  id: 'shitai-dsh',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const ID = 'shitai-dsh'
    const SRC = '/shitai/ui'
    const GOLD = '#c8b282'

    function Shell({ height }) {
      return h('div', {
        style: { display: 'flex', flexDirection: 'column', width: '100%', height, minHeight: 320, boxSizing: 'border-box' },
      },
      h('div', {
        style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: 'var(--dsw-alias-text-secondary, #7d8ea6)', flex: '0 0 auto', padding: '0 2px 8px' },
      },
      h('span', null, '识胎 · 本地身份 daemon'),
      h('a', { href: SRC, target: '_blank', rel: 'noreferrer', style: { color: GOLD, textDecoration: 'none' } }, '新窗口打开 ↗')),
      h('div', { style: { flex: 1, minHeight: 0, borderRadius: 12, overflow: 'hidden', border: '1px solid rgba(120,180,240,.18)', background: '#05080d' } },
        h('iframe', { src: SRC, title: '识胎', style: { width: '100%', height: '100%', border: 0, display: 'block' } })))
    }

    function MainPage() { return h(Shell, { height: '100%' }) }
    function SettingsPanel() { return h(Shell, { height: 'calc(100vh - 170px)' }) }

    function Icon({ size = 20, active }) {
      const s = Number(size) || 20
      return h('div', {
        style: {
          width: s, height: s, borderRadius: Math.round(s * 0.3),
          border: '1.5px solid ' + GOLD, background: 'rgba(200,178,130,.10)',
          color: GOLD, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: Math.max(10, Math.round(s * 0.52)), lineHeight: 1,
          fontFamily: '"Noto Serif SC","SimSun",serif',
          opacity: active ? 1 : 0.78, boxSizing: 'border-box',
        },
      }, '胎')
    }

    function safe(label, fn) { try { fn() } catch (e) { console.warn('[shitai] ' + label + ' 注册失败', e) } }

    return {
      inject: ['slots'],
      apply(ctx) {
        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) { console.warn('[shitai] 拿不到 slots'); return }
        safe('sidebar.panellist', () => slots.inject('sidebar.panellist', () =>
          slots.register({ name: 'sidebar.panellist', id: ID, order: 7, label: '识胎' }, () => h(Icon))))
        safe('main', () => slots.inject('main', () =>
          slots.register({ name: 'main', key: ID }, () => h(MainPage))))
        safe('settings.section', () => slots.inject('settings.section', () =>
          slots.register({ name: 'settings.section', id: ID, order: 42, label: '识胎' }, () => h(SettingsPanel))))
      },
    }
  },
})
