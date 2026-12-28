export type SidebarKeyHelpRow = { keys: string; description: string };

export declare const SIDEBAR_KEYS: { enter: { metaKey: boolean; shiftKey: boolean; key: string } };

export declare const SIDEBAR_HELP: SidebarKeyHelpRow[];

export declare function paneLinks(nav: HTMLElement): HTMLElement[];

export declare function createSidebarKeyHandler(options: {
  navRef: { current: HTMLElement | null };
  // Stable outside-pane focus target for Escape; AdminTabs supplies it.
  getEscapeTarget?: (nav: HTMLElement) => HTMLElement | null;
  onFocusChange?: (focused: boolean) => void;
}): { handle: (event: KeyboardEvent) => void; reset: () => void };