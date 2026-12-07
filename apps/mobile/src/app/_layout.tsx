import '../global.css'

import { Archivo_600SemiBold, Archivo_700Bold, useFonts } from '@expo-google-fonts/archivo'
import { AtkinsonHyperlegibleMono_400Regular } from '@expo-google-fonts/atkinson-hyperlegible-mono'
import { AtkinsonHyperlegibleNext_400Regular, AtkinsonHyperlegibleNext_700Bold } from '@expo-google-fonts/atkinson-hyperlegible-next'
import * as Notifications from 'expo-notifications'
import { Stack, router } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { routeFor, setUpNotifications } from '@/tellslip/notify'
import { color } from '@/tellslip/theme'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  const [loaded] = useFonts({
    Archivo_600SemiBold,
    Archivo_700Bold,
    AtkinsonHyperlegibleNext_400Regular,
    AtkinsonHyperlegibleNext_700Bold,
    AtkinsonHyperlegibleMono_400Regular,
  })
  useEffect(() => {
    if (loaded) void SplashScreen.hideAsync()
  }, [loaded])
  useEffect(() => {
    void setUpNotifications()
  }, [])
  // A tap on a receipt opens it; "Revoke all" opens the practice screen, which
  // asks the wallet to sign the revoke.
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
    </AppProviders>
  )
}
