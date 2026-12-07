import '../global.css'

import { DMMono_400Regular } from '@expo-google-fonts/dm-mono'
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter'
import * as Notifications from 'expo-notifications'
import { Stack, router } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { setStatusBarStyle } from 'expo-status-bar'
import { useEffect } from 'react'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { routeFor, setUpNotifications } from '@/tellslip/notify'
import { color } from '@/tellslip/theme'

void SplashScreen.preventAutoHideAsync()

export default function Layout() {
  const [loaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    DMMono_400Regular,
  })
  useEffect(() => {
    if (loaded) void SplashScreen.hideAsync()
  }, [loaded])
  useEffect(() => {
    void setUpNotifications()
    // Light icons on the dark screens; the bags list turns them dark on its orange block.
    setStatusBarStyle('light')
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
