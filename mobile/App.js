import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';

// Hold the branded splash (logo on navy) until we hide it, so it does not just
// flash. Shown for a short beat after the app is ready, then the app appears.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions && SplashScreen.setOptions({ fade: true, duration: 400 });

import HomeScreen from './src/screens/HomeScreen';
import OpportunitiesScreen from './src/screens/OpportunitiesScreen';
import TenderDetailScreen from './src/screens/TenderDetailScreen';
import GeneratingScreen from './src/screens/GeneratingScreen';
import BidReadyScreen from './src/screens/BidReadyScreen';
import OngoingScreen from './src/screens/OngoingScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import JoinScreen from './src/screens/JoinScreen';
import EvidenceScreen from './src/screens/EvidenceScreen';
import CompanyProfileScreen from './src/screens/CompanyProfileScreen';
import TeamScreen from './src/screens/TeamScreen';
import TeamInviteScreen from './src/screens/TeamInviteScreen';
import TeamMemberScreen from './src/screens/TeamMemberScreen';
import SatScreen from './src/screens/SatScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import PlanBillingScreen from './src/screens/PlanBillingScreen';
import AlertsScreen from './src/screens/AlertsScreen';
import ReviewsScreen from './src/screens/ReviewsScreen';
import './src/push';
import SignInScreen from './src/screens/SignInScreen';
import { AuthProvider, useAuth } from './src/auth';
import { IconHome, IconDoc, IconMore, IconSpark } from './src/icons';
import Wordmark from './src/components/Wordmark';
import { c } from './src/theme';
import { Text, StyleSheet, TouchableOpacity } from 'react-native';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const stackOptions = {
  headerStyle: { backgroundColor: c.white },
  headerTintColor: c.navy,
  headerTitleStyle: { fontWeight: '700' },
  headerShadowVisible: false,
};

// The tender flow (detail, writing, bid ready) shows the Cana Bids wordmark in
// the header, matching the marketing screens. The Profile sub-screens keep plain
// text titles so "Company profile" / "Your team" stay clear.
const brandedStackOptions = {
  ...stackOptions,
  headerTitle: () => <Wordmark height={20} />,
  headerTitleAlign: 'center',
};

// A tender can be opened from Home or from Find, so both tabs carry their own
// copy of the detail, writing and bid screens. Listed out in full in both
// rather than shared, because a navigator wants Screen elements directly.

// Home is the landing screen: greeting, what is waiting, a few tenders.
function HomeStack() {
  return (
    <Stack.Navigator screenOptions={brandedStackOptions}>
      <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TenderDetail" component={TenderDetailScreen} options={{ title: 'Tender' }} />
      <Stack.Screen name="Generating" component={GeneratingScreen} options={{ headerShown: false }} />
      <Stack.Screen name="BidReady" component={BidReadyScreen} options={{ title: 'Your bid' }} />
    </Stack.Navigator>
  );
}

// Find keeps its own tab: the full list, with search and filters.
function FindStack() {
  return (
    <Stack.Navigator screenOptions={brandedStackOptions}>
      <Stack.Screen name="Opportunities" component={OpportunitiesScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TenderDetail" component={TenderDetailScreen} options={{ title: 'Tender' }} />
      <Stack.Screen name="Generating" component={GeneratingScreen} options={{ headerShown: false }} />
      <Stack.Screen name="BidReady" component={BidReadyScreen} options={{ title: 'Your bid' }} />
    </Stack.Navigator>
  );
}

// The More tab holds everything that is not a primary destination: the profile
// landing, plan and billing, reviews, company profile, S.A.T, evidence, and now
// Team management (moved out of the tab bar). Each opens with a back arrow.
function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="ProfileHome" component={ProfileScreen} options={{ headerShown: false }} />
      <Stack.Screen name="PlanBilling" component={PlanBillingScreen} options={{ title: 'My plan and billing' }} />
      <Stack.Screen name="Reviews" component={ReviewsScreen} options={{ title: 'Reviews and account' }} />
      <Stack.Screen name="CompanyProfile" component={CompanyProfileScreen} options={{ title: 'Company profile' }} />
      <Stack.Screen name="Sat" component={SatScreen} options={{ title: 'Send a tender' }} />
      <Stack.Screen name="Evidence" component={EvidenceScreen} options={{ title: 'Evidence library' }} />
      <Stack.Screen name="Team" component={TeamScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TeamInvite" component={TeamInviteScreen} options={{ title: 'Invite' }} />
      <Stack.Screen name="TeamMember" component={TeamMemberScreen} options={{ title: 'Team member' }} />
    </Stack.Navigator>
  );
}

// Held while we check AsyncStorage for a saved session, so a returning member
// does not see the sign in screen flash up before their tenders load.
function Splash() {
  return (
    <View style={{ flex: 1, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={c.cyan} size="large" />
    </View>
  );
}

// Generate has no screen of its own: tapping it opens Opportunities to pick a
// tender. The route exists only so the tab bar has a slot for the button.
function GeneratePlaceholder() { return <View style={{ flex: 1, backgroundColor: c.white }} />; }

// Which routes appear in the bar, with their label and icon. Tenders is gone:
// the Generate button opens the same tender list, so it does the same job. The
// bar is Home and My Bids on the left, More on the right, and Generate floating
// dead centre between them.
const TAB_META = {
  HomeTab: { label: 'Home', Icon: IconHome },
  Ongoing: { label: 'My Bids', Icon: IconDoc },
  Profile: { label: 'More', Icon: IconMore },
};

// One custom bar. Two equal side groups (Home + My Bids on the left, More on the
// right) with a fixed-width centre, so the raised Generate circle lands dead
// centre. The circle is lifted with translateY, which does not take layout
// height, so "Generate" stays on the same baseline as the other labels.
function AppTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const byName = {};
  state.routes.forEach((route, index) => { byName[route.name] = { route, index }; });

  const renderTab = (name) => {
    const entry = byName[name];
    const meta = TAB_META[name];
    if (!entry || !meta) return null;
    const { route, index } = entry;
    const isFocused = state.index === index;
    // Active tab lights up teal (the action colour); inactive stays muted grey.
    const color = isFocused ? c.teal : c.muted2;
    const onPress = () => {
      const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!isFocused && !event.defaultPrevented) navigation.navigate(route.name);
    };
    return (
      <TouchableOpacity key={route.key} style={tb.item} activeOpacity={0.8} onPress={onPress} accessibilityRole="button" accessibilityLabel={meta.label}>
        <View style={tb.iconWrap}><meta.Icon size={22} color={color} /></View>
        <Text style={[tb.label, { color }]}>{meta.label}</Text>
      </TouchableOpacity>
    );
  };

  // Generate has no screen of its own: tapping it opens the tender list to pick a
  // tender, the same place the old Tenders tab led.
  const renderGenerate = () => {
    const entry = byName.Generate;
    if (!entry) return null;
    const { route } = entry;
    const onPress = () => {
      navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      navigation.navigate('Find', { screen: 'Opportunities' });
    };
    return (
      <TouchableOpacity style={tb.center} activeOpacity={0.85} onPress={onPress} accessibilityRole="button" accessibilityLabel="Generate">
        <View style={tb.genWrap}><View style={tb.circle}><IconSpark size={28} color="#ffffff" /></View></View>
        <Text style={[tb.label, { color: c.navy, fontWeight: '700' }]}>Generate</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[tb.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={tb.side}>{renderTab('HomeTab')}{renderTab('Ongoing')}</View>
      {renderGenerate()}
      <View style={tb.side}>{renderTab('Profile')}</View>
    </View>
  );
}

function MainTabs() {
  return (
    <Tabs.Navigator screenOptions={{ headerShown: false }} tabBar={(props) => <AppTabBar {...props} />}>
      <Tabs.Screen name="HomeTab" component={HomeStack} />
      <Tabs.Screen name="Find" component={FindStack} />
      <Tabs.Screen name="Generate" component={GeneratePlaceholder} />
      <Tabs.Screen name="Ongoing" component={OngoingScreen} />
      <Tabs.Screen name="Profile" component={ProfileStack} />
    </Tabs.Navigator>
  );
}

// Alerts sits ABOVE the tabs (root level), so opening it from the search filter
// on any tab covers the whole app and the back arrow returns you exactly where
// you were. It never lodges inside a tab's own stack, which is what left the
// More tab stuck on it before.
function SignedInApp() {
  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Tabs" component={MainTabs} />
        <Stack.Screen
          name="Alerts"
          component={AlertsScreen}
          options={{ ...stackOptions, headerShown: true, title: 'Tender alerts', headerTitle: 'Tender alerts' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const tb = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: c.white, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 10 },
  // Equal side groups flank a fixed centre, so Generate sits dead centre.
  side: { flex: 1, flexDirection: 'row' },
  center: { width: 76, alignItems: 'center' },
  item: { flex: 1, alignItems: 'center' },
  // Uniform icon area for every tab, so all labels land on the same line.
  iconWrap: { height: 26, alignItems: 'center', justifyContent: 'center' },
  // The Generate circle sits in a matching 26px-high box so its label lines up
  // with the others; translateY lifts the circle above the bar without changing
  // the box height.
  genWrap: { height: 26, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 11, fontWeight: '600', marginTop: 4 },
  // A flat teal circle, raised to read as the primary action. No glow, halo or
  // heavy shadow.
  circle: {
    width: 58, height: 58, borderRadius: 29, backgroundColor: c.brand,
    alignItems: 'center', justifyContent: 'center', transform: [{ translateY: -16 }],
  },
});

// Signed out: onboarding the first time, then sign in, with the company-invite
// join flow reachable from sign in. First-run onboarding is remembered so it does
// not nag on every launch.
function SignedOutApp() {
  // Front door goes straight to Sign in now (the onboarding intro is skipped).
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="SignIn" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="SignIn" component={SignInScreen} />
        <Stack.Screen name="Join" component={JoinScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

// Members only: no session, no app. The auth listener swaps these over the
// moment someone signs in or out, so neither screen needs to navigate.
function Root() {
  const { session, loading } = useAuth();
  // The signed-out screens are on white now, so keep the clock and battery dark
  // there too; only the navy splash needs light.
  return (
    <>
      <StatusBar style={loading ? 'light' : 'dark'} />
      {loading ? <Splash /> : session ? <SignedInApp /> : <SignedOutApp />}
    </>
  );
}

// On a real (store/TestFlight) build, pull the newest over-the-air update while
// the splash is still up and apply it straight away, instead of waiting for the
// phone to fetch it in the background and only swap it in on a later launch.
// checkForUpdateAsync returns isAvailable:false when already on the latest, so
// this cannot loop. Any error (dev build, no network) is ignored silently.
async function applyLatestUpdate() {
  if (__DEV__ || !Updates.isEnabled) return;
  try {
    const res = await Updates.checkForUpdateAsync();
    if (res && res.isAvailable) {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    }
  } catch (e) { /* offline or not an updatable build: carry on as-is */ }
}

export default function App() {
  // Keep the splash up for a short, deliberate beat (about 2.5s) so the brand is
  // clearly seen, then reveal the app.
  useEffect(() => {
    applyLatestUpdate();
    const t = setTimeout(() => { SplashScreen.hideAsync().catch(() => {}); }, 2500);
    return () => clearTimeout(t);
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
