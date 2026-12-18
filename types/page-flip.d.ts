// page-flip 2.0.7 ships no type declarations for its browser build; the part the beta itinerary uses.
declare module 'page-flip' {
  export interface PageFlipSettings {
    width: number
    height: number
    size?: 'fixed' | 'stretch'
    minWidth?: number
    maxWidth?: number
    minHeight?: number
    maxHeight?: number
    showCover?: boolean
    usePortrait?: boolean
    mobileScrollSupport?: boolean
    maxShadowOpacity?: number
    flippingTime?: number
    autoSize?: boolean
  }
  export interface PageFlipPage {
    setDensity(density: 'soft' | 'hard'): void
  }
  export class PageFlip {
    constructor(element: HTMLElement, settings: PageFlipSettings)
    loadFromHTML(items: NodeListOf<HTMLElement> | HTMLElement[]): void
    flipNext(): void
    flipPrev(): void
    flip(page: number): void
    turnToPage(page: number): void
    getPageCount(): number
    getPage(index: number): PageFlipPage | undefined
    getCurrentPageIndex(): number
    getOrientation(): 'portrait' | 'landscape'
    on(event: 'flip' | 'changeOrientation' | 'changeState', callback: (e: { data: unknown }) => void): void
    update(): void
    destroy(): void
  }
}
