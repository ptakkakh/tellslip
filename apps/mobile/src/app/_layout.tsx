import '../global.css'

import { useFonts } from 'expo-font'
import * as Notifications from 'expo-notifications'
import { Stack, router } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { setStatusBarStyle } from 'expo-status-bar'
import { useEffect } from 'react'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { routeFor, setUpNotifications } from '@/tellslip/notify'
import { color } from '@/tellslip/theme'
import { Notices } from '@/tellslip/ui'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  // The brand's faces, cut from the variable fonts at fixed widths and weights
  // (assets/fonts, OFL): Archivo Expanded 780, Atkinson Hyperlegible Next and Mono.
  const [fontsLoaded, fontError] = useFonts({
    Archivo_Expanded780: require('../../assets/fonts/Archivo-Expanded780.ttf'),
    AtkinsonNext_400: require('../../assets/fonts/AtkinsonHyperlegibleNext-400.ttf'),
    AtkinsonNext_500: require('../../assets/fonts/AtkinsonHyperlegibleNext-500.ttf'),
    AtkinsonNext_600: require('../../assets/fonts/AtkinsonHyperlegibleNext-600.ttf'),
    AtkinsonNext_700: require('../../assets/fonts/AtkinsonHyperlegibleNext-700.ttf'),
    AtkinsonMono_500: require('../../assets/fonts/AtkinsonHyperlegibleMono-500.ttf'),
  })
  // A font that fails to load falls back to the system face rather than
  // leaving the splash up for good.
  const loaded = fontsLoaded || !!fontError
  useEffect(() => {
    if (fontError) console.warn('Fonts did not load', fontError.message)
    if (loaded) void SplashScreen.hideAsync()
  }, [loaded, fontError])
  useEffect(() => {
    void setUpNotifications()
    // Light icons: every screen is dark.
    setStatusBarStyle('light')
  }, [])
  // A tap on a receipt opens it; "Revoke all" opens the bags list, which asks
  // the wallet to sign the revoke.
  const response = Notifications.useLastNotificationResponse()
  useEffect(() => {
    const to = response && routeFor(response)
    if (loaded && to) {
      router.push(to as never)
      Notifications.clearLastNotificationResponse()
    }
  }, [loaded, response])
  if (!loaded) return null
  return (
    <AppProviders>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg }, animation: 'slide_from_right' }} />
      <Notices />
    </AppProviders>
  )
}
