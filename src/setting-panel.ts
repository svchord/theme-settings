import { Dialog } from 'siyuan';
import type { SettingItem } from './setting-items';

/**
 * 面板外壳。
 *
 * 桌面：复刻思源设置弹窗——.config__panel 里左侧 228px 页签栏 + 右侧内容区。
 * 移动：复刻移动端的全屏抽屉（.side-panel--all），从右滑入，顶部工具栏带返回箭头。
 *
 * 页签由主题配置决定（theme-setting.json 的 tabs），面板只负责渲染。
 */
/** 一个分组：对应原生的 .config-group（标题 + 一组行）。 */
export interface PanelGroup {
  id?: string;
  title?: string;
  items: SettingItem[];
}

export interface PanelTab {
  id: string;
  title: string;
  icon?: string;
  groups: PanelGroup[];
}

export interface SettingPanelOptions {
  /** 侧栏顶部标题。 */
  title: string;
  searchPlaceholder?: string;
}

/** 按思源的前端标识判断：桌面窗口拖窄了仍是桌面布局，只有移动端才用抽屉。 */
export function isMobileFrontend(): boolean {
  const frontend = document.documentElement.getAttribute('data-frontend');
  if (frontend) return frontend.includes('mobile');
  return window.matchMedia('(max-width: 720px)').matches;
}

const DEFAULT_ICON = 'iconTheme';

export class SettingPanel {
  private tabs: PanelTab[] = [];
  private dialog: Dialog | null = null;
  private drawer: HTMLElement | null = null;
  private sideList: HTMLElement | null = null;
  private panes = new Map<string, HTMLElement>();
  private active: string | null = null;

  constructor(private readonly options: SettingPanelOptions) {}

  setTabs(tabs: PanelTab[]): void {
    this.tabs = tabs;
  }

  /** 每次打开重建 DOM：配置可能已经变了，旧节点不能复用。 */
  open(): void {
    this.destroy();
    if (isMobileFrontend()) this.openMobile();
    else this.openDesktop();
  }

  destroy(): void {
    this.dialog?.destroy();
    this.dialog = null;
    this.drawer?.remove();
    this.drawer = null;
    this.sideList = null;
    this.panes.clear();
    this.active = null;
  }

  private openDesktop(): void {
    const panel = document.createElement('div');
    panel.className = 'fn__flex-1 fn__flex config__panel';
    panel.style.cssText = 'overflow:hidden;position:relative';
    panel.append(this.buildSide(), this.buildPanels());

    this.dialog = new Dialog({
      // 原生设置弹窗没有可见标题栏，靠 .b3-dialog__body 撑满。
      title: '',
      content: '<div></div>',
      width: 'min(1120px, 92vw)',
      height: '80vh',
    });

    const body = this.dialog.element.querySelector<HTMLElement>('.b3-dialog__body');
    if (body) {
      body.textContent = '';
      body.append(panel);
    }
    // 主题常把 .b3-dialog__container 限到 560px；宿主的设置页也是靠内联样式放宽的。
    const container = this.dialog.element.querySelector<HTMLElement>('.b3-dialog__container');
    if (container) container.style.maxWidth = '1280px';
    this.dialog.element.setAttribute('data-key', 'dialog-theme-setting');
  }

  private openMobile(): void {
    const drawer = document.createElement('div');
    drawer.className = 'side-panel side-panel--all fn__flex-column';
    drawer.style.cssText = 'transform:translateX(100%);z-index:12;transition:transform .15s cubic-bezier(0,0,0.2,1)';

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar toolbar--border';
    toolbar.innerHTML =
      '<svg class="toolbar__icon"><use xlink:href="#iconLeft"></use></svg>' +
      '<span class="toolbar__text"></span>' +
      '<svg class="toolbar__icon" data-search-toggle><use xlink:href="#iconSearch"></use></svg>';
    const toolbarText = toolbar.querySelector('.toolbar__text');
    if (toolbarText) toolbarText.textContent = this.options.title;

    const main = document.createElement('div');
    main.className = 'fn__flex-1';
    main.style.cssText = 'display:flex;flex-direction:column;min-height:0';

    const config = document.createElement('div');
    config.className = 'config config--mobile config--mobile-items';
    config.dataset.settingTab = this.tabs[0]?.id ?? 'theme';
    config.style.flex = '1';
    config.style.minHeight = '0';

    // 移动端没有页签栏，按顺序把所有页签的所有分组摊平渲染；分组标题用配置里的。
    for (const tab of this.tabs) {
      for (const group of tab.groups) config.append(this.buildGroup(group));
    }
    main.append(config);

    drawer.append(toolbar, main);
    document.body.append(drawer);
    this.drawer = drawer;
    requestAnimationFrame(() => {
      drawer.style.transform = 'translateX(0)';
    });

    const close = () => {
      drawer.style.transform = 'translateX(100%)';
      window.setTimeout(() => {
        drawer.remove();
        if (this.drawer === drawer) this.drawer = null;
      }, 160);
    };
    toolbar.querySelector('.toolbar__icon')?.addEventListener('click', close);

    // 搜索走工具栏：点右上角图标把标题换成输入框，再点一次还原。
    const toggle = toolbar.querySelector<SVGElement>('[data-search-toggle]');
    const searchIcon = toggle?.querySelector('use');
    let search: HTMLInputElement | null = null;
    toggle?.addEventListener('click', () => {
      if (search) {
        search.remove();
        search = null;
        if (toolbarText) toolbarText.classList.remove('fn__none');
        searchIcon?.setAttribute('xlink:href', '#iconSearch');
        this.filterMobile(config, '');
        return;
      }
      search = document.createElement('input');
      search.className = 'b3-text-field fn__flex-1';
      search.placeholder = this.options.searchPlaceholder ?? '';
      search.spellcheck = false;
      search.style.cssText = 'margin:0 8px;height:32px';
      search.addEventListener('input', () => this.filterMobile(config, search?.value ?? ''));
      if (toolbarText) toolbarText.classList.add('fn__none');
      toolbar.insertBefore(search, toggle ?? null);
      searchIcon?.setAttribute('xlink:href', '#iconCloseRound');
      search.focus();
    });
  }

  private buildSide(): HTMLElement {
    const side = document.createElement('div');
    side.className = 'config__side b3-list b3-list--background';

    const head = document.createElement('div');
    head.className = 'config__tab-head';

    const title = document.createElement('div');
    title.className = 'config__tab-title resize__move';
    title.innerHTML =
      '<svg class="b3-list-item__graphic"><use xlink:href="#' +
      DEFAULT_ICON +
      '"></use></svg><span class="b3-list-item__text"></span>';
    const titleText = title.querySelector('.b3-list-item__text');
    if (titleText) titleText.textContent = this.options.title;

    const search = document.createElement('input');
    search.className = 'b3-text-field fn__block';
    search.placeholder = this.options.searchPlaceholder ?? '';
    search.spellcheck = false;
    search.addEventListener('input', () => this.filter(search.value));

    head.append(title, search);

    const list = document.createElement('ul');
    list.className = 'config__tab-scroll';
    list.tabIndex = -1;

    for (const tab of this.tabs) {
      const item = document.createElement('li');
      item.className = 'b3-list-item';
      item.dataset.name = tab.id;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.innerHTML =
        '<svg class="b3-list-item__graphic"><use xlink:href="#' +
        (tab.icon ?? DEFAULT_ICON) +
        '"></use></svg><span class="b3-list-item__text"></span>';
      const label = item.querySelector('.b3-list-item__text');
      if (label) label.textContent = tab.title;
      item.addEventListener('click', () => this.activate(tab.id));
      list.append(item);
    }

    side.append(head, list);
    this.sideList = list;

    const first = this.tabs[0]?.id;
    if (first) window.requestAnimationFrame(() => this.activate(first));
    return side;
  }

  private buildPanels(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'config__tab-wrap';

    for (const tab of this.tabs) {
      const pane = document.createElement('div');
      pane.className = 'config__tab-container fn__none';
      pane.dataset.name = tab.id;

      tab.groups.forEach((group, index) => {
        const element = this.buildGroup(group);
        element.classList.add('config-group');
        if (index === 0) element.classList.add('config-group--first');
        if (index === tab.groups.length - 1) element.classList.add('config-group--last');
        pane.append(element);
      });

      wrap.append(pane);
      this.panes.set(tab.id, pane);
    }

    return wrap;
  }

  private activate(id: string): void {
    if (this.active === id) return;
    this.active = id;
    for (const [tabId, pane] of this.panes) pane.classList.toggle('fn__none', tabId !== id);
    for (const item of Array.from(this.sideList?.children ?? []) as HTMLElement[]) {
      item.classList.toggle('b3-list-item--focus', item.dataset.name === id);
    }
  }

  /** 一个分组：与原生同构，group > (config-title + config-items)。 */
  private buildGroup(group: PanelGroup): HTMLElement {
    const element = document.createElement('div');
    element.className = 'config-group';
    if (group.id) element.dataset.configGroupId = group.id;
    if (group.title) {
      const title = document.createElement('div');
      title.className = 'config-title';
      title.textContent = group.title;
      element.append(title);
    }
    element.append(this.buildItems(group.items));
    return element;
  }

  private buildItems(source: SettingItem[]): HTMLElement {
    const items = document.createElement('div');
    items.className = 'config-items';
    for (const item of source) items.append(buildRow(item));
    return items;
  }

  /** 移动端：过滤所有分组的行，整组都被过滤掉时连标题一起隐藏。 */
  private filterMobile(root: HTMLElement, keyword: string): void {
    const needle = keyword.trim().toLowerCase();
    for (const group of Array.from(root.querySelectorAll<HTMLElement>('.config-group'))) {
      let visible = 0;
      for (const row of Array.from(group.querySelectorAll<HTMLElement>('.config-item'))) {
        const text = row.textContent?.toLowerCase() ?? '';
        const hit = !needle || text.includes(needle);
        row.classList.toggle('fn__none', !hit);
        if (hit) visible += 1;
      }
      group.classList.toggle('fn__none', visible === 0);
    }
  }

  /** 搜索只过滤当前页签，和原生设置页一致。 */
  private filter(keyword: string): void {
    const needle = keyword.trim().toLowerCase();
    const pane = this.active ? this.panes.get(this.active) : null;
    for (const row of Array.from(pane?.querySelectorAll<HTMLElement>('.config-item') ?? [])) {
      const text = row.textContent?.toLowerCase() ?? '';
      row.classList.toggle('fn__none', Boolean(needle) && !text.includes(needle));
    }
  }
}

/** 行结构照抄宿主的 config-item：main 包住标题与说明，控件是兄弟节点。 */
function buildRow(item: SettingItem): HTMLElement {
  const row = document.createElement(item.type === 'switch' ? 'label' : 'div');
  row.className = 'fn__flex b3-label config-item';

  const main = document.createElement('div');
  main.className = 'fn__flex-1 config-item__main';

  const name = document.createElement('div');
  name.className = 'config-name';
  name.innerHTML = item.title;
  main.append(name);

  if (item.description) {
    const desc = document.createElement('div');
    desc.className = 'b3-label__text';
    desc.innerHTML = item.description;
    main.append(desc);
  }

  const space = document.createElement('span');
  space.className = 'fn__space';

  row.append(main, space);
  if (item.createActionElement) row.append(item.createActionElement());
  return row;
}
