import { Dialog } from 'siyuan';
import { withoutEmptyGroups } from './tabs';

/**
 * 面板外壳。
 *
 * 桌面：复刻思源设置弹窗——.config__panel 里左侧页签栏 + 右侧内容区。
 * 移动：复刻移动端的全屏抽屉（.side-panel--all），从右滑入，顶部工具栏带返回箭头。
 */
export interface PanelGroup {
  id?: string;
  title?: string;
  items: HTMLElement[];
}

export interface PanelTab {
  id: string;
  title: string;
  icon?: string;
  groups: PanelGroup[];
}

export interface SettingPanelOptions {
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
  private searchTerm = '';

  constructor(private readonly options: SettingPanelOptions) {}

  setTabs(tabs: PanelTab[]): void {
    this.tabs = withoutEmptyGroups(tabs);
  }

  /**
   * 必须验活，不能只看引用：Dialog 被用户关掉时是思源自己 destroy 的，我们手上
   * 那个实例还留着，只看引用会永远认为面板开着，之后任何一次 refresh 都会把它
   * 重新建出来——表现就是「没点它自己弹出来」。
   */
  isOpen(): boolean {
    return Boolean(this.dialog?.element?.isConnected || this.drawer?.isConnected);
  }

  /** 面板已打开时按新的 tabs 重建内容。 */
  refresh(): void {
    if (this.isOpen()) this.open();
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
    this.searchTerm = '';
  }

  private openDesktop(): void {
    const panel = document.createElement('div');
    panel.className = 'fn__flex-1 fn__flex config__panel';
    panel.style.cssText = 'overflow:hidden;position:relative';
    panel.append(this.buildSide(), this.buildPanels());

    const dialog = new Dialog({
      title: '',
      content: '<div></div>',
      width: 'min(1120px, 92vw)',
      height: '90vh',
      /* 用户关掉面板时清掉引用，配合 isOpen 的验活一起兜底。 */
      destroyCallback: () => {
        if (this.dialog === dialog) this.dialog = null;
      },
    });
    this.dialog = dialog;

    const body = this.dialog.element.querySelector<HTMLElement>('.b3-dialog__body');
    if (body) {
      body.textContent = '';
      body.append(panel);
    }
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

    const toggle = toolbar.querySelector<SVGElement>('[data-search-toggle]');
    const searchIcon = toggle?.querySelector('use');
    let search: HTMLDivElement | null = null;
    toggle?.addEventListener('click', () => {
      if (search) {
        search.remove();
        search = null;
        if (toolbarText) toolbarText.classList.remove('fn__none');
        searchIcon?.setAttribute('xlink:href', '#iconSearch');
        this.filterMobile(config, '');
        return;
      }
      // 复用宿主主菜单搜索栏的 DOM 结构（.mobile-main-menu__search > input），
      // 主题对搜索栏的样式和放大镜图标才能一并作用到这里。
      search = document.createElement('div');
      search.className = 'mobile-main-menu__search';
      const input = document.createElement('input');
      input.className = 'b3-text-field fn__block';
      input.placeholder = this.options.searchPlaceholder ?? '';
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.addEventListener('input', () => this.filterMobile(config, input.value));
      search.append(input);
      if (toolbarText) toolbarText.classList.add('fn__none');
      toolbar.insertBefore(search, toggle ?? null);
      searchIcon?.setAttribute('xlink:href', '#iconCloseRound');
      input.focus();
    });
  }

  private buildSide(): HTMLElement {
    const side = document.createElement('div');
    side.className = 'config__side b3-list b3-list--background';

    const head = document.createElement('div');
    head.className = 'config__tab-head';

    const title = document.createElement('div');
    title.className = 'config__tab-title resize__move';
    const titleIcon = createIcon(DEFAULT_ICON);
    const titleText = document.createElement('span');
    titleText.className = 'b3-list-item__text';
    titleText.textContent = this.options.title;
    title.append(titleIcon, titleText);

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
      const label = document.createElement('span');
      label.className = 'b3-list-item__text';
      label.textContent = tab.title;
      item.append(createIcon(tab.icon ?? DEFAULT_ICON), label);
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

    // 宿主在内容区顶部放一条拖动条，弹窗才能被拖动；缺了它内容会整体上移。
    const anchor = document.createElement('div');
    anchor.className = 'config__drag-anchor';
    const drag = document.createElement('div');
    drag.className = 'config__drag resize__move';
    anchor.append(drag);
    wrap.append(anchor);

    for (const tab of this.tabs) {
      const pane = document.createElement('div');
      pane.className = 'config__tab-container fn__none';
      pane.dataset.name = tab.id;

      tab.groups.forEach((group, index) => {
        const element = this.buildGroup(group);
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
    this.filter(this.searchTerm);
  }

  /** 一个分组：与原生同构，group > (config-title + config-items 卡片)。 */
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
    const items = document.createElement('div');
    items.className = 'config-items';
    items.append(...group.items);
    element.append(items);
    return element;
  }

  /** 移动端：过滤所有分组的行，整组都被过滤掉时连标题一起隐藏。 */
  private filterMobile(root: HTMLElement, keyword: string): void {
    const needle = keyword.trim().toLowerCase();
    for (const group of Array.from(root.querySelectorAll<HTMLElement>('.config-group'))) {
      let visible = 0;
      for (const row of Array.from(group.querySelectorAll<HTMLElement>('.config-item'))) {
        const text = row.textContent?.toLowerCase() ?? '';
        const hit = !needle || text.includes(needle);
        row.classList.toggle('theme-settings-filtered', !hit);
        if (hit && !row.classList.contains('fn__none')) visible += 1;
      }
      group.classList.toggle('fn__none', visible === 0);
    }
  }

  /** 搜索只过滤当前页签，和原生设置页一致。 */
  private filter(keyword: string): void {
    this.searchTerm = keyword;
    const needle = keyword.trim().toLowerCase();
    const pane = this.active ? this.panes.get(this.active) : null;
    for (const row of Array.from(pane?.querySelectorAll<HTMLElement>('.config-item') ?? [])) {
      const text = row.textContent?.toLowerCase() ?? '';
      row.classList.toggle('theme-settings-filtered', Boolean(needle) && !text.includes(needle));
    }
  }
}

function createIcon(id: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('b3-list-item__graphic');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${id}`);
  use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', `#${id}`);
  svg.append(use);
  return svg;
}
