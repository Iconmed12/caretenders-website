import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View, Linking } from 'react-native';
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
import TeamMemberScreen from './src/screens/TeamMemberScreen';
import SatScreen from './src/screens/SatScreen';
import SavedScreen from './src/screens/SavedScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import PlanBillingScreen from './src/screens/PlanBillingScreen';
import AlertsScreen from './src/screens/AlertsScreen';
import ReviewsScreen from './src/screens/ReviewsScreen';
import './src/push';
import SignInScreen from './src/screens/SignInScreen';
import { AuthProvider, useAuth, supabase } from './src/auth';
import { SavedProvider } from './src/saved';
import { IconHome, IconDoc, IconMore, IconBookmark, IconFilePlus, IconSend, IconChevron } from './src/icons';
import BottomSheet from './src/components/BottomSheet';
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

// Generate has no page of its own: the centre button opens a bottom sheet, and
// its two options land here. This stack holds the whole browse-and-generate
// journey (the tender list, detail, writing, bid, and the S.A.T request), with
// the bottom nav staying visible throughout.
function GenerateStack() {
  return (
    <Stack.Navigator screenOptions={brandedStackOptions}>
      <Stack.Screen name="Opportunities" component={OpportunitiesScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TenderDetail" component={TenderDetailScreen} options={{ title: 'Tender' }} />
      <Stack.Screen name="Generating" component={GeneratingScreen} options={{ headerShown: false }} />
      <Stack.Screen name="BidReady" component={BidReadyScreen} options={{ title: 'Your bid' }} />
      <Stack.Screen name="Sat" component={SatScreen} options={{ title: 'Send a tender' }} />
    </Stack.Navigator>
  );
}

// The More tab is the account area: membership, billing, reviews, company
// profile, team and permissions, evidence and support. Team lives here (not in
// the tab bar). Each opens with a back arrow.
function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="ProfileHome" component={ProfileScreen} options={{ headerShown: false }} />
      <Stack.Screen name="PlanBilling" component={PlanBillingScreen} options={{ title: 'Membership and billing' }} />
      <Stack.Screen name="Reviews" component={ReviewsScreen} options={{ title: 'Reviews and allowance' }} />
      <Stack.Screen name="CompanyProfile" component={CompanyProfileScreen} options={{ title: 'Company profile' }} />
      <Stack.Screen name="Team" component={TeamScreen} options={{ headerShown: false }} />
      <Stack.Screen name="TeamMember" component={TeamMemberScreen} options={{ title: 'Team member' }} />
      <Stack.Screen name="Evidence" component={EvidenceScreen} options={{ title: 'Evidence library' }} />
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

// Which routes appear in the bar, with their label and icon. Generate is the
// middle of five, rendered separately as a navy square that opens a sheet. The
// bar is Home, My Bids, Generate, Saved, More, evenly spaced.
const TAB_META = {
  HomeTab: { label: 'Home', Icon: IconHome },
  Ongoing: { label: 'My Bids', Icon: IconDoc },
  Saved: { label: 'Saved', Icon: IconBookmark },
  Profile: { label: 'More', Icon: IconMore },
};

// Fixed order. 'Generate' is not a tab you land on: its slot is the navy square
// that opens the bottom sheet, so it stays dead centre as the primary action.
const TAB_ORDER = ['HomeTab', 'Ongoing', 'Generate', 'Saved', 'Profile'];

function AppTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const [genOpen, setGenOpen] = useState(false);
  const byName = {};
  state.routes.forEach((route, index) => { byName[route.name] = { route, index }; });

  const startFrom = (screen) => {
    setGenOpen(false);
    navigation.navigate('Generate', { screen });
  };

  return (
    <View style={[tb.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {TAB_ORDER.map((name) => {
        const entry = byName[name];
        if (!entry) return null;
        const { route, index } = entry;
        const isFocused = state.index === index;

        // Generate: the navy square. Tapping it opens the bottom sheet over the
        // current screen rather than navigating to a page.
        if (name === 'Generate') {
          return (
            <TouchableOpacity key={route.key} style={tb.item} activeOpacity={0.85} onPress={() => setGenOpen(true)} accessibilityRole="button" accessibilityLabel="Generate a bid">
              <View style={tb.iconWrap}><View style={tb.square}><IconFilePlus size={20} color="#ffffff" /></View></View>
              <Text style={[tb.label, { color: c.navy, fontWeight: '700' }]}>Generate</Text>
            </TouchableOpacity>
          );
        }

        const meta = TAB_META[name];
        if (!meta) return null;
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
      })}

      <BottomSheet visible={genOpen} onClose={() => setGenOpen(false)} title="Generate a bid" subtitle="How would you like to start?">
        <TouchableOpacity style={tb.opt} activeOpacity={0.85} onPress={() => startFrom('Opportunities')}>
          <View style={tb.optIconNavy}><IconFilePlus size={20} color="#ffffff" /></View>
          <View style={{ flex: 1 }}>
            <Text style={tb.optTitle}>Listed tender</Text>
            <Text style={tb.optText}>Browse live opportunities and generate a bid.</Text>
          </View>
          <IconChevron size={18} color={c.muted2} />
        </TouchableOpacity>
        <TouchableOpacity style={tb.opt} activeOpacity={0.85} onPress={() => startFrom('Sat')}>
          <View style={tb.optIconTeal}><IconSend size={18} color={c.teal} /></View>
          <View style={{ flex: 1 }}>
            <Text style={tb.optTitle}>External tender</Text>
            <Text style={tb.optText}>Send us one you found elsewhere.</Text>
          </View>
          <IconChevron size={18} color={c.muted2} />
        </TouchableOpacity>
      </BottomSheet>
    </View>
  );
}

function MainTabs() {
  return (
    <Tabs.Navigator screenOptions={{ headerShown: false }} tabBar={(props) => <AppTabBar {...props} />}>
      <Tabs.Screen name="HomeTab" component={HomeStack} />
      <Tabs.Screen name="Ongoing" component={OngoingScreen} />
      <Tabs.Screen name="Generate" component={GenerateStack} />
      <Tabs.Screen name="Saved" component={SavedScreen} />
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
    <SavedProvider>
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
    </SavedProvider>
  );
}

const tb = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: c.white, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 10 },
  item: { flex: 1, alignItems: 'center' },
  // Uniform icon area for every tab, so all labels land on the same line.
  iconWrap: { height: 32, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 11, fontWeight: '600', marginTop: 3 },
  // A compact navy rounded-square: the primary action, flat, no shadow or glow.
  square: { width: 32, height: 32, borderRadius: 10, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },

  // The two options inside the Generate bottom sheet.
  opt: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: c.white, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 14, marginBottom: 10 },
  optIconNavy: { width: 42, height: 42, borderRadius: 11, backgroundColor: c.navy, alignItems: 'center', justifyContent: 'center' },
  optIconTeal: { width: 42, height: 42, borderRadius: 11, backgroundColor: c.tealBg, alignItems: 'center', justifyContent: 'center' },
  optTitle: { fontSize: 15.5, fontWeight: '700', color: c.navy },
  optText: { fontSize: 12.5, color: c.muted, marginTop: 3, lineHeight: 17 },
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
  const [checked, setChecked] = useState({token:null, allowed:false, unavailable:false});
  const [attempt, setAttempt] = useState(0);
  const token = session?.access_token;
  useEffect(() => {
    let current = true;
    if (!token) return;
    fetch('https://getcana.co.uk/.netlify/functions/check-membership', {headers:{Authorization:'Bearer '+token}})
      .then(async res => {
        if (!res.ok) throw Error('Membership unavailable');
        const result = await res.json();
        if(current) setChecked({token,allowed:result.member===true,unavailable:false});
      })
      .catch(() => {if(current) setChecked({token,allowed:false,unavailable:true});});
    return () => {current=false;};
  }, [token,attempt]);
  const waiting=loading || !!(token && checked.token!==token);
  return (
    <>
      <StatusBar style={waiting ? 'light' : 'dark'} />
      {waiting ? <Splash /> : !session ? <SignedOutApp /> : checked.allowed ? <SignedInApp /> :
        <View style={{flex:1,justifyContent:'center',padding:28,backgroundColor:'#fff'}}>
          <Text style={{fontSize:24,fontWeight:'700',color:'#0B1929'}}>{checked.unavailable?'Membership check unavailable':'Cana membership required'}</Text>
          <Text style={{fontSize:16,color:'#475569',marginTop:12,marginBottom:24}}>{checked.unavailable?'Please try again.':'Your account needs an active membership to access Cana.'}</Text>
          <TouchableOpacity onPress={()=>checked.unavailable?(setChecked({token:null,allowed:false}),setAttempt(x=>x+1)):Linking.openURL('https://getcana.co.uk/become-member.html')}><Text style={{fontSize:16,color:'#087f8c',fontWeight:'600'}}>{checked.unavailable?'Try again':'Become a member'}</Text></TouchableOpacity>
          <TouchableOpacity onPress={()=>supabase.auth.signOut()} style={{marginTop:24}}><Text style={{fontSize:16,color:'#475569'}}>Sign out</Text></TouchableOpacity>
        </View>}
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
