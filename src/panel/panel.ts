import { motionTiming } from '../features/motion';
import { Dialog } from 'siyuan';
import { disposeColorPicker } from './color-panel';
import { disposeSwatchColorPicker } from './swatch-color';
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
  private finishDrawer?: () => void;
  private drawer: HTMLElement | null = null;
  private sideList: HTMLElement | null = null;
  private searchInput: HTMLInputElement | null = null;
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

  /**
   * 只在面板已经打开时原地重绘内容。
   *
   * 这里**不能**建面板：refresh 的触发源是主题变化、明暗切换、插件数据变化这些
   * 和「用户想打开面板」无关的事件。只有 open() 会创建面板，而 open() 只有顶栏
   * 图标和命令面板两个显式入口——保证面板不会自己冒出来。
   */
  refresh(): void {
    if (!this.isOpen()) return;
    disposeColorPicker();
    disposeSwatchColorPicker();
    if (this.dialog) this.renderDesktop(this.dialog.element);
    else if (this.drawer) this.renderMobile(this.drawer);
  }

  /** 唯一的面板创建入口。每次打开重建 DOM：配置可能已经变了，旧节点不能复用。 */
  open(): void {
    this.destroy();
    if (isMobileFrontend()) this.openMobile();
    else this.openDesktop();
  }

  destroy(): void {
    disposeColorPicker();
    disposeSwatchColorPicker();
    this.dialog?.destroy();
    this.dialog = null;
    this.finishDrawer?.();
    this.drawer?.remove();
    this.drawer = null;
    this.sideList = null;
    this.panes.clear();
    this.active = null;
    this.searchTerm = '';
  }

  private openDesktop(): void {
    const dialog = new Dialog({
      title: '',
      content: '<div></div>',
      width: 'min(1120px, 92vw)',
      height: '90vh',
      /* 用户关掉面板时清掉引用，配合 isOpen 的验活一起兜底。 */
      destroyCallback: () => {
        if (this.dialog === dialog) {
          disposeColorPicker();
          disposeSwatchColorPicker();
          this.dialog = null;
        }
      },
    });
    this.dialog = dialog;

    const container = dialog.element.querySelector<HTMLElement>('.b3-dialog__container');
    if (container) container.style.maxWidth = '1280px';
    dialog.element.setAttribute('data-key', 'dialog-theme-setting');
    this.renderDesktop(dialog.element);
  }

  /** 桌面：把内容画进（新建的或已有的）Dialog 里。刷新时复用同一个 Dialog。 */
  private renderDesktop(host: HTMLElement): void {
    const body = host.querySelector<HTMLElement>('.b3-dialog__body');
    if (!body) return;

    /* 刷新要保住当前页签和搜索词，否则换个明暗面板就跳回第一个页签。 */
    const active = this.tabs.some((tab) => tab.id === this.active) ? this.active : this.tabs[0]?.id;
    const term = this.searchTerm;
    this.panes.clear();
    this.sideList = null;
    this.active = null;

    const panel = document.createElement('div');
    panel.className = 'fn__flex-1 fn__flex config__panel';
    panel.style.cssText = 'overflow:hidden;position:relative';
    panel.append(this.buildSide(), this.buildPanels());

    body.textContent = '';
    body.append(panel);

    if (active) this.activate(active);
    if (term && this.searchInput) {
      this.searchInput.value = term;
      this.filter(term);
    }
  }

  private openMobile(): void {
    const drawer = document.createElement('div');
    drawer.className = 'side-panel side-panel--all fn__flex-column';
    drawer.style.cssText = 'transform:translateX(100%);transition:none';
    const siyuan = window.siyuan;
    drawer.style.zIndex = siyuan && typeof siyuan.zIndex === 'number' ? String(++siyuan.zIndex) : '30';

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
    config.style.flex = '1';
    config.style.minHeight = '0';
    this.fillMobile(config);
    main.append(config);

    drawer.append(toolbar, main);
    document.body.append(drawer);
    this.drawer = drawer;
    const timing = (open: boolean) => {
      const { duration, easing } = motionTiming(getComputedStyle(drawer), open ? 'default-spatial' : 'fast-effects');
      drawer.style.transition = duration ? `transform ${duration}ms ${easing}` : 'none';
      drawer.style.transform = open ? 'translateX(0)' : 'translateX(100%)';
      return duration;
    };
    // 先提交初始位置，立即返回时就不会被尚未执行的进场帧重新打开。
    void drawer.offsetWidth;
    timing(true);

    const close = () => {
      if (this.finishDrawer) return;
      disposeColorPicker();
      disposeSwatchColorPicker();
      drawer.inert = true;
      const duration = timing(false);
      let timer: number;
      const finish = () => {
        drawer.removeEventListener('transitionend', onEnd);
        document.removeEventListener('keydown', onKeyDown, true);
        window.clearTimeout(timer);
        drawer.remove();
        if (this.drawer === drawer) this.drawer = null;
        this.finishDrawer = undefined;
      };
      const onEnd = (event: TransitionEvent) => {
        if (event.target === drawer && event.propertyName === 'transform') finish();
      };
      if (!duration) return finish();
      this.finishDrawer = finish;
      drawer.addEventListener('transitionend', onEnd);
      timer = window.setTimeout(finish, duration + 50);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKeyDown, true);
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

  /** 移动端：所有页签的分组按标题平铺进同一滚动列表（配合主题 .side-panel--all 样式），刷新复用抽屉。 */
  private renderMobile(host: HTMLElement): void {
    const config = host.querySelector<HTMLElement>('.config--mobile');
    if (config) this.fillMobile(config);
    this.refreshFilter();
  }

  refreshFilter(): void {
    if (this.drawer) {
      const config = this.drawer.querySelector<HTMLElement>('.config--mobile');
      const search = this.drawer.querySelector<HTMLInputElement>('.mobile-main-menu__search input');
      if (config) this.filterMobile(config, search?.value ?? '');
    } else this.filter(this.searchTerm);
  }

  private fillMobile(config: HTMLElement): void {
    config.textContent = '';
    for (const tab of this.tabs) {
      for (const group of tab.groups) config.append(this.buildGroup(group));
    }
    syncGroupEdges(config);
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
    this.searchInput = search;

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
    /* 首屏由 renderDesktop 显式 activate：刷新时要回到用户当时那一页，不能无条件
     * 切回第一个页签，所以这里不自己排 rAF。 */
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

      for (const group of tab.groups) pane.append(this.buildGroup(group));

      syncGroupEdges(pane);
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

  /** 移动端：过滤所有分组的行，分组可见性与首尾标记统一交给 syncGroupEdges。 */
  private filterMobile(root: HTMLElement, keyword: string): void {
    const needle = keyword.trim().toLowerCase();
    for (const row of Array.from(root.querySelectorAll<HTMLElement>('.config-item'))) {
      const text = row.textContent?.toLowerCase() ?? '';
      row.classList.toggle('theme-settings-filtered', Boolean(needle) && !text.includes(needle));
    }
    syncGroupEdges(root);
  }

  /** 搜索只过滤当前页签，和原生设置页一致。 */
  private filter(keyword: string): void {
    this.searchTerm = keyword;
    const needle = keyword.trim().toLowerCase();
    const pane = this.active ? this.panes.get(this.active) : null;
    if (!pane) return;
    for (const row of Array.from(pane.querySelectorAll<HTMLElement>('.config-item'))) {
      const text = row.textContent?.toLowerCase() ?? '';
      row.classList.toggle('theme-settings-filtered', Boolean(needle) && !text.includes(needle));
    }
    syncGroupEdges(pane);
  }
}

/** 维护可见分组的显隐与首/尾标记：showWhen 或搜索藏掉首组后，下一个可见组仍拿组首间距。 */
function syncGroupEdges(container: HTMLElement): void {
  const groups = Array.from(container.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el.classList.contains('config-group')
  );
  const visible = groups.filter((group) => {
    const items = group.querySelector(':scope > .config-items');
    const hasVisible = Array.from(items?.children ?? []).some(
      (row) =>
        row instanceof HTMLElement &&
        !row.classList.contains('fn__none') &&
        !row.classList.contains('theme-settings-filtered')
    );
    group.classList.toggle('fn__none', !hasVisible);
    return hasVisible;
  });
  for (const group of groups) {
    group.classList.toggle('config-group--first', group === visible[0]);
    group.classList.toggle('config-group--last', group === visible[visible.length - 1]);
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
