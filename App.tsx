import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useFonts } from 'expo-font';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  DarkTheme,
  NavigationContainer,
  NavigationContainerRef,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import { C } from './src/theme';
import { SettingsProvider } from './src/lib/settings';
import { parseInviteUrl } from './src/lib/utils';
import { RootParamList, TabParamList } from './src/lib/nav';
import { HomeScreen } from './src/screens/HomeScreen';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { CreateRoomScreen } from './src/screens/CreateRoomScreen';
import { JoinRoomScreen } from './src/screens/JoinRoomScreen';
import { RoomScreen } from './src/screens/RoomScreen';

const Tab = createBottomTabNavigator<TabParamList>();
const RootStack = createNativeStackNavigator<RootParamList>();

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: C.bg,
    card: C.bg2,
    primary: C.amber,
    text: C.text,
    border: C.border,
    notification: C.amber,
  },
};

function Tabs(): React.JSX.Element {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: C.amber,
        tabBarInactiveTintColor: C.faint,
        tabBarLabelStyle: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4, lineHeight: 14, marginBottom: 2 },
        tabBarStyle: {
          backgroundColor: 'rgba(11,12,20,0.96)',
          borderTopColor: 'rgba(255,255,255,0.12)',
          borderTopWidth: 1,
          height: 68,
          paddingBottom: 8,
          paddingTop: 6,
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Lounge',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'film' : 'film-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Activity"
        component={ActivityScreen}
        options={{
          tabBarLabel: 'Rooms',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'albums' : 'albums-outline'} size={size} color={color} />
          ),
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          tabBarLabel: 'You',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person-circle' : 'person-circle-outline'} size={size} color={color} />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

export default function App(): React.JSX.Element | null {
  // Preload icon fonts — required for icons to render on web
  const [fontsLoaded] = useFonts({ ...Ionicons.font });
  const navRef = useRef<NavigationContainerRef<RootParamList> | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const handle = (url: string | null): void => {
      if (!url) return;
      const invite = parseInviteUrl(url);
      if (!invite) return;
      // Small delay so navigation is mounted on cold web opens
      setTimeout(() => {
        navRef.current?.navigate('Room', {
          code: invite.code,
          pin: invite.pin,
          role: 'guest',
        });
      }, 350);
    };
    void Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);

  if (!fontsLoaded) return null;

  return (
    <SettingsProvider>
      <SafeAreaProvider>
        <NavigationContainer theme={navTheme} ref={navRef}>
          <StatusBar style="light" />
          <RootStack.Navigator
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: C.bg },
              animation: Platform.OS === 'android' ? 'fade' : 'default',
            }}
          >
            <RootStack.Screen name="Tabs" component={Tabs} />
            <RootStack.Screen
              name="CreateRoom"
              component={CreateRoomScreen}
              options={{ presentation: 'modal' }}
            />
            <RootStack.Screen
              name="JoinRoom"
              component={JoinRoomScreen}
              options={{ presentation: 'modal' }}
            />
            <RootStack.Screen
              name="Room"
              component={RoomScreen}
              options={{
                presentation: 'fullScreenModal',
                gestureEnabled: false,
                animation: Platform.OS === 'android' ? 'fade' : 'slide_from_bottom',
              }}
            />
          </RootStack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    </SettingsProvider>
  );
}
