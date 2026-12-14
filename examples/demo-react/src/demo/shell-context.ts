import { createContext, useContext } from 'react'
import type { ScreenSpec } from './flows'

export type CanvasEnterPlayHandler = (featureId: string, screen: ScreenSpec) => void

export interface DemoShellCanvasBridge {
  activeFeatureId: string
  focusedScreenId: string | null
  focusTick: number
  zoomOutFromScreenId: string | null
  clearZoomOut: () => void
  syncFocusedScreen: (screenId: string | null) => void
  playScreen: (featureId: string, screen: ScreenSpec) => void
  registerCanvasEnterPlay: (handler: CanvasEnterPlayHandler | null) => void
}

export const DemoShellContext = createContext<DemoShellCanvasBridge | null>(null)

export function useDemoShell() {
  return useContext(DemoShellContext)
}
