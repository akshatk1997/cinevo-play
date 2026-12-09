import { CompositeScreenProps, NavigationProp } from '@react-navigation/native';
import { NativeStackScreenProps, NativeStackNavigationProp } from '@react-navigation/native-stack';
import { BottomTabScreenProps, BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { RoomParams, SourceType } from './types';

export type TabParamList = {
  Home: undefined;
  Activity: undefined;
  Profile: undefined;
};

export type RootParamList = {
  Tabs: undefined;
  CreateRoom: { tab?: SourceType | 'instant' } | undefined;
  JoinRoom: { code?: string; pin?: string } | undefined;
  Room: RoomParams;
};

export type RootNav = NativeStackNavigationProp<RootParamList>;
export type TabNav = BottomTabNavigationProp<TabParamList>;

export type TabScreenProps<K extends keyof TabParamList> = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, K>,
  NativeStackScreenProps<RootParamList>
>;

export type StackScreenProps<K extends keyof RootParamList> = NativeStackScreenProps<RootParamList, K>;

export type AnyNav = NavigationProp<Record<string, object | undefined>>;
