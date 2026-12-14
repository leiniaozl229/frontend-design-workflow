import { inject, type InjectionKey, type Ref } from 'vue'
import type { ScreenSpec } from './flows'

export type CanvasEnterPlayHandler = (featureId: string, screen: ScreenSpec) => void

export interface DemoShellCanvasBridge {
  activeFeatureId: Ref<string>
  focusedScreenId: Ref<string | null>
  focusTick: Ref<number>
  zoomOutFromScreenId: Ref<string | null>
  clearZoomOut: () => void
  syncFocusedScreen: (screenId: string | null) => void
  playScreen: (featureId: string, screen: ScreenSpec) => void
  registerCanvasEnterPlay: (handler: CanvasEnterPlayHandler | null) => void
}

export const DEMO_SHELL_KEY: InjectionKey<DemoShellCanvasBridge> = Symbol('DemoShell')

export function useDemoShell() {
  return inject(DEMO_SHELL_KEY, null)
}
